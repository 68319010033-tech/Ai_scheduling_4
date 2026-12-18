import { DAY_LABELS, DAY_ORDER } from './schemas.js'

const RULE_NAME_MAP = {
  A: { th: 'กฎ A: ห้องตรงประเภท (Theory / Lab)', en: 'Rule A: Strict Room Type' },
  B: { th: 'กฎ B: เวลาประชุมหัวหน้าแผนก (อังคาร คาบ 8)', en: 'Rule B: Leader Meeting (Tue P8)' },
  C: { th: 'กฎ C: โฮมรูมกับครูที่ปรึกษา (HR01)', en: 'Rule C: Advisor Homeroom (HR01)' },
  D: { th: 'กฎ D: กิจกรรมพร้อมกัน (พุธ คาบ 8–9)', en: 'Rule D: Concurrent ACT01 (Wed P8–9)' },
  E: { th: 'กฎ E: วิชาปฏิบัติแบบบล็อกต่อเนื่อง', en: 'Rule E: Contiguous Practical Blocks' },
  H1: { th: 'H1: จัดคาบครบตามหน่วยกิต', en: 'H1: Complete Required Periods' },
  H2: { th: 'H2: เว้นพักกลางวันคาบ 5', en: 'H2: Lunch Break (Period 5)' },
  H3: { th: 'H3: กลุ่มเรียนไม่เกิน 8 คาบ/วัน', en: 'H3: Group Max 8 Periods/Day' },
  H4: { th: 'H4: กลุ่มเรียนไม่ซ้อนกัน', en: 'H4: No Group Overlap' },
  H5: { th: 'H5: ห้องเรียนไม่ซ้อนกัน', en: 'H5: No Room Overlap' },
  H6: { th: 'H6: ครูมีสิทธิ์สอนตาม teach.csv', en: 'H6: Authorized Teacher' },
  H7: { th: 'H7: ความจุห้องเพียงพอ', en: 'H7: Room Capacity' },
  H8: { th: 'H8: ครูไม่สอนซ้อนกัน', en: 'H8: No Teacher Overlap' },
  H9: { th: 'H9: ภาระสอนครู ≤ 6/วัน & ≤ 26/สัปดาห์', en: 'H9: Teacher Load Caps' },
  H10: { th: 'H10: ครูคนเดิมตลอดคู่กลุ่ม–วิชา', en: 'H10: Single Teacher per Pair' },
  CUSTOM: { th: 'เงื่อนไขกำหนดเอง', en: 'Custom Constraint' },
  COMBINED: { th: 'เงื่อนไขหลายข้อขัดแย้งกัน', en: 'Combined Constraints Conflict' },
  TIMEOUT: { th: 'หมดเวลาประมวลผล', en: 'Solver Time Limit' },
}

function norm(val) {
  return String(val ?? '').trim()
}

function dayTh(day) {
  return DAY_LABELS[day]?.th || day
}

function dayEn(day) {
  return DAY_LABELS[day]?.en || day
}

export function getRuleDisplayName(code) {
  const key = norm(code).toUpperCase()
  return RULE_NAME_MAP[key] || { th: key || 'เงื่อนไขระบบ', en: key || 'System Rule' }
}

/**
 * Fast, deterministic client-side feasibility pre-checker.
 * Surfaces exact mathematical & rule conflicts BEFORE or AFTER running the solver
 * (covering H1–H10, optional rules A–E, and user-defined custom constraints).
 */
