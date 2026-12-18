import { DATASET_ORDER, DATASET_SCHEMAS, DAY_ORDER } from './schemas.js'

const CANONICAL_ENUMS = {
  teacher: {
    role: {
      teacher: 'Teacher',
      leader: 'Leader',
    },
  },
  room: {
    room_type: {
      theory: 'Theory',
      lab: 'Lab',
    },
  },
  timeslot: {
    day: {
      mon: 'Mon',
      tue: 'Tue',
      wed: 'Wed',
      thu: 'Thu',
      fri: 'Fri',
    },
  },
}

function getCanonicalEnumValue(table, field, trimmedValue) {
  const map = CANONICAL_ENUMS[table]?.[field]
  if (!map || !trimmedValue) return null
  return map[trimmedValue.toLowerCase()] || null
}

function isCompletelyBlankRow(row, columns) {
  return columns.every((col) => String(row?.[col] ?? '').trim() === '')
}

function trimmedRowSignature(row, columns) {
  return columns.map((col) => String(row?.[col] ?? '').trim()).join('\u001F')
}

function isStrictInt(raw, { min = 0, max = 99999 } = {}) {
  const s = String(raw ?? '').trim()
  if (!/^\d+$/.test(s)) return false
  const n = Number(s)
  return n >= min && n <= max
}

function isStrictTime(raw) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(raw ?? '').trim())
}

function makeIssue({
  table,
  row,
  field,
  currentValue,
  code,
  category,
  fixType = null,
  suggestedValue = null,
  duplicateOfRow = null,
  rowSummary = '',
  messageTh,
  messageEn,
}) {
  return {
    id: `${table}:${row}:${field}:${code}:${String(currentValue ?? '')}`,
    table,
    row,
    field,
    currentValue: String(currentValue ?? ''),
    code,
    category, // 'auto' | 'manual'
    fixType, // 'trim' | 'delete_row' | null
    suggestedValue,
    duplicateOfRow,
    rowSummary,
    messageTh,
    messageEn,
  }
}

/**
 * Compute post-clean dataset summary & exact required periods from register.csv × (theory + practice)
 * per AI60-FINAL Section 4.4.
 */
export function computeDatasetSummary(datasets) {
  const teachers = datasets.teacher || []
  const rooms = datasets.room || []
  const groups = datasets.student_group || []
  const teaches = datasets.teach || []
  const timeslots = datasets.timeslot || []
  const registers = datasets.register || []
  const subjects = datasets.subject || []

  const subjectById = new Map(subjects.map((s) => [String(s.subject_id ?? '').trim(), s]))
  const groupById = new Map(groups.map((g) => [String(g.group_id ?? '').trim(), g]))

  const usableSlots = timeslots.filter((ts) => {
    const day = String(ts.day ?? '').trim()
    const p = Number(String(ts.period ?? '').trim())
    return DAY_ORDER.includes(day) && Number.isFinite(p) && p >= 1 && p <= 10 && p !== 5
  })

  const uniqueRegPairs = new Set()
  let totalRequiredPeriods = 0
  let totalTheoryPeriods = 0
  let totalPracticePeriods = 0
  const groupPeriods = new Map()

  for (const r of registers) {
    const gid = String(r.group_id ?? '').trim()
    const sid = String(r.subject_id ?? '').trim()
    if (!gid || !sid) continue
    const key = `${gid}::${sid}`
    if (uniqueRegPairs.has(key)) continue
    uniqueRegPairs.add(key)

    const subj = subjectById.get(sid)
    if (!subj) continue
    const th = Math.max(0, Number(String(subj.theory ?? '').trim()) || 0)
    const pr = Math.max(0, Number(String(subj.practice ?? '').trim()) || 0)
    const tot = th + pr
    totalTheoryPeriods += th
    totalPracticePeriods += pr
    totalRequiredPeriods += tot
    groupPeriods.set(gid, (groupPeriods.get(gid) || 0) + tot)
  }

  const perGroup = groups
    .map((g) => {
      const gid = String(g.group_id ?? '').trim()
      return {
        group_id: gid,
        group_name: String(g.group_name ?? '').trim(),
        student_count: Number(String(g.student_count ?? '').trim()) || 0,
        requiredPeriods: groupPeriods.get(gid) || 0,
      }
    })
    .filter((g) => g.group_id)
    .sort((a, b) => a.group_id.localeCompare(b.group_id))

  const theoryRooms = rooms.filter((r) => String(r.room_type ?? '').trim() === 'Theory').length
  const labRooms = rooms.filter((r) => String(r.room_type ?? '').trim() === 'Lab').length
  const leaderCount = teachers.filter((t) => String(t.role ?? '').trim() === 'Leader').length
  const maxRoomCapacity = rooms.reduce((acc, r) => Math.max(acc, Number(String(r.capacity ?? '').trim()) || 0), 0)
  const maxGroupSize = groups.reduce((acc, g) => Math.max(acc, Number(String(g.student_count ?? '').trim()) || 0), 0)

  return {
    counts: {
      teacher: teachers.length,
      leaders: leaderCount,
      room: rooms.length,
      theoryRooms,
      labRooms,
      student_group: groups.length,
      teach: teaches.length,
      timeslot: timeslots.length,
      usableSlots: usableSlots.length,
      register: uniqueRegPairs.size,
      subject: subjects.length,
    },
    totalRequiredPeriods,
    totalTheoryPeriods,
    totalPracticePeriods,
    totalTeacherCapacity: teachers.length * 26,
    totalRoomSlotCapacity: rooms.length * usableSlots.length,
    maxRoomCapacity,
    maxGroupSize,
    groupCountWithOver40: perGroup.filter((g) => g.requiredPeriods > 40).length,
    perGroup,
    hasGroups: groupById.size > 0,
  }
}

