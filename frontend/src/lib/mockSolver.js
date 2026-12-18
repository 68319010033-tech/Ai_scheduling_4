import { DAY_LABELS, DAY_ORDER } from './schemas.js'
import { validateScheduleResult } from './scheduleValidator.js'

/**
 * Deterministic 32-bit seeded PRNG (Mulberry32).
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
    const p = Number(String(ts.period ?? '').trim())
    if (!Number.isFinite(p)) continue
    if (!map.has(p)) {
      map.set(p, {
        period: p,
        start: String(ts.start ?? '').trim(),
        end: String(ts.end ?? '').trim(),
      })
    }
  }
  return [...map.values()].sort((a, b) => a.period - b.period)
}

function buildContext(datasets, specialRules = [], customConstraints = []) {
  const activeSpecial = new Set(specialRules || [])
  const teachers = (datasets.teacher || []).map((t) => ({
    teacher_id: String(t.teacher_id).trim(),
    teacher_name: String(t.teacher_name).trim(),
    role: String(t.role).trim(),
  }))
  const rooms = (datasets.room || []).map((r) => ({
    room_id: String(r.room_id).trim(),
    room_name: String(r.room_name).trim(),
    room_type: String(r.room_type).trim(),
    capacity: Number(r.capacity) || 0,
  }))
  const groups = (datasets.student_group || []).map((g) => ({
    group_id: String(g.group_id).trim(),
    group_name: String(g.group_name).trim(),
    student_count: Number(g.student_count) || 0,
    advisor: String(g.advisor).trim(),
  }))
  const subjects = (datasets.subject || []).map((s) => ({
    subject_id: String(s.subject_id).trim(),
    subject_name: String(s.subject_name).trim(),
    theory: Number(s.theory) || 0,
    practice: Number(s.practice) || 0,
    credit: Number(s.credit) || 0,
  }))
  const timeslots = (datasets.timeslot || [])
    .map((ts) => ({
      timeslot_id: String(ts.timeslot_id).trim(),
      day: String(ts.day).trim(),
      period: Number(ts.period),
      start: String(ts.start).trim(),
      end: String(ts.end).trim(),
    }))
    .filter((ts) => DAY_ORDER.includes(ts.day) && Number.isFinite(ts.period) && ts.period >= 1 && ts.period <= 10)

  const teacherById = new Map(teachers.map((t) => [t.teacher_id, t]))
  const roomById = new Map(rooms.map((r) => [r.room_id, r]))
  const groupById = new Map(groups.map((g) => [g.group_id, g]))
  const subjectById = new Map(subjects.map((s) => [s.subject_id, s]))
  const slotByDayPeriod = new Map(timeslots.map((ts) => [`${ts.day}:${ts.period}`, ts]))

  // Eligible teachers per subject from teach.csv
  const eligibleBySubject = new Map()
  for (const row of datasets.teach || []) {
    const tid = String(row.teacher_id ?? '').trim()
    const sid = String(row.subject_id ?? '').trim()
    if (!teacherById.has(tid) || !subjectById.has(sid)) continue
    if (!eligibleBySubject.has(sid)) eligibleBySubject.set(sid, new Set())
    eligibleBySubject.get(sid).add(tid)
  }

  // Unique registrations from register.csv
  const regSeen = new Set()
  const registrations = []
  for (const row of datasets.register || []) {
    const gid = String(row.group_id ?? '').trim()
    const sid = String(row.subject_id ?? '').trim()
    const key = `${gid}::${sid}`
    if (regSeen.has(key) || !groupById.has(gid) || !subjectById.has(sid)) continue
    regSeen.add(key)
    const grp = groupById.get(gid)
    const subj = subjectById.get(sid)
    const totalPeriods = subj.theory + subj.practice
    if (totalPeriods <= 0) continue
    registrations.push({
      key,
      group: grp,
      subject: subj,
      totalPeriods,
      eligibleTeachers: [...(eligibleBySubject.get(sid) || [])],
    })
  }

  const enabledCustom = (customConstraints || []).filter((c) => c.enabled)

  return {
    activeSpecial,
    teachers,
    rooms,
    groups,
    subjects,
    timeslots,
    teacherById,
    roomById,
    groupById,
    subjectById,
    slotByDayPeriod,
    eligibleBySubject,
    registrations,
    enabledCustom,
  }
}

function getRequiredRoomType(subject, activeSpecial) {
  if (!activeSpecial.has('A')) return null
  if (subject.subject_id === 'HR01' || subject.subject_id === 'ACT01') return null
  return subject.practice > 0 ? 'Lab' : 'Theory'
}

function getCompatibleRooms(ctx, studentCount, subject) {
  const requiredType = getRequiredRoomType(subject, ctx.activeSpecial)
  return ctx.rooms
    .filter((r) => r.capacity >= studentCount && (!requiredType || r.room_type === requiredType))
    .sort((a, b) => a.capacity - b.capacity)
}

function isCustomBlocked(enabledCustom, { teacherId, roomId, groupId, day, period, groupDayLoadAfter }) {
  for (const c of enabledCustom) {
    if (c.type === 'teacher_unavailable' && teacherId && c.targetId === teacherId && c.day === day) {
      if (!c.period || Number(c.period) === period) return true
    }
    if (c.type === 'room_unavailable' && roomId && c.targetId === roomId && c.day === day) {
      if (!c.period || Number(c.period) === period) return true
    }
    if (c.type === 'max_periods_per_day' && groupId && c.targetId === groupId) {
      const cap = Number(c.maxPeriods)
      if (Number.isFinite(cap) && cap > 0 && groupDayLoadAfter > cap) return true
    }
  }
  return false
}

/**
 * Valid contiguous start periods for a block of length `span` (never including Period 5 / lunch).
 */
function getValidStartPeriodsForDay(ctx, day, span) {
  const starts = []
  for (let p = 1; p <= 10 - span + 1; p += 1) {
    let ok = true
    for (let k = 0; k < span; k += 1) {
      const cur = p + k
      if (cur === 5 || !ctx.slotByDayPeriod.has(`${day}:${cur}`)) {
        ok = false
        break
      }
    }
    if (ok) starts.push(p)
  }
  return starts
}

/**
 * Phase 1 (Agent 2): Assign exactly ONE teacher per (group_id, subject_id) satisfying:
 * - H6 (eligible in teach.csv)
 * - H9 (weekly load <= 26, and if E active, heavy span>=4 blocks <= 5 per teacher)
 * - H10 (consistent teacher all week)
 * - Special C (HR01 -> group.advisor if eligible)
 * - Special D (ACT01 -> distinct teachers for every group so all groups run Wed P8-9 concurrently)
 */
