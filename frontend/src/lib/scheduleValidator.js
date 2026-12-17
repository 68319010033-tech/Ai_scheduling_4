import { DAY_ORDER, HARD_CONSTRAINTS_META, SPECIAL_CONSTRAINTS_META } from './schemas.js'

/**
 * Independent Post-Schedule Validator & KPI Analytics Engine.
 * Audits any generated schedule directly against raw 7-file datasets for H1–H10 and enabled A–E.
 */
export function validateScheduleResult({ datasets, entries = [], specialRules = [] }) {
  const activeSpecial = new Set(specialRules || [])

  const teacherById = new Map((datasets.teacher || []).map((t) => [String(t.teacher_id).trim(), t]))
  const roomById = new Map((datasets.room || []).map((r) => [String(r.room_id).trim(), r]))
  const groupById = new Map((datasets.student_group || []).map((g) => [String(g.group_id).trim(), g]))
  const subjectById = new Map((datasets.subject || []).map((s) => [String(s.subject_id).trim(), s]))
  const timeslotById = new Map((datasets.timeslot || []).map((ts) => [String(ts.timeslot_id).trim(), ts]))

  const teachSet = new Set(
    (datasets.teach || []).map((t) => `${String(t.teacher_id).trim()}::${String(t.subject_id).trim()}`),
  )

  const requiredMap = new Map() // group::subject -> required periods
  for (const reg of datasets.register || []) {
    const gid = String(reg.group_id ?? '').trim()
    const sid = String(reg.subject_id ?? '').trim()
    const subj = subjectById.get(sid)
    if (!gid || !sid || !subj) continue
    const req = (Number(subj.theory) || 0) + (Number(subj.practice) || 0)
    requiredMap.set(`${gid}::${sid}`, { group_id: gid, subject_id: sid, required: req, subject: subj })
  }

  const ruleViolations = {}
  for (const r of HARD_CONSTRAINTS_META) ruleViolations[r.code] = []
  for (const r of SPECIAL_CONSTRAINTS_META) ruleViolations[r.code] = []

  const addViolation = (code, detail) => {
    if (!ruleViolations[code]) ruleViolations[code] = []
    ruleViolations[code].push({ ruleCode: code, ...detail })
  }

  // Indexing maps
  const groupSlotMap = new Map() // g:day:period -> entries[]
  const teacherSlotMap = new Map() // t:day:period -> entries[]
  const roomSlotMap = new Map() // r:day:period -> entries[]
  const groupDayCount = new Map() // g:day -> count
  const teacherDayCount = new Map() // t:day -> count
  const teacherWeekCount = new Map() // t -> count
  const groupSubjectEntries = new Map() // g::s -> entries[]
  const roomUsedCount = new Map() // r -> count

  for (const raw of entries) {
    const gid = String(raw.group_id ?? '').trim()
    const tid = String(raw.teacher_id ?? '').trim()
    const rid = String(raw.room_id ?? '').trim()
    const sid = String(raw.subject_id ?? '').trim()
    const tsid = String(raw.timeslot_id ?? '').trim()

    const grp = groupById.get(gid)
    const tch = teacherById.get(tid)
    const rm = roomById.get(rid)
    const subj = subjectById.get(sid)
    const ts = timeslotById.get(tsid)

    // H8: Authentic IDs
    if (!grp || !tch || !rm || !subj || !ts) {
      addViolation('H8', {
        group_id: gid,
        teacher_id: tid,
        room_id: rid,
        subject_id: sid,
        timeslot_id: tsid,
        day: raw.day || ts?.day || '',
        period: raw.period || ts?.period || '',
        messageTh: `พบรหัสไม่ตรงกับข้อมูลนำเข้า (group=${gid}, timeslot=${tsid}, subject=${sid}, teacher=${tid}, room=${rid})`,
        messageEn: `Unknown ID referenced (group=${gid}, timeslot=${tsid}, subject=${sid}, teacher=${tid}, room=${rid}).`,
      })
      continue
    }

    const day = String(ts.day).trim()
    const period = Number(ts.period)
    const enriched = { ...raw, group_id: gid, teacher_id: tid, room_id: rid, subject_id: sid, timeslot_id: tsid, day, period }

    // H2: Valid timeslot & no Period 5
    if (!DAY_ORDER.includes(day) || period < 1 || period > 10 || period === 5) {
      addViolation('H2', {
        day,
        period,
        group_id: gid,
        teacher_id: tid,
        room_id: rid,
        subject_id: sid,
        messageTh: `จัดลงช่วงเวลาต้องห้าม (${day} คาบ ${period} / timeslot_id=${tsid})`,
        messageEn: `Scheduled in forbidden timeslot (${day} P${period} / timeslot_id=${tsid}).`,
      })
    }

    // H6: Teacher eligibility
    if (!teachSet.has(`${tid}::${sid}`)) {
      addViolation('H6', {
        day,
        period,
        group_id: gid,
        teacher_id: tid,
        room_id: rid,
        subject_id: sid,
        messageTh: `ครู ${tid} ไม่มีสิทธิ์สอนวิชา ${sid} ตาม teach.csv`,
        messageEn: `Teacher ${tid} is not eligible to teach ${sid} per teach.csv.`,
      })
    }

    // H7: Capacity
    const stuCnt = Number(grp.student_count) || 0
    const roomCap = Number(rm.capacity) || 0
    if (roomCap < stuCnt) {
      addViolation('H7', {
        day,
        period,
        group_id: gid,
        teacher_id: tid,
        room_id: rid,
        subject_id: sid,
        messageTh: `ห้อง ${rid} (จุ ${roomCap}) เล็กกว่ากลุ่ม ${gid} (${stuCnt} คน)`,
        messageEn: `Room ${rid} (cap ${roomCap}) cannot fit group ${gid} (${stuCnt} students).`,
      })
    }

    // Special A: Room type matching (except HR01 & ACT01)
    if (activeSpecial.has('A') && sid !== 'HR01' && sid !== 'ACT01') {
      const needsLab = (Number(subj.practice) || 0) > 0
      const expectedType = needsLab ? 'Lab' : 'Theory'
      if (String(rm.room_type).trim() !== expectedType) {
        addViolation('A', {
          day,
          period,
          group_id: gid,
          teacher_id: tid,
          room_id: rid,
          subject_id: sid,
          messageTh: `วิชา ${sid} ต้องใช้ห้อง ${expectedType} แต่จัดลงห้อง ${rid} (${rm.room_type})`,
          messageEn: `Subject ${sid} requires ${expectedType} room, got ${rid} (${rm.room_type}).`,
        })
      }
    }

    // Special B: Leader cannot teach Tue Period 8
    if (activeSpecial.has('B') && String(tch.role).trim() === 'Leader' && day === 'Tue' && period === 8) {
      addViolation('B', {
        day,
        period,
        group_id: gid,
        teacher_id: tid,
        room_id: rid,
        subject_id: sid,
        messageTh: `ครูหัวหน้า ${tid} ถูกจัดสอนวันอังคาร คาบ 8 (เวลาประชุมหัวหน้า)`,
        messageEn: `Leader ${tid} scheduled on Tuesday Period 8 (leader meeting).`,
      })
    }

    // Special C: HR01 taught by group's advisor
    if (activeSpecial.has('C') && sid === 'HR01') {
      const advisor = String(grp.advisor ?? '').trim()
      if (tid !== advisor) {
        addViolation('C', {
          day,
          period,
          group_id: gid,
          teacher_id: tid,
          room_id: rid,
          subject_id: sid,
          messageTh: `HR01 ของกลุ่ม ${gid} ต้องสอนโดยครูที่ปรึกษา ${advisor} (แต่ได้ ${tid})`,
          messageEn: `HR01 for ${gid} must be taught by advisor ${advisor} (got ${tid}).`,
        })
      }
    }

    // Accumulate occupancy maps
    const gsKey = `${gid}:${day}:${period}`
    if (!groupSlotMap.has(gsKey)) groupSlotMap.set(gsKey, [])
    groupSlotMap.get(gsKey).push(enriched)

    const tsKey = `${tid}:${day}:${period}`
    if (!teacherSlotMap.has(tsKey)) teacherSlotMap.set(tsKey, [])
    teacherSlotMap.get(tsKey).push(enriched)

    const rsKey = `${rid}:${day}:${period}`
    if (!roomSlotMap.has(rsKey)) roomSlotMap.set(rsKey, [])
    roomSlotMap.get(rsKey).push(enriched)

    const gdKey = `${gid}:${day}`
    groupDayCount.set(gdKey, (groupDayCount.get(gdKey) || 0) + 1)

    const tdKey = `${tid}:${day}`
    teacherDayCount.set(tdKey, (teacherDayCount.get(tdKey) || 0) + 1)
    teacherWeekCount.set(tid, (teacherWeekCount.get(tid) || 0) + 1)
    roomUsedCount.set(rid, (roomUsedCount.get(rid) || 0) + 1)

    const pairKey = `${gid}::${sid}`
    if (!groupSubjectEntries.has(pairKey)) groupSubjectEntries.set(pairKey, [])
    groupSubjectEntries.get(pairKey).push(enriched)
  }

  // H3: Group clash & <= 8/day
  for (const [, list] of groupSlotMap.entries()) {
    if (list.length > 1) {
      const first = list[0]
      addViolation('H3', {
        day: first.day,
        period: first.period,
        group_id: first.group_id,
        subject_id: list.map((x) => x.subject_id).join(', '),
        messageTh: `กลุ่ม ${first.group_id} เรียนชนกัน ${list.length} วิชาในวัน ${first.day} คาบ ${first.period}`,
        messageEn: `Group ${first.group_id} has ${list.length} overlapping classes on ${first.day} P${first.period}.`,
      })
    }
  }
  for (const [gdKey, cnt] of groupDayCount.entries()) {
    if (cnt > 8) {
      const [gid, day] = gdKey.split(':')
      addViolation('H3', {
        day,
        group_id: gid,
        messageTh: `กลุ่ม ${gid} เรียนวัน ${day} รวม ${cnt} คาบ (เกิน 8 คาบ/วัน)`,
        messageEn: `Group ${gid} has ${cnt} periods on ${day} (exceeds 8/day).`,
      })
    }
  }

  // H4: Teacher clash
  for (const [, list] of teacherSlotMap.entries()) {
    if (list.length > 1) {
      const first = list[0]
      addViolation('H4', {
        day: first.day,
        period: first.period,
        teacher_id: first.teacher_id,
        group_id: list.map((x) => x.group_id).join(', '),
        messageTh: `ครู ${first.teacher_id} สอนชนกัน ${list.length} กลุ่มในวัน ${first.day} คาบ ${first.period}`,
        messageEn: `Teacher ${first.teacher_id} double-booked on ${first.day} P${first.period}.`,
      })
    }
  }

  // H5: Room clash
  for (const [, list] of roomSlotMap.entries()) {
    if (list.length > 1) {
      const first = list[0]
      addViolation('H5', {
        day: first.day,
        period: first.period,
        room_id: first.room_id,
        group_id: list.map((x) => x.group_id).join(', '),
        messageTh: `ห้อง ${first.room_id} ใช้งานซ้อนกัน ${list.length} กลุ่มในวัน ${first.day} คาบ ${first.period}`,
        messageEn: `Room ${first.room_id} double-booked on ${first.day} P${first.period}.`,
      })
    }
  }

  // H9: Teacher <= 6/day & <= 26/week
  for (const [tdKey, cnt] of teacherDayCount.entries()) {
    if (cnt > 6) {
      const [tid, day] = tdKey.split(':')
      addViolation('H9', {
        day,
        teacher_id: tid,
        messageTh: `ครู ${tid} สอนวัน ${day} รวม ${cnt} คาบ (เกิน 6 คาบ/วัน)`,
        messageEn: `Teacher ${tid} has ${cnt} periods on ${day} (exceeds 6/day).`,
      })
    }
  }
  for (const [tid, cnt] of teacherWeekCount.entries()) {
    if (cnt > 26) {
      addViolation('H9', {
        teacher_id: tid,
        messageTh: `ครู ${tid} สอนรวม ${cnt} คาบ/สัปดาห์ (เกิน 26 คาบ/สัปดาห์)`,
        messageEn: `Teacher ${tid} teaches ${cnt} periods/week (exceeds 26/week).`,
      })
    }
  }

  // H1 & H10 & Special D & Special E (checked per group-subject pair)
  let totalRequired = 0
  const missingPairs = []

  for (const [pairKey, reqInfo] of requiredMap.entries()) {
    totalRequired += reqInfo.required
    const list = groupSubjectEntries.get(pairKey) || []

    // H1 completeness
    if (list.length !== reqInfo.required) {
      missingPairs.push({
        group_id: reqInfo.group_id,
        subject_id: reqInfo.subject_id,
        subject_name: reqInfo.subject.subject_name,
        required: reqInfo.required,
        scheduled: list.length,
      })
      addViolation('H1', {
        group_id: reqInfo.group_id,
        subject_id: reqInfo.subject_id,
        messageTh: `กลุ่ม ${reqInfo.group_id} วิชา ${reqInfo.subject_id} จัดได้ ${list.length}/${reqInfo.required} คาบ`,
        messageEn: `Group ${reqInfo.group_id} subject ${reqInfo.subject_id}: scheduled ${list.length}/${reqInfo.required} periods.`,
      })
    }

    // H10 single teacher all week
    const uniqueTeachers = new Set(list.map((x) => x.teacher_id))
    if (uniqueTeachers.size > 1) {
      addViolation('H10', {
        group_id: reqInfo.group_id,
        subject_id: reqInfo.subject_id,
        teacher_id: [...uniqueTeachers].join(', '),
        messageTh: `คู่ ${reqInfo.group_id}–${reqInfo.subject_id} ใช้ครูหลายคน (${[...uniqueTeachers].join(', ')})`,
        messageEn: `Pair ${reqInfo.group_id}–${reqInfo.subject_id} uses multiple teachers (${[...uniqueTeachers].join(', ')}).`,
      })
    }

    // Special D: ACT01 on Wed P8–P9 with same teacher & room
    if (activeSpecial.has('D') && reqInfo.subject_id === 'ACT01') {
      const sorted = [...list].sort((a, b) => a.period - b.period)
      const validD =
        sorted.length === 2 &&
        sorted[0].day === 'Wed' &&
        sorted[1].day === 'Wed' &&
        sorted[0].period === 8 &&
        sorted[1].period === 9 &&
        sorted[0].teacher_id === sorted[1].teacher_id &&
        sorted[0].room_id === sorted[1].room_id
      if (!validD) {
        addViolation('D', {
          day: 'Wed',
          period: '8-9',
          group_id: reqInfo.group_id,
          subject_id: 'ACT01',
          messageTh: `กลุ่ม ${reqInfo.group_id} วิชา ACT01 ไม่ได้จัดวันพุธ คาบ 8–9 ติดกันด้วยครูและห้องเดิม`,
          messageEn: `Group ${reqInfo.group_id} ACT01 is not scheduled consecutively on Wed P8–9 with same teacher & room.`,
        })
      }
    }

    // Special E: practice > 0 (except ACT01) -> single contiguous block same day, not crossing P5, same teacher & room
    if (activeSpecial.has('E') && reqInfo.subject_id !== 'ACT01' && (Number(reqInfo.subject.practice) || 0) > 0) {
      if (list.length > 0) {
        const sorted = [...list].sort((a, b) => a.period - b.period)
        const sameDay = new Set(sorted.map((x) => x.day)).size === 1
        const sameRoom = new Set(sorted.map((x) => x.room_id)).size === 1
        const sameTeacher = new Set(sorted.map((x) => x.teacher_id)).size === 1
        let contiguous = true
        let crossesLunch = false
        for (let i = 1; i < sorted.length; i += 1) {
          if (sorted[i].period !== sorted[i - 1].period + 1) contiguous = false
        }
        if (sorted.some((x) => x.period < 5) && sorted.some((x) => x.period > 5)) {
          crossesLunch = true
        }
        if (!sameDay || !sameRoom || !sameTeacher || !contiguous || crossesLunch || sorted.length !== reqInfo.required) {
          addViolation('E', {
            day: sorted[0]?.day || '',
            group_id: reqInfo.group_id,
            subject_id: reqInfo.subject_id,
            messageTh: `วิชาปฏิบัติ ${reqInfo.subject_id} ของกลุ่ม ${reqInfo.group_id} ไม่ได้จัดเป็นบล็อกต่อเนื่องวันเดียว ห้อง/ครูเดิม`,
            messageEn: `Practical subject ${reqInfo.subject_id} for ${reqInfo.group_id} is not a contiguous single-day/room/teacher block.`,
          })
        }
      }
    }
  }

  // H1 extra unregistered classes
  for (const [pairKey, list] of groupSubjectEntries.entries()) {
    if (!requiredMap.has(pairKey)) {
      const first = list[0]
      addViolation('H1', {
        group_id: first.group_id,
        subject_id: first.subject_id,
        messageTh: `พบวิชา ${first.subject_id} ของกลุ่ม ${first.group_id} ที่ไม่ได้ลงทะเบียนใน register.csv`,
        messageEn: `Unregistered class ${first.subject_id} found for group ${first.group_id}.`,
      })
    }
  }

  // Build rule audit summary rows
  const hardSummary = HARD_CONSTRAINTS_META.map((meta) => ({
    ...meta,
    kind: 'hard',
    active: true,
    violations: ruleViolations[meta.code] || [],
    passed: (ruleViolations[meta.code] || []).length === 0,
  }))

  const specialSummary = SPECIAL_CONSTRAINTS_META.map((meta) => ({
    ...meta,
    kind: 'special',
    active: activeSpecial.has(meta.code),
    violations: activeSpecial.has(meta.code) ? ruleViolations[meta.code] || [] : [],
    passed: !activeSpecial.has(meta.code) || (ruleViolations[meta.code] || []).length === 0,
  }))

  const allViolations = [
    ...hardSummary.flatMap((r) => r.violations),
    ...specialSummary.filter((r) => r.active).flatMap((r) => r.violations),
  ]

  // KPI Analytics (Room Utilization, Free Slots, Teacher Load vs 6/day & 26/wk, Group Daily Load)
  const usableSlotsCount = (datasets.timeslot || []).filter(
    (ts) => DAY_ORDER.includes(String(ts.day).trim()) && Number(ts.period) !== 5,
  ).length
  const totalRoomSlots = (datasets.room || []).length * usableSlotsCount
  const usedRoomSlots = entries.length
  const roomUtilizationPct = totalRoomSlots > 0 ? Number(((usedRoomSlots / totalRoomSlots) * 100).toFixed(1)) : 0
  const freeRoomSlots = Math.max(0, totalRoomSlots - usedRoomSlots)

  const perRoomUtilization = (datasets.room || [])
    .map((r) => {
      const rid = String(r.room_id).trim()
      const used = roomUsedCount.get(rid) || 0
      const pct = usableSlotsCount > 0 ? Number(((used / usableSlotsCount) * 100).toFixed(1)) : 0
      return {
        room_id: rid,
        room_name: String(r.room_name).trim(),
        room_type: String(r.room_type).trim(),
        capacity: Number(r.capacity) || 0,
        usedPeriods: used,
        freePeriods: Math.max(0, usableSlotsCount - used),
        utilizationPct: pct,
      }
    })
    .sort((a, b) => b.utilizationPct - a.utilizationPct)

  const teacherWorkloads = (datasets.teacher || [])
    .map((t) => {
      const tid = String(t.teacher_id).trim()
      const weekly = teacherWeekCount.get(tid) || 0
      let maxDaily = 0
      for (const d of DAY_ORDER) {
        maxDaily = Math.max(maxDaily, teacherDayCount.get(`${tid}:${d}`) || 0)
      }
      return {
        teacher_id: tid,
        teacher_name: String(t.teacher_name).trim(),
        role: String(t.role).trim(),
        weeklyPeriods: weekly,
        maxDailyPeriods: maxDaily,
        weeklyPct: Number(((weekly / 26) * 100).toFixed(1)),
        overCap: weekly > 26 || maxDaily > 6,
      }
    })
    .sort((a, b) => b.weeklyPeriods - a.weeklyPeriods)

  const groupWorkloads = (datasets.student_group || [])
    .map((g) => {
      const gid = String(g.group_id).trim()
      let weekly = 0
      let maxDaily = 0
      for (const d of DAY_ORDER) {
        const c = groupDayCount.get(`${gid}:${d}`) || 0
        weekly += c
        maxDaily = Math.max(maxDaily, c)
      }
      return {
        group_id: gid,
        group_name: String(g.group_name).trim(),
        student_count: Number(g.student_count) || 0,
        weeklyPeriods: weekly,
        freePeriods: Math.max(0, usableSlotsCount - weekly),
        maxDailyPeriods: maxDaily,
        overCap: maxDaily > 8,
      }
    })
    .sort((a, b) => a.group_id.localeCompare(b.group_id))

  return {
    passed: allViolations.length === 0 && missingPairs.length === 0,
    totalViolations: allViolations.length,
    totalRequired,
    totalScheduled: entries.length,
    missingPairs,
    hardSummary,
    specialSummary,
    allViolations,
    kpi: {
      usableSlotsCount,
      totalRoomSlots,
      usedRoomSlots,
      freeRoomSlots,
      roomUtilizationPct,
      perRoomUtilization,
      teacherWorkloads,
      groupWorkloads,
      maxTeacherWeekly: teacherWorkloads.reduce((m, t) => Math.max(m, t.weeklyPeriods), 0),
      maxTeacherDaily: teacherWorkloads.reduce((m, t) => Math.max(m, t.maxDailyPeriods), 0),
      maxGroupDaily: groupWorkloads.reduce((m, g) => Math.max(m, g.maxDailyPeriods), 0),
    },
  }
}