/**
 * Validate all 7 AI60-FINAL CSV tables strictly following Competition Rules 4.1–4.4.
 * ONLY leading/trailing whitespace trimming, blank rows, and exact duplicates (after trim)
 * are marked auto-fixable. Every factual error/missing value/conflict remains Manual/Report-only.
 */
export function validateDatasets(datasets) {
  const issues = []
  const byTable = {}
  for (const key of DATASET_ORDER) byTable[key] = []

  const push = (issue) => {
    issues.push(issue)
    byTable[issue.table].push(issue)
  }

  const pkSets = {}
  const trimmedByTable = {}

  // Pass 1: Whitespace detection, blank rows, exact duplicates (after trim), PKs, field formats
  for (const key of DATASET_ORDER) {
    const schema = DATASET_SCHEMAS[key]
    const rows = datasets[key] || []
    const seenExact = new Map()
    const seenPk = new Map()
    const seenComposite = new Map()
    pkSets[key] = new Set()
    trimmedByTable[key] = []

    rows.forEach((row, rowIndex) => {
      // 1a. Blank row -> safely auto-deletable
      if (isCompletelyBlankRow(row, schema.columns)) {
        push(
          makeIssue({
            table: key,
            row: rowIndex,
            field: schema.columns[0],
            currentValue: '',
            code: 'BLANK_ROW',
            category: 'auto',
            fixType: 'delete_row',
            messageTh: `แถวที่ ${rowIndex + 1} เป็นแถวว่างทั้งหมด สามารถลบออกอัตโนมัติได้`,
            messageEn: `Row ${rowIndex + 1} is completely blank and can be safely removed.`,
          }),
        )
        return
      }

      // 1b. Leading/trailing whitespace & standard enum casing -> safely auto-fixable
      const trimmedRow = {}
      for (const col of schema.columns) {
        const rawVal = String(row?.[col] ?? '')
        const cleanVal = rawVal.trim()
        const canonicalEnum = getCanonicalEnumValue(key, col, cleanVal)
        const needsTrim = rawVal !== cleanVal
        const needsCaseFix = Boolean(canonicalEnum && canonicalEnum !== cleanVal)
        trimmedRow[col] = canonicalEnum || cleanVal

        if (needsCaseFix) {
          push(
            makeIssue({
              table: key,
              row: rowIndex,
              field: col,
              currentValue: rawVal,
              code: 'NORMALIZE_ENUM_CASE',
              category: 'auto',
              fixType: 'replace',
              suggestedValue: canonicalEnum,
              messageTh: needsTrim
                ? `ตัดช่องว่างและปรับตัวพิมพ์ใหญ่–เล็กให้ตรงมาตรฐาน (${canonicalEnum})`
                : `ปรับตัวพิมพ์ใหญ่–เล็กให้ตรงมาตรฐาน (${canonicalEnum})`,
              messageEn: needsTrim
                ? `Trim spaces and normalize standard casing to "${canonicalEnum}".`
                : `Normalize standard casing to "${canonicalEnum}".`,
            }),
          )
        } else if (needsTrim) {
          push(
            makeIssue({
              table: key,
              row: rowIndex,
              field: col,
              currentValue: rawVal,
              code: 'TRIM_WHITESPACE',
              category: 'auto',
              fixType: 'trim',
              suggestedValue: cleanVal,
              messageTh: `พบช่องว่างส่วนเกินหน้า/หลังในคอลัมน์ ${col} — สามารถตัดช่องว่างออกอัตโนมัติได้`,
              messageEn: `Extra leading/trailing spaces in ${col} — can be trimmed automatically.`,
            }),
          )
        }
      }
      trimmedByTable[key].push({ rowIndex, row: trimmedRow })

      // 1c. Exact duplicate row (identical across all columns after trim) -> safely auto-deletable
      const sig = trimmedRowSignature(trimmedRow, schema.columns)
      if (seenExact.has(sig)) {
        const firstIdx = seenExact.get(sig)
        const previewValues = schema.columns.map((c) => trimmedRow[c]).filter(Boolean).join(' • ')
        push(
          makeIssue({
            table: key,
            row: rowIndex,
            field: schema.primaryKey || schema.columns[0],
            currentValue: trimmedRow[schema.primaryKey || schema.columns[0]],
            code: 'EXACT_DUPLICATE_ROW',
            category: 'auto',
            fixType: 'delete_row',
            duplicateOfRow: firstIdx + 1,
            rowSummary: previewValues,
            messageTh: `หลังตัดช่องว่างแล้ว ข้อมูลทุกช่องตรงกับแถวที่ ${firstIdx + 1}`,
            messageEn: `All values match row ${firstIdx + 1} after trimming.`,
          }),
        )
        return
      }
      seenExact.set(sig, rowIndex)

      // 1d. Primary key / composite key checks
      if (schema.primaryKey) {
        const pkField = schema.primaryKey
        const pkVal = trimmedRow[pkField]
        if (!pkVal) {
          push(
            makeIssue({
              table: key,
              row: rowIndex,
              field: pkField,
              currentValue: pkVal,
              code: 'MISSING_PK',
              category: 'manual',
              messageTh: `แถวที่ ${rowIndex + 1} ขาดรหัสหลัก (${pkField}) — กรุณากรอกข้อมูลให้ครบ`,
              messageEn: `Row ${rowIndex + 1} is missing primary key (${pkField}) — please fill in manually.`,
            }),
          )
        } else if (seenPk.has(pkVal)) {
          push(
            makeIssue({
              table: key,
              row: rowIndex,
              field: pkField,
              currentValue: pkVal,
              code: 'CONFLICTING_DUPLICATE_PK',
              category: 'manual',
              messageTh: `รหัสหลัก "${pkVal}" ซ้ำกับแถวที่ ${seenPk.get(pkVal) + 1} แต่รายละเอียดอื่นต่างกัน — กรุณาตรวจสอบและแก้ไขด้วยตนเอง`,
              messageEn: `Duplicate key "${pkVal}" conflicts with row ${seenPk.get(pkVal) + 1} — please review manually.`,
            }),
          )
        } else {
          seenPk.set(pkVal, rowIndex)
          pkSets[key].add(pkVal)
        }
      }

      if (schema.compositeKey) {
        const compKey = schema.compositeKey.map((c) => trimmedRow[c]).join('::')
        if (seenComposite.has(compKey)) {
          push(
            makeIssue({
              table: key,
              row: rowIndex,
              field: schema.compositeKey[0],
              currentValue: compKey,
              code: 'DUPLICATE_COMPOSITE_KEY',
              category: 'manual',
              messageTh: `คู่คีย์ "${compKey}" ซ้ำกันในแถวที่ ${rowIndex + 1}`,
              messageEn: `Duplicate composite pair "${compKey}" at row ${rowIndex + 1}.`,
            }),
          )
        } else {
          seenComposite.set(compKey, rowIndex)
        }
      }

      // 1e. Per-table value & range validation (NEVER auto-guessed per Rule 4.3)
      if (key === 'teacher') {
        if (!trimmedRow.teacher_name) {
          push(
            makeIssue({
              table: key,
              row: rowIndex,
              field: 'teacher_name',
              currentValue: trimmedRow.teacher_name,
              code: 'REQUIRED_EMPTY',
              category: 'manual',
              messageTh: `แถวที่ ${rowIndex + 1} ไม่มีชื่อครู (teacher_name)`,
              messageEn: `Row ${rowIndex + 1} is missing teacher_name.`,
            }),
          )
        }
        if (trimmedRow.role !== 'Teacher' && trimmedRow.role !== 'Leader') {
          push(
            makeIssue({
              table: key,
              row: rowIndex,
              field: 'role',
              currentValue: trimmedRow.role,
              code: 'INVALID_ENUM',
              category: 'manual',
              messageTh: `ตำแหน่ง "${trimmedRow.role}" ต้องเป็น Teacher หรือ Leader เท่านั้น`,
              messageEn: `Role "${trimmedRow.role}" must be Teacher or Leader.`,
            }),
          )
        }
      }

      if (key === 'room') {
        if (!trimmedRow.room_name) {
          push(
            makeIssue({
              table: key,
              row: rowIndex,
              field: 'room_name',
              currentValue: trimmedRow.room_name,
              code: 'REQUIRED_EMPTY',
              category: 'manual',
              messageTh: `แถวที่ ${rowIndex + 1} ไม่มีชื่อห้อง (room_name)`,
              messageEn: `Row ${rowIndex + 1} is missing room_name.`,
            }),
          )
        }
        if (trimmedRow.room_type !== 'Theory' && trimmedRow.room_type !== 'Lab') {
          push(
            makeIssue({
              table: key,
              row: rowIndex,
              field: 'room_type',
              currentValue: trimmedRow.room_type,
              code: 'INVALID_ENUM',
              category: 'manual',
              messageTh: `ประเภทห้อง "${trimmedRow.room_type}" ต้องเป็น Theory หรือ Lab`,
              messageEn: `Room type "${trimmedRow.room_type}" must be Theory or Lab.`,
            }),
          )
        }
        if (!isStrictInt(trimmedRow.capacity, { min: 1, max: 1000 })) {
          push(
            makeIssue({
              table: key,
              row: rowIndex,
              field: 'capacity',
              currentValue: trimmedRow.capacity,
              code: 'INVALID_INT',
              category: 'manual',
              messageTh: `ความจุห้อง "${trimmedRow.capacity}" ต้องเป็นจำนวนเต็มบวก`,
              messageEn: `Capacity "${trimmedRow.capacity}" must be a positive integer.`,
            }),
          )
        }
      }

      if (key === 'student_group') {
        if (!trimmedRow.group_name) {
          push(
            makeIssue({
              table: key,
              row: rowIndex,
              field: 'group_name',
              currentValue: trimmedRow.group_name,
              code: 'REQUIRED_EMPTY',
              category: 'manual',
              messageTh: `แถวที่ ${rowIndex + 1} ไม่มีชื่อกลุ่มเรียน`,
              messageEn: `Row ${rowIndex + 1} is missing group_name.`,
            }),
          )
        }
        if (!isStrictInt(trimmedRow.student_count, { min: 1, max: 500 })) {
          push(
            makeIssue({
              table: key,
              row: rowIndex,
              field: 'student_count',
              currentValue: trimmedRow.student_count,
              code: 'INVALID_INT',
              category: 'manual',
              messageTh: `จำนวนนักศึกษา "${trimmedRow.student_count}" ต้องเป็นจำนวนเต็มบวก`,
              messageEn: `Student count "${trimmedRow.student_count}" must be a positive integer.`,
            }),
          )
        }
        if (!trimmedRow.advisor) {
          push(
            makeIssue({
              table: key,
              row: rowIndex,
              field: 'advisor',
              currentValue: trimmedRow.advisor,
              code: 'REQUIRED_EMPTY',
              category: 'manual',
              messageTh: `แถวที่ ${rowIndex + 1} ไม่ได้ระบุรหัสครูที่ปรึกษา (advisor)`,
              messageEn: `Row ${rowIndex + 1} is missing advisor teacher_id.`,
            }),
          )
        }
      }

      if (key === 'subject') {
        if (!trimmedRow.subject_name) {
          push(
            makeIssue({
              table: key,
              row: rowIndex,
              field: 'subject_name',
              currentValue: trimmedRow.subject_name,
              code: 'REQUIRED_EMPTY',
              category: 'manual',
              messageTh: `แถวที่ ${rowIndex + 1} ไม่มีชื่อรายวิชา`,
              messageEn: `Row ${rowIndex + 1} is missing subject_name.`,
            }),
          )
        }
        for (const numCol of ['theory', 'practice', 'credit']) {
          if (!isStrictInt(trimmedRow[numCol], { min: 0, max: 20 })) {
            push(
              makeIssue({
                table: key,
                row: rowIndex,
                field: numCol,
                currentValue: trimmedRow[numCol],
                code: 'INVALID_INT',
                category: 'manual',
                messageTh: `คอลัมน์ ${numCol} ("${trimmedRow[numCol]}") ต้องเป็นจำนวนเต็มไม่ติดลบ`,
                messageEn: `Field ${numCol} ("${trimmedRow[numCol]}") must be a non-negative integer.`,
              }),
            )
          }
        }
        if (
          isStrictInt(trimmedRow.theory, { min: 0, max: 20 }) &&
          isStrictInt(trimmedRow.practice, { min: 0, max: 20 }) &&
          Number(trimmedRow.theory) + Number(trimmedRow.practice) <= 0
        ) {
          push(
            makeIssue({
              table: key,
              row: rowIndex,
              field: 'theory',
              currentValue: '0',
              code: 'ZERO_TOTAL_PERIODS',
              category: 'manual',
              messageTh: `รายวิชา ${trimmedRow.subject_id} มีจำนวนคาบ theory + practice เท่ากับ 0`,
              messageEn: `Subject ${trimmedRow.subject_id} has 0 total theory + practice periods.`,
            }),
          )
        }
      }

      if (key === 'timeslot') {
        if (!DAY_ORDER.includes(trimmedRow.day)) {
          push(
            makeIssue({
              table: key,
              row: rowIndex,
              field: 'day',
              currentValue: trimmedRow.day,
              code: 'INVALID_DAY',
              category: 'manual',
              messageTh: `วัน "${trimmedRow.day}" ต้องเป็น Mon, Tue, Wed, Thu หรือ Fri`,
              messageEn: `Day "${trimmedRow.day}" must be Mon–Fri.`,
            }),
          )
        }
        if (!isStrictInt(trimmedRow.period, { min: 1, max: 10 })) {
          push(
            makeIssue({
              table: key,
              row: rowIndex,
              field: 'period',
              currentValue: trimmedRow.period,
              code: 'INVALID_PERIOD',
              category: 'manual',
              messageTh: `คาบที่ "${trimmedRow.period}" ต้องเป็นเลข 1–10`,
              messageEn: `Period "${trimmedRow.period}" must be an integer 1–10.`,
            }),
          )
        }
        for (const tField of ['start', 'end']) {
          if (!isStrictTime(trimmedRow[tField])) {
            push(
              makeIssue({
                table: key,
                row: rowIndex,
                field: tField,
                currentValue: trimmedRow[tField],
                code: 'INVALID_TIME',
                category: 'manual',
                messageTh: `เวลา (${tField}) "${trimmedRow[tField]}" ต้องอยู่ในรูปแบบ HH:MM`,
                messageEn: `Time (${tField}) "${trimmedRow[tField]}" must be HH:MM.`,
              }),
            )
          }
        }
      }
    })
  }

  // Check duplicate (day, period) pairs in timeslot.csv
  const seenDayPeriod = new Map()
  for (const { rowIndex, row } of trimmedByTable.timeslot) {
    if (!row.day || !row.period) continue
    const dp = `${row.day}:${row.period}`
    if (seenDayPeriod.has(dp)) {
      push(
        makeIssue({
          table: 'timeslot',
          row: rowIndex,
          field: 'period',
          currentValue: dp,
          code: 'DUPLICATE_DAY_PERIOD',
          category: 'manual',
          messageTh: `วันและคาบ ${dp} ซ้ำกับแถวที่ ${seenDayPeriod.get(dp) + 1}`,
          messageEn: `Duplicate day-period slot ${dp} (conflicts with row ${seenDayPeriod.get(dp) + 1}).`,
        }),
      )
    } else {
      seenDayPeriod.set(dp, rowIndex)
    }
  }

  // Pass 2: Cross-file Foreign Key Checks (strictly using trimmed values)
  // student_group.advisor -> teacher.teacher_id
  for (const { rowIndex, row } of trimmedByTable.student_group) {
    if (row.advisor && !pkSets.teacher.has(row.advisor)) {
      push(
        makeIssue({
          table: 'student_group',
          row: rowIndex,
          field: 'advisor',
          currentValue: row.advisor,
          code: 'MISSING_FK',
          category: 'manual',
          messageTh: `รหัสครูที่ปรึกษา "${row.advisor}" ไม่พบใน teacher.csv`,
          messageEn: `Advisor "${row.advisor}" does not exist in teacher.csv.`,
        }),
      )
    }
  }

  // teach.teacher_id -> teacher, teach.subject_id -> subject
  const teachEligibleBySubject = new Map()
  for (const { rowIndex, row } of trimmedByTable.teach) {
    if (!row.teacher_id || !pkSets.teacher.has(row.teacher_id)) {
      push(
        makeIssue({
          table: 'teach',
          row: rowIndex,
          field: 'teacher_id',
          currentValue: row.teacher_id,
          code: 'MISSING_FK',
          category: 'manual',
          messageTh: `รหัสครู "${row.teacher_id}" ใน teach.csv ไม่พบใน teacher.csv`,
          messageEn: `Teacher ID "${row.teacher_id}" in teach.csv not found in teacher.csv.`,
        }),
      )
    }
    if (!row.subject_id || !pkSets.subject.has(row.subject_id)) {
      push(
        makeIssue({
          table: 'teach',
          row: rowIndex,
          field: 'subject_id',
          currentValue: row.subject_id,
          code: 'MISSING_FK',
          category: 'manual',
          messageTh: `รหัสวิชา "${row.subject_id}" ใน teach.csv ไม่พบใน subject.csv`,
          messageEn: `Subject ID "${row.subject_id}" in teach.csv not found in subject.csv.`,
        }),
      )
    }
    if (row.teacher_id && row.subject_id) {
      if (!teachEligibleBySubject.has(row.subject_id)) teachEligibleBySubject.set(row.subject_id, new Set())
      teachEligibleBySubject.get(row.subject_id).add(row.teacher_id)
    }
  }

  // register.group_id -> student_group, register.subject_id -> subject, plus teacher eligibility check
  for (const { rowIndex, row } of trimmedByTable.register) {
    if (!row.group_id || !pkSets.student_group.has(row.group_id)) {
      push(
        makeIssue({
          table: 'register',
          row: rowIndex,
          field: 'group_id',
          currentValue: row.group_id,
          code: 'MISSING_FK',
          category: 'manual',
          messageTh: `รหัสกลุ่ม "${row.group_id}" ใน register.csv ไม่พบใน student_group.csv`,
          messageEn: `Group ID "${row.group_id}" in register.csv not found in student_group.csv.`,
        }),
      )
    }
    if (!row.subject_id || !pkSets.subject.has(row.subject_id)) {
      push(
        makeIssue({
          table: 'register',
          row: rowIndex,
          field: 'subject_id',
          currentValue: row.subject_id,
          code: 'MISSING_FK',
          category: 'manual',
          messageTh: `รหัสวิชา "${row.subject_id}" ใน register.csv ไม่พบใน subject.csv`,
          messageEn: `Subject ID "${row.subject_id}" in register.csv not found in subject.csv.`,
        }),
      )
    } else if (
      trimmedByTable.teach.length > 0 &&
      (!teachEligibleBySubject.has(row.subject_id) || teachEligibleBySubject.get(row.subject_id).size === 0)
    ) {
      push(
        makeIssue({
          table: 'register',
          row: rowIndex,
          field: 'subject_id',
          currentValue: row.subject_id,
          code: 'NO_ELIGIBLE_TEACHER',
          category: 'manual',
          messageTh: `รายวิชา "${row.subject_id}" ที่ลงทะเบียนไม่มีครูที่มีสิทธิ์สอนใน teach.csv`,
          messageEn: `Registered subject "${row.subject_id}" has no eligible teacher in teach.csv.`,
        }),
      )
    }
  }

  // Pass 3: Domain Feasibility Pre-Checks (Report-Only, Never Auto-Modified)
  const summary = computeDatasetSummary(datasets)
  if (summary.counts.room > 0) {
    for (const { rowIndex, row } of trimmedByTable.student_group) {
      const cnt = Number(row.student_count)
      if (Number.isFinite(cnt) && cnt > summary.maxRoomCapacity) {
        push(
          makeIssue({
            table: 'student_group',
            row: rowIndex,
            field: 'student_count',
            currentValue: row.student_count,
            code: 'EXCEEDS_MAX_ROOM_CAPACITY',
            category: 'manual',
            messageTh: `กลุ่ม ${row.group_id} มีนักศึกษา ${cnt} คน มากกว่าความจุห้องใหญ่ที่สุด (${summary.maxRoomCapacity} ที่นั่ง)`,
            messageEn: `Group ${row.group_id} (${cnt} students) exceeds maximum room capacity (${summary.maxRoomCapacity}).`,
          }),
        )
      }
    }
  }

  if (summary.counts.usableSlots > 0) {
    for (const grp of summary.perGroup) {
      const cap = Math.min(summary.counts.usableSlots, 40) // H3: max 8 periods/day × 5 days = 40
      if (grp.requiredPeriods > cap) {
        const found = trimmedByTable.student_group.find((x) => x.row.group_id === grp.group_id)
        push(
          makeIssue({
            table: 'student_group',
            row: found ? found.rowIndex : 0,
            field: 'group_id',
            currentValue: grp.group_id,
            code: 'FEASIBILITY_GROUP_OVERLOAD',
            category: 'manual',
            messageTh: `กลุ่ม ${grp.group_id} ลงทะเบียนรวม ${grp.requiredPeriods} คาบ เกินเพดานที่เป็นไปได้ (${cap} คาบ/สัปดาห์)`,
            messageEn: `Group ${grp.group_id} requires ${grp.requiredPeriods} periods, exceeding feasible weekly limit (${cap}).`,
          }),
        )
      }
    }
  }

  const autoIssues = issues.filter((i) => i.category === 'auto')
  const manualIssues = issues.filter((i) => i.category === 'manual')

  return {
    issues,
    byTable,
    autoIssues,
    manualIssues,
    totalCount: issues.length,
    autoCount: autoIssues.length,
    manualCount: manualIssues.length,
    summary,
  }
}