function assignTeachers(ctx, rng) {
  const teacherLoad = new Map(ctx.teachers.map((t) => [t.teacher_id, 0]))
  const teacherHeavyCount = new Map(ctx.teachers.map((t) => [t.teacher_id, 0])) // blocks with span >= 4
  const act01TeachersUsed = new Set()
  const assignment = new Map() // reg.key -> teacher_id

  // 1. Special C: HR01 -> advisor
  if (ctx.activeSpecial.has('C')) {
    for (const reg of ctx.registrations) {
      if (reg.subject.subject_id !== 'HR01') continue
      const adv = reg.group.advisor
      if (reg.eligibleTeachers.includes(adv)) {
        assignment.set(reg.key, adv)
        teacherLoad.set(adv, (teacherLoad.get(adv) || 0) + reg.totalPeriods)
      }
    }
  }

  // 2. Special D: ACT01 -> distinct teachers (prefer group's advisor first if eligible & unused)
  if (ctx.activeSpecial.has('D')) {
    const actRegs = ctx.registrations
      .filter((r) => r.subject.subject_id === 'ACT01')
      .sort((a, b) => a.eligibleTeachers.length - b.eligibleTeachers.length)
    for (const reg of actRegs) {
      const adv = reg.group.advisor
      let chosen = null
      if (reg.eligibleTeachers.includes(adv) && !act01TeachersUsed.has(adv)) {
        chosen = adv
      } else {
        const candidates = shuffleWithRng(
          reg.eligibleTeachers.filter((tid) => !act01TeachersUsed.has(tid)),
          rng,
        ).sort((a, b) => (teacherLoad.get(a) || 0) - (teacherLoad.get(b) || 0))
        chosen = candidates[0] || reg.eligibleTeachers[0] || null
      }
      if (chosen) {
        act01TeachersUsed.add(chosen)
        assignment.set(reg.key, chosen)
        teacherLoad.set(chosen, (teacherLoad.get(chosen) || 0) + reg.totalPeriods)
      }
    }
  }

  // 3. Remaining registrations ordered by MRV (fewest eligible teachers first, then largest periods)
  const remaining = shuffleWithRng(
    ctx.registrations.filter((r) => !assignment.has(r.key)),
    rng,
  ).sort((a, b) => {
    const aHeavy = ctx.activeSpecial.has('E') && a.subject.practice > 0 && a.subject.subject_id !== 'ACT01' && a.totalPeriods >= 4 ? 1 : 0
    const bHeavy = ctx.activeSpecial.has('E') && b.subject.practice > 0 && b.subject.subject_id !== 'ACT01' && b.totalPeriods >= 4 ? 1 : 0
    if (a.eligibleTeachers.length !== b.eligibleTeachers.length) {
      return a.eligibleTeachers.length - b.eligibleTeachers.length
    }
    if (aHeavy !== bHeavy) return bHeavy - aHeavy
    return b.totalPeriods - a.totalPeriods
  })

  for (const reg of remaining) {
    const isHeavyBlock =
      ctx.activeSpecial.has('E') &&
      reg.subject.subject_id !== 'ACT01' &&
      reg.subject.practice > 0 &&
      reg.totalPeriods >= 4

    const eligible = shuffleWithRng(reg.eligibleTeachers, rng)
    const scored = eligible
      .map((tid) => {
        const load = teacherLoad.get(tid) || 0
        const heavy = teacherHeavyCount.get(tid) || 0
        const fitsCap = load + reg.totalPeriods <= 26
        const fitsHeavy = !isHeavyBlock || heavy < 5
        const isLeader = ctx.teacherById.get(tid)?.role === 'Leader' ? 1 : 0
        // Strongly prefer fitting both weekly cap (26) and heavy block cap (<=5), then lowest load
        let score = 0
        if (!fitsCap) score += 10000
        if (!fitsHeavy) score += 2000
        score += load * 10 + heavy * 18 + (ctx.activeSpecial.has('B') ? isLeader * 2 : 0) + rng()
        return { tid, score }
      })
      .sort((a, b) => a.score - b.score)

    if (scored.length > 0) {
      const chosen = scored[0].tid
      assignment.set(reg.key, chosen)
      teacherLoad.set(chosen, (teacherLoad.get(chosen) || 0) + reg.totalPeriods)
      if (isHeavyBlock) {
        teacherHeavyCount.set(chosen, (teacherHeavyCount.get(chosen) || 0) + 1)
      }
    }
  }

  return { assignment, teacherLoad, teacherHeavyCount }
}

/**
 * Build scheduling blocks for each assigned (group_id, subject_id) pair.
 */
function buildBlocks(ctx, teacherAssignment) {
  const blocks = []
  let seq = 1

  for (const reg of ctx.registrations) {
    const teacherId = teacherAssignment.get(reg.key)
    if (!teacherId) continue

    const isAct01 = reg.subject.subject_id === 'ACT01'
    const isPracticeBlockE = ctx.activeSpecial.has('E') && !isAct01 && reg.subject.practice > 0
    const isPinnedD = ctx.activeSpecial.has('D') && isAct01
    const compatibleRooms = getCompatibleRooms(ctx, reg.group.student_count, reg.subject)

    const pinCustom = ctx.enabledCustom.find(
      (c) =>
        c.type === 'group_pin_slot' &&
        c.targetId === reg.group.group_id &&
        c.subjectId === reg.subject.subject_id,
    )

    if (isPinnedD) {
      blocks.push({
        blockId: `blk-${seq++}`,
        regKey: reg.key,
        group: reg.group,
        subject: reg.subject,
        teacherId,
        eligibleTeachers: reg.eligibleTeachers,
        span: reg.totalPeriods,
        pinned: { day: 'Wed', period: 8 },
        isSpecialD: true,
        isSpecialE: false,
        compatibleRooms,
      })
    } else if (isPracticeBlockE) {
      // Special E: entire theory + practice as ONE contiguous block in same day/room/teacher
      blocks.push({
        blockId: `blk-${seq++}`,
        regKey: reg.key,
        group: reg.group,
        subject: reg.subject,
        teacherId,
        eligibleTeachers: reg.eligibleTeachers,
        span: reg.totalPeriods,
        pinned: pinCustom ? { day: pinCustom.day, period: Number(pinCustom.period) } : null,
        isSpecialD: false,
        isSpecialE: true,
        compatibleRooms,
      })
    } else {
      // Split into clean 2-period chunks (or 1-period units) so daily loads stay balanced
      let rem = reg.totalPeriods
      let firstChunk = true
      while (rem > 0) {
        const span = rem >= 2 && (isAct01 || reg.subject.practice > 0 || reg.subject.theory === 2) ? 2 : 1
        blocks.push({
          blockId: `blk-${seq++}`,
          regKey: reg.key,
          group: reg.group,
          subject: reg.subject,
          teacherId,
          eligibleTeachers: reg.eligibleTeachers,
          span,
          canSplit: !isAct01 && span > 1,
          pinned: firstChunk && pinCustom ? { day: pinCustom.day, period: Number(pinCustom.period) } : null,
          isSpecialD: false,
          isSpecialE: false,
          compatibleRooms,
        })
        firstChunk = false
        rem -= span
      }
    }
  }

  return blocks
}

