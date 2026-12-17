import { serializeCsv } from './csv.js'
import { AppError } from './errors.js'
import { validateSchedule } from './validator.js'

export const MAX_EDIT_HISTORY = 10
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
const DAY_ORDER = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5 }

export function enrichAssignments(dataset, assignments = []) {
  const teacherById = new Map(dataset.teachers.map((t) => [t.teacher_id, t]))
  const roomById = new Map(dataset.rooms.map((r) => [r.room_id, r]))
  const groupById = new Map(dataset.studentGroups.map((g) => [g.group_id, g]))
  const subjectById = new Map(dataset.subjects.map((s) => [s.subject_id, s]))
  const timeslotById = new Map(dataset.timeslots.map((ts) => [String(ts.timeslot_id), ts]))

  return assignments
    .map((a, index) => {
      const grp = groupById.get(a.group_id)
      const subj = subjectById.get(a.subject_id)
      const teacher = teacherById.get(a.teacher_id)
      const room = roomById.get(a.room_id)
      const ts = timeslotById.get(String(a.timeslot_id))
      return {
        index,
        group_id: a.group_id,
        group_name: grp?.group_name || a.group_id,
        student_count: grp?.student_count ?? null,
        timeslot_id: String(a.timeslot_id),
        day: ts?.day || null,
        period: ts?.period ?? null,
        start: ts?.start || null,
        end: ts?.end || null,
        subject_id: a.subject_id,
        subject_name: subj?.subject_name || a.subject_id,
        theory: subj?.theory ?? null,
        practice: subj?.practice ?? null,
        teacher_id: a.teacher_id,
        teacher_name: teacher?.teacher_name || a.teacher_id,
        teacher_role: teacher?.role || null,
        room_id: a.room_id,
        room_name: room?.room_name || a.room_id,
        room_type: room?.room_type || null,
        room_capacity: room?.capacity ?? null,
      }
    })
    .sort(
      (a, b) =>
        (DAY_ORDER[a.day] || 99) - (DAY_ORDER[b.day] || 99) ||
        (a.period || 99) - (b.period || 99) ||
        String(a.group_id).localeCompare(String(b.group_id))
    )
}

export function filterEnrichedAssignments(rows, query = {}) {
  const groupId = query.groupId ? String(query.groupId).trim() : null
  const teacherId = query.teacherId ? String(query.teacherId).trim() : null
  const roomId = query.roomId ? String(query.roomId).trim() : null
  const subjectId = query.subjectId ? String(query.subjectId).trim() : null
  const day = query.day ? String(query.day).trim() : null
  const periodStr = query.period !== undefined && query.period !== null ? String(query.period).trim() : ''
  const period = periodStr !== '' ? Number(periodStr) : null
  const search = query.search ? String(query.search).trim().toLowerCase() : null

  return rows.filter((r) => {
    if (groupId && r.group_id !== groupId) return false
    if (teacherId && r.teacher_id !== teacherId) return false
    if (roomId && r.room_id !== roomId) return false
    if (subjectId && r.subject_id !== subjectId) return false
    if (day && String(r.day).toLowerCase() !== day.toLowerCase()) return false
    if (period !== null && Number(r.period) !== period) return false
    if (search) {
      const hay = [
        r.group_id,
        r.group_name,
        r.subject_id,
        r.subject_name,
        r.teacher_id,
        r.teacher_name,
        r.room_id,
        r.room_name,
        r.day,
      ]
        .join(' ')
        .toLowerCase()
      if (!hay.includes(search)) return false
    }
    return true
  })
}

export function buildTimetableGrids(dataset, enrichedRows, entityType = 'group', filterId = null) {
  const periods = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
  let entities = []

  if (entityType === 'teacher') {
    entities = dataset.teachers
      .filter((t) => !filterId || t.teacher_id === filterId)
      .map((t) => ({
        id: t.teacher_id,
        label: `${t.teacher_id} — ${t.teacher_name}`,
        meta: { role: t.role },
      }))
  } else if (entityType === 'room') {
    entities = dataset.rooms
      .filter((r) => !filterId || r.room_id === filterId)
      .map((r) => ({
        id: r.room_id,
        label: `${r.room_id} — ${r.room_name}`,
        meta: { room_type: r.room_type, capacity: r.capacity },
      }))
  } else {
    entities = dataset.studentGroups
      .filter((g) => !filterId || g.group_id === filterId)
      .map((g) => ({
        id: g.group_id,
        label: `${g.group_id} — ${g.group_name}`,
        meta: { student_count: g.student_count, advisor: g.advisor },
      }))
  }

  const keyField =
    entityType === 'teacher' ? 'teacher_id' : entityType === 'room' ? 'room_id' : 'group_id'

  return entities.map((ent) => {
    const grid = {}
    for (const d of DAYS) {
      grid[d] = {}
      for (const p of periods) {
        grid[d][p] = p === 5 ? { isLunch: true, items: [] } : { isLunch: false, items: [] }
      }
    }

    const matching = enrichedRows.filter((r) => r[keyField] === ent.id)
    for (const item of matching) {
      if (item.day && grid[item.day] && grid[item.day][item.period]) {
        grid[item.day][item.period].items.push(item)
      }
    }

    return {
      ...ent,
      scheduledPeriods: matching.length,
      grid,
    }
  })
}

