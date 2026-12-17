import { escapeCsvCell, parseCsv, serializeCsv } from './csv.js'
import { INPUT_FILES } from './samples.js'

const VALID_ROLES = new Set(['Teacher', 'Leader'])
const VALID_ROOM_TYPES = new Set(['Theory', 'Lab'])
const VALID_DAYS = new Set(['Mon', 'Tue', 'Wed', 'Thu', 'Fri'])
const DAY_ORDER = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5 }
const TIME_RE = /^\d{2}:\d{2}$/

export const FILE_KEYS = INPUT_FILES.map((f) => f.key)

function normalizeFilesInput(rawFiles) {
  const out = {}
  if (!rawFiles || typeof rawFiles !== 'object') return out
  for (const [k, v] of Object.entries(rawFiles)) {
    const norm = String(k)
      .trim()
      .toLowerCase()
      .replace(/\.csv$/, '')
    if (FILE_KEYS.includes(norm) && typeof v === 'string') {
      out[norm] = v
    }
  }
  return out
}

function parseNonNegInt(str) {
  if (!/^\d+$/.test(str)) return null
  const n = Number(str)
  return Number.isSafeInteger(n) && n >= 0 ? n : null
}

function parsePosInt(str) {
  const n = parseNonNegInt(str)
  return n !== null && n > 0 ? n : null
}

/**
 * Parses, cleanses (whitespace trim + exact duplicate removal ONLY per AI60-FINAL rules),
 * validates schema/FK/bounds, and runs bottleneck diagnostics.
 */