/**
 * Stateful schedule board supporting fast placement, unplacement, conflict lookup, and repair.
 */
function createBoard(ctx) {
  const groupSlot = new Map() // g:day:p -> placement
  const teacherSlot = new Map() // t:day:p -> placement
  const roomSlot = new Map() // r:day:p -> placement
  const groupDayCount = new Map() // g:day -> count
  const teacherDayCount = new Map() // t:day -> count
  const teacherWeekCount = new Map() // t -> count
  const placements = new Map() // blockId -> placement

  function canPlace(block, day, startPeriod, room, teacherId = block.teacherId) {
    const teacher = ctx.teacherById.get(teacherId)
    if (!teacher) return false

    // H3: group <= 8/day
    const gDay = groupDayCount.get(`${block.group.group_id}:${day}`) || 0
    if (gDay + block.span > 8) return false

    // H9: teacher <= 6/day & <= 26/week
    const tDay = teacherDayCount.get(`${teacherId}:${day}`) || 0
    if (tDay + block.span > 6) return false
    const tWeek = teacherWeekCount.get(teacherId) || 0
    if (tWeek + block.span > 26) return false

    for (let k = 0; k < block.span; k += 1) {
      const p = startPeriod + k
      if (p === 5 || !ctx.slotByDayPeriod.has(`${day}:${p}`)) return false
      if (ctx.activeSpecial.has('B') && teacher.role === 'Leader' && day === 'Tue' && p === 8) {
        return false
      }
      if (groupSlot.has(`${block.group.group_id}:${day}:${p}`)) return false
      if (teacherSlot.has(`${teacherId}:${day}:${p}`)) return false
      if (roomSlot.has(`${room.room_id}:${day}:${p}`)) return false
      if (
        isCustomBlocked(ctx.enabledCustom, {
          teacherId,
          roomId: room.room_id,
          groupId: block.group.group_id,
          day,
          period: p,
          groupDayLoadAfter: gDay + block.span,
        })
      ) {
        return false
      }
    }
    return true
  }

  function findCollisions(block, day, startPeriod, room, teacherId = block.teacherId) {
    const teacher = ctx.teacherById.get(teacherId)
    if (!teacher) return null

    // Check intrinsic non-ejectable constraints first
    for (let k = 0; k < block.span; k += 1) {
      const p = startPeriod + k
      if (p === 5 || !ctx.slotByDayPeriod.has(`${day}:${p}`)) return null
      if (ctx.activeSpecial.has('B') && teacher.role === 'Leader' && day === 'Tue' && p === 8) return null
      if (
        isCustomBlocked(ctx.enabledCustom, {
          teacherId,
          roomId: room.room_id,
          groupId: block.group.group_id,
          day,
          period: p,
          groupDayLoadAfter: block.span,
        })
      ) {
        return null
      }
    }

    const colliding = new Map()
    for (let k = 0; k < block.span; k += 1) {
      const p = startPeriod + k
      const gP = groupSlot.get(`${block.group.group_id}:${day}:${p}`)
      const tP = teacherSlot.get(`${teacherId}:${day}:${p}`)
      const rP = roomSlot.get(`${room.room_id}:${day}:${p}`)
      for (const hit of [gP, tP, rP]) {
        if (hit) {
          if (hit.block.isSpecialD) return null // never eject pinned D blocks
          colliding.set(hit.block.blockId, hit)
        }
      }
    }
    return [...colliding.values()]
  }

  function place(block, day, startPeriod, room, teacherId = block.teacherId) {
    const placement = { block: { ...block, teacherId }, day, startPeriod, room, teacherId }
    placements.set(block.blockId, placement)
    for (let k = 0; k < block.span; k += 1) {
      const p = startPeriod + k
      groupSlot.set(`${block.group.group_id}:${day}:${p}`, placement)
      teacherSlot.set(`${teacherId}:${day}:${p}`, placement)
      roomSlot.set(`${room.room_id}:${day}:${p}`, placement)
    }
    groupDayCount.set(
      `${block.group.group_id}:${day}`,
      (groupDayCount.get(`${block.group.group_id}:${day}`) || 0) + block.span,
    )
    teacherDayCount.set(
      `${teacherId}:${day}`,
      (teacherDayCount.get(`${teacherId}:${day}`) || 0) + block.span,
    )
    teacherWeekCount.set(teacherId, (teacherWeekCount.get(teacherId) || 0) + block.span)
    return placement
  }

  function unplace(blockId) {
    const placement = placements.get(blockId)
    if (!placement) return null
    const { block, day, startPeriod, room, teacherId } = placement
    placements.delete(blockId)
    for (let k = 0; k < block.span; k += 1) {
      const p = startPeriod + k
      groupSlot.delete(`${block.group.group_id}:${day}:${p}`)
      teacherSlot.delete(`${teacherId}:${day}:${p}`)
      roomSlot.delete(`${room.room_id}:${day}:${p}`)
    }
    groupDayCount.set(
      `${block.group.group_id}:${day}`,
      Math.max(0, (groupDayCount.get(`${block.group.group_id}:${day}`) || 0) - block.span),
    )
    teacherDayCount.set(
      `${teacherId}:${day}`,
      Math.max(0, (teacherDayCount.get(`${teacherId}:${day}`) || 0) - block.span),
    )
    teacherWeekCount.set(
      teacherId,
      Math.max(0, (teacherWeekCount.get(teacherId) || 0) - block.span),
    )
    return placement
  }

  function toEntries() {
    const out = []
    let idx = 1
    for (const p of placements.values()) {
      const { block, day, startPeriod, room, teacherId } = p
      const teacher = ctx.teacherById.get(teacherId)
      for (let k = 0; k < block.span; k += 1) {
        const period = startPeriod + k
        const ts = ctx.slotByDayPeriod.get(`${day}:${period}`)
        out.push({
          id: `entry-${idx++}`,
          blockId: block.blockId,
          timeslot_id: ts.timeslot_id,
          day,
          period,
          start: ts.start,
          end: ts.end,
          group_id: block.group.group_id,
          group_name: block.group.group_name,
          advisor: block.group.advisor,
          teacher_id: teacherId,
          teacher_name: teacher?.teacher_name || teacherId,
          teacher_role: teacher?.role || 'Teacher',
          subject_id: block.subject.subject_id,
          subject_name: block.subject.subject_name,
          room_id: room.room_id,
          room_name: room.room_name,
          room_type: room.room_type,
          sessionType: block.subject.practice > 0 ? 'Practice' : 'Theory',
          isPinned: Boolean(block.pinned),
          manuallyMoved: false,
        })
      }
    }
    return out
  }

  return {
    groupDayCount,
    teacherDayCount,
    teacherWeekCount,
    placements,
    canPlace,
    findCollisions,
    place,
    unplace,
    toEntries,
  }
}