export function analyzeScheduleFeasibility({
  datasets = {},
  specialRules = [],
  customConstraints = [],
}) {
  const issues = []
  const activeSpecial = new Set((specialRules || []).map((r) => norm(r).toUpperCase()))
  const enabledCustom = (customConstraints || []).filter((c) => c?.enabled)

  const groups = (datasets.student_group || [])
    .map((g) => ({
      group_id: norm(g.group_id),
      group_name: norm(g.group_name) || norm(g.group_id),
      student_count: Number(g.student_count) || 0,
      advisor: norm(g.advisor),
    }))
    .filter((g) => g.group_id)

  const teachers = (datasets.teacher || [])
    .map((t) => ({
      teacher_id: norm(t.teacher_id),
      teacher_name: norm(t.teacher_name) || norm(t.teacher_id),
      role: norm(t.role) || 'Teacher',
    }))
    .filter((t) => t.teacher_id)

  const rooms = (datasets.room || [])
    .map((r) => ({
      room_id: norm(r.room_id),
      room_name: norm(r.room_name) || norm(r.room_id),
      room_type: norm(r.room_type) || 'Theory',
      capacity: Number(r.capacity) || 0,
    }))
    .filter((r) => r.room_id)

  const subjects = (datasets.subject || [])
    .map((s) => ({
      subject_id: norm(s.subject_id),
      subject_name: norm(s.subject_name) || norm(s.subject_id),
      theory: Number(s.theory) || 0,
      practice: Number(s.practice) || 0,
      total: (Number(s.theory) || 0) + (Number(s.practice) || 0),
    }))
    .filter((s) => s.subject_id)

  const timeslots = (datasets.timeslot || [])
    .map((ts) => ({
      timeslot_id: norm(ts.timeslot_id),
      day: norm(ts.day),
      period: Number(ts.period) || 0,
    }))
    .filter((ts) => DAY_ORDER.includes(ts.day) && ts.period >= 1 && ts.period <= 10)

  const activeSlots = timeslots.filter((ts) => ts.period !== 5)
  if (!groups.length || !teachers.length || !rooms.length || !subjects.length || !activeSlots.length) {
    return issues
  }

  const groupMap = new Map(groups.map((g) => [g.group_id, g]))
  const teacherMap = new Map(teachers.map((t) => [t.teacher_id, t]))
  const subjectMap = new Map(subjects.map((s) => [s.subject_id, s]))

  const slotsByDay = new Map(DAY_ORDER.map((d) => [d, []]))
  for (const ts of activeSlots) {
    slotsByDay.get(ts.day)?.push(ts.period)
  }
  for (const [, list] of slotsByDay) {
    list.sort((a, b) => a - b)
  }

  // Build eligible teachers per subject from teach.csv
  const teachBySubject = new Map()
  for (const row of datasets.teach || []) {
    const tid = norm(row.teacher_id)
    const sid = norm(row.subject_id)
    if (!teacherMap.has(tid) || !subjectMap.has(sid)) continue
    if (!teachBySubject.has(sid)) teachBySubject.set(sid, new Set())
    teachBySubject.get(sid).add(tid)
  }

  // Unique valid registrations
  const seenReg = new Set()
  const registrations = []
  for (const row of datasets.register || []) {
    const gid = norm(row.group_id)
    const sid = norm(row.subject_id)
    const key = `${gid}::${sid}`
    if (seenReg.has(key) || !groupMap.has(gid) || !subjectMap.has(sid)) continue
    const subj = subjectMap.get(sid)
    if (subj.total <= 0) continue
    seenReg.add(key)
    registrations.push({
      group: groupMap.get(gid),
      subject: subj,
      periods: subj.total,
      eligibleTeachers: [...(teachBySubject.get(sid) || [])],
    })
  }

  // Helper: count blocked active slots for a teacher/room from custom constraints (+ Rule B)
  function isSlotBlockedForTeacher(tid, day, period) {
    const teacher = teacherMap.get(tid)
    if (activeSpecial.has('B') && teacher?.role === 'Leader' && day === 'Tue' && period === 8) {
      return true
    }
    return enabledCustom.some(
      (c) =>
        c.type === 'teacher_unavailable' &&
        norm(c.targetId) === tid &&
        norm(c.day) === day &&
        (!norm(c.period) || Number(c.period) === period),
    )
  }

  function isSlotBlockedForRoom(rid, day, period) {
    return enabledCustom.some(
      (c) =>
        c.type === 'room_unavailable' &&
        norm(c.targetId) === rid &&
        norm(c.day) === day &&
        (!norm(c.period) || Number(c.period) === period),
    )
  }

  // 1. Total room-slot capacity (H5)
  const totalRequired = registrations.reduce((sum, r) => sum + r.periods, 0)
  let totalAvailableRoomSlots = 0
  let labAvailableSlots = 0
  let theoryAvailableSlots = 0
  for (const r of rooms) {
    for (const ts of activeSlots) {
      if (!isSlotBlockedForRoom(r.room_id, ts.day, ts.period)) {
        totalAvailableRoomSlots += 1
        if (r.room_type === 'Lab') labAvailableSlots += 1
        else theoryAvailableSlots += 1
      }
    }
  }

  if (totalRequired > totalAvailableRoomSlots) {
    issues.push({
      id: 'H5-total-room-slots',
      severity: 'error',
      rule: 'H5',
      code: 'INSUFFICIENT_TOTAL_ROOM_SLOTS',
      titleTh: 'จำนวนคาบที่ต้องจัดเกินความจุห้องเรียนทั้งหมด',
      titleEn: 'Required periods exceed total available room slots',
      reasonTh: `ต้องจัดเรียนรวม ${totalRequired} คาบ แต่สล็อตห้องเรียนที่ใช้งานได้ทั้งหมดมีเพียง ${totalAvailableRoomSlots} สล็อต (${rooms.length} ห้อง)`,
      reasonEn: `${totalRequired} required periods exceed the ${totalAvailableRoomSlots} usable room-slots across ${rooms.length} rooms.`,
      fixTh: 'เพิ่มห้องเรียนใน room.csv, ลดการงดใช้งานห้องในเงื่อนไขกำหนดเอง หรือลดจำนวนวิชาลงทะเบียน',
      fixEn: 'Add more rooms in room.csv, relax room-unavailability constraints, or reduce registered periods.',
    })
  }

  // 2. Rule A: Lab / Theory aggregate slot capacity
  if (activeSpecial.has('A')) {
    const labRequired = registrations
      .filter((r) => r.subject.subject_id !== 'HR01' && r.subject.subject_id !== 'ACT01' && r.subject.practice > 0)
      .reduce((s, r) => s + r.periods, 0)
    const theoryRequired = registrations
      .filter((r) => r.subject.subject_id !== 'HR01' && r.subject.subject_id !== 'ACT01' && r.subject.practice === 0)
      .reduce((s, r) => s + r.periods, 0)

    if (labRequired > labAvailableSlots) {
      issues.push({
        id: 'A-lab-slots',
        severity: 'error',
        rule: 'A',
        code: 'INSUFFICIENT_LAB_SLOTS',
        titleTh: 'สล็อตห้องปฏิบัติการ (Lab) ไม่เพียงพอตามกฎ A',
        titleEn: 'Insufficient Lab room slots under Rule A',
        reasonTh: `วิชาที่มีคาบปฏิบัติต้องใช้ห้อง Lab รวม ${labRequired} คาบ แต่ห้อง Lab ทั้งหมดเปิดใช้ได้เพียง ${labAvailableSlots} คาบ/สัปดาห์`,
        reasonEn: `Practical subjects need ${labRequired} Lab periods, but only ${labAvailableSlots} Lab room-slots are available.`,
        fixTh: 'ปิดเงื่อนไขเสริม A (ห้องตรงประเภท) หรือเพิ่มห้องประเภท Lab ใน room.csv',
        fixEn: 'Turn off Rule A (Strict Room Type) or add more Lab rooms in room.csv.',
        disableSpecialRule: 'A',
      })
    }

    if (theoryRequired > theoryAvailableSlots) {
      issues.push({
        id: 'A-theory-slots',
        severity: 'error',
        rule: 'A',
        code: 'INSUFFICIENT_THEORY_SLOTS',
        titleTh: 'สล็อตห้องทฤษฎี (Theory) ไม่เพียงพอตามกฎ A',
        titleEn: 'Insufficient Theory room slots under Rule A',
        reasonTh: `วิชาทฤษฎีล้วนต้องใช้ห้อง Theory รวม ${theoryRequired} คาบ แต่ห้อง Theory ทั้งหมดเปิดใช้ได้เพียง ${theoryAvailableSlots} คาบ/สัปดาห์`,
        reasonEn: `Theory-only subjects need ${theoryRequired} Theory periods, but only ${theoryAvailableSlots} Theory room-slots are available.`,
        fixTh: 'ปิดเงื่อนไขเสริม A (ห้องตรงประเภท) หรือเพิ่มห้องประเภท Theory ใน room.csv',
        fixEn: 'Turn off Rule A (Strict Room Type) or add more Theory rooms in room.csv.',
        disableSpecialRule: 'A',
      })
    }
  }

  // 3. Per-group weekly cap (H3 + custom max_periods_per_day)
  const periodsByGroup = new Map()
  for (const r of registrations) {
    periodsByGroup.set(r.group.group_id, (periodsByGroup.get(r.group.group_id) || 0) + r.periods)
  }

  for (const g of groups) {
    const req = periodsByGroup.get(g.group_id) || 0
    if (req <= 0) continue

    const customCapItem = enabledCustom
      .filter((c) => c.type === 'max_periods_per_day' && norm(c.targetId) === g.group_id)
      .sort((a, b) => Number(a.maxPeriods) - Number(b.maxPeriods))[0]

    const effectiveDailyCap = customCapItem ? Math.min(8, Number(customCapItem.maxPeriods) || 8) : 8
    const maxWeekly = DAY_ORDER.reduce(
      (sum, d) => sum + Math.min(effectiveDailyCap, slotsByDay.get(d)?.length || 0),
      0,
    )

    if (req > maxWeekly) {
      const fromCustom = Boolean(customCapItem && effectiveDailyCap < 8)
      issues.push({
        id: `H3-group-${g.group_id}`,
        severity: 'error',
        rule: fromCustom ? 'CUSTOM' : 'H3',
        code: 'GROUP_PERIODS_EXCEED_CAP',
        titleTh: fromCustom
          ? `เงื่อนไขจำกัดคาบต่อวันของกลุ่ม ${g.group_id} ต่ำเกินไป`
          : `กลุ่ม ${g.group_id} ลงทะเบียนเกินเพดานคาบต่อสัปดาห์ (H3)`,
        titleEn: fromCustom
          ? `Custom daily cap for group ${g.group_id} is too low`
          : `Group ${g.group_id} exceeds weekly period cap (H3)`,
        reasonTh: `กลุ่ม ${g.group_id} (${g.group_name}) ลงทะเบียนรวม ${req} คาบ/สัปดาห์ แต่เพดานไม่เกิน ${effectiveDailyCap} คาบ/วัน จัดได้สูงสุดเพียง ${maxWeekly} คาบ/สัปดาห์`,
        reasonEn: `Group ${g.group_id} requires ${req} periods/wk, but a ${effectiveDailyCap}/day cap allows at most ${maxWeekly} periods/wk.`,
        fixTh: fromCustom
          ? `เพิ่มเพดานคาบ/วัน หรือปิดเงื่อนไขกำหนดเองของกลุ่ม ${g.group_id}`
          : `ลดจำนวนรายวิชาที่ลงทะเบียนของกลุ่ม ${g.group_id} ใน register.csv`,
        fixEn: fromCustom
          ? `Raise or disable the custom daily cap for group ${g.group_id}.`
          : `Reduce registered subjects for ${g.group_id} in register.csv.`,
      })
    }
  }

  // 4. Per-registration teacher, room, Rule C, Rule E checks
  const ruleCMissing = []
  const noTeacherList = []
  const noRoomRuleAList = []
  const noRoomH7List = []
  const ruleETooLongList = []

  const maxContiguousWindow = Math.max(
    ...DAY_ORDER.map((d) => {
      const ps = slotsByDay.get(d) || []
      const morning = ps.filter((p) => p <= 4).length
      const afternoon = ps.filter((p) => p >= 6).length
      return Math.max(morning, afternoon)
    }),
  )

  const forcedTeacherPeriods = new Map()

  for (const reg of registrations) {
    const { group, subject, periods } = reg
    let eligibleTeachers = [...reg.eligibleTeachers]

    // Rule C: HR01 must be taught by group's advisor
    if (activeSpecial.has('C') && subject.subject_id === 'HR01') {
      const advisor = group.advisor
      if (!advisor || !teacherMap.has(advisor) || !eligibleTeachers.includes(advisor)) {
        ruleCMissing.push(`${group.group_id} (ที่ปรึกษา: ${advisor || 'ไม่ระบุ'})`)
        eligibleTeachers = []
      } else {
        eligibleTeachers = [advisor]
      }
    } else if (eligibleTeachers.length === 0) {
      noTeacherList.push(`${group.group_id} • ${subject.subject_id}`)
    }

    // Check if all eligible teachers have enough unblocked slots
    const availableTeachers = eligibleTeachers.filter((tid) => {
      const freeCount = activeSlots.filter((ts) => !isSlotBlockedForTeacher(tid, ts.day, ts.period)).length
      return freeCount >= periods
    })
    if (eligibleTeachers.length > 0 && availableTeachers.length === 0) {
      issues.push({
        id: `CUSTOM-teacher-blocked-${group.group_id}-${subject.subject_id}`,
        severity: 'error',
        rule: 'CUSTOM',
        code: 'ALL_ELIGIBLE_TEACHERS_BLOCKED',
        titleTh: `ครูที่มีสิทธิ์สอนวิชา ${subject.subject_id} ถูกจำกัดเวลาว่างจนไม่พอจัดสอน`,
        titleEn: `All qualified teachers for ${subject.subject_id} are blocked by unavailability`,
        reasonTh: `กลุ่ม ${group.group_id} วิชา ${subject.subject_id} (${periods} คาบ) ไม่มีครูที่มีสิทธิ์สอนและเหลือช่วงเวลาว่างเพียงพอ`,
        reasonEn: `${group.group_id} • ${subject.subject_id} (${periods} periods) has no eligible teacher with enough unblocked slots.`,
        fixTh: 'ลดช่วงเวลา "ครูไม่ว่าง" ในเงื่อนไขกำหนดเอง หรือเพิ่มครูที่มีสิทธิ์สอนใน teach.csv',
        fixEn: 'Relax teacher-unavailability constraints or add another qualified teacher in teach.csv.',
      })
    }

    if (availableTeachers.length === 1) {
      const onlyTid = availableTeachers[0]
      forcedTeacherPeriods.set(onlyTid, (forcedTeacherPeriods.get(onlyTid) || 0) + periods)
    }

    // Room capacity + Rule A
    const capFittingRooms = rooms.filter((r) => r.capacity >= group.student_count)
    const needsSpecificType = activeSpecial.has('A') && subject.subject_id !== 'HR01' && subject.subject_id !== 'ACT01'
    const reqType = needsSpecificType ? (subject.practice > 0 ? 'Lab' : 'Theory') : null
    const typedRooms = reqType ? capFittingRooms.filter((r) => r.room_type === reqType) : capFittingRooms

    if (capFittingRooms.length === 0) {
      noRoomH7List.push(`${group.group_id} (${group.student_count} คน)`)
    } else if (typedRooms.length === 0 && reqType) {
      noRoomRuleAList.push(
        `${group.group_id} • ${subject.subject_id} (ต้องใช้ห้อง ${reqType === 'Lab' ? 'ปฏิบัติการ Lab' : 'ทฤษฎี Theory'} จุ ≥ ${group.student_count} คน)`,
      )
    }

    // Rule E: contiguous block length check
    if (activeSpecial.has('E') && subject.practice > 0 && subject.subject_id !== 'ACT01' && periods > maxContiguousWindow) {
      ruleETooLongList.push(`${subject.subject_id} (${periods} คาบติดกัน > สูงสุด ${maxContiguousWindow} คาบ/ช่วง)`)
    }
  }

  if (ruleCMissing.length > 0) {
    issues.push({
      id: 'C-advisor-hr01',
      severity: 'error',
      rule: 'C',
      code: 'RULE_C_ADVISOR_NO_HR01',
      titleTh: `กฎ C: ครูที่ปรึกษาของ ${ruleCMissing.length} กลุ่มไม่มีสิทธิ์สอนโฮมรูม (HR01)`,
      titleEn: `Rule C: Advisor of ${ruleCMissing.length} group(s) cannot teach HR01`,
      reasonTh: `กลุ่มที่ไม่ผ่านเงื่อนไข: ${ruleCMissing.slice(0, 5).join(', ')}${ruleCMissing.length > 5 ? ` และอีก ${ruleCMissing.length - 5} กลุ่ม` : ''} — ไม่พบสิทธิ์สอน HR01 ใน teach.csv`,
      reasonEn: `Affected groups: ${ruleCMissing.slice(0, 5).join(', ')} — advisor is missing HR01 permission in teach.csv.`,
      fixTh: 'เพิ่มรหัสครูที่ปรึกษาคู่กับวิชา HR01 ใน teach.csv หรือปิดเงื่อนไขเสริม C',
      fixEn: 'Add (advisor, HR01) to teach.csv or turn off Rule C.',
      disableSpecialRule: 'C',
    })
  }

  if (noTeacherList.length > 0) {
    issues.push({
      id: 'H6-no-teacher',
      severity: 'error',
      rule: 'H6',
      code: 'NO_ELIGIBLE_TEACHER',
      titleTh: `พบ ${noTeacherList.length} รายการลงทะเบียนที่ไม่มีครูผู้สอนที่มีสิทธิ์`,
      titleEn: `${noTeacherList.length} registration(s) have 0 qualified teachers`,
      reasonTh: `ตัวอย่างรายการที่ไม่มีครูใน teach.csv: ${noTeacherList.slice(0, 5).join(', ')}`,
      reasonEn: `Examples missing from teach.csv: ${noTeacherList.slice(0, 5).join(', ')}`,
      fixTh: 'เพิ่มสิทธิ์การสอนครู–รายวิชาในตาราง teach.csv ในหน้าตรวจสอบข้อมูล',
      fixEn: 'Add authorized teacher-subject mappings in teach.csv.',
    })
  }

  if (noRoomH7List.length > 0) {
    const uniqueGroups = [...new Set(noRoomH7List)]
    issues.push({
      id: 'H7-room-capacity',
      severity: 'error',
      rule: 'H7',
      code: 'NO_ELIGIBLE_ROOM',
      titleTh: `ไม่มีห้องเรียนใดรองรับจำนวนนักศึกษาได้ (${uniqueGroups.length} กลุ่ม)`,
      titleEn: `No room has enough capacity for ${uniqueGroups.length} group(s)`,
      reasonTh: `กลุ่มที่มีจำนวนนักศึกษามากกว่าความจุห้องเรียนทุกห้อง: ${uniqueGroups.slice(0, 4).join(', ')}`,
      reasonEn: `Groups exceeding maximum room capacity: ${uniqueGroups.slice(0, 4).join(', ')}`,
      fixTh: 'เพิ่มความจุห้องเรียนใน room.csv หรือแบ่งกลุ่มเรียนให้ขนาดเล็กลง',
      fixEn: 'Increase room capacity in room.csv or split large groups.',
    })
  }

  if (noRoomRuleAList.length > 0) {
    issues.push({
      id: 'A-no-matching-room',
      severity: 'error',
      rule: 'A',
      code: 'NO_ELIGIBLE_ROOM',
      titleTh: `กฎ A: ไม่มีห้องตรงประเภทที่จุนักศึกษาได้เพียงพอ (${noRoomRuleAList.length} รายการ)`,
      titleEn: `Rule A: No matching room type with enough capacity (${noRoomRuleAList.length} items)`,
      reasonTh: `ตัวอย่าง: ${noRoomRuleAList.slice(0, 3).join(' • ')}${noRoomRuleAList.length > 3 ? ` และอีก ${noRoomRuleAList.length - 3} รายการ` : ''}`,
      reasonEn: `Examples: ${noRoomRuleAList.slice(0, 3).join(' • ')}`,
      fixTh: 'ปิดเงื่อนไขเสริม A (ห้องตรงประเภท) หรือเพิ่มขนาดความจุห้อง Lab/Theory ใน room.csv',
      fixEn: 'Turn off Rule A or expand Lab/Theory room capacities in room.csv.',
      disableSpecialRule: 'A',
    })
  }

  if (ruleETooLongList.length > 0) {
    const uniqueSubj = [...new Set(ruleETooLongList)]
    issues.push({
      id: 'E-block-too-long',
      severity: 'error',
      rule: 'E',
      code: 'NO_VALID_CONTIGUOUS_WINDOW',
      titleTh: `กฎ E: รายวิชาปฏิบัติยาวเกินช่วงคาบติดกันในวันเดียว (${uniqueSubj.length} วิชา)`,
      titleEn: `Rule E: Practical subject exceeds longest non-lunch block (${uniqueSubj.length})`,
      reasonTh: `ไม่สามารถจัดเป็นบล็อกติดกันโดยไม่ข้ามคาบพักกลางวันได้: ${uniqueSubj.slice(0, 4).join(', ')}`,
      reasonEn: `Cannot fit continuously without crossing lunch break: ${uniqueSubj.slice(0, 4).join(', ')}`,
      fixTh: 'ปิดเงื่อนไขเสริม E (ปฏิบัติแบบบล็อก) เพื่อให้แบ่งคาบได้มากกว่า 1 ช่วง',
      fixEn: 'Turn off Rule E so practical subjects can be split across periods.',
      disableSpecialRule: 'E',
    })
  }

  // 5. Teacher forced overload (H9 <= 26/week or exceeding remaining unblocked slots)
  for (const [tid, load] of forcedTeacherPeriods.entries()) {
    const teacher = teacherMap.get(tid)
    const freeSlots = activeSlots.filter((ts) => !isSlotBlockedForTeacher(tid, ts.day, ts.period)).length
    const effectiveLimit = Math.min(26, freeSlots)
    if (load > effectiveLimit) {
      const causedByBlocks = load <= 26 && load > freeSlots
      issues.push({
        id: `H9-forced-${tid}`,
        severity: 'error',
        rule: causedByBlocks ? 'CUSTOM' : 'H9',
        code: 'TEACHER_FORCED_OVERLOAD',
        titleTh: causedByBlocks
          ? `ครู ${tid} (${teacher?.teacher_name || tid}) มีเวลาว่างเหลือน้อยกว่าภาระสอนบังคับ`
          : `ครู ${tid} (${teacher?.teacher_name || tid}) ถูกบังคับสอนเกินเพดาน 26 คาบ/สัปดาห์ (H9)`,
        titleEn: causedByBlocks
          ? `Teacher ${tid} has fewer unblocked slots than mandatory load`
          : `Teacher ${tid} forced weekly load exceeds 26 periods (H9)`,
        reasonTh: `ครู ${tid} เป็นผู้มีสิทธิ์สอนเพียงคนเดียวของรายวิชารวม ${load} คาบ/สัปดาห์ แต่จัดสอนได้สูงสุด ${effectiveLimit} คาบ`,
        reasonEn: `Teacher ${tid} is the sole eligible teacher for ${load} periods/wk, exceeding limit ${effectiveLimit}.`,
        fixTh: causedByBlocks
          ? `ลดเงื่อนไข "ครูไม่ว่าง" ของครู ${tid} หรือเพิ่มครูผู้สอนร่วมใน teach.csv`
          : `เพิ่มครูที่มีสิทธิ์สอนวิชาของครู ${tid} ใน teach.csv เพื่อช่วยแบ่งเบาภาระ`,
        fixEn: causedByBlocks
          ? `Relax unavailability for ${tid} or authorize another teacher in teach.csv.`
          : `Authorize additional teachers in teach.csv for ${tid}'s subjects.`,
      })
    }
  }

  // 6. Rule D: Concurrent ACT01 on Wed P8–9
  if (activeSpecial.has('D')) {
    const actItems = registrations.filter((r) => r.subject.subject_id === 'ACT01')
    if (actItems.length > 0) {
      const wedSlots = slotsByDay.get('Wed') || []
      if (!wedSlots.includes(8) || !wedSlots.includes(9)) {
        issues.push({
          id: 'D-missing-wed-8-9',
          severity: 'error',
          rule: 'D',
          code: 'NO_VALID_CONTIGUOUS_WINDOW',
          titleTh: 'กฎ D: ไม่พบช่วงเวลาวันพุธ คาบ 8–9 ใน timeslot.csv',
          titleEn: 'Rule D: Missing Wednesday Periods 8–9 in timeslot.csv',
          reasonTh: 'กฎ D กำหนดให้จัดกิจกรรม ACT01 พร้อมกันทุกกลุ่มในวันพุธ คาบ 8–9 แต่ตารางเวลาไม่มีคาบดังกล่าว',
          reasonEn: 'Rule D requires ACT01 on Wed P8–9, which is missing from timeslot.csv.',
          fixTh: 'เพิ่มคาบ 8–9 วันพุธใน timeslot.csv หรือปิดเงื่อนไขเสริม D',
          fixEn: 'Add Wed P8–9 to timeslot.csv or turn off Rule D.',
          disableSpecialRule: 'D',
        })
      } else {
        const unionActTeachers = new Set()
        for (const it of actItems) {
          for (const tid of it.eligibleTeachers) {
            if (!isSlotBlockedForTeacher(tid, 'Wed', 8) && !isSlotBlockedForTeacher(tid, 'Wed', 9)) {
              unionActTeachers.add(tid)
            }
          }
        }
        if (unionActTeachers.size < actItems.length) {
          issues.push({
            id: 'D-act01-teachers',
            severity: 'error',
            rule: 'D',
            code: 'INSUFFICIENT_ACT01_TEACHERS',
            titleTh: 'กฎ D: ครูคุมกิจกรรม ACT01 วันพุธ คาบ 8–9 มีไม่พอทุกกลุ่มพร้อมกัน',
            titleEn: 'Rule D: Not enough qualified ACT01 teachers for concurrent Wed P8–9',
            reasonTh: `มีกลุ่มเรียนลงทะเบียน ACT01 พร้อมกัน ${actItems.length} กลุ่ม แต่มีครูที่มีสิทธิ์สอนและว่างวันพุธ คาบ 8–9 เพียง ${unionActTeachers.size} คน`,
            reasonEn: `${actItems.length} groups need concurrent ACT01 on Wed P8–9, but only ${unionActTeachers.size} qualified teacher(s) are available.`,
            fixTh: 'ปิดเงื่อนไขเสริม D, ปลดล็อกเงื่อนไขครูไม่ว่างวันพุธ หรือเพิ่มครูสิทธิ์ ACT01 ใน teach.csv',
            fixEn: 'Turn off Rule D, relax Wednesday teacher blocks, or authorize more ACT01 teachers.',
            disableSpecialRule: 'D',
          })
        }

        const freeWedRooms = rooms
          .filter((r) => !isSlotBlockedForRoom(r.room_id, 'Wed', 8) && !isSlotBlockedForRoom(r.room_id, 'Wed', 9))
          .map((r) => r.capacity)
          .sort((a, b) => b - a)
        const sortedDemands = actItems.map((it) => it.group.student_count).sort((a, b) => b - a)
        const roomShortage =
          freeWedRooms.length < sortedDemands.length ||
          sortedDemands.some((dem, idx) => dem > freeWedRooms[idx])

        if (roomShortage) {
          issues.push({
            id: 'D-act01-rooms',
            severity: 'error',
            rule: 'D',
            code: 'INSUFFICIENT_ACT01_ROOMS',
            titleTh: 'กฎ D: ห้องเรียนวันพุธ คาบ 8–9 ไม่พอจัดกิจกรรม ACT01 พร้อมกันทุกกลุ่ม',
            titleEn: 'Rule D: Not enough rooms on Wed P8–9 for all ACT01 groups',
            reasonTh: `ต้องใช้ห้องพร้อมกัน ${actItems.length} ห้องในวันพุธ คาบ 8–9 แต่ห้องที่เปิดใช้งานและจุนักศึกษาได้มีเพียง ${freeWedRooms.length} ห้อง`,
            reasonEn: `${actItems.length} simultaneous rooms are needed on Wed P8–9, but only ${freeWedRooms.length} matching room(s) are available.`,
            fixTh: 'ปิดเงื่อนไขเสริม D หรือเพิ่มห้องเรียนใน room.csv (และตรวจว่าไม่มีการงดใช้ห้องวันพุธ คาบ 8–9)',
            fixEn: 'Turn off Rule D or add more rooms / remove Wed P8–9 room blocks.',
            disableSpecialRule: 'D',
          })
        }
      }
    }
  }

  // 7. Capacity-Tier Room & Contiguous Block Packing Bottlenecks (Rule A + D + E)
  const actGroupsCount = registrations.filter((r) => r.subject.subject_id === 'ACT01').length
  const allRoomsBusyWedAct = activeSpecial.has('D') && actGroupsCount >= rooms.length && actGroupsCount > 0

  if (activeSpecial.has('A')) {
    const labRegs = registrations.filter(
      (r) => r.subject.subject_id !== 'HR01' && r.subject.subject_id !== 'ACT01' && r.subject.practice > 0,
    )
    const theoryRegs = registrations.filter(
      (r) => r.subject.subject_id !== 'HR01' && r.subject.subject_id !== 'ACT01' && r.subject.practice === 0,
    )
    const capTiers = [...new Set(groups.map((g) => g.student_count))].sort((a, b) => b - a)

    let reportedLabTierOverflow = false
    let reportedLabBlockOverflow = false
    let reportedLabBlockWarning = false
    let reportedTheoryTierOverflow = false

    for (const minCap of capTiers) {
      const tierGroups = groups.filter((g) => g.student_count >= minCap)
      const tierGroupIds = new Set(tierGroups.map((g) => g.group_id))
      const tierLabRegs = labRegs.filter((r) => tierGroupIds.has(r.group.group_id))
      const tierTheoryRegs = theoryRegs.filter((r) => tierGroupIds.has(r.group.group_id))

      const tierLabRooms = rooms.filter((r) => r.room_type === 'Lab' && r.capacity >= minCap)
      const tierTheoryRooms = rooms.filter((r) => r.room_type === 'Theory' && r.capacity >= minCap)

      // Count usable slots in matching Lab rooms (deducting Wed P8-9 if Rule D takes all rooms)
      let tierLabSlots = 0
      let tierLab4Windows = 0
      for (const rm of tierLabRooms) {
        for (const d of DAY_ORDER) {
          const dayPeriods = slotsByDay.get(d) || []
          const freeDay = dayPeriods.filter((p) => {
            if (isSlotBlockedForRoom(rm.room_id, d, p)) return false
            if (allRoomsBusyWedAct && d === 'Wed' && (p === 8 || p === 9)) return false
            return true
          })
          tierLabSlots += freeDay.length
          const morningFree = freeDay.filter((p) => p <= 4)
          const afternoonFree = freeDay.filter((p) => p >= 6)
          if (morningFree.length >= 4) tierLab4Windows += 1
          // Check longest contiguous run in afternoon (important when Wed P8-9 splits P6-7 vs P10!)
          let bestRun = 0
          let curRun = 0
          for (let i = 0; i < afternoonFree.length; i += 1) {
            curRun = i > 0 && afternoonFree[i] === afternoonFree[i - 1] + 1 ? curRun + 1 : 1
            if (curRun > bestRun) bestRun = curRun
          }
          if (bestRun >= 4) tierLab4Windows += 1
        }
      }

      const tierLabPeriods = tierLabRegs.reduce((s, r) => s + r.periods, 0)
      if (!reportedLabTierOverflow && tierLabRooms.length > 0 && tierLabPeriods > tierLabSlots) {
        reportedLabTierOverflow = true
        const roomIds = tierLabRooms.map((r) => `${r.room_id}(จุ ${r.capacity})`).join(', ')
        issues.push({
          id: `A-tier-lab-slots-${minCap}`,
          severity: 'error',
          rule: 'A',
          code: 'INSUFFICIENT_TIER_LAB_SLOTS',
          titleTh: `กฎ A: ห้อง Lab สำหรับกลุ่มขนาด ≥ ${minCap} คน ไม่พอจัดคาบปฏิบัติ`,
          titleEn: `Rule A: Lab rooms for groups ≥ ${minCap} students do not have enough slots`,
          reasonTh: `กลุ่มที่มีนักศึกษา ≥ ${minCap} คน ต้องใช้ห้อง Lab รวม ${tierLabPeriods} คาบ แต่ห้องที่จุพอ (${roomIds}) เหลือสล็อตว่างรวมเพียง ${tierLabSlots} คาบ`,
          reasonEn: `Groups with ≥ ${minCap} students need ${tierLabPeriods} Lab periods, but fitting Lab rooms only offer ${tierLabSlots} slots.`,
          fixTh: 'ปิดเงื่อนไขเสริม A (ห้องตรงประเภท) หรือเพิ่มขนาดความจุห้อง Lab ใน room.csv',
          fixEn: 'Disable Rule A or expand Lab room capacities in room.csv.',
          disableSpecialRule: 'A',
        })
      }

      // Contiguous 4-period block packing check under Rule A + Rule E
      if (activeSpecial.has('E') && tierLabRooms.length > 0) {
        const blocks4 = tierLabRegs.filter((r) => r.periods >= 4).length
        const roomNames = tierLabRooms.map((r) => r.room_id).join(', ')
        if (!reportedLabBlockOverflow && blocks4 > tierLab4Windows) {
          reportedLabBlockOverflow = true
          issues.push({
            id: `AE-tier-blocks-${minCap}`,
            severity: 'error',
            rule: 'E',
            code: 'INSUFFICIENT_CONTIGUOUS_LAB_WINDOWS',
            titleTh: `กฎ A+E: ช่วงคาบติดกัน 4 คาบในห้อง Lab (${roomNames}) ไม่พอจัดบล็อก`,
            titleEn: `Rule A+E: Not enough 4-period contiguous Lab windows (${roomNames})`,
            reasonTh: `กลุ่มขนาด ≥ ${minCap} คน มีวิชาปฏิบัติแบบบล็อก 4 คาบรวม ${blocks4} บล็อก แต่ห้อง Lab ที่จุพอ (${roomNames}) เหลือช่วงติดกัน 4 คาบเพียง ${tierLab4Windows} ช่วง/สัปดาห์${allRoomsBusyWedAct ? ' (วันพุธบ่ายถูกใช้จัดกิจกรรม ACT01 ตามกฎ D)' : ''}`,
            reasonEn: `${blocks4} four-period Lab blocks needed for groups ≥ ${minCap}, but only ${tierLab4Windows} contiguous 4-period windows exist in ${roomNames}.`,
            fixTh: 'ปิดเงื่อนไขเสริม E (ปฏิบัติแบบบล็อก) หรือปิดกฎ A / กฎ D อย่างใดอย่างหนึ่งก่อนจัดตาราง',
            fixEn: 'Disable Rule E (Contiguous Blocks) or disable Rule A / Rule D before solving.',
            disableSpecialRule: 'E',
          })
        } else if (
          !reportedLabBlockWarning &&
          blocks4 >= 6 &&
          tierLab4Windows > 0 &&
          blocks4 / tierLab4Windows >= 0.8
        ) {
          reportedLabBlockWarning = true
          const pct = Math.round((blocks4 / tierLab4Windows) * 100)
          issues.push({
            id: `AE-tier-tight-${minCap}`,
            severity: 'warning',
            rule: 'E',
            code: 'TIGHT_LAB_BLOCK_PACKING',
            titleTh: `คำเตือน: เปิดกฎ A${allRoomsBusyWedAct ? '+D' : ''}+E พร้อมกันทำให้ห้อง Lab (${roomNames}) แน่นถึง ${pct}%`,
            titleEn: `Warning: Rule A${allRoomsBusyWedAct ? '+D' : ''}+E packs Lab room(s) (${roomNames}) to ${pct}%`,
            reasonTh: `กลุ่มขนาด ≥ ${minCap} คน (${tierGroups.map((g) => g.group_id).join(', ')}) ต้องแชร์ห้อง ${roomNames} รวม ${blocks4} จาก ${tierLab4Windows} ช่วงติดกัน 4 คาบ (${pct}%)${allRoomsBusyWedAct ? ' และวันพุธ คาบ 8–9 ถูกใช้จัด ACT01 ทุกห้องตามกฎ D' : ''} — เสี่ยงจัดไม่ได้หรือคำนวณเกินเวลาบนเซิร์ฟเวอร์`,
            reasonEn: `Large groups (${tierGroups.map((g) => g.group_id).join(', ')}) require ${blocks4}/${tierLab4Windows} (${pct}%) four-period windows in ${roomNames} — high risk of solver timeout or infeasibility.`,
            fixTh: 'แนะนำให้ปิดกฎ E (หรือกฎ A) ก่อน หรือใช้โหมดเร็วในเบราว์เซอร์หากเซิร์ฟเวอร์ใช้เวลานานเกินกำหนด',
            fixEn: 'Consider turning off Rule E (or Rule A), or use the fast local solver if the server times out.',
            disableSpecialRule: 'E',
          })
        }
      }

      // Theory room capacity tier check
      let tierTheorySlots = 0
      for (const rm of tierTheoryRooms) {
        for (const d of DAY_ORDER) {
          const dayPeriods = slotsByDay.get(d) || []
          for (const p of dayPeriods) {
            if (isSlotBlockedForRoom(rm.room_id, d, p)) continue
            if (allRoomsBusyWedAct && d === 'Wed' && (p === 8 || p === 9)) continue
            tierTheorySlots += 1
          }
        }
      }
      const tierTheoryPeriods = tierTheoryRegs.reduce((s, r) => s + r.periods, 0)
      if (!reportedTheoryTierOverflow && tierTheoryRooms.length > 0 && tierTheoryPeriods > tierTheorySlots) {
        reportedTheoryTierOverflow = true
        const roomIds = tierTheoryRooms.map((r) => `${r.room_id}(จุ ${r.capacity})`).join(', ')
        issues.push({
          id: `A-tier-theory-slots-${minCap}`,
          severity: 'error',
          rule: 'A',
          code: 'INSUFFICIENT_TIER_THEORY_SLOTS',
          titleTh: `กฎ A: ห้องทฤษฎีสำหรับกลุ่มขนาด ≥ ${minCap} คน ไม่พอจัดคาบเรียน`,
          titleEn: `Rule A: Theory rooms for groups ≥ ${minCap} students do not have enough slots`,
          reasonTh: `กลุ่มที่มีนักศึกษา ≥ ${minCap} คน ต้องใช้ห้อง Theory รวม ${tierTheoryPeriods} คาบ แต่ห้องที่จุพอ (${roomIds}) เหลือสล็อตว่างเพียง ${tierTheorySlots} คาบ`,
          reasonEn: `Groups with ≥ ${minCap} students need ${tierTheoryPeriods} Theory periods, but fitting Theory rooms only offer ${tierTheorySlots} slots.`,
          fixTh: 'ปิดเงื่อนไขเสริม A (ห้องตรงประเภท) หรือเพิ่มความจุห้องทฤษฎีใน room.csv',
          fixEn: 'Disable Rule A or expand Theory room capacities in room.csv.',
          disableSpecialRule: 'A',
        })
      }
    }
  }

  // 8. Multi-rule heavy complexity warning on large datasets when 4+ rules active together
  const hasAnyErrorOrTightWarning = issues.some(
    (i) => i.severity === 'error' || i.code === 'TIGHT_LAB_BLOCK_PACKING',
  )
  if (!hasAnyErrorOrTightWarning && activeSpecial.size >= 4 && (totalRequired >= 350 || groups.length >= 10)) {
    const activeLabel = [...activeSpecial].sort().join(' + ')
    issues.push({
      id: 'COMBINED-heavy-complexity',
      severity: 'warning',
      rule: 'COMBINED',
      code: 'HIGH_COMPLEXITY_RISK',
      titleTh: `คำเตือน: เปิดเงื่อนไขเสริมพร้อมกัน ${activeSpecial.size} ข้อ ([${activeLabel}]) บนข้อมูลขนาดใหญ่`,
      titleEn: `Warning: ${activeSpecial.size} optional rules active simultaneously on a large dataset`,
      reasonTh: `ชุดข้อมูลนี้มี ${groups.length} กลุ่ม (${totalRequired} คาบ) การเปิดเงื่อนไขพร้อมกันหลายข้ออาจทำให้เซิร์ฟเวอร์คำนวณเกินเวลา 35 วินาที`,
      reasonEn: `With ${groups.length} groups (${totalRequired} periods), combining ${activeSpecial.size} optional rules may exceed the server's 35s worker timeout.`,
      fixTh: 'หากจัดตารางไม่ทันเวลา แนะนำให้ปิดเงื่อนไขเสริมบางข้อ (เช่น กฎ E) หรือใช้โหมดเร็วในเบราว์เซอร์',
      fixEn: 'If the server times out, try disabling one optional rule (e.g. Rule E) or using the fast browser solver.',
      disableSpecialRule: activeSpecial.has('E') ? 'E' : activeSpecial.has('A') ? 'A' : undefined,
    })
  }

  // 9. Custom Pin Slot direct conflicts
  const pinSlotOwners = new Map()
  for (const c of enabledCustom) {
    if (c.type !== 'group_pin_slot') continue
    const p = Number(c.period)
    const d = norm(c.day)
    const gid = norm(c.targetId)
    const sid = norm(c.subjectId)
    if (p === 5) {
      issues.push({
        id: `CUSTOM-pin-lunch-${c.id}`,
        severity: 'error',
        rule: 'CUSTOM',
        code: 'CUSTOM_PIN_LUNCH',
        titleTh: `เงื่อนไขตรึงคาบของกลุ่ม ${gid} วางทับคาบพักกลางวัน (คาบ 5)`,
        titleEn: `Pinned slot for ${gid} overlaps Period 5 lunch break`,
        reasonTh: `ไม่สามารถตรึงวิชา ${sid} ไว้วัน${dayTh(d)} คาบ 5 ได้ เพราะขัดกับกฎ H2 (พักกลางวัน)`,
        reasonEn: `Cannot pin ${sid} on ${dayEn(d)} P5 because H2 reserves Period 5 for lunch.`,
        fixTh: `แก้ไขหรือลบเงื่อนไขตรึงวิชา ${sid} ออกจากคาบ 5`,
        fixEn: `Change or remove the Period 5 pin for ${sid}.`,
      })
    }
    const key = `${gid}:${d}:${p}`
    if (pinSlotOwners.has(key)) {
      issues.push({
        id: `CUSTOM-pin-dup-${c.id}`,
        severity: 'error',
        rule: 'CUSTOM',
        code: 'CUSTOM_PIN_OVERLAP',
        titleTh: `เงื่อนไขตรึงคาบของกลุ่ม ${gid} ซ้อนทับกันในวัน${dayTh(d)} คาบ ${p}`,
        titleEn: `Duplicate pinned slots for ${gid} on ${dayEn(d)} P${p}`,
        reasonTh: `มีการตรึงทั้งวิชา ${pinSlotOwners.get(key)} และ ${sid} ลงช่องเวลาเดียวกัน`,
        reasonEn: `Both ${pinSlotOwners.get(key)} and ${sid} are pinned to the exact same slot.`,
        fixTh: 'ลบหรือย้ายเงื่อนไขตรึงคาบข้อใดข้อหนึ่งออก',
        fixEn: 'Remove or move one of the conflicting pinned slots.',
      })
    } else {
      pinSlotOwners.set(key, sid)
    }
  }

  return issues
}