export function parseAndAuditDataset(rawFilesInput, { autoCleanse = true } = {}) {
  const files = normalizeFilesInput(rawFilesInput)
  const errors = []
  const warnings = []
  const cleansingLog = []

  // 1. Check required 7 files
  for (const spec of INPUT_FILES) {
    if (typeof files[spec.key] !== 'string' || !files[spec.key].trim()) {
      errors.push({
        file: spec.filename,
        rowNumber: null,
        field: null,
        code: 'MISSING_FILE',
        message: `Required CSV file '${spec.filename}' is missing or empty`,
      })
    }
  }

  if (errors.length > 0) {
    return {
      ok: false,
      errors,
      warnings,
      cleansingLog,
      data: null,
      summary: null,
      diagnostics: null,
      cleanedCsvFiles: null,
    }
  }

  // 2. Parse each CSV, check headers, trim whitespace (logging exact diffs), deduplicate exact rows
  const parsedTables = {}
  const rawRowCounts = {}

  for (const spec of INPUT_FILES) {
    const parsed = parseCsv(files[spec.key])
    rawRowCounts[spec.key] = parsed.rows.length

    // Header check
    const missingHeaders = spec.headers.filter((h) => !parsed.headers.includes(h))
    if (missingHeaders.length > 0) {
      errors.push({
        file: spec.filename,
        rowNumber: 1,
        field: missingHeaders.join(','),
        code: 'INVALID_HEADERS',
        message: `File '${spec.filename}' is missing required header(s): ${missingHeaders.join(', ')}`,
      })
      continue
    }

    // Check whitespace in headers
    parsed.rawHeaders.forEach((rawH, idx) => {
      const trimmedH = rawH.trim()
      if (rawH !== trimmedH) {
        if (autoCleanse) {
          cleansingLog.push({
            file: spec.filename,
            row_number: 1,
            field: trimmedH || `col_${idx + 1}`,
            original_value: rawH,
            corrected_value: trimmedH,
            reason: 'Trimmed leading/trailing whitespace in header',
          })
        } else {
          warnings.push({
            file: spec.filename,
            rowNumber: 1,
            field: trimmedH,
            code: 'HEADER_WHITESPACE',
            message: `Header '${rawH}' has leading/trailing whitespace`,
          })
        }
      }
    })

    const seenExactRows = new Map()
    const cleanRows = []

    for (const row of parsed.rows) {
      const cleaned = {}
      for (const h of spec.headers) {
        const rawVal = row.record[h] ?? ''
        const trimmedVal = rawVal.trim()

        if (rawVal !== trimmedVal) {
          if (autoCleanse) {
            cleansingLog.push({
              file: spec.filename,
              row_number: row.rowNumber,
              field: h,
              original_value: rawVal,
              corrected_value: trimmedVal,
              reason: 'Trimmed leading/trailing whitespace',
            })
            cleaned[h] = trimmedVal
          } else {
            warnings.push({
              file: spec.filename,
              rowNumber: row.rowNumber,
              field: h,
              code: 'WHITESPACE',
              message: `Row ${row.rowNumber} field '${h}' contains leading/trailing whitespace`,
              originalValue: rawVal,
              suggestedValue: trimmedVal,
            })
            cleaned[h] = rawVal
          }
        } else {
          cleaned[h] = rawVal
        }
      }

      const exactKey = spec.headers.map((h) => cleaned[h]).join('\u0001')
      if (seenExactRows.has(exactKey)) {
        const firstRowNum = seenExactRows.get(exactKey)
        if (autoCleanse) {
          cleansingLog.push({
            file: spec.filename,
            row_number: row.rowNumber,
            field: '*',
            original_value: spec.headers.map((h) => cleaned[h]).join(','),
            corrected_value: '(removed)',
            reason: `Removed exact duplicate row (matches row ${firstRowNum})`,
          })
          continue
        } else {
          warnings.push({
            file: spec.filename,
            rowNumber: row.rowNumber,
            field: '*',
            code: 'EXACT_DUPLICATE_ROW',
            message: `Row ${row.rowNumber} is an exact duplicate of row ${firstRowNum}`,
          })
        }
      } else {
        seenExactRows.set(exactKey, row.rowNumber)
      }

      cleanRows.push({ rowNumber: row.rowNumber, data: cleaned })
    }

    parsedTables[spec.key] = cleanRows
  }

  if (errors.length > 0) {
    return {
      ok: false,
      errors,
      warnings,
      cleansingLog,
      data: null,
      summary: null,
      diagnostics: null,
      cleanedCsvFiles: null,
    }
  }

  // 3. Domain type, uniqueness, and range validation (NEVER guess missing values!)
  const teachers = []
  const teacherById = new Map()
  for (const { rowNumber, data } of parsedTables.teacher) {
    const { teacher_id, teacher_name, role } = data
    if (!teacher_id || !teacher_name || !role) {
      errors.push({
        file: 'teacher.csv',
        rowNumber,
        field: !teacher_id ? 'teacher_id' : !teacher_name ? 'teacher_name' : 'role',
        code: 'MISSING_VALUE',
        message: `Row ${rowNumber}: missing required teacher field`,
      })
      continue
    }
    if (!VALID_ROLES.has(role)) {
      errors.push({
        file: 'teacher.csv',
        rowNumber,
        field: 'role',
        code: 'INVALID_ENUM',
        message: `Row ${rowNumber}: role '${role}' must be 'Teacher' or 'Leader'`,
      })
      continue
    }
    if (teacherById.has(teacher_id)) {
      errors.push({
        file: 'teacher.csv',
        rowNumber,
        field: 'teacher_id',
        code: 'DUPLICATE_KEY',
        message: `Row ${rowNumber}: conflicting duplicate teacher_id '${teacher_id}'`,
      })
      continue
    }
    const item = { teacher_id, teacher_name, role }
    teacherById.set(teacher_id, item)
    teachers.push(item)
  }

  const rooms = []
  const roomById = new Map()
  for (const { rowNumber, data } of parsedTables.room) {
    const { room_id, room_name, room_type } = data
    const capacity = parsePosInt(data.capacity)
    if (!room_id || !room_name || !room_type || data.capacity === '') {
      errors.push({
        file: 'room.csv',
        rowNumber,
        field: 'room',
        code: 'MISSING_VALUE',
        message: `Row ${rowNumber}: missing required room field`,
      })
      continue
    }
    if (!VALID_ROOM_TYPES.has(room_type)) {
      errors.push({
        file: 'room.csv',
        rowNumber,
        field: 'room_type',
        code: 'INVALID_ENUM',
        message: `Row ${rowNumber}: room_type '${room_type}' must be 'Theory' or 'Lab'`,
      })
      continue
    }
    if (capacity === null) {
      errors.push({
        file: 'room.csv',
        rowNumber,
        field: 'capacity',
        code: 'INVALID_NUMBER',
        message: `Row ${rowNumber}: capacity '${data.capacity}' must be a positive integer`,
      })
      continue
    }
    if (roomById.has(room_id)) {
      errors.push({
        file: 'room.csv',
        rowNumber,
        field: 'room_id',
        code: 'DUPLICATE_KEY',
        message: `Row ${rowNumber}: conflicting duplicate room_id '${room_id}'`,
      })
      continue
    }
    const item = { room_id, room_name, room_type, capacity }
    roomById.set(room_id, item)
    rooms.push(item)
  }

  const studentGroups = []
  const groupById = new Map()
  for (const { rowNumber, data } of parsedTables.student_group) {
    const { group_id, group_name, advisor } = data
    const student_count = parsePosInt(data.student_count)
    if (!group_id || !group_name || data.student_count === '' || !advisor) {
      errors.push({
        file: 'student_group.csv',
        rowNumber,
        field: 'student_group',
        code: 'MISSING_VALUE',
        message: `Row ${rowNumber}: missing required student_group field`,
      })
      continue
    }
    if (student_count === null) {
      errors.push({
        file: 'student_group.csv',
        rowNumber,
        field: 'student_count',
        code: 'INVALID_NUMBER',
        message: `Row ${rowNumber}: student_count '${data.student_count}' must be a positive integer`,
      })
      continue
    }
    if (groupById.has(group_id)) {
      errors.push({
        file: 'student_group.csv',
        rowNumber,
        field: 'group_id',
        code: 'DUPLICATE_KEY',
        message: `Row ${rowNumber}: conflicting duplicate group_id '${group_id}'`,
      })
      continue
    }
    if (!teacherById.has(advisor)) {
      errors.push({
        file: 'student_group.csv',
        rowNumber,
        field: 'advisor',
        code: 'BROKEN_REFERENCE',
        message: `Row ${rowNumber}: advisor '${advisor}' does not exist in teacher.csv`,
      })
      continue
    }
    const item = { group_id, group_name, student_count, advisor }
    groupById.set(group_id, item)
    studentGroups.push(item)
  }

  const subjects = []
  const subjectById = new Map()
  for (const { rowNumber, data } of parsedTables.subject) {
    const { subject_id, subject_name } = data
    const theory = parseNonNegInt(data.theory)
    const practice = parseNonNegInt(data.practice)
    const credit = parseNonNegInt(data.credit)
    if (!subject_id || !subject_name || data.theory === '' || data.practice === '' || data.credit === '') {
      errors.push({
        file: 'subject.csv',
        rowNumber,
        field: 'subject',
        code: 'MISSING_VALUE',
        message: `Row ${rowNumber}: missing required subject field`,
      })
      continue
    }
    if (theory === null || practice === null || credit === null) {
      errors.push({
        file: 'subject.csv',
        rowNumber,
        field: 'theory/practice/credit',
        code: 'INVALID_NUMBER',
        message: `Row ${rowNumber}: theory, practice, and credit must be non-negative integers`,
      })
      continue
    }
    if (theory + practice <= 0) {
      errors.push({
        file: 'subject.csv',
        rowNumber,
        field: 'theory/practice',
        code: 'ZERO_PERIODS',
        message: `Row ${rowNumber}: subject '${subject_id}' must have theory + practice > 0`,
      })
      continue
    }
    if (subjectById.has(subject_id)) {
      errors.push({
        file: 'subject.csv',
        rowNumber,
        field: 'subject_id',
        code: 'DUPLICATE_KEY',
        message: `Row ${rowNumber}: conflicting duplicate subject_id '${subject_id}'`,
      })
      continue
    }
    const item = {
      subject_id,
      subject_name,
      theory,
      practice,
      credit,
      total_periods: theory + practice,
    }
    subjectById.set(subject_id, item)
    subjects.push(item)
  }

  const timeslots = []
  const timeslotById = new Map()
  const timeslotByDayPeriod = new Map()
  for (const { rowNumber, data } of parsedTables.timeslot) {
    const { timeslot_id, day, start, end } = data
    const period = parsePosInt(data.period)
    if (!timeslot_id || !day || data.period === '' || !start || !end) {
      errors.push({
        file: 'timeslot.csv',
        rowNumber,
        field: 'timeslot',
        code: 'MISSING_VALUE',
        message: `Row ${rowNumber}: missing required timeslot field`,
      })
      continue
    }
    if (!VALID_DAYS.has(day)) {
      errors.push({
        file: 'timeslot.csv',
        rowNumber,
        field: 'day',
        code: 'INVALID_ENUM',
        message: `Row ${rowNumber}: day '${day}' must be Mon..Fri`,
      })
      continue
    }
    if (period === null || period < 1 || period > 10) {
      errors.push({
        file: 'timeslot.csv',
        rowNumber,
        field: 'period',
        code: 'INVALID_NUMBER',
        message: `Row ${rowNumber}: period '${data.period}' must be an integer between 1 and 10`,
      })
      continue
    }
    if (!TIME_RE.test(start) || !TIME_RE.test(end)) {
      errors.push({
        file: 'timeslot.csv',
        rowNumber,
        field: 'start/end',
        code: 'INVALID_TIME',
        message: `Row ${rowNumber}: start/end must be HH:MM`,
      })
      continue
    }
    if (timeslotById.has(timeslot_id)) {
      errors.push({
        file: 'timeslot.csv',
        rowNumber,
        field: 'timeslot_id',
        code: 'DUPLICATE_KEY',
        message: `Row ${rowNumber}: conflicting duplicate timeslot_id '${timeslot_id}'`,
      })
      continue
    }
    const dpKey = `${day}|${period}`
    if (timeslotByDayPeriod.has(dpKey)) {
      errors.push({
        file: 'timeslot.csv',
        rowNumber,
        field: 'day/period',
        code: 'DUPLICATE_SLOT',
        message: `Row ${rowNumber}: duplicate timeslot for ${day} period ${period}`,
      })
      continue
    }
    const item = { timeslot_id, day, period, start, end }
    timeslotById.set(timeslot_id, item)
    timeslotByDayPeriod.set(dpKey, item)
    timeslots.push(item)
  }

  // Sort canonical timeslots by day + period (never trust raw CSV row order!)
  timeslots.sort((a, b) => DAY_ORDER[a.day] - DAY_ORDER[b.day] || a.period - b.period)

  const teaches = []
  const teachPairs = new Set()
  for (const { rowNumber, data } of parsedTables.teach) {
    const { teacher_id, subject_id } = data
    if (!teacher_id || !subject_id) {
      errors.push({
        file: 'teach.csv',
        rowNumber,
        field: 'teach',
        code: 'MISSING_VALUE',
        message: `Row ${rowNumber}: missing teacher_id or subject_id`,
      })
      continue
    }
    if (!teacherById.has(teacher_id)) {
      errors.push({
        file: 'teach.csv',
        rowNumber,
        field: 'teacher_id',
        code: 'BROKEN_REFERENCE',
        message: `Row ${rowNumber}: teacher_id '${teacher_id}' not found in teacher.csv`,
      })
      continue
    }
    if (!subjectById.has(subject_id)) {
      errors.push({
        file: 'teach.csv',
        rowNumber,
        field: 'subject_id',
        code: 'BROKEN_REFERENCE',
        message: `Row ${rowNumber}: subject_id '${subject_id}' not found in subject.csv`,
      })
      continue
    }
    const pk = `${teacher_id}|${subject_id}`
    if (teachPairs.has(pk)) {
      errors.push({
        file: 'teach.csv',
        rowNumber,
        field: 'teacher_id/subject_id',
        code: 'DUPLICATE_KEY',
        message: `Row ${rowNumber}: duplicate teach pair (${teacher_id}, ${subject_id})`,
      })
      continue
    }
    teachPairs.add(pk)
    teaches.push({ teacher_id, subject_id })
  }

  const registers = []
  const registerPairs = new Set()
  for (const { rowNumber, data } of parsedTables.register) {
    const { group_id, subject_id } = data
    if (!group_id || !subject_id) {
      errors.push({
        file: 'register.csv',
        rowNumber,
        field: 'register',
        code: 'MISSING_VALUE',
        message: `Row ${rowNumber}: missing group_id or subject_id`,
      })
      continue
    }
    if (!groupById.has(group_id)) {
      errors.push({
        file: 'register.csv',
        rowNumber,
        field: 'group_id',
        code: 'BROKEN_REFERENCE',
        message: `Row ${rowNumber}: group_id '${group_id}' not found in student_group.csv`,
      })
      continue
    }
    if (!subjectById.has(subject_id)) {
      errors.push({
        file: 'register.csv',
        rowNumber,
        field: 'subject_id',
        code: 'BROKEN_REFERENCE',
        message: `Row ${rowNumber}: subject_id '${subject_id}' not found in subject.csv`,
      })
      continue
    }
    const pk = `${group_id}|${subject_id}`
    if (registerPairs.has(pk)) {
      errors.push({
        file: 'register.csv',
        rowNumber,
        field: 'group_id/subject_id',
        code: 'DUPLICATE_KEY',
        message: `Row ${rowNumber}: duplicate register pair (${group_id}, ${subject_id})`,
      })
      continue
    }
    registerPairs.add(pk)
    registers.push({ group_id, subject_id })
  }

  if (errors.length > 0) {
    return {
      ok: false,
      errors,
      warnings,
      cleansingLog,
      data: null,
      summary: null,
      diagnostics: null,
      cleanedCsvFiles: null,
    }
  }

  // 4. Compute Summary & Bottleneck Diagnostics (Data Auditor Agent!)
  const activeTimeslots = timeslots.filter((t) => t.period !== 5)
  const lunchTimeslots = timeslots.filter((t) => t.period === 5)
  const totalRequiredPeriods = registers.reduce(
    (sum, r) => sum + (subjectById.get(r.subject_id)?.total_periods || 0),
    0
  )
  const totalRoomSlotCapacity = rooms.length * activeTimeslots.length
  const estimatedRoomUtilizationPct =
    totalRoomSlotCapacity > 0
      ? Math.round((totalRequiredPeriods / totalRoomSlotCapacity) * 1000) / 10
      : 0

  const teachersBySubject = new Map()
  for (const t of teaches) {
    if (!teachersBySubject.has(t.subject_id)) teachersBySubject.set(t.subject_id, [])
    teachersBySubject.get(t.subject_id).push(t.teacher_id)
  }

  const bottlenecks = []
  const ruleReadiness = {
    A: { ready: true, notes: [] },
    B: { ready: true, notes: [] },
    C: { ready: true, notes: [] },
    D: { ready: true, notes: [] },
    E: { ready: true, notes: [] },
  }

  // Check every registered subject has >= 1 eligible teacher
  for (const r of registers) {
    const elig = teachersBySubject.get(r.subject_id) || []
    if (elig.length === 0) {
      bottlenecks.push({
        severity: 'critical',
        code: 'NO_ELIGIBLE_TEACHER',
        message: `Subject '${r.subject_id}' registered by '${r.group_id}' has 0 qualified teachers in teach.csv`,
      })
    }
  }

  // Room capacity pressure per group
  const maxGroupPeriodsPerWeek = 40 // 5 days * max 8 periods/day
  const periodsByGroup = new Map()
  for (const r of registers) {
    const p = subjectById.get(r.subject_id).total_periods
    periodsByGroup.set(r.group_id, (periodsByGroup.get(r.group_id) || 0) + p)
  }

  for (const g of studentGroups) {
    const gp = periodsByGroup.get(g.group_id) || 0
    if (gp > maxGroupPeriodsPerWeek) {
      bottlenecks.push({
        severity: 'critical',
        code: 'GROUP_WEEKLY_CAPACITY_EXCEEDED',
        message: `Group '${g.group_id}' requires ${gp} periods/week, exceeding max 40 periods (8/day × 5 days)`,
      })
    }

    const fitAny = rooms.filter((r) => r.capacity >= g.student_count)
    const fitTheory = fitAny.filter((r) => r.room_type === 'Theory')
    const fitLab = fitAny.filter((r) => r.room_type === 'Lab')

    if (fitAny.length === 0) {
      bottlenecks.push({
        severity: 'critical',
        code: 'NO_ROOM_FITS_GROUP',
        message: `Group '${g.group_id}' (${g.student_count} students) exceeds every room capacity`,
      })
    } else if (fitAny.length <= 2) {
      bottlenecks.push({
        severity: 'high',
        code: 'TIGHT_ROOM_CAPACITY',
        message: `Group '${g.group_id}' (${g.student_count} students) fits only ${fitAny.length} room(s): ${fitAny.map((r) => `${r.room_id}(${r.room_type}:${r.capacity})`).join(', ')}`,
      })
    }

    if (fitLab.length === 0) {
      const hasPractice = registers.some(
        (r) =>
          r.group_id === g.group_id &&
          r.subject_id !== 'HR01' &&
          r.subject_id !== 'ACT01' &&
          subjectById.get(r.subject_id).practice > 0
      )
      if (hasPractice) {
        ruleReadiness.A.ready = false
        ruleReadiness.A.notes.push(`Group ${g.group_id} (${g.student_count}) has no Lab room with enough capacity`)
      }
    }
    if (fitTheory.length === 0) {
      const hasTheoryOnly = registers.some(
        (r) =>
          r.group_id === g.group_id &&
          r.subject_id !== 'HR01' &&
          r.subject_id !== 'ACT01' &&
          subjectById.get(r.subject_id).practice === 0
      )
      if (hasTheoryOnly) {
        ruleReadiness.A.ready = false
        ruleReadiness.A.notes.push(`Group ${g.group_id} (${g.student_count}) has no Theory room with enough capacity`)
      }
    }

    // Rule C check: advisor can teach HR01
    const hasHR = registerPairs.has(`${g.group_id}|HR01`)
    if (hasHR && !teachPairs.has(`${g.advisor}|HR01`)) {
      ruleReadiness.C.ready = false
      ruleReadiness.C.notes.push(`Advisor '${g.advisor}' of group '${g.group_id}' is not authorized to teach HR01 in teach.csv`)
    }
  }

  // Rule D check: Wed 8 & 9 exist, enough rooms & ACT01 teachers for all ACT01 groups
  const actGroups = registers.filter((r) => r.subject_id === 'ACT01')
  const wed8 = timeslotByDayPeriod.get('Wed|8')
  const wed9 = timeslotByDayPeriod.get('Wed|9')
  const actTeachers = teachersBySubject.get('ACT01') || []
  if (actGroups.length > 0) {
    if (!wed8 || !wed9) {
      ruleReadiness.D.ready = false
      ruleReadiness.D.notes.push('Wed period 8 or 9 is missing from timeslot.csv')
    }
    if (actTeachers.length < actGroups.length) {
      ruleReadiness.D.ready = false
      ruleReadiness.D.notes.push(
        `ACT01 requires ${actGroups.length} concurrent teachers on Wed 8-9, but only ${actTeachers.length} can teach ACT01`
      )
    }
    if (rooms.length < actGroups.length) {
      ruleReadiness.D.ready = false
      ruleReadiness.D.notes.push(
        `ACT01 requires ${actGroups.length} concurrent rooms on Wed 8-9, but only ${rooms.length} rooms exist`
      )
    }
  }

  const data = {
    teachers,
    rooms,
    studentGroups,
    teaches,
    timeslots,
    registers,
    subjects,
  }

  const cleanedCsvFiles = {
    teacher: serializeCsv(INPUT_FILES[0].headers, teachers),
    room: serializeCsv(INPUT_FILES[1].headers, rooms),
    student_group: serializeCsv(INPUT_FILES[2].headers, studentGroups),
    teach: serializeCsv(INPUT_FILES[3].headers, teaches),
    timeslot: serializeCsv(INPUT_FILES[4].headers, timeslots),
    register: serializeCsv(INPUT_FILES[5].headers, registers),
    subject: serializeCsv(INPUT_FILES[6].headers, subjects),
  }

  const summary = {
    counts: {
      teachers: teachers.length,
      leaders: teachers.filter((t) => t.role === 'Leader').length,
      rooms: rooms.length,
      theoryRooms: rooms.filter((r) => r.room_type === 'Theory').length,
      labRooms: rooms.filter((r) => r.room_type === 'Lab').length,
      studentGroups: studentGroups.length,
      subjects: subjects.length,
      teaches: teaches.length,
      registers: registers.length,
      timeslotsTotal: timeslots.length,
      activeTimeslots: activeTimeslots.length,
      lunchTimeslots: lunchTimeslots.length,
    },
    rawRowCounts,
    cleansingCount: cleansingLog.length,
    totalRequiredPeriods,
    totalRoomSlotCapacity,
    estimatedRoomUtilizationPct,
    periodsByGroup: Object.fromEntries(
      studentGroups.map((g) => [g.group_id, periodsByGroup.get(g.group_id) || 0])
    ),
  }

  const diagnostics = {
    bottlenecks,
    ruleReadiness,
    warningCount: warnings.length,
    timeslotsWereShuffled: detectShuffledTimeslots(parsedTables.timeslot),
  }

  return {
    ok: true,
    errors: [],
    warnings,
    cleansingLog,
    data,
    summary,
    diagnostics,
    cleanedCsvFiles,
  }
}

function detectShuffledTimeslots(parsedTimeslotRows) {
  let prev = -1
  for (const { data } of parsedTimeslotRows) {
    const ord = (DAY_ORDER[data.day] || 99) * 100 + Number(data.period || 99)
    if (ord < prev) return true
    prev = ord
  }
  return false
}

export function serializeCleansingLogCsv(cleansingLog) {
  const headers = ['file', 'row_number', 'field', 'original_value', 'corrected_value', 'reason']
  const rows = (cleansingLog || []).map((entry) =>
    headers.map((h) => escapeCsvCell(entry[h] ?? '')).join(',')
  )
  return `${headers.join(',')}\n${rows.length ? `${rows.join('\n')}\n` : ''}`
}