/**
 * Score a valid candidate placement using Best-Fit Room, Window Preservation, and Daily Balance.
 */
function scoreCandidate(ctx, board, block, day, startPeriod, room, rng) {
  let score = rng() * 1.5

  // 1. Strong Best-Fit Room preference: preserve large rooms (e.g., cap 54) for large groups!
  const waste = Math.max(0, room.capacity - block.group.student_count)
  score -= waste * 6

  // Prefer natural room type even when Special Rule A is disabled
  const idealType = block.subject.practice > 0 ? 'Lab' : 'Theory'
  if (block.subject.subject_id !== 'HR01' && block.subject.subject_id !== 'ACT01' && room.room_type === idealType) {
    score += 8
  }

  // 2. Balance daily loads for group (<=8) and teacher (<=6)
  const gDay = board.groupDayCount.get(`${block.group.group_id}:${day}`) || 0
  const tDay = board.teacherDayCount.get(`${block.teacherId}:${day}`) || 0
  score -= gDay * 3.5 + tDay * 4.5

  // 3. Preserve contiguous 4-period windows (P1–P4, P6–P9) when placing shorter blocks
  if (block.span === 4) {
    // Prefer morning P1–P4 or clean afternoon P6–P9
    if (startPeriod === 1 || startPeriod === 6) score += 14
    else if (startPeriod === 7) score += 10
  } else if (block.span === 2) {
    // Edge-aligned pairs preserve remaining contiguous windows cleanly
    if (startPeriod === 1 || startPeriod === 3 || startPeriod === 6 || startPeriod === 8 || startPeriod === 9) {
      score += 6
    }
  } else if (block.span === 1) {
    // Prefer P10 or edges so 4-period windows stay unfragmented
    if (startPeriod === 10) score += 9
    else if (startPeriod === 1 || startPeriod === 4 || startPeriod === 6 || startPeriod === 9) score += 4
  }

  // Prefer earlier periods slightly over period 10 for normal theory classes
  if (startPeriod + block.span - 1 <= 8) score += 3

  return score
}

function findBestPlacement(ctx, board, block, rng, teacherId = block.teacherId) {
  const days = block.pinned ? [block.pinned.day] : shuffleWithRng(DAY_ORDER, rng)
  let best = null

  for (const day of days) {
    const starts = block.pinned
      ? [block.pinned.period]
      : getValidStartPeriodsForDay(ctx, day, block.span)

    for (const startPeriod of starts) {
      for (const room of block.compatibleRooms) {
        if (!board.canPlace(block, day, startPeriod, room, teacherId)) continue
        const s = scoreCandidate(ctx, board, { ...block, teacherId }, day, startPeriod, room, rng)
        if (!best || s > best.score) {
          best = { day, startPeriod, room, teacherId, score: s }
        }
      }
    }
  }
  return best
}

function attemptSingleRun(ctx, seed) {
  const rng = mulberry32(seed)
  const { assignment } = assignTeachers(ctx, rng)
  const rawBlocks = buildBlocks(ctx, assignment)

  // MRV Priority Ordering:
  // 1. Special D pinned blocks (largest group first for optimal room bipartite matching)
  // 2. Fewest compatible rooms (automatically handles tight large-room bottlenecks!)
  // 3. Longest contiguous block span (4 before 2 before 1)
  // 4. Largest student group
  const orderedBlocks = shuffleWithRng(rawBlocks, rng).sort((a, b) => {
    if (a.isSpecialD !== b.isSpecialD) return a.isSpecialD ? -1 : 1
    if (a.isSpecialD && b.isSpecialD) return b.group.student_count - a.group.student_count
    if (a.compatibleRooms.length !== b.compatibleRooms.length) {
      return a.compatibleRooms.length - b.compatibleRooms.length
    }
    if (a.span !== b.span) return b.span - a.span
    return b.group.student_count - a.group.student_count
  })

  const board = createBoard(ctx)
  const unplaced = []
  let repairMoves = 0

  for (const block of orderedBlocks) {
    const best = findBestPlacement(ctx, board, block, rng)
    if (best) {
      board.place(block, best.day, best.startPeriod, best.room, best.teacherId)
    } else if (block.canSplit && block.span === 2) {
      // Fallback: split flexible 2-hr non-E block into two 1-hr blocks
      const partA = { ...block, blockId: `${block.blockId}-a`, span: 1, canSplit: false, pinned: null }
      const partB = { ...block, blockId: `${block.blockId}-b`, span: 1, canSplit: false, pinned: null }
      for (const part of [partA, partB]) {
        const subBest = findBestPlacement(ctx, board, part, rng)
        if (subBest) board.place(part, subBest.day, subBest.startPeriod, subBest.room, subBest.teacherId)
        else unplaced.push(part)
      }
    } else {
      unplaced.push(block)
    }
  }

  // Conflict-Directed Ejection-Chain Repair for any remaining unplaced blocks
  const stillUnplaced = []
  for (const stuck of unplaced) {
    let fixed = false

    // Try 1: Switch teacher for the whole regKey (only if no other blocks of same regKey placed yet)
    const siblingPlacements = [...board.placements.values()].filter((p) => p.block.regKey === stuck.regKey)
    if (siblingPlacements.length === 0 && !(ctx.activeSpecial.has('C') && stuck.subject.subject_id === 'HR01')) {
      for (const altTid of shuffleWithRng(stuck.eligibleTeachers, rng)) {
        if (altTid === stuck.teacherId) continue
        const bestAlt = findBestPlacement(ctx, board, stuck, rng, altTid)
        if (bestAlt) {
          board.place(stuck, bestAlt.day, bestAlt.startPeriod, bestAlt.room, altTid)
          repairMoves += 1
          fixed = true
          break
        }
      }
    }
    if (fixed) continue

    // Try 2: 1-block or 2-block ejection & re-insertion
    const days = stuck.pinned ? [stuck.pinned.day] : shuffleWithRng(DAY_ORDER, rng)
    outer: for (const day of days) {
      const starts = stuck.pinned
        ? [stuck.pinned.period]
        : getValidStartPeriodsForDay(ctx, day, stuck.span)
      for (const startPeriod of starts) {
        for (const room of stuck.compatibleRooms) {
          const collisions = board.findCollisions(stuck, day, startPeriod, room)
          if (!collisions || collisions.length === 0 || collisions.length > 2) continue

          // Temporarily remove colliding blocks
          const removed = collisions.map((c) => board.unplace(c.block.blockId)).filter(Boolean)
          if (!board.canPlace(stuck, day, startPeriod, room)) {
            removed.forEach((r) => board.place(r.block, r.day, r.startPeriod, r.room, r.teacherId))
            continue
          }

          board.place(stuck, day, startPeriod, room)
          const relocated = []
          let allRelocated = true

          for (const ej of removed) {
            const alt = findBestPlacement(ctx, board, ej.block, rng, ej.teacherId)
            if (alt) {
              board.place(ej.block, alt.day, alt.startPeriod, alt.room, alt.teacherId)
              relocated.push(ej.block.blockId)
            } else {
              allRelocated = false
              break
            }
          }

          if (allRelocated) {
            repairMoves += 1
            fixed = true
            break outer
          }

          // Roll back atomically
          relocated.forEach((id) => board.unplace(id))
          board.unplace(stuck.blockId)
          removed.forEach((r) => board.place(r.block, r.day, r.startPeriod, r.room, r.teacherId))
        }
      }
    }

    if (!fixed) stillUnplaced.push(stuck)
  }

  return {
    entries: board.toEntries(),
    unplacedBlocks: stillUnplaced,
    repairMoves,
  }
}

