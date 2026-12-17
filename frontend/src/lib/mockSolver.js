import { DAY_ORDER } from './schemas.js'

/**
 * Deterministic 32-bit seeded PRNG (Mulberry32) so Fixed Seed reproduces identical schedules.
 */
function mulberry32(seed) {
  let a = seed >>> 0
  return function next() {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function shuffleWithRng(list, rng) {
  const arr = [...list]
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

export function getSortedPeriods(timeslots) {
  const map = new Map()
  for (const ts of timeslots || []) {
    const p = Number(ts.period)
    if (!Number.isFinite(p)) continue
    if (!map.has(p)) {
      map.set(p, { period: p, start: ts.start || '', end: ts.end || '' })
    }
  }
  return [...map.values()].sort((a, b) => a.period - b.period)
}

function isBlockedByCustom(customConstraints, { teacherId, roomId, groupId, day, period, groupDailyCount }) {
  for (const c of customConstraints || []) {
    if (!c.enabled) continue
    if (c.type === 'teacher_unavailable' && c.targetId === teacherId && c.day === day) {
      if (!c.period || Number(c.period) === Number(period)) {
        return {
          blocked: true,
          reasonTh: `ติดเงื่อนไขอาจารย์ ${teacherId} ไม่ว่าง`,
          reasonEn: `Blocked by custom rule: teacher ${teacherId} unavailable`,
        }
      }
    }
    if (c.type === 'room_unavailable' && c.targetId === roomId && c.day === day) {
      if (!c.period || Number(c.period) === Number(period)) {
        return {
          blocked: true,
          reasonTh: `ติดเงื่อนไขห้อง ${roomId} งดใช้งาน`,
          reasonEn: `Blocked by custom rule: room ${roomId} unavailable`,
        }
      }
    }
    if (c.type === 'max_periods_per_day' && c.targetId === groupId) {
      const cap = Number(c.maxPeriods)
      if (Number.isFinite(cap) && cap > 0 && groupDailyCount >= cap) {
        return {
          blocked: true,
          reasonTh: `เกินเพดานคาบสูงสุดต่อวัน (${cap} คาบ)`,
          reasonEn: `Exceeds custom daily cap (${cap} periods/day)`,
        }
      }
    }
  }
  return { blocked: false }
}

/**
 * Deterministic Mock Scheduling Solver honoring core invariants, optional rules,
 * custom constraints, and reproducible seed.
 */
export function solveScheduleLocally({ datasets, rules, customConstraints = [], seed }) {
  const startPerf = performance.now()
  const safeSeed = Number.isInteger(seed) && seed >= 0 ? seed : Math.floor(Math.random() * 2147483647)
  const rng = mulberry32(safeSeed)

  const groupsById = new Map((datasets.student_group || []).map((g) => [g.group_id, g]))
  const teachersById = new Map((datasets.teacher || []).map((t) => [t.teacher_id, t]))
  const rooms = [...(datasets.room || [])]
  const subjectsById = new Map((datasets.subject || []).map((s) => [s.subject_id, s]))

  const activeTimeslots = (datasets.timeslot || [])
    .map((ts) => ({
      ...ts,
      periodNum: Number(ts.period),
    }))
    .filter((ts) => DAY_ORDER.includes(ts.day) && Number.isFinite(ts.periodNum))

  const timeslotByDayPeriod = new Map(
    activeTimeslots.map((ts) => [`${ts.day}:${ts.periodNum}`, ts]),
  )

  const enabledConstraints = (customConstraints || []).filter((c) => c.enabled)

  // Build scheduling tasks (unit sessions or 2-hour lab blocks when labBlock is enabled)
  const tasks = []
  let seq = 1

  for (const assign of datasets.teach || []) {
    const group = groupsById.get(assign.group_id)
    const teacher = teachersById.get(assign.teacher_id)
    const subject = subjectsById.get(assign.subject_id)
    if (!group || !teacher || !subject) continue

    const theoryHrs = Math.max(0, Number(subject.theory_hours) || 0)
    const practiceHrs = Math.max(0, Number(subject.practice_hours) || 0)
    const studentCount = Number(group.student_count) || 0

    // Check if there is a pinned slot custom constraint for this group + subject
    const pinRule = enabledConstraints.find(
      (c) => c.type === 'group_pin_slot' && c.targetId === group.group_id && c.subjectId === subject.subject_id,
    )

    // Practice sessions (pack into 2-hour consecutive blocks if rules.labBlock is true)
    let remPractice = practiceHrs
    let usedPin = false
    while (remPractice > 0) {
      const span = rules.labBlock && remPractice >= 2 ? 2 : 1
      tasks.push({
        taskId: `task-${seq++}`,
        group_id: group.group_id,
        group_name: group.group_name,
        advisor: group.advisor || '',
        student_count: studentCount,
        teacher_id: teacher.teacher_id,
        teacher_name: teacher.teacher_name,
        department: teacher.department || '',
        subject_id: subject.subject_id,
        subject_name: subject.subject_name,
        sessionType: 'Practice',
        requiredRoomType: subject.room_type === 'Lab' ? 'Lab' : 'Lab',
        span,
        pinned: !usedPin && pinRule ? { day: pinRule.day, period: Number(pinRule.period) } : null,
      })
      if (!usedPin && pinRule) usedPin = true
      remPractice -= span
    }

    // Theory sessions
    for (let i = 0; i < theoryHrs; i += 1) {
      tasks.push({
        taskId: `task-${seq++}`,
        group_id: group.group_id,
        group_name: group.group_name,
        advisor: group.advisor || '',
        student_count: studentCount,
        teacher_id: teacher.teacher_id,
        teacher_name: teacher.teacher_name,
        department: teacher.department || '',
        subject_id: subject.subject_id,
        subject_name: subject.subject_name,
        sessionType: 'Theory',
        requiredRoomType: subject.room_type === 'Lab' ? 'Theory' : subject.room_type || 'Theory',
        span: 1,
        pinned: !usedPin && pinRule ? { day: pinRule.day, period: Number(pinRule.period) } : null,
      })
      if (!usedPin && pinRule) usedPin = true
    }
  }

  // Sort hardest tasks first (pinned -> 2-hr lab blocks -> randomized tie-break using seed)
  const shuffledTasks = shuffleWithRng(tasks, rng).sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1
    if (a.span !== b.span) return b.span - a.span
    if (a.requiredRoomType !== b.requiredRoomType) return a.requiredRoomType === 'Lab' ? -1 : 1
    return 0
  })

  // Occupancy trackers
  const groupBusy = new Set() // group:day:period
  const teacherBusy = new Set() // teacher:day:period
  const roomBusy = new Set() // room:day:period
  const groupDayCount = new Map() // group:day -> count
  const groupSubjectDays = new Map() // group:subject -> Set(day)

  const entries = []
  const warnings = []
  let entrySeq = 1

  function getCompatibleRooms(task) {
    const exact = rooms.filter(
      (r) => r.room_type === task.requiredRoomType && Number(r.capacity) >= task.student_count,
    )
    if (exact.length > 0) return shuffleWithRng(exact, rng)
    const sameType = rooms.filter((r) => r.room_type === task.requiredRoomType)
    if (sameType.length > 0) return shuffleWithRng(sameType, rng)
    const fitCap = rooms.filter((r) => Number(r.capacity) >= task.student_count)
    if (fitCap.length > 0) return shuffleWithRng(fitCap, rng)
    return shuffleWithRng(rooms, rng)
  }

  function scoreCandidate(task, day, startPeriod, room, relaxLunch) {
    let score = rng() * 2 // tiny seeded jitter for variety across seeds

    // Lunch break rule (Period 5)
    for (let offset = 0; offset < task.span; offset += 1) {
      const p = startPeriod + offset
      if (rules.lunchBreak && p === 5) {
        if (!relaxLunch) return null
        score -= 100
      }
      if (rules.advisorHomeRoom && day === 'Fri' && p === 1) {
        score -= 25
      }
    }

    // Spread same subject across different days
    const subjDays = groupSubjectDays.get(`${task.group_id}:${task.subject_id}`)
    if (rules.spreadSubjects && subjDays?.has(day)) {
      score -= 18
    }

    // Balance daily load per group
    const dayLoad = groupDayCount.get(`${task.group_id}:${day}`) || 0
    if (rules.balanceDailyLoad) {
      score -= dayLoad * 4.5
      if (dayLoad + task.span > 6) score -= 20
    }

    // Prefer morning periods (1-4) for Theory, afternoon (6-8) for Practice
    if (rules.morningTheory) {
      if (task.sessionType === 'Theory' && startPeriod <= 4) score += 8
      if (task.sessionType === 'Practice' && startPeriod >= 6) score += 5
    }

    // Prefer exact room type & tighter capacity fit
    if (room.room_type === task.requiredRoomType) score += 10
    const capDiff = Math.max(0, Number(room.capacity) - task.student_count)
    score -= capDiff * 0.05

    return score
  }

  function tryPlaceTask(task, relaxLunch = false) {
    const candidateRooms = getCompatibleRooms(task)
    let best = null

    const candidateDays = task.pinned ? [task.pinned.day] : shuffleWithRng(DAY_ORDER, rng)

    for (const day of candidateDays) {
      const daySlots = activeTimeslots
        .filter((ts) => ts.day === day)
        .sort((a, b) => a.periodNum - b.periodNum)

      for (const slot of daySlots) {
        const startP = slot.periodNum
        if (task.pinned && startP !== task.pinned.period) continue

        // Verify all spanned periods exist and are free for group & teacher
        let slotsOk = true
        for (let offset = 0; offset < task.span; offset += 1) {
          const p = startP + offset
          if (!timeslotByDayPeriod.has(`${day}:${p}`)) {
            slotsOk = false
            break
          }
          if (groupBusy.has(`${task.group_id}:${day}:${p}`) || teacherBusy.has(`${task.teacher_id}:${day}:${p}`)) {
            slotsOk = false
            break
          }
          const dayCountNow = (groupDayCount.get(`${task.group_id}:${day}`) || 0) + offset
          const ccCheck = isBlockedByCustom(enabledConstraints, {
            teacherId: task.teacher_id,
            roomId: null,
            groupId: task.group_id,
            day,
            period: p,
            groupDailyCount: dayCountNow,
          })
          if (ccCheck.blocked) {
            slotsOk = false
            break
          }
        }
        if (!slotsOk) continue

        for (const room of candidateRooms) {
          let roomOk = true
          for (let offset = 0; offset < task.span; offset += 1) {
            const p = startP + offset
            if (roomBusy.has(`${room.room_id}:${day}:${p}`)) {
              roomOk = false
              break
            }
            const ccRoom = isBlockedByCustom(enabledConstraints, {
              teacherId: null,
              roomId: room.room_id,
              groupId: null,
              day,
              period: p,
              groupDailyCount: 0,
            })
            if (ccRoom.blocked) {
              roomOk = false
              break
            }
          }
          if (!roomOk) continue

          const score = scoreCandidate(task, day, startP, room, relaxLunch)
          if (score === null) continue
          if (!best || score > best.score) {
            best = { day, startPeriod: startP, room, score }
          }
        }
      }
    }

    if (!best) return false

    const blockId = `blk-${task.taskId}`
    for (let offset = 0; offset < task.span; offset += 1) {
      const p = best.startPeriod + offset
      const ts = timeslotByDayPeriod.get(`${best.day}:${p}`)
      groupBusy.add(`${task.group_id}:${best.day}:${p}`)
      teacherBusy.add(`${task.teacher_id}:${best.day}:${p}`)
      roomBusy.add(`${best.room.room_id}:${best.day}:${p}`)
      groupDayCount.set(
        `${task.group_id}:${best.day}`,
        (groupDayCount.get(`${task.group_id}:${best.day}`) || 0) + 1,
      )
      const gsKey = `${task.group_id}:${task.subject_id}`
      if (!groupSubjectDays.has(gsKey)) groupSubjectDays.set(gsKey, new Set())
      groupSubjectDays.get(gsKey).add(best.day)

      entries.push({
        id: `entry-${entrySeq++}`,
        blockId,
        day: best.day,
        period: p,
        start: ts?.start || '',
        end: ts?.end || '',
        group_id: task.group_id,
        group_name: task.group_name,
        advisor: task.advisor,
        teacher_id: task.teacher_id,
        teacher_name: task.teacher_name,
        department: task.department,
        subject_id: task.subject_id,
        subject_name: task.subject_name,
        room_id: best.room.room_id,
        room_name: best.room.room_name,
        room_type: best.room.room_type,
        sessionType: task.sessionType,
        isPinned: Boolean(task.pinned),
        manuallyMoved: false,
      })
    }

    return true
  }

  let totalRequiredPeriods = 0
  let unscheduledPeriods = 0

  for (const task of shuffledTasks) {
    totalRequiredPeriods += task.span
    let placed = tryPlaceTask(task, false)
    if (!placed && task.pinned) {
      // Retry without pin if pinned slot conflicted
      const unpinned = { ...task, pinned: null }
      placed = tryPlaceTask(unpinned, false)
      if (placed) {
        warnings.push({
          th: `ไม่สามารถตรึงวิชา ${task.subject_id} (${task.group_id}) ในคาบที่กำหนดได้ จึงจัดลงคาบว่างอื่นแทน`,
          en: `Could not pin ${task.subject_id} (${task.group_id}) to requested slot; placed in an alternative free slot.`,
        })
      }
    }
    if (!placed && task.span === 2) {
      // Split 2-hr lab block into two 1-hr tasks as fallback
      const singleA = { ...task, taskId: `${task.taskId}-a`, span: 1, pinned: null }
      const singleB = { ...task, taskId: `${task.taskId}-b`, span: 1, pinned: null }
      const okA = tryPlaceTask(singleA, true)
      const okB = tryPlaceTask(singleB, true)
      placed = okA && okB
      if (!okA) unscheduledPeriods += 1
      if (!okB) unscheduledPeriods += 1
    } else if (!placed) {
      placed = tryPlaceTask(task, true)
      if (!placed) {
        unscheduledPeriods += task.span
        warnings.push({
          th: `ไม่สามารถจัดคาบวิชา ${task.subject_id} ของกลุ่ม ${task.group_id} ได้ (${task.span} คาบ)`,
          en: `Could not schedule ${task.subject_id} for group ${task.group_id} (${task.span} periods).`,
        })
      }
    }
  }

  // Compute rule compliance score
  let lunchViolations = 0
  let morningTheoryHits = 0
  let totalTheory = 0
  for (const e of entries) {
    if (rules.lunchBreak && e.period === 5) lunchViolations += 1
    if (e.sessionType === 'Theory') {
      totalTheory += 1
      if (e.period <= 4) morningTheoryHits += 1
    }
  }

  const placementRatio = totalRequiredPeriods > 0 ? entries.length / totalRequiredPeriods : 1
  const penalty = lunchViolations * 4 + unscheduledPeriods * 10
  const ruleScore = Math.max(0, Math.min(100, Math.round(placementRatio * 100 - penalty)))

  return {
    entries,
    seed: safeSeed,
    generatedAt: new Date().toISOString(),
    durationMs: Math.max(12, Math.round(performance.now() - startPerf)),
    mode: 'mock',
    rulesSnapshot: { ...rules },
    warnings,
    stats: {
      totalRequired: totalRequiredPeriods,
      scheduled: entries.length,
      unscheduled: unscheduledPeriods,
      hardConflicts: 0,
      ruleScore,
      morningTheoryRate: totalTheory > 0 ? Math.round((morningTheoryHits / totalTheory) * 100) : 100,
    },
  }
}

/**
 * Live constraint checker for Interactive Timetable Move Mode.
 * Returns { valid, roomId, reasonTh, reasonEn } for moving `movingEntry` to (targetDay, targetPeriod).
 */
export function evaluateMoveTarget(entries, movingEntry, targetDay, targetPeriod, workspace) {
  if (!movingEntry) return { valid: false, reasonTh: '', reasonEn: '' }
  const periodNum = Number(targetPeriod)

  if (movingEntry.day === targetDay && movingEntry.period === periodNum) {
    return {
      valid: false,
      isOrigin: true,
      reasonTh: 'คาบเดิมปัจจุบัน',
      reasonEn: 'Current slot',
    }
  }

  const others = (entries || []).filter((e) => e.id !== movingEntry.id)
  const atTarget = others.filter((e) => e.day === targetDay && e.period === periodNum)

  const groupConflict = atTarget.find((e) => e.group_id === movingEntry.group_id)
  if (groupConflict) {
    return {
      valid: false,
      reasonTh: `กลุ่ม ${movingEntry.group_id} ติดเรียนวิชา ${groupConflict.subject_id}`,
      reasonEn: `Group ${movingEntry.group_id} already has ${groupConflict.subject_id}`,
    }
  }

  const teacherConflict = atTarget.find((e) => e.teacher_id === movingEntry.teacher_id)
  if (teacherConflict) {
    return {
      valid: false,
      reasonTh: `${movingEntry.teacher_name} ติดสอนกลุ่ม ${teacherConflict.group_id}`,
      reasonEn: `${movingEntry.teacher_name} is teaching group ${teacherConflict.group_id}`,
    }
  }

  // Check custom constraints
  const enabledConstraints = (workspace.customConstraints || []).filter((c) => c.enabled)
  const groupDayExisting = others.filter(
    (e) => e.group_id === movingEntry.group_id && e.day === targetDay,
  ).length

  const ccCheck = isBlockedByCustom(enabledConstraints, {
    teacherId: movingEntry.teacher_id,
    roomId: movingEntry.room_id,
    groupId: movingEntry.group_id,
    day: targetDay,
    period: periodNum,
    groupDailyCount: groupDayExisting,
  })
  if (ccCheck.blocked) {
    return { valid: false, reasonTh: ccCheck.reasonTh, reasonEn: ccCheck.reasonEn }
  }

  // Lunch break guard if active
  if (workspace.rules?.lunchBreak && periodNum === 5) {
    return {
      valid: false,
      reasonTh: 'คาบพักกลางวัน (กฎพักเที่ยงเปิดอยู่)',
      reasonEn: 'Lunch break slot (lunch rule enabled)',
    }
  }

  // Check room availability; if current room is occupied, search for a free compatible room
  const roomConflict = atTarget.find((e) => e.room_id === movingEntry.room_id)
  if (!roomConflict) {
    return {
      valid: true,
      roomId: movingEntry.room_id,
      reasonTh: `ย้ายได้ (ใช้ห้องเดิม ${movingEntry.room_id})`,
      reasonEn: `Valid slot (keeps room ${movingEntry.room_id})`,
    }
  }

  const busyRoomIds = new Set(atTarget.map((e) => e.room_id))
  const group = (workspace.datasets?.student_group || []).find((g) => g.group_id === movingEntry.group_id)
  const studentCount = Number(group?.student_count) || 0
  const altRoom = (workspace.datasets?.room || []).find(
    (r) =>
      !busyRoomIds.has(r.room_id) &&
      r.room_type === movingEntry.room_type &&
      Number(r.capacity) >= studentCount,
  )

  if (altRoom) {
    return {
      valid: true,
      roomId: altRoom.room_id,
      reasonTh: `ย้ายได้ (สลับไปห้องว่าง ${altRoom.room_id})`,
      reasonEn: `Valid slot (switches to free room ${altRoom.room_id})`,
    }
  }

  return {
    valid: false,
    reasonTh: `ห้อง ${movingEntry.room_id} ไม่ว่างและไม่มีห้องประเภทเดียวกันว่าง`,
    reasonEn: `Room ${movingEntry.room_id} is occupied and no matching alternative room is free`,
  }
}