/**
 * Per-rule proactive compatibility preview for each optional rule A–E.
 * Shows right on the A–E toggle cards BEFORE the user runs AI whether enabling/keeping
 * that rule is impossible (`impossible`) or tightly bottlenecked (`warning`).
 */
export function previewRuleCompatibility({
  datasets = {},
  specialRules = [],
  customConstraints = [],
}) {
  const activeSet = new Set((specialRules || []).map((r) => norm(r).toUpperCase()))
  const baseIssues = analyzeScheduleFeasibility({ datasets, specialRules, customConstraints })
  const baseIds = new Set(baseIssues.map((i) => i.id))

  const result = {}
  for (const code of ['A', 'B', 'C', 'D', 'E']) {
    const isActive = activeSet.has(code)
    let relevant = []

    if (isActive) {
      relevant = baseIssues.filter((i) => i.rule === code || i.disableSpecialRule === code)
    } else {
      const simulated = analyzeScheduleFeasibility({
        datasets,
        specialRules: [...activeSet, code],
        customConstraints,
      })
      relevant = simulated.filter(
        (i) => !baseIds.has(i.id) && (i.rule === code || i.disableSpecialRule === code || i.rule === 'COMBINED'),
      )
    }

    const hardErr = relevant.find((i) => i.severity === 'error')
    const warn = relevant.find((i) => i.severity === 'warning')

    if (hardErr) {
      result[code] = {
        status: 'impossible',
        badgeTh: 'จัดไม่ได้',
        badgeEn: 'Conflict',
        shortTh: hardErr.titleTh,
        shortEn: hardErr.titleEn,
      }
    } else if (warn) {
      result[code] = {
        status: 'warning',
        badgeTh: 'แน่นมาก / เสี่ยงช้า',
        badgeEn: 'Tight / Slow Risk',
        shortTh: warn.titleTh,
        shortEn: warn.titleEn,
      }
    } else {
      result[code] = {
        status: 'ok',
        badgeTh: '',
        badgeEn: '',
        shortTh: '',
        shortEn: '',
      }
    }
  }
  return result
}