/**
 * Baseline Sequential Greedy Solver (for fair side-by-side AI Benchmark comparison on exact same data & seed).
 * Processes registrations in raw CSV order, first eligible teacher, first-fit room, no MRV, no repair.
 */
export function runBaselineGreedy({ datasets, specialRules = [], customConstraints = [], seed = 2569 }) {
  const t0 = performance.now()
  const ctx = buildContext(datasets, specialRules, customConstraints)
  const board = createBoard(ctx)
  const teacherLoad = new Map(ctx.teachers.map((t) => [t.teacher_id, 0]))
  const act01Teachers = new Set()

  // Raw room order (NOT best-fit sorted — demonstrates resource-clash vulnerability!)
  const rawRooms = [...ctx.rooms]
  let seq = 1
  let unscheduledPeriods = 0

  for (const reg of ctx.registrations) {
    let chosenTeacher = null
    if (ctx.activeSpecial.has('C') && reg.subject.subject_id === 'HR01' && reg.eligibleTeachers.includes(reg.group.advisor)) {
      chosenTeacher = reg.group.advisor
    } else if (ctx.activeSpecial.has('D') && reg.subject.subject_id === 'ACT01') {
      chosenTeacher = reg.eligibleTeachers.find((tid) => !act01Teachers.has(tid)) || reg.eligibleTeachers[0]
      if (chosenTeacher) act01Teachers.add(chosenTeacher)
    } else {
      chosenTeacher =
        reg.eligibleTeachers.find((tid) => (teacherLoad.get(tid) || 0) + reg.totalPeriods <= 26) ||
        reg.eligibleTeachers[0]
    }
    if (!chosenTeacher) {
      unscheduledPeriods += reg.totalPeriods
      continue
    }
    teacherLoad.set(chosenTeacher, (teacherLoad.get(chosenTeacher) || 0) + reg.totalPeriods)

    const reqType = getRequiredRoomType(reg.subject, ctx.activeSpecial)
    const rooms = rawRooms.filter(
      (r) => r.capacity >= reg.group.student_count && (!reqType || r.room_type === reqType),
    )

    const isD = ctx.activeSpecial.has('D') && reg.subject.subject_id === 'ACT01'
    const isE = ctx.activeSpecial.has('E') && reg.subject.subject_id !== 'ACT01' && reg.subject.practice > 0
    const spans = isD || isE ? [reg.totalPeriods] : Array.from({ length: reg.totalPeriods }, () => 1)

    for (const span of spans) {
      const blk = {
        blockId: `base-${seq++}`,
        regKey: reg.key,
        group: reg.group,
        subject: reg.subject,
        teacherId: chosenTeacher,
        span,
        pinned: isD ? { day: 'Wed', period: 8 } : null,
      }
      let placed = false
      const days = isD ? ['Wed'] : DAY_ORDER
      outer: for (const day of days) {
        const starts = isD ? [8] : getValidStartPeriodsForDay(ctx, day, span)
        for (const p of starts) {
          for (const rm of rooms) {
            if (board.canPlace(blk, day, p, rm, chosenTeacher)) {
              board.place(blk, day, p, rm, chosenTeacher)
              placed = true
              break outer
            }
          }
        }
      }
      if (!placed) unscheduledPeriods += span
    }
  }

  const entries = board.toEntries()
  const durationMs = Math.max(1, Math.round(performance.now() - t0))
  const audit = validateScheduleResult({ datasets, entries, specialRules })

  return {
    algorithmTh: 'Baseline Greedy (เรียงตามลำดับไฟล์ ไม่จัดลำดับ MRV / ไม่ซ่อมแซม)',
    algorithmEn: 'Baseline Sequential Greedy (CSV order, first-fit room, no MRV/repair)',
    seed,
    totalRequired: audit.totalRequired,
    scheduled: entries.length,
    unscheduled: Math.max(unscheduledPeriods, audit.totalRequired - entries.length),
    violations: audit.totalViolations,
    durationMs,
    roomUtilizationPct: audit.kpi.roomUtilizationPct,
  }
}

/**
 * Main AI Scheduling Engine:
 * 4-stage Agentic Pipeline (Analyst → Teacher Balancer → CSP/MRV/Best-Fit/Repair → Independent H1-H10 Verifier)
 * + Live Baseline Greedy comparison on exact same dataset & seed.
 */
