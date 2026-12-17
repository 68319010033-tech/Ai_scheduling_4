const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
const DAY_ORDER = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5 }
export const ALL_SPECIAL_RULES = ['A', 'B', 'C', 'D', 'E']

export function normalizeSpecialRules(rules) {
  if (!Array.isArray(rules)) return []
  const set = new Set()
  for (const r of rules) {
    const code = String(r || '').trim().toUpperCase()
    if (ALL_SPECIAL_RULES.includes(code)) set.add(code)
  }
  return ALL_SPECIAL_RULES.filter((r) => set.has(r))
}

/**
 * 100% Independent JavaScript Validator for AI60-FINAL Hard Constraints (H1-H10)
 * and dynamically selected Special Constraints (A-E), plus full KPI analytics.
 */
export function validateSchedule(dataset, assignments = [], specialRulesInput = []) {
  const activeSpecialRules = normalizeSpecialRules(specialRulesInput)
  const specialSet = new Set(activeSpecialRules)

  const teacherById = new Map(dataset.teachers.map((t) => [t.teacher_id, t]))
  const roomById = new Map(dataset.rooms.map((r) => [r.room_id, r]))
  const groupById = new Map(dataset.studentGroups.map((g) => [g.group_id, g]))
  const subjectById = new Map(dataset.subjects.map((s) => [s.subject_id, s]))
  const timeslotById = new Map(dataset.timeslots.map((ts) => [String(ts.timeslot_id), ts]))
  const teachPairs = new Set(dataset.teaches.map((t) => `${t.teacher_id}|${t.subject_id}`))
  const registerMap = new Map()
  for (const reg of dataset.registers) {
    const subj = subjectById.get(reg.subject_id)
    registerMap.set(`${reg.group_id}|${reg.subject_id}`, {
      group_id: reg.group_id,
      subject_id: reg.subject_id,
      requiredPeriods: subj ? Number(subj.theory) + Number(subj.practice) : 0,
    })
  }

  const violationsByRule = {
    H1: [],
    H2: [],
    H3: [],
    H4: [],
    H5: [],
    H6: [],
    H7: [],
    H8: [],
    H9: [],
    H10: [],
    A: [],
    B: [],
    C: [],
    D: [],
    E: [],
  }

  const groupSlotMap = new Map()
  const teacherSlotMap = new Map()
  const roomSlotMap = new Map()
  const groupDayCounts = new Map()
  const teacherDayCounts = new Map()
  const teacherWeekCounts = new Map()
  const regAssignedRows = new Map()

  const rows = Array.isArray(assignments) ? assignments : []

  rows.forEach((rawRow, rowIndex) => {
    const group_id = String(rawRow?.group_id ?? '')
    const timeslot_id = String(rawRow?.timeslot_id ?? '')
    const subject_id = String(rawRow?.subject_id ?? '')
    const teacher_id = String(rawRow?.teacher_id ?? '')
    const room_id = String(rawRow?.room_id ?? '')

    const grp = groupById.get(group_id)
    const ts = timeslotById.get(timeslot_id)
    const subj = subjectById.get(subject_id)
    const teacher = teacherById.get(teacher_id)
    const room = roomById.get(room_id)

    // H8: Real IDs from imported files
    const missingRefs = []
    if (!grp) missingRefs.push(`group_id='${group_id}'`)
    if (!ts) missingRefs.push(`timeslot_id='${timeslot_id}'`)
    if (!subj) missingRefs.push(`subject_id='${subject_id}'`)
    if (!teacher) missingRefs.push(`teacher_id='${teacher_id}'`)
    if (!room) missingRefs.push(`room_id='${room_id}'`)

    if (missingRefs.length > 0) {
      violationsByRule.H8.push({
        rule: 'H8',
        rowIndex,
        message: `Unknown reference ID(s): ${missingRefs.join(', ')}`,
        group_id,
        timeslot_id,
        subject_id,
        teacher_id,
        room_id,
      })
      if (!ts) {
        violationsByRule.H2.push({
          rule: 'H2',
          rowIndex,
          message: `timeslot_id '${timeslot_id}' does not exist in timeslot.csv`,
          group_id,
          timeslot_id,
          subject_id,
          teacher_id,
          room_id,
        })
      }
      return
    }

    const day = ts.day
    const period = Number(ts.period)

    // H2: No lunch period 5
    if (period === 5) {
      violationsByRule.H2.push({
        rule: 'H2',
        rowIndex,
        day,
        period,
        timeslot_id,
        group_id,
        subject_id,
        teacher_id,
        room_id,
        message: `Scheduled during forbidden lunch break (${day} period 5)`,
      })
    }

    // Track clashes for H3, H4, H5
    const gsKey = `${group_id}|${timeslot_id}`
    if (!groupSlotMap.has(gsKey)) groupSlotMap.set(gsKey, [])
    groupSlotMap.get(gsKey).push({ rowIndex, group_id, subject_id, teacher_id, room_id, day, period, timeslot_id })

    const tsKey = `${teacher_id}|${timeslot_id}`
    if (!teacherSlotMap.has(tsKey)) teacherSlotMap.set(tsKey, [])
    teacherSlotMap.get(tsKey).push({ rowIndex, group_id, subject_id, teacher_id, room_id, day, period, timeslot_id })

    const rsKey = `${room_id}|${timeslot_id}`
    if (!roomSlotMap.has(rsKey)) roomSlotMap.set(rsKey, [])
    roomSlotMap.get(rsKey).push({ rowIndex, group_id, subject_id, teacher_id, room_id, day, period, timeslot_id })

    // Daily/weekly loads
    const gdKey = `${group_id}|${day}`
    groupDayCounts.set(gdKey, (groupDayCounts.get(gdKey) || 0) + 1)

    const tdKey = `${teacher_id}|${day}`
    teacherDayCounts.set(tdKey, (teacherDayCounts.get(tdKey) || 0) + 1)
    teacherWeekCounts.set(teacher_id, (teacherWeekCounts.get(teacher_id) || 0) + 1)

    // Track per-registration rows
    const regKey = `${group_id}|${subject_id}`
    if (!regAssignedRows.has(regKey)) regAssignedRows.set(regKey, [])
    regAssignedRows.get(regKey).push({
      rowIndex,
      group_id,
      timeslot_id,
      day,
      period,
      subject_id,
      teacher_id,
      room_id,
    })

    // H6: Teacher authorization
    if (!teachPairs.has(`${teacher_id}|${subject_id}`)) {
      violationsByRule.H6.push({
        rule: 'H6',
        rowIndex,
        day,
        period,
        timeslot_id,
        group_id,
        subject_id,
        teacher_id,
        room_id,
        message: `Teacher ${teacher_id} is not authorized to teach ${subject_id} in teach.csv`,
      })
    }

    // H7: Room capacity
    if (Number(room.capacity) < Number(grp.student_count)) {
      violationsByRule.H7.push({
        rule: 'H7',
        rowIndex,
        day,
        period,
        timeslot_id,
        group_id,
        subject_id,
        teacher_id,
        room_id,
        message: `Room ${room_id} capacity (${room.capacity}) < group ${group_id} student_count (${grp.student_count})`,
      })
    }

    // Special Rule A: Room type match
    if (specialSet.has('A') && subject_id !== 'HR01' && subject_id !== 'ACT01') {
      const expectedType = Number(subj.practice) > 0 ? 'Lab' : 'Theory'
      if (room.room_type !== expectedType) {
        violationsByRule.A.push({
          rule: 'A',
          rowIndex,
          day,
          period,
          timeslot_id,
          group_id,
          subject_id,
          teacher_id,
          room_id,
          message: `Subject ${subject_id} (practice=${subj.practice}) requires ${expectedType} room, got ${room_id} (${room.room_type})`,
        })
      }
    }

    // Special Rule B: Leaders cannot teach Tue period 8
    if (specialSet.has('B') && teacher.role === 'Leader' && day === 'Tue' && period === 8) {
      violationsByRule.B.push({
        rule: 'B',
        rowIndex,
        day,
        period,
        timeslot_id,
        group_id,
        subject_id,
        teacher_id,
        room_id,
        message: `Leader ${teacher_id} scheduled during Leader meeting (Tue period 8)`,
      })
    }

    // Special Rule C: HR01 must be taught by group's advisor
    if (specialSet.has('C') && subject_id === 'HR01') {
      if (teacher_id !== grp.advisor) {
        violationsByRule.C.push({
          rule: 'C',
          rowIndex,
          day,
          period,
          timeslot_id,
          group_id,
          subject_id,
          teacher_id,
          room_id,
          message: `HR01 for ${group_id} taught by ${teacher_id}, must be advisor ${grp.advisor}`,
        })
      }
    }
  })

  // H3: Group slot clashes & max 8/day
  for (const [key, list] of groupSlotMap.entries()) {
    if (list.length > 1) {
      const first = list[0]
      violationsByRule.H3.push({
        rule: 'H3',
        day: first.day,
        period: first.period,
        timeslot_id: first.timeslot_id,
        group_id: first.group_id,
        message: `Group ${first.group_id} has ${list.length} overlapping classes at ${first.day} P${first.period} (${key})`,
        conflicts: list.map((x) => `${x.subject_id}@${x.room_id}/${x.teacher_id}`),
      })
    }
  }
  for (const [key, count] of groupDayCounts.entries()) {
    if (count > 8) {
      const [group_id, day] = key.split('|')
      violationsByRule.H3.push({
        rule: 'H3',
        day,
        group_id,
        message: `Group ${group_id} has ${count} periods on ${day}, exceeding max 8 periods/day`,
      })
    }
  }

  // H4: Teacher slot clashes
  for (const [, list] of teacherSlotMap.entries()) {
    if (list.length > 1) {
      const first = list[0]
      violationsByRule.H4.push({
        rule: 'H4',
        day: first.day,
        period: first.period,
        timeslot_id: first.timeslot_id,
        teacher_id: first.teacher_id,
        message: `Teacher ${first.teacher_id} assigned to ${list.length} groups at ${first.day} P${first.period}`,
        conflicts: list.map((x) => `${x.group_id}:${x.subject_id}@${x.room_id}`),
      })
    }
  }

  // H5: Room slot clashes
  for (const [, list] of roomSlotMap.entries()) {
    if (list.length > 1) {
      const first = list[0]
      violationsByRule.H5.push({
        rule: 'H5',
        day: first.day,
        period: first.period,
        timeslot_id: first.timeslot_id,
        room_id: first.room_id,
        message: `Room ${first.room_id} double-booked by ${list.length} groups at ${first.day} P${first.period}`,
        conflicts: list.map((x) => `${x.group_id}:${x.subject_id}/${x.teacher_id}`),
      })
    }
  }

  // H9: Teacher <= 6/day and <= 26/week
  for (const [key, count] of teacherDayCounts.entries()) {
    if (count > 6) {
      const [teacher_id, day] = key.split('|')
      violationsByRule.H9.push({
        rule: 'H9',
        day,
        teacher_id,
        message: `Teacher ${teacher_id} teaches ${count} periods on ${day}, exceeding max 6/day`,
      })
    }
  }
  for (const [teacher_id, count] of teacherWeekCounts.entries()) {
    if (count > 26) {
      violationsByRule.H9.push({
        rule: 'H9',
        teacher_id,
        message: `Teacher ${teacher_id} teaches ${count} periods/week, exceeding max 26/week`,
      })
    }
  }

  // H1, H10, Special Rule D, Special Rule E per registration
  const unscheduledItems = []
  let requiredPeriods = 0
  let missingPeriods = 0
  let extraPeriods = 0

  for (const [regKey, regInfo] of registerMap.entries()) {
    requiredPeriods += regInfo.requiredPeriods
    const assigned = regAssignedRows.get(regKey) || []
    const subj = subjectById.get(regInfo.subject_id)

    if (assigned.length !== regInfo.requiredPeriods) {
      if (assigned.length < regInfo.requiredPeriods) {
        const diff = regInfo.requiredPeriods - assigned.length
        missingPeriods += diff
        unscheduledItems.push({
          group_id: regInfo.group_id,
          subject_id: regInfo.subject_id,
          requiredPeriods: regInfo.requiredPeriods,
          scheduledPeriods: assigned.length,
          missingPeriods: diff,
        })
      } else {
        extraPeriods += assigned.length - regInfo.requiredPeriods
      }
      violationsByRule.H1.push({
        rule: 'H1',
        group_id: regInfo.group_id,
        subject_id: regInfo.subject_id,
        message: `(${regInfo.group_id}, ${regInfo.subject_id}) scheduled ${assigned.length} periods, required ${regInfo.requiredPeriods}`,
      })
    }

    if (assigned.length === 0) continue

    // H10: Same teacher across all periods of (group_id, subject_id)
    const distinctTeachers = [...new Set(assigned.map((a) => a.teacher_id))]
    if (distinctTeachers.length > 1) {
      violationsByRule.H10.push({
        rule: 'H10',
        group_id: regInfo.group_id,
        subject_id: regInfo.subject_id,
        message: `(${regInfo.group_id}, ${regInfo.subject_id}) uses multiple teachers: ${distinctTeachers.join(', ')}`,
      })
    }

    // Special Rule D: ACT01 must be Wed periods 8-9 contiguous, same teacher & room
    if (specialSet.has('D') && regInfo.subject_id === 'ACT01') {
      const sorted = [...assigned].sort((a, b) => (DAY_ORDER[a.day] - DAY_ORDER[b.day]) || (a.period - b.period))
      const days = [...new Set(sorted.map((a) => a.day))]
      const periods = sorted.map((a) => a.period)
      const roomsUsed = [...new Set(sorted.map((a) => a.room_id))]
      const okSlots = days.length === 1 && days[0] === 'Wed' && periods.length === 2 && periods[0] === 8 && periods[1] === 9
      if (!okSlots || roomsUsed.length > 1 || distinctTeachers.length > 1) {
        violationsByRule.D.push({
          rule: 'D',
          group_id: regInfo.group_id,
          subject_id: regInfo.subject_id,
          message: `ACT01 for ${regInfo.group_id} must be Wed P8-P9 with same teacher & room (got days=${days.join('/')}, periods=${periods.join(',')}, rooms=${roomsUsed.join(',')})`,
        })
      }
    }

    // Special Rule E: practice > 0 (except ACT01) -> single contiguous block, same day, same teacher, same room, no lunch crossing
    if (specialSet.has('E') && subj && Number(subj.practice) > 0 && regInfo.subject_id !== 'ACT01') {
      const sorted = [...assigned].sort((a, b) => (DAY_ORDER[a.day] - DAY_ORDER[b.day]) || (a.period - b.period))
      const days = [...new Set(sorted.map((a) => a.day))]
      const roomsUsed = [...new Set(sorted.map((a) => a.room_id))]
      let contiguous = days.length === 1
      for (let k = 0; k < sorted.length - 1; k++) {
        if (sorted[k + 1].period !== sorted[k].period + 1 || sorted[k].period === 5 || sorted[k + 1].period === 5) {
          contiguous = false
          break
        }
      }
      if (!contiguous || roomsUsed.length > 1 || distinctTeachers.length > 1) {
        violationsByRule.E.push({
          rule: 'E',
          group_id: regInfo.group_id,
          subject_id: regInfo.subject_id,
          message: `Practical subject (${regInfo.group_id}, ${regInfo.subject_id}) must form one contiguous non-lunch block with same teacher & room (got days=${days.join('/')}, periods=${sorted.map((x) => x.period).join(',')}, rooms=${roomsUsed.join(',')})`,
        })
      }
    }
  }

  // H1 extra check: unregistered (group_id, subject_id) rows
  for (const [regKey, assigned] of regAssignedRows.entries()) {
    if (!registerMap.has(regKey)) {
      extraPeriods += assigned.length
      const [group_id, subject_id] = regKey.split('|')
      violationsByRule.H1.push({
        rule: 'H1',
        group_id,
        subject_id,
        message: `Unregistered subject (${group_id}, ${subject_id}) was scheduled (${assigned.length} periods)`,
      })
    }
  }

  const hardRules = ['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'H7', 'H8', 'H9', 'H10']
  const hardViolations = hardRules.reduce((sum, r) => sum + violationsByRule[r].length, 0)
  const specialViolations = activeSpecialRules.reduce((sum, r) => sum + violationsByRule[r].length, 0)
  const totalViolations = hardViolations + specialViolations

  // Compute rich KPI analytics (Output Rubric: room utilization, gaps, teacher workload)
  const activeTimeslotCount = dataset.timeslots.filter((t) => Number(t.period) !== 5).length
  const roomUsedCounts = new Map()
  for (const r of rows) {
    if (roomById.has(r.room_id)) {
      roomUsedCounts.set(r.room_id, (roomUsedCounts.get(r.room_id) || 0) + 1)
    }
  }

  const roomUtilization = dataset.rooms.map((r) => {
    const used = roomUsedCounts.get(r.room_id) || 0
    return {
      room_id: r.room_id,
      room_name: r.room_name,
      room_type: r.room_type,
      capacity: r.capacity,
      usedPeriods: used,
      availablePeriods: activeTimeslotCount,
      utilizationPct: activeTimeslotCount > 0 ? Math.round((used / activeTimeslotCount) * 1000) / 10 : 0,
    }
  })

  const teacherWorkload = dataset.teachers.map((t) => {
    const daily = {}
    let maxDaily = 0
    for (const d of DAYS) {
      const c = teacherDayCounts.get(`${t.teacher_id}|${d}`) || 0
      daily[d] = c
      if (c > maxDaily) maxDaily = c
    }
    const weekly = teacherWeekCounts.get(t.teacher_id) || 0
    return {
      teacher_id: t.teacher_id,
      teacher_name: t.teacher_name,
      role: t.role,
      weeklyPeriods: weekly,
      maxDailyPeriods: maxDaily,
      dailyBreakdown: daily,
      utilizationPct: Math.round((weekly / 26) * 1000) / 10,
    }
  })

  // Student group daily breakdown, idle gaps (excluding lunch period 5), and period-10 count
  const groupDayPeriods = new Map()
  for (const r of rows) {
    const ts = timeslotById.get(String(r.timeslot_id))
    if (!ts || !groupById.has(r.group_id)) continue
    const key = `${r.group_id}|${ts.day}`
    if (!groupDayPeriods.has(key)) groupDayPeriods.set(key, new Set())
    groupDayPeriods.get(key).add(Number(ts.period))
  }

  let totalStudentIdleGaps = 0
  let totalPeriod10Classes = 0

  const groupWorkload = dataset.studentGroups.map((g) => {
    const daily = {}
    let maxDaily = 0
    let scheduled = 0
    let idleGaps = 0
    let period10Count = 0

    for (const d of DAYS) {
      const periods = [...(groupDayPeriods.get(`${g.group_id}|${d}`) || [])].sort((a, b) => a - b)
      daily[d] = periods.length
      scheduled += periods.length
      if (periods.length > maxDaily) maxDaily = periods.length
      if (periods.includes(10)) period10Count += 1

      if (periods.length >= 2) {
        const minP = periods[0]
        const maxP = periods[periods.length - 1]
        for (let p = minP + 1; p < maxP; p++) {
          if (p === 5) continue // lunch is NOT an idle gap
          if (!periods.includes(p)) idleGaps += 1
        }
      }
    }

    totalStudentIdleGaps += idleGaps
    totalPeriod10Classes += period10Count

    let groupReq = 0
    for (const reg of dataset.registers) {
      if (reg.group_id === g.group_id) {
        const s = subjectById.get(reg.subject_id)
        if (s) groupReq += Number(s.theory) + Number(s.practice)
      }
    }

    return {
      group_id: g.group_id,
      group_name: g.group_name,
      student_count: g.student_count,
      scheduledPeriods: scheduled,
      requiredPeriods: groupReq,
      maxDailyPeriods: maxDaily,
      totalIdleGaps: idleGaps,
      period10Count,
      dailyBreakdown: daily,
    }
  })

  const totalRoomSlots = dataset.rooms.length * activeTimeslotCount
  const overallRoomUtilizationPct =
    totalRoomSlots > 0 ? Math.round((rows.length / totalRoomSlots) * 1000) / 10 : 0

  const violationCounts = Object.fromEntries(
    Object.entries(violationsByRule).map(([k, list]) => [k, list.length])
  )

  return {
    valid: totalViolations === 0 && rows.length === requiredPeriods && missingPeriods === 0 && extraPeriods === 0,
    summary: {
      requiredPeriods,
      scheduledPeriods: rows.length,
      completionPct: requiredPeriods > 0 ? Math.round((Math.min(rows.length, requiredPeriods) / requiredPeriods) * 1000) / 10 : 100,
      missingPeriods,
      extraPeriods,
      totalViolations,
      hardViolations,
      specialViolations,
      activeSpecialRules,
      violationCounts,
    },
    violationsByRule,
    unscheduledItems,
    kpis: {
      overallRoomUtilizationPct,
      totalStudentIdleGaps,
      totalPeriod10Classes,
      maxTeacherWeeklyLoad: Math.max(0, ...teacherWorkload.map((t) => t.weeklyPeriods)),
      maxTeacherDailyLoad: Math.max(0, ...teacherWorkload.map((t) => t.maxDailyPeriods)),
      maxGroupDailyLoad: Math.max(0, ...groupWorkload.map((g) => g.maxDailyPeriods)),
      roomUtilization,
      teacherWorkload,
      groupWorkload,
    },
  }
}