function translateBackendDiagnostic(diag = {}, specialRules = []) {
  const code = norm(diag.code).toUpperCase()
  const rule = norm(diag.rule).toUpperCase() || 'COMBINED'
  const w = diag.where || {}

  if (code === 'INSUFFICIENT_TOTAL_ROOM_SLOTS') {
    return {
      id: `bk-${code}`,
      severity: 'error',
      rule: 'H5',
      code,
      titleTh: 'จำนวนคาบเรียนรวมเกินสล็อตห้องเรียนทั้งหมด',
      titleEn: 'Required periods exceed total room-slots',
      reasonTh: `ต้องจัดเรียนรวม ${w.requiredPeriods ?? '?'} คาบ แต่มีสล็อตห้องเรียนรวมเพียง ${w.availableRoomSlots ?? '?'} สล็อต`,
      reasonEn: diag.why || 'Required periods exceed available room slots.',
      fixTh: 'เพิ่มจำนวนห้องเรียนใน room.csv หรือลดรายวิชาที่ลงทะเบียน',
      fixEn: diag.howToFix || 'Add more rooms or reduce registered periods.',
    }
  }

  if (code === 'NO_ELIGIBLE_TEACHER') {
    const isRuleC = rule === 'C'
    return {
      id: `bk-${code}-${w.group_id || ''}-${w.subject_id || ''}`,
      severity: 'error',
      rule,
      code,
      titleTh: isRuleC
        ? `กฎ C: ครูที่ปรึกษาของกลุ่ม ${w.group_id || ''} ไม่มีสิทธิ์สอน HR01`
        : `ไม่พบครูผู้สอนที่มีสิทธิ์สอนวิชา ${w.subject_id || ''}`,
      titleEn: isRuleC
        ? `Rule C: Advisor of ${w.group_id || ''} cannot teach HR01`
        : `No qualified teacher for ${w.subject_id || ''}`,
      reasonTh: isRuleC
        ? `กลุ่ม ${w.group_id || ''} (ที่ปรึกษา ${w.advisor || '-'}) ไม่มีสิทธิ์สอนโฮมรูม HR01 ใน teach.csv`
        : `รายการ (${w.group_id || '-'}, ${w.subject_id || '-'}) ไม่มีครูที่มีสิทธิ์สอนใน teach.csv`,
      reasonEn: diag.why || 'No eligible teacher found.',
      fixTh: isRuleC
        ? 'เพิ่มสิทธิ์สอน HR01 ให้ครูที่ปรึกษาใน teach.csv หรือปิดเงื่อนไขเสริม C'
        : 'เพิ่มครูผู้สอนใน teach.csv',
      fixEn: diag.howToFix || 'Add authorized teacher in teach.csv.',
      disableSpecialRule: isRuleC ? 'C' : undefined,
    }
  }

  if (code === 'NO_ELIGIBLE_ROOM') {
    const isRuleA = rule === 'A'
    return {
      id: `bk-${code}-${w.group_id || ''}-${w.subject_id || ''}`,
      severity: 'error',
      rule,
      code,
      titleTh: isRuleA
        ? `กฎ A: ไม่มีห้อง ${w.room_req || ''} ที่จุนักศึกษา ${w.student_count ?? ''} คนได้`
        : `ไม่มีห้องเรียนที่มีความจุเพียงพอสำหรับกลุ่ม ${w.group_id || ''}`,
      titleEn: diag.why || 'No eligible room available',
      reasonTh: `กลุ่ม ${w.group_id || '-'} วิชา ${w.subject_id || '-'} (นักศึกษา ${w.student_count ?? '-'} คน) ต้องใช้ห้องประเภท ${w.room_req || 'ใดก็ได้'} แต่ไม่มีห้องที่รองรับ`,
      reasonEn: diag.why || 'No eligible room matches type and capacity.',
      fixTh: isRuleA
        ? 'ปิดเงื่อนไขเสริม A (ห้องตรงประเภท) หรือเพิ่มความจุห้องประเภทนั้นใน room.csv'
        : 'เพิ่มความจุห้องเรียนใน room.csv',
      fixEn: diag.howToFix || 'Adjust room capacity or disable Rule A.',
      disableSpecialRule: isRuleA ? 'A' : undefined,
    }
  }

  if (code === 'NO_VALID_CONTIGUOUS_WINDOW') {
    const isRuleE = rule === 'E'
    const isRuleD = rule === 'D'
    return {
      id: `bk-${code}-${w.group_id || ''}-${w.subject_id || ''}`,
      severity: 'error',
      rule,
      code,
      titleTh: `ไม่สามารถจัดบล็อกคาบติดกัน ${w.periods ?? ''} คาบของวิชา ${w.subject_id || ''} ได้`,
      titleEn: `Cannot fit ${w.periods ?? ''}-period contiguous block for ${w.subject_id || ''}`,
      reasonTh: `กลุ่ม ${w.group_id || '-'} วิชา ${w.subject_id || '-'} (${w.periods ?? '-'} คาบติดกัน) ไม่มีช่วงเวลาต่อเนื่องที่ไม่ข้ามคาบพักกลางวัน`,
      reasonEn: diag.why || 'No valid contiguous non-lunch window available.',
      fixTh: isRuleE
        ? 'ปิดเงื่อนไขเสริม E (ปฏิบัติแบบบล็อก) เพื่อให้แบ่งคาบได้'
        : isRuleD
          ? 'ตรวจสอบว่า timeslot.csv มีวันพุธ คาบ 8–9 หรือปิดเงื่อนไขเสริม D'
          : 'ตรวจสอบช่วงเวลาคาบเรียนใน timeslot.csv',
      fixEn: diag.howToFix || 'Verify timeslot.csv or relax contiguous block rule.',
      disableSpecialRule: isRuleE ? 'E' : isRuleD ? 'D' : undefined,
    }
  }

  if (code === 'GROUP_PERIODS_EXCEED_CAP') {
    return {
      id: `bk-${code}-${w.group_id || ''}`,
      severity: 'error',
      rule: 'H3',
      code,
      titleTh: `กลุ่ม ${w.group_id || ''} ลงทะเบียนเกินเพดานคาบต่อสัปดาห์`,
      titleEn: `Group ${w.group_id || ''} exceeds weekly period limit`,
      reasonTh: `กลุ่ม ${w.group_id || '-'} ต้องเรียน ${w.requiredPeriods ?? '-'} คาบ แต่เพดาน H3 (≤ 8 คาบ/วัน) จัดได้สูงสุด ${w.maxPeriods ?? 40} คาบ`,
      reasonEn: diag.why || 'Group periods exceed H3 weekly cap.',
      fixTh: 'ลดจำนวนวิชาลงทะเบียนของกลุ่มนี้ใน register.csv',
      fixEn: diag.howToFix || 'Reduce registered subjects for this group.',
    }
  }

  if (code === 'TEACHER_FORCED_OVERLOAD') {
    return {
      id: `bk-${code}-${w.teacher_id || ''}`,
      severity: 'error',
      rule: 'H9',
      code,
      titleTh: `ครู ${w.teacher_id || ''} มีภาระสอนบังคับเกิน 26 คาบ/สัปดาห์`,
      titleEn: `Teacher ${w.teacher_id || ''} forced load exceeds 26 periods/week`,
      reasonTh: `ครู ${w.teacher_id || '-'} เป็นครูคนเดียวที่มีสิทธิ์สอนรวม ${w.forcedPeriods ?? '-'} คาบ/สัปดาห์ ซึ่งเกินเพดาน H9 (26 คาบ)`,
      reasonEn: diag.why || 'Forced teacher load exceeds H9 weekly limit.',
      fixTh: 'เพิ่มครูที่มีสิทธิ์สอนวิชาเหล่านี้ใน teach.csv เพื่อช่วยกระจายคาบสอน',
      fixEn: diag.howToFix || 'Authorize additional teachers in teach.csv.',
    }
  }

  if (code === 'INSUFFICIENT_ACT01_TEACHERS' || code === 'INSUFFICIENT_ACT01_ROOMS') {
    const isTeacher = code === 'INSUFFICIENT_ACT01_TEACHERS'
    return {
      id: `bk-${code}`,
      severity: 'error',
      rule: 'D',
      code,
      titleTh: isTeacher
        ? 'กฎ D: ครูคุมกิจกรรม ACT01 วันพุธ คาบ 8–9 ไม่เพียงพอ'
        : 'กฎ D: ห้องเรียนวันพุธ คาบ 8–9 ไม่พอจัดกิจกรรม ACT01 พร้อมกัน',
      titleEn: isTeacher
        ? 'Rule D: Insufficient ACT01 teachers for Wed P8–9'
        : 'Rule D: Insufficient rooms for concurrent ACT01 on Wed P8–9',
      reasonTh: isTeacher
        ? `ต้องใช้ครูคุม ACT01 พร้อมกัน ${w.actGroups ?? '-'} คนในวันพุธ คาบ 8–9 แต่มีครูที่มีสิทธิ์เพียง ${w.qualifiedTeachers ?? '-'} คน`
        : `ต้องใช้ห้องพร้อมกัน ${w.actGroups ?? '-'} ห้องในวันพุธ คาบ 8–9 แต่ห้องที่จุได้มีเพียง ${w.rooms ?? '-'} ห้อง`,
      reasonEn: diag.why || 'Insufficient resources for concurrent Rule D ACT01.',
      fixTh: 'ปิดเงื่อนไขเสริม D หรือเพิ่มจำนวนครู/ห้องเรียนให้เพียงพอกับจำนวนกลุ่มเรียน',
      fixEn: diag.howToFix || 'Disable Rule D or add more rooms/teachers.',
      disableSpecialRule: 'D',
    }
  }

  if (code === 'SOLVER_TIME_LIMIT') {
    return {
      id: `bk-${code}`,
      severity: 'warning',
      rule: 'TIMEOUT',
      code,
      titleTh: 'AI คำนวณไม่ทันภายในเวลาที่กำหนด (เงื่อนไขแน่นเกินไป)',
      titleEn: 'AI solver reached time limit under tight constraints',
      reasonTh: `การเปิดเงื่อนไขเสริมพร้อมกัน [${(specialRules || []).join(' + ') || 'H1–H10'}] ทำให้พื้นที่คำตอบแคบมากจนหาคำตอบไม่ทันเวลา`,
      reasonEn: diag.why || 'Solver reached time limit before finding a valid timetable.',
      fixTh: 'ลองสุ่มค่า Seed ใหม่ หรือปิดเงื่อนไขเสริมบางข้อ (เช่น กฎ E หรือ กฎ A) แล้วจัดตารางอีกครั้ง',
      fixEn: 'Roll a different Seed or turn off one optional rule (e.g. Rule E or Rule A) and retry.',
      disableSpecialRule: (specialRules || []).includes('E')
        ? 'E'
        : (specialRules || []).includes('A')
          ? 'A'
          : undefined,
    }
  }

  if (code === 'MODEL_INFEASIBLE') {
    const activeList = (specialRules || []).length ? `[${specialRules.join(' + ')}]` : 'H1–H10'
    return {
      id: `bk-${code}`,
      severity: 'error',
      rule: 'COMBINED',
      code,
      titleTh: 'ไม่พบตารางที่สอดคล้องกับเงื่อนไขทั้งหมดพร้อมกันได้ (Infeasible)',
      titleEn: 'No timetable satisfies all active rules simultaneously (Infeasible)',
      reasonTh: `เมื่อเปิดใช้กฎพื้นฐาน H1–H10 ร่วมกับเงื่อนไขเสริม ${activeList} พร้อมกัน เกิดจุดคอขวดของห้องเรียน/ครู/ช่วงคาบติดกันจนไม่สามารถจัดครบทุกคาบได้`,
      reasonEn: diag.why || `Combined H1–H10 + ${activeList} cannot all be satisfied simultaneously.`,
      fixTh: 'ลองปิดเงื่อนไขเสริมทีละข้อ (แนะนำเริ่มจากกฎ E ปฏิบัติแบบบล็อก หรือกฎ A ห้องตรงประเภท) เพื่อดูว่าเงื่อนไขใดชนกับความจุข้อมูลจริง',
      fixEn: 'Disable one optional special rule at a time (start with Rule E or Rule A) to relieve the bottleneck.',
      disableSpecialRule: (specialRules || []).includes('E')
        ? 'E'
        : (specialRules || []).includes('A')
          ? 'A'
          : (specialRules || []).includes('D')
            ? 'D'
            : undefined,
    }
  }

  return {
    id: `bk-${code || rule}-${Math.random().toString(36).slice(2, 6)}`,
    severity: 'error',
    rule,
    code: code || 'SOLVER_DIAGNOSTIC',
    titleTh: getRuleDisplayName(rule).th,
    titleEn: getRuleDisplayName(rule).en,
    reasonTh: diag.why || 'พบเงื่อนไขที่ขัดแย้งกันระหว่างการจัดตารางเรียน',
    reasonEn: diag.why || 'Conflicting scheduling constraints detected.',
    fixTh: diag.howToFix || 'ลองปรับลดเงื่อนไขเสริมบางข้อหรือตรวจสอบข้อมูลนำเข้าอีกครั้ง',
    fixEn: diag.howToFix || 'Try relaxing one optional rule or reviewing imported tables.',
  }
}