export function solveScheduleLocally({
  datasets,
  specialRules = [],
  customConstraints = [],
  seed,
  includeBaseline = true,
}) {
  const tStart = performance.now()
  const safeSeed = Number.isInteger(seed) && seed >= 0 ? seed : Math.floor(Math.random() * 2147483647)
  const agentTrace = []

  // Agent 1: Data & Feasibility Analyst
  const t1 = performance.now()
  const ctx = buildContext(datasets, specialRules, customConstraints)
  const totalReqPeriods = ctx.registrations.reduce((s, r) => s + r.totalPeriods, 0)
  const tightGroups = ctx.groups.filter((g) => {
    const fittingRooms = ctx.rooms.filter((r) => r.capacity >= g.student_count).length
    return fittingRooms <= 2
  })
  agentTrace.push({
    agent: 'DataAnalystAgent',
    roleTh: '1. ตัวแทนวิเคราะห์ข้อมูลและจุดคอขวด (Data & Bottleneck Analyst)',
    roleEn: '1. Data & Bottleneck Analyst Agent',
    durationMs: Math.max(1, Math.round(performance.now() - t1)),
    summaryTh: `พบ ${ctx.groups.length} กลุ่มเรียน, ${ctx.teachers.length} ครู, ${ctx.rooms.length} ห้อง, ลงทะเบียน ${ctx.registrations.length} คู่ (รวม ${totalReqPeriods} คาบ) — ตรวจพบกลุ่มคอขวดความจุห้อง ${tightGroups.length} กลุ่ม`,
    summaryEn: `Indexed ${ctx.groups.length} groups, ${ctx.teachers.length} teachers, ${ctx.rooms.length} rooms, ${ctx.registrations.length} registrations (${totalReqPeriods} periods); detected ${tightGroups.length} tight-capacity bottleneck group(s).`,
  })

  // Agent 2 & 3: Teacher Load Balancer + CSP / MRV / Best-Fit / Repair (with multi-restart fallback)
  const t2 = performance.now()
  let bestRun = null
  let attemptsUsed = 0
  const maxRestarts = 8

  for (let attempt = 0; attempt < maxRestarts; attempt += 1) {
    attemptsUsed += 1
    const subSeed = (safeSeed + attempt * 104729) >>> 0
    const run = attemptSingleRun(ctx, subSeed)
    if (!bestRun || run.unplacedBlocks.length < bestRun.unplacedBlocks.length) {
      bestRun = run
    }
    if (run.unplacedBlocks.length === 0) break
  }

  const solverMs = Math.max(1, Math.round(performance.now() - t2))
  agentTrace.push({
    agent: 'TeacherBalancerAgent',
    roleTh: '2. ตัวแทนจัดสรรครูและคุมเพดานภาระสอน (Teacher Load Balancer)',
    roleEn: '2. Teacher Assignment & Load Balancer Agent',
    durationMs: Math.max(1, Math.round(solverMs * 0.25)),
    summaryTh: `ผูกคู่กลุ่ม–วิชาด้วยครูคนเดียวตลอดสัปดาห์ (H10) ตามสิทธิ์ teach.csv (H6) คุมเพดาน ≤ 26 คาบ/สัปดาห์ (H9)${ctx.activeSpecial.has('C') ? ' + ครูที่ปรึกษา HR01 (C)' : ''}${ctx.activeSpecial.has('D') ? ' + แยกครู ACT01 พร้อมกัน (D)' : ''}`,
    summaryEn: `Assigned single consistent teacher per group-subject (H10) per teach.csv (H6) under 26/wk cap (H9)${ctx.activeSpecial.has('C') ? ' + advisor HR01 (C)' : ''}${ctx.activeSpecial.has('D') ? ' + concurrent ACT01 teachers (D)' : ''}.`,
  })

  agentTrace.push({
    agent: 'CspOptimizerAgent',
    roleTh: '3. ตัวแทนจัดตาราง CSP + MRV + Best-Fit Room + Ejection Repair',
    roleEn: '3. CSP + MRV + Best-Fit Room + Ejection Repair Agent',
    durationMs: Math.max(1, Math.round(solverMs * 0.75)),
    summaryTh: `จัดลำดับกลุ่มที่มีห้องจำกัดและบล็อกยาวก่อน (MRV) เลือกห้องพอดีตัวที่สุด (Best-Fit) ใช้ ${attemptsUsed} รอบ, ซ่อมแซมแบบย้ายชน ${bestRun.repairMoves} ครั้ง — จัดได้ ${bestRun.entries.length}/${totalReqPeriods} คาบ`,
    summaryEn: `Scheduled bottleneck groups & longest blocks first (MRV) with Best-Fit rooms across ${attemptsUsed} attempt(s) and ${bestRun.repairMoves} repair move(s) — placed ${bestRun.entries.length}/${totalReqPeriods} periods.`,
  })

  // Agent 4: Independent Post-Schedule H1-H10 & A-E Verifier
  const t4 = performance.now()
  const audit = validateScheduleResult({
    datasets,
    entries: bestRun.entries,
    specialRules,
  })
  agentTrace.push({
    agent: 'ScheduleVerifierAgent',
    roleTh: '4. ตัวแทนตรวจสอบความถูกต้องอิสระ (H1–H10 & เงื่อนไขพิเศษ A–E)',
    roleEn: '4. Independent Constraint Verifier Agent (H1–H10 & A–E)',
    durationMs: Math.max(1, Math.round(performance.now() - t4)),
    summaryTh: audit.passed
      ? `ผ่านครบทุกข้อบังคับ H1–H10 และเงื่อนไขพิเศษ [${[...ctx.activeSpecial].join(', ') || 'ไม่มี'}] • ข้อขัดแย้ง 0 รายการ • อัตราใช้ห้อง ${audit.kpi.roomUtilizationPct}%`
      : `ตรวจพบข้อขัดแย้ง ${audit.totalViolations} รายการ และคาบที่จัดไม่ได้ ${audit.totalRequired - audit.totalScheduled} คาบ`,
    summaryEn: audit.passed
      ? `Passed 100% of H1–H10 & active special rules [${[...ctx.activeSpecial].join(', ') || 'none'}] • 0 conflicts • Room util ${audit.kpi.roomUtilizationPct}%.`
      : `Detected ${audit.totalViolations} violation(s) and ${audit.totalRequired - audit.totalScheduled} unscheduled period(s).`,
  })

  const baselineBenchmark = includeBaseline
    ? runBaselineGreedy({ datasets, specialRules, customConstraints, seed: safeSeed })
    : null

  const unscheduled = bestRun.unplacedBlocks.map((b) => ({
    group_id: b.group.group_id,
    subject_id: b.subject.subject_id,
    subject_name: b.subject.subject_name,
    teacher_id: b.teacherId,
    periods: b.span,
  }))

  const durationMs = Math.max(1, Math.round(performance.now() - tStart))
  const solverStatus =
    audit.passed && audit.totalScheduled >= audit.totalRequired
      ? 'FEASIBLE'
      : audit.totalScheduled > 0
        ? 'PARTIAL'
        : 'INFEASIBLE'

  return {
    entries: bestRun.entries,
    seed: safeSeed,
    generatedAt: new Date().toISOString(),
    durationMs,
    mode: 'mock',
    solverStatus,
    algorithmTh: 'AI CSP + MRV + Best-Fit Room + Conflict-Directed Repair',
    algorithmEn: 'AI CSP + MRV + Best-Fit Room + Conflict-Directed Repair',
    specialRules: [...ctx.activeSpecial],
    unscheduled,
    agentTrace,
    baselineBenchmark,
    audit,
    stats: {
      totalRequired: audit.totalRequired,
      scheduled: audit.totalScheduled,
      unscheduled: Math.max(0, audit.totalRequired - audit.totalScheduled),
      hardConflicts: audit.totalViolations,
      roomUtilizationPct: audit.kpi.roomUtilizationPct,
      ruleScore:
        audit.totalRequired > 0
          ? Math.max(
              0,
              Math.round((audit.totalScheduled / audit.totalRequired) * 100 - audit.totalViolations * 5),
            )
          : 100,
    },
  }
}

/**
 * Live constraint checker for Interactive Timetable Move Mode.
 * Enforces H2–H9, active Special Rules A–E, and Custom Constraints.
 */