export function serializeJudgingOutputCsv(assignments = []) {
  // Strictly 5 columns per AI60-FINAL output_template.csv — NO extra columns!
  const headers = ['group_id', 'timeslot_id', 'subject_id', 'teacher_id', 'room_id']
  const rows = assignments.map((a) => ({
    group_id: String(a.group_id),
    timeslot_id: String(a.timeslot_id),
    subject_id: String(a.subject_id),
    teacher_id: String(a.teacher_id),
    room_id: String(a.room_id),
  }))
  return serializeCsv(headers, rows)
}

export function applyScheduleEdits(dataset, currentAssignments, edits, specialRules) {
  if (!Array.isArray(edits) || edits.length === 0) {
    throw new AppError(400, 'EMPTY_EDITS', 'Provide a non-empty edits array')
  }

  const next = currentAssignments.map((a) => ({ ...a }))
  const applied = []

  const findIndex = (edit) => {
    if (Number.isInteger(edit.index)) {
      if (edit.index < 0 || edit.index >= next.length) {
        throw new AppError(400, 'INVALID_EDIT_INDEX', `Assignment index ${edit.index} is out of bounds`)
      }
      return edit.index
    }
    if (edit.match && typeof edit.match === 'object') {
      const idx = next.findIndex(
        (a) =>
          (!edit.match.group_id || a.group_id === String(edit.match.group_id)) &&
          (!edit.match.timeslot_id || String(a.timeslot_id) === String(edit.match.timeslot_id)) &&
          (!edit.match.subject_id || a.subject_id === String(edit.match.subject_id))
      )
      if (idx === -1) {
        throw new AppError(404, 'EDIT_TARGET_NOT_FOUND', 'No assignment matched the specified criteria', {
          match: edit.match,
        })
      }
      return idx
    }
    throw new AppError(400, 'MISSING_EDIT_TARGET', 'Each edit must specify index or match')
  }

  for (const edit of edits) {
    const op = String(edit.op || 'update').toLowerCase()
    if (op === 'update' || op === 'move') {
      const idx = findIndex(edit)
      const before = { ...next[idx] }
      if (edit.timeslot_id !== undefined) next[idx].timeslot_id = String(edit.timeslot_id)
      if (edit.room_id !== undefined) next[idx].room_id = String(edit.room_id)
      if (edit.teacher_id !== undefined) next[idx].teacher_id = String(edit.teacher_id)
      if (edit.subject_id !== undefined) next[idx].subject_id = String(edit.subject_id)
      if (edit.group_id !== undefined) next[idx].group_id = String(edit.group_id)
      applied.push({ op, index: idx, before, after: { ...next[idx] } })
    } else if (op === 'swap') {
      const idxA = Number(edit.indexA)
      const idxB = Number(edit.indexB)
      if (
        !Number.isInteger(idxA) ||
        !Number.isInteger(idxB) ||
        idxA < 0 ||
        idxA >= next.length ||
        idxB < 0 ||
        idxB >= next.length
      ) {
        throw new AppError(400, 'INVALID_SWAP_INDEX', 'swap requires valid indexA and indexB')
      }
      const beforeA = { ...next[idxA] }
      const beforeB = { ...next[idxB] }
      const tmpSlot = next[idxA].timeslot_id
      next[idxA].timeslot_id = next[idxB].timeslot_id
      next[idxB].timeslot_id = tmpSlot
      if (edit.swapRooms) {
        const tmpRoom = next[idxA].room_id
        next[idxA].room_id = next[idxB].room_id
        next[idxB].room_id = tmpRoom
      }
      applied.push({ op, indexA: idxA, indexB: idxB, beforeA, beforeB, afterA: { ...next[idxA] }, afterB: { ...next[idxB] } })
    } else if (op === 'add') {
      const row = {
        group_id: String(edit.group_id || ''),
        timeslot_id: String(edit.timeslot_id || ''),
        subject_id: String(edit.subject_id || ''),
        teacher_id: String(edit.teacher_id || ''),
        room_id: String(edit.room_id || ''),
      }
      next.push(row)
      applied.push({ op, index: next.length - 1, after: row })
    } else if (op === 'remove') {
      const idx = findIndex(edit)
      const [removed] = next.splice(idx, 1)
      applied.push({ op, index: idx, before: removed })
    } else {
      throw new AppError(400, 'UNKNOWN_EDIT_OP', `Unsupported edit op: ${op}`)
    }
  }

  const validation = validateSchedule(dataset, next, specialRules)
  return { nextAssignments: next, applied, validation }
}