/**
 * Unified post-run error & infeasibility report builder.
 * Merges backend diagnostics, client feasibility analysis, and post-audit conflict summaries.
 */
export function buildSchedulingErrorReport({
  result = null,
  audit = null,
  errorMessage = '',
  datasets = {},
  specialRules = [],
  customConstraints = [],
}) {
  const items = []
  const seenKey = new Set()

  const pushUnique = (item) => {
    const key = `${item.rule}::${item.code}::${item.titleTh}`
    if (seenKey.has(key)) return
    seenKey.add(key)
    items.push(item)
  }

  // 1. Direct runtime / API error (with clear Thai explanation for worker SIGTERM / timeout!)
  if (errorMessage) {
    const isWorkerKilled = /SIGTERM|SIGKILL|code=null|timed?\s*out|timeout/i.test(errorMessage)
    const activeList = (result?.specialRules || specialRules || []).join(' + ')
    if (isWorkerKilled) {
      pushUnique({
        id: 'runtime-worker-timeout',
        severity: 'error',
        rule: 'TIMEOUT',
        code: 'WORKER_SIGTERM',
        titleTh: 'เซิร์ฟเวอร์คำนวณเกินเวลาที่กำหนด (35 วินาที) จึงตัดจบอัตโนมัติ',
        titleEn: 'Server solver exceeded time limit (35s) and was stopped (SIGTERM)',
        reasonTh: activeList
          ? `เงื่อนไขเสริมที่เปิดพร้อมกัน [${activeList}] บนข้อมูลชุดนี้ซับซ้อนเกินกว่า CPU ของเซิร์ฟเวอร์จะคำนวณทันใน 35 วินาที (หรือเซิร์ฟเวอร์กำลังรีสตาร์ต)`
          : 'การคำนวณบนเซิร์ฟเวอร์ใช้เวลานานเกิน 35 วินาที หรือเซิร์ฟเวอร์กำลังรีสตาร์ตระหว่างประมวลผล',
        reasonEn: `Worker terminated (${errorMessage}). The active constraint combination exceeded server CPU time limit.`,
        fixTh: activeList
          ? 'กด "จัดตารางด้วยโหมดเร็วในเบราว์เซอร์" เพื่อคำนวณทันทีภายในไม่กี่วินาที หรือลองปิดเงื่อนไขเสริม 1–2 ข้อ (เช่น กฎ E)'
          : 'กด "จัดตารางด้วยโหมดเร็วในเบราว์เซอร์" หรือลองกด "ลองจัดตารางใหม่" อีกครั้ง',
        disableSpecialRule: (result?.specialRules || specialRules || []).includes('E')
          ? 'E'
          : (result?.specialRules || specialRules || []).includes('A')
            ? 'A'
            : undefined,
        canFallbackLocal: true,
      })
    } else {
      pushUnique({
        id: 'runtime-error',
        severity: 'error',
        rule: 'SYSTEM',
        code: 'RUNTIME_ERROR',
        titleTh: 'ระบบไม่สามารถประมวลผลคำสั่งจัดตารางได้',
        titleEn: 'Scheduler request failed',
        reasonTh: errorMessage,
        reasonEn: errorMessage,
        fixTh: 'ตรวจสอบการเชื่อมต่อ กด "ลองจัดตารางใหม่" หรือใช้ "จัดตารางด้วยโหมดเร็วในเบราว์เซอร์"',
        fixEn: 'Check your connection, retry, or use the fast browser solver.',
        canFallbackLocal: true,
      })
    }
  }

  // 2. Client mathematical pre-check (finds concrete room/teacher/custom bottlenecks immediately!)
  const precheck = analyzeScheduleFeasibility({ datasets, specialRules, customConstraints })
  for (const item of precheck) {
    pushUnique(item)
  }

  // 3. Backend diagnostics (translated into Thai/English)
  const rawDiagnostics = Array.isArray(result?.diagnostics) ? result.diagnostics : []
  for (const diag of rawDiagnostics) {
    // Skip generic MODEL_INFEASIBLE if we already have more specific root-cause items
    if (norm(diag.code).toUpperCase() === 'MODEL_INFEASIBLE' && items.length > 0) continue
    pushUnique(translateBackendDiagnostic(diag, result?.specialRules || specialRules))
  }

  // 4. Failed rules from independent post-schedule audit (for partial / conflicted schedules)
  if (audit && !audit.passed) {
    const failedRules = [
      ...(audit.hardSummary || []).filter((r) => !r.passed),
      ...(audit.specialSummary || []).filter((r) => r.active && !r.passed),
    ]

    for (const fr of failedRules) {
      // Skip H1 (incomplete) if we already explained the exact cause via precheck/diagnostics
      if (fr.code === 'H1' && items.length > 0) continue
      const sampleViolation = fr.violations?.[0]
      const sampleTextTh = sampleViolation
        ? `เช่น ${sampleViolation.messageTh || ''}`
        : `พบข้อขัดแย้งจำนวน ${fr.violations?.length || 0} รายการ`
      const sampleTextEn = sampleViolation
        ? `e.g. ${sampleViolation.messageEn || ''}`
        : `${fr.violations?.length || 0} conflict(s) detected`

      const isOptional = ['A', 'B', 'C', 'D', 'E'].includes(fr.code)
      pushUnique({
        id: `audit-${fr.code}`,
        severity: 'error',
        rule: fr.code,
        code: `AUDIT_${fr.code}`,
        titleTh: `ไม่ผ่านเงื่อนไข ${fr.code}: ${fr.titleTh} (${fr.violations?.length || 0} รายการ)`,
        titleEn: `Rule ${fr.code} failed: ${fr.titleEn} (${fr.violations?.length || 0})`,
        reasonTh: sampleTextTh,
        reasonEn: sampleTextEn,
        fixTh: isOptional
          ? `ลองปิดเงื่อนไขเสริม ${fr.code} หรือปรับเพิ่มห้อง/ครูที่เกี่ยวข้องแล้วจัดตารางใหม่`
          : 'ลองสุ่มค่า Seed ใหม่ หรือตรวจสอบความจุห้องและภาระครูของรายการที่ขัดแย้ง',
        fixEn: isOptional
          ? `Try disabling Rule ${fr.code} or adding matching rooms/teachers, then re-run.`
          : 'Try rolling a new Seed or inspecting conflicting rooms/teachers.',
        disableSpecialRule: isOptional ? fr.code : undefined,
      })
    }

    // 5. Fallback summary if partial schedule had unscheduled periods without other explanations
    if (items.length === 0 && audit.totalScheduled < audit.totalRequired) {
      const missing = audit.totalRequired - audit.totalScheduled
      const activeList = (result?.specialRules || specialRules || []).join(' + ')
      pushUnique({
        id: 'partial-unscheduled',
        severity: 'error',
        rule: 'COMBINED',
        code: 'PARTIAL_UNSCHEDULED',
        titleTh: `จัดคาบได้ไม่ครบทั้งหมด (เหลืออีก ${missing} คาบที่หาช่องลงไม่ได้)`,
        titleEn: `Incomplete schedule (${missing} period(s) could not be placed)`,
        reasonTh: activeList
          ? `เงื่อนไขเสริม [${activeList}] ร่วมกับความจุห้องและภาระสอนครูในชุดข้อมูลนี้แน่นเกินไป ทำให้ไม่สามารถวางอีก ${missing} คาบได้`
          : `ความจุห้องเรียนหรือภาระสอนครูในชุดข้อมูลนี้แน่นเกินไป ทำให้เหลืออีก ${missing} คาบที่จัดลงไม่ได้`,
        reasonEn: `${missing} period(s) could not fit under current room, teacher, and rule constraints.`,
        fixTh: activeList
          ? 'ลองกดสุ่มค่า Seed ใหม่ หรือปิดเงื่อนไขเสริมทีละข้อ (เช่น กฎ E หรือ กฎ A) แล้วจัดตารางอีกครั้ง'
          : 'ลองสุ่มค่า Seed ใหม่ หรือตรวจสอบข้อมูลห้องเรียนและสิทธิ์สอนใน teach.csv',
        fixEn: 'Roll a new Seed or disable one optional special rule and try again.',
        disableSpecialRule: (result?.specialRules || specialRules || []).includes('E')
          ? 'E'
          : (result?.specialRules || specialRules || []).includes('A')
            ? 'A'
            : undefined,
      })
    }
  }

  return items
}