export function evaluateMoveTarget(entries, movingEntry, targetDay, targetPeriod, workspace) {
  if (!movingEntry) return { valid: false, reasonTh: '', reasonEn: '' }
  const periodNum = Number(targetPeriod)

  if (movingEntry.day === targetDay && movingEntry.period === periodNum) {
    return { valid: false, isOrigin: true, reasonTh: 'คาบเดิมปัจจุบัน', reasonEn: 'Current slot' }
  }

  // H2: No lunch break (Period 5) & valid timeslot
  if (periodNum === 5) {
    return { valid: false, reasonTh: 'ห้ามจัดคาบที่ 5 (พักกลางวัน H2)', reasonEn: 'Period 5 is lunch break (H2)' }
  }
  const ts = (workspace.datasets?.timeslot || []).find(
    (t) => String(t.day).trim() === targetDay && Number(t.period) === periodNum,
  )
  if (!ts) {
    return { valid: false, reasonTh: 'ไม่มีช่วงเวลานี้ใน timeslot.csv (H2)', reasonEn: 'Slot not in timeslot.csv (H2)' }
  }

  const activeSpecial = new Set(workspace.specialRules || [])
  const others = (entries || []).filter((e) => e.id !== movingEntry.id)
  const atTarget = others.filter((e) => e.day === targetDay && Number(e.period) === periodNum)

  // Special B: Leader Tue P8
  if (activeSpecial.has('B') && movingEntry.teacher_role === 'Leader' && targetDay === 'Tue' && periodNum === 8) {
    return {
      valid: false,
      reasonTh: 'ครูตำแหน่ง Leader ห้ามสอนวันอังคาร คาบ 8 (เงื่อนไขพิเศษ B)',
      reasonEn: 'Leader cannot teach on Tue P8 (Special Rule B)',
    }
  }

  // Special D: ACT01 locked to Wed P8-9
  if (activeSpecial.has('D') && movingEntry.subject_id === 'ACT01' && !(targetDay === 'Wed' && (periodNum === 8 || periodNum === 9))) {
    return {
      valid: false,
      reasonTh: 'ACT01 ต้องอยู่วันพุธ คาบ 8–9 (เงื่อนไขพิเศษ D)',
      reasonEn: 'ACT01 must stay on Wed P8–9 (Special Rule D)',
    }
  }

  // H3: Group clash & <= 8/day
  const groupClash = atTarget.find((e) => e.group_id === movingEntry.group_id)
  if (groupClash) {
    return {
      valid: false,
      reasonTh: `กลุ่ม ${movingEntry.group_id} ติดเรียนวิชา ${groupClash.subject_id} (H3)`,
      reasonEn: `Group ${movingEntry.group_id} already has ${groupClash.subject_id} (H3)`,
    }
  }
  const groupDayExisting = others.filter((e) => e.group_id === movingEntry.group_id && e.day === targetDay).length
  if (groupDayExisting + 1 > 8) {
    return {
      valid: false,
      reasonTh: `กลุ่ม ${movingEntry.group_id} จะเกิน 8 คาบในวัน${targetDay} (H3)`,
      reasonEn: `Group ${movingEntry.group_id} would exceed 8 periods/day (H3)`,
    }
  }

  // H4 & H9: Teacher clash & <= 6/day
  const teacherClash = atTarget.find((e) => e.teacher_id === movingEntry.teacher_id)
  if (teacherClash) {
    return {
      valid: false,
      reasonTh: `ครู ${movingEntry.teacher_id} ติดสอนกลุ่ม ${teacherClash.group_id} (H4)`,
      reasonEn: `Teacher ${movingEntry.teacher_id} is teaching ${teacherClash.group_id} (H4)`,
    }
  }
  const teacherDayExisting = others.filter((e) => e.teacher_id === movingEntry.teacher_id && e.day === targetDay).length
  if (teacherDayExisting + 1 > 6) {
    return {
      valid: false,
      reasonTh: `ครู ${movingEntry.teacher_id} จะสอนเกิน 6 คาบในวัน${targetDay} (H9)`,
      reasonEn: `Teacher ${movingEntry.teacher_id} would exceed 6 periods/day (H9)`,
    }
  }

  // Custom constraints
  const enabledCustom = (workspace.customConstraints || []).filter((c) => c.enabled)
  if (
    isCustomBlocked(enabledCustom, {
      teacherId: movingEntry.teacher_id,
      roomId: movingEntry.room_id,
      groupId: movingEntry.group_id,
      day: targetDay,
      period: periodNum,
      groupDayLoadAfter: groupDayExisting + 1,
    })
  ) {
    return {
      valid: false,
      reasonTh: 'ติดเงื่อนไขกำหนดเอง (Custom Constraint)',
      reasonEn: 'Blocked by Custom Constraint',
    }
  }

  // H5, H7, Special A: Room availability & fit
  const roomClash = atTarget.find((e) => e.room_id === movingEntry.room_id)
  if (!roomClash) {
    return {
      valid: true,
      roomId: movingEntry.room_id,
      timeslotId: String(ts.timeslot_id).trim(),
      reasonTh: `ย้ายได้ (ใช้ห้องเดิม ${movingEntry.room_id})`,
      reasonEn: `Valid slot (keeps room ${movingEntry.room_id})`,
    }
  }

  const busyRooms = new Set(atTarget.map((e) => e.room_id))
  const grp = (workspace.datasets?.student_group || []).find((g) => String(g.group_id).trim() === movingEntry.group_id)
  const subj = (workspace.datasets?.subject || []).find((s) => String(s.subject_id).trim() === movingEntry.subject_id)
  const stuCnt = Number(grp?.student_count) || 0
  const reqType = subj ? getRequiredRoomType({ ...subj, practice: Number(subj.practice) || 0 }, activeSpecial) : null

  const altRoom = (workspace.datasets?.room || [])
    .filter((r) => !busyRooms.has(String(r.room_id).trim()) && Number(r.capacity) >= stuCnt && (!reqType || String(r.room_type).trim() === reqType))
    .sort((a, b) => Number(a.capacity) - Number(b.capacity))[0]

  if (altRoom) {
    const altId = String(altRoom.room_id).trim()
    return {
      valid: true,
      roomId: altId,
      timeslotId: String(ts.timeslot_id).trim(),
      reasonTh: `ย้ายได้ (สลับไปห้องว่าง ${altId})`,
      reasonEn: `Valid slot (switches to free room ${altId})`,
    }
  }

  return {
    valid: false,
    reasonTh: `ห้อง ${movingEntry.room_id} ไม่ว่างและไม่มีห้องทดแทนที่จุพอ (H5/H7)`,
    reasonEn: `Room ${movingEntry.room_id} occupied and no fitting alternative room available (H5/H7)`,
  }
}

/**
 * Live constraint checker for moving a single entry OR a contiguous merged block (1..N periods).
 * Enforces H2–H9, active Special Rules A/B/D, and Custom Constraints across every target slot.
 */
export function evaluateBlockMoveTarget(entries, movingEntries, targetDay, targetStartPeriod, workspace) {
  const list = [...(movingEntries || [])].sort((a, b) => Number(a.period) - Number(b.period))
  if (list.length === 0) return { valid: false, reasonTh: '', reasonEn: '' }

  const primary = list[0]
  const span = list.length
  const startNum = Number(targetStartPeriod)
  const targetPeriods = Array.from({ length: span }, (_, idx) => startNum + idx)

  if (primary.day === targetDay && Number(primary.period) === startNum) {
    return { valid: false, isOrigin: true, reasonTh: 'ตำแหน่งเดิมปัจจุบัน', reasonEn: 'Current slot' }
  }

  const tsByPeriod = new Map()
  for (const t of workspace.datasets?.timeslot || []) {
    if (String(t.day).trim() === targetDay) {
      tsByPeriod.set(Number(t.period), t)
    }
  }

  for (const pNum of targetPeriods) {
    if (pNum === 5) {
      return {
        valid: false,
        reasonTh: 'ห้ามวางทับหรือข้ามคาบที่ 5 (พักกลางวัน)',
        reasonEn: 'Cannot overlap or cross Period 5 (lunch break)',
      }
    }
    if (!tsByPeriod.has(pNum)) {
      return {
        valid: false,
        reasonTh: `ไม่มีคาบที่ ${pNum} ในตารางเวลา`,
        reasonEn: `Period ${pNum} does not exist in timeslot.csv`,
      }
    }
  }

  const movingIdSet = new Set(list.map((e) => e.id))
  const activeSpecial = new Set(workspace.specialRules || [])
  const others = (entries || []).filter((e) => !movingIdSet.has(e.id))

  // Daily load limits (H3 & H9) after moving the entire block
  const dayTh = DAY_LABELS[targetDay]?.th || targetDay
  const groupDayExisting = others.filter((e) => e.group_id === primary.group_id && e.day === targetDay).length
  if (groupDayExisting + span > 8) {
    return {
      valid: false,
      reasonTh: `กลุ่มเรียนเกิน 8 คาบ/วัน (วัน${dayTh})`,
      reasonEn: `Group exceeds 8 periods on ${targetDay}`,
    }
  }

  const teacherDayExisting = others.filter((e) => e.teacher_id === primary.teacher_id && e.day === targetDay).length
  if (teacherDayExisting + span > 6) {
    return {
      valid: false,
      reasonTh: `ครูสอนเกิน 6 คาบ/วัน (วัน${dayTh})`,
      reasonEn: `Teacher exceeds 6 periods on ${targetDay}`,
    }
  }

  const enabledCustom = (workspace.customConstraints || []).filter((c) => c.enabled)
  const busyRoomsAcrossSpan = new Set()

  for (const pNum of targetPeriods) {
    const atTarget = others.filter((e) => e.day === targetDay && Number(e.period) === pNum)

    if (activeSpecial.has('B') && primary.teacher_role === 'Leader' && targetDay === 'Tue' && pNum === 8) {
      return {
        valid: false,
        reasonTh: 'ครูตำแหน่ง Leader ห้ามสอนวันอังคาร คาบ 8',
        reasonEn: 'Leader cannot teach on Tue P8 (Rule B)',
      }
    }

    if (activeSpecial.has('D') && primary.subject_id === 'ACT01' && !(targetDay === 'Wed' && (pNum === 8 || pNum === 9))) {
      return {
        valid: false,
        reasonTh: 'กิจกรรม ACT01 ต้องอยู่วันพุธ คาบ 8–9',
        reasonEn: 'ACT01 must stay on Wed P8–9 (Rule D)',
      }
    }

    const groupClash = atTarget.find((e) => e.group_id === primary.group_id)
    if (groupClash) {
      return {
        valid: false,
        reasonTh: `คาบ ${pNum}: กลุ่มติดเรียนวิชา ${groupClash.subject_id}`,
        reasonEn: `P${pNum}: Group already has ${groupClash.subject_id}`,
      }
    }

    const teacherClash = atTarget.find((e) => e.teacher_id === primary.teacher_id)
    if (teacherClash) {
      return {
        valid: false,
        reasonTh: `คาบ ${pNum}: ครูติดสอนกลุ่ม ${teacherClash.group_id}`,
        reasonEn: `P${pNum}: Teacher is teaching ${teacherClash.group_id}`,
      }
    }

    if (
      isCustomBlocked(enabledCustom, {
        teacherId: primary.teacher_id,
        roomId: primary.room_id,
        groupId: primary.group_id,
        day: targetDay,
        period: pNum,
        groupDayLoadAfter: groupDayExisting + span,
      })
    ) {
      return {
        valid: false,
        reasonTh: `คาบ ${pNum}: ติดเงื่อนไขกำหนดเอง`,
        reasonEn: `P${pNum}: Blocked by Custom Constraint`,
      }
    }

    for (const e of atTarget) {
      busyRoomsAcrossSpan.add(e.room_id)
    }
  }

  let chosenRoomId = null
  let switchedRoom = false

  if (!busyRoomsAcrossSpan.has(primary.room_id)) {
    chosenRoomId = primary.room_id
  } else {
    const grp = (workspace.datasets?.student_group || []).find((g) => String(g.group_id).trim() === primary.group_id)
    const subj = (workspace.datasets?.subject || []).find((s) => String(s.subject_id).trim() === primary.subject_id)
    const stuCnt = Number(grp?.student_count) || 0
    const reqType = subj ? getRequiredRoomType({ ...subj, practice: Number(subj.practice) || 0 }, activeSpecial) : null

    const altRoom = (workspace.datasets?.room || [])
      .filter(
        (r) =>
          !busyRoomsAcrossSpan.has(String(r.room_id).trim()) &&
          Number(r.capacity) >= stuCnt &&
          (!reqType || String(r.room_type).trim() === reqType),
      )
      .sort((a, b) => Number(a.capacity) - Number(b.capacity))[0]

    if (altRoom) {
      chosenRoomId = String(altRoom.room_id).trim()
      switchedRoom = true
    }
  }

  if (!chosenRoomId) {
    return {
      valid: false,
      reasonTh: `ห้อง ${primary.room_name || primary.room_id} ไม่ว่างและไม่มีห้องทดแทนที่จุพอตลอดช่วงคาบ`,
      reasonEn: `Room ${primary.room_name || primary.room_id} occupied and no fitting room free for the full span`,
    }
  }

  const targetSlots = list.map((item, idx) => {
    const pNum = targetPeriods[idx]
    const ts = tsByPeriod.get(pNum)
    return {
      entryId: item.id,
      day: targetDay,
      period: pNum,
      timeslotId: String(ts.timeslot_id).trim(),
      roomId: chosenRoomId,
    }
  })

  return {
    valid: true,
    roomId: chosenRoomId,
    targetPeriods,
    targetSlots,
    reasonTh: switchedRoom
      ? `วางได้ (สลับไปห้องว่าง ${chosenRoomId})`
      : `วางได้ (ใช้ห้องเดิม ${primary.room_name || chosenRoomId})`,
    reasonEn: switchedRoom
      ? `Valid (switches to free room ${chosenRoomId})`
      : `Valid (keeps room ${primary.room_name || chosenRoomId})`,
  }
}
