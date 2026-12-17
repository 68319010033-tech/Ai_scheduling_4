import { DATASET_ORDER, DATASET_SCHEMAS, DAY_ORDER } from './schemas.js'

const THAI_DIGIT_MAP = {
  '๐': '0',
  '๑': '1',
  '๒': '2',
  '๓': '3',
  '๔': '4',
  '๕': '5',
  '๖': '6',
  '๗': '7',
  '๘': '8',
  '๙': '9',
}

const SPELLED_NUMBER_MAP = {
  zero: '0',
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
  ten: '10',
  ศูนย์: '0',
  หนึ่ง: '1',
  สอง: '2',
  สาม: '3',
  สี่: '4',
  ห้า: '5',
  หก: '6',
  เจ็ด: '7',
  แปด: '8',
  เก้า: '9',
  สิบ: '10',
}

const DAY_ALIAS_MAP = {
  mon: 'Mon',
  monday: 'Mon',
  จันทร์: 'Mon',
  วันจันทร์: 'Mon',
  'จ.': 'Mon',
  tue: 'Tue',
  tues: 'Tue',
  tuesday: 'Tue',
  อังคาร: 'Tue',
  วันอังคาร: 'Tue',
  'อ.': 'Tue',
  wed: 'Wed',
  wednesday: 'Wed',
  พุธ: 'Wed',
  วันพุธ: 'Wed',
  'พ.': 'Wed',
  thu: 'Thu',
  thur: 'Thu',
  thurs: 'Thu',
  thursday: 'Thu',
  พฤหัสบดี: 'Thu',
  วันพฤหัสบดี: 'Thu',
  พฤหัส: 'Thu',
  'พฤ.': 'Thu',
  fri: 'Fri',
  friday: 'Fri',
  ศุกร์: 'Fri',
  วันศุกร์: 'Fri',
  'ศ.': 'Fri',
}

const ROLE_ALIAS_MAP = {
  teacher: 'Teacher',
  instructor: 'Teacher',
  lecturer: 'Teacher',
  ครู: 'Teacher',
  ครูผู้สอน: 'Teacher',
  อาจารย์: 'Teacher',
  ผู้สอน: 'Teacher',
  leader: 'Leader',
  head: 'Leader',
  chair: 'Leader',
  หัวหน้า: 'Leader',
  หัวหน้าแผนก: 'Leader',
}

const ROOM_TYPE_ALIAS_MAP = {
  theory: 'Theory',
  lecture: 'Theory',
  classroom: 'Theory',
  ทฤษฎี: 'Theory',
  ห้องบรรยาย: 'Theory',
  ห้องเรียนปกติ: 'Theory',
  lab: 'Lab',
  laboratory: 'Lab',
  practice: 'Lab',
  computer: 'Lab',
  ปฏิบัติ: 'Lab',
  ปฏิบัติการ: 'Lab',
  ห้องปฏิบัติการ: 'Lab',
}

function replaceThaiDigits(str) {
  return String(str ?? '').replace(/[๐-๙]/g, (d) => THAI_DIGIT_MAP[d] ?? d)
}

function normalizeIdKey(str) {
  return String(str ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s_]+/g, '-')
}

function isCompletelyBlankRow(row, columns) {
  return columns.every((col) => String(row?.[col] ?? '').trim() === '')
}

function rowSignature(row, columns) {
  return columns.map((col) => String(row?.[col] ?? '').trim()).join('\u001F')
}

/**
 * Try to parse an unambiguous integer suggestion from Thai digits, trailing units,
 * .0 decimals, or spelled-out digits. Never guesses negative or non-numeric garbage.
 */
function suggestCleanInteger(raw, { min = 0, max = 9999 } = {}) {
  const original = String(raw ?? '').trim()
  if (!original) return null

  const lower = original.toLowerCase()
  if (SPELLED_NUMBER_MAP[lower] !== undefined) {
    const val = Number(SPELLED_NUMBER_MAP[lower])
    if (val >= min && val <= max) return String(val)
    return null
  }

  let candidate = replaceThaiDigits(original).trim()
  // Remove unambiguous trailing units such as คน, ที่นั่ง, คาบ, ชม., hrs, students, seats
  candidate = candidate
    .replace(/\s*(คน|ที่นั่ง|คาบ|ชม\.?|ชั่วโมง|students?|seats?|hrs?|hours?|periods?)$/i, '')
    .trim()

  if (/^\d+\.0+$/.test(candidate)) {
    candidate = candidate.split('.')[0]
  }

  if (/^\d+$/.test(candidate)) {
    const val = Number(candidate)
    if (val >= min && val <= max && candidate !== original) {
      return String(val)
    }
  }
  return null
}

/**
 * Normalize unambiguous time strings like "8.00 น.", "8:0", "09:00:00", "13.30" -> "HH:MM".
 */
function suggestCleanTime(raw) {
  const original = String(raw ?? '').trim()
  if (!original) return null
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(original)) return null

  const cleaned = replaceThaiDigits(original)
    .replace(/\s*(น\.?|นาฬิกา)$/i, '')
    .trim()

  const match = cleaned.match(/^(\d{1,2})[:.](\d{1,2})(?::(\d{2}))?$/)
  if (!match) return null

  const hh = Number(match[1])
  const mm = Number(match[2])
  const ss = match[3] !== undefined ? Number(match[3]) : 0
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59 || ss < 0 || ss > 59) return null

  const formatted = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
  return formatted !== original ? formatted : null
}

function isValidStrictInteger(raw, { min = 0, max = 9999 } = {}) {
  const str = String(raw ?? '').trim()
  if (!/^\d+$/.test(str)) return false
  const n = Number(str)
  return n >= min && n <= max
}

function isValidStrictTime(raw) {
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
    fixType, // 'pk' | 'cell' | 'delete_row' | null
    suggestedValue,
    messageTh,
    messageEn,
  }
}

/**
 * Validate all 6 datasets in real time.
 * Strictly separates safely auto-fixable issues from manual-review issues.
 */
export function validateDatasets(datasets) {
  const issues = []
  const byTable = {}
  for (const key of DATASET_ORDER) byTable[key] = []

  const push = (issue) => {
    issues.push(issue)
    byTable[issue.table].push(issue)
  }

  // Collect exact child references from teach.csv to detect safe PK casing/separator fixes
  const teachRows = datasets.teach || []
  const childRefs = {
    student_group: new Set(teachRows.map((r) => String(r.group_id ?? '').trim()).filter(Boolean)),
    subject: new Set(teachRows.map((r) => String(r.subject_id ?? '').trim()).filter(Boolean)),
    teacher: new Set(teachRows.map((r) => String(r.teacher_id ?? '').trim()).filter(Boolean)),
  }

  // Pass 1: Blank rows, exact duplicates, primary key uniqueness, and per-table field checks
  const pkSets = {}

  for (const key of DATASET_ORDER) {
    const schema = DATASET_SCHEMAS[key]
    const rows = datasets[key] || []
    const seenExact = new Map()
    const seenPk = new Map()
    pkSets[key] = new Set()

    rows.forEach((row, rowIndex) => {
      // 1a. Completely blank row -> safely auto-deletable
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
            messageEn: `Row ${rowIndex + 1} is completely blank and can be safely deleted.`,
          }),
        )
        return
      }

      // 1b. Exact duplicate row (100% identical across all columns) -> safely auto-deletable
      const sig = rowSignature(row, schema.columns)
      if (seenExact.has(sig)) {
        const firstRow = seenExact.get(sig)
        push(
          makeIssue({
            table: key,
            row: rowIndex,
            field: schema.primaryKey || schema.columns[0],
            currentValue: row[schema.primaryKey || schema.columns[0]],
            code: 'EXACT_DUPLICATE_ROW',
            category: 'auto',
            fixType: 'delete_row',
            messageTh: `แถวที่ ${rowIndex + 1} ซ้ำกับแถวที่ ${firstRow + 1} ทุกคอลัมน์ สามารถลบออกอัตโนมัติได้`,
            messageEn: `Row ${rowIndex + 1} is an exact duplicate of row ${firstRow + 1} and can be safely deleted.`,
          }),
        )
        return
      }
      seenExact.set(sig, rowIndex)

      // 1c. Primary Key check & safe PK typo matching child references
      if (schema.primaryKey) {
        const pkField = schema.primaryKey
        const pkVal = String(row[pkField] ?? '').trim()

        if (!pkVal) {
          push(
            makeIssue({
              table: key,
              row: rowIndex,
              field: pkField,
              currentValue: pkVal,
              code: 'MISSING_PK',
              category: 'manual',
              messageTh: `แถวที่ ${rowIndex + 1} ไม่มีค่ารหัสหลัก (${pkField}) กรุณากรอกด้วยตนเอง`,
              messageEn: `Row ${rowIndex + 1} is missing primary key (${pkField}). Manual entry required.`,
            }),
          )
        } else {
          // Check safe PK casing/separator fix against child references (never downgrade uppercase child ref to lowercase parent)
          if (childRefs[key]) {
            const normPk = normalizeIdKey(pkVal)
            const matchingChildRefs = [...childRefs[key]].filter(
              (ref) => ref !== pkVal && normalizeIdKey(ref) === normPk,
            )
            if (matchingChildRefs.length === 1) {
              const target = matchingChildRefs[0]
              const wouldDowngradeCase = pkVal === pkVal.toUpperCase() && target !== target.toUpperCase()
              if (!wouldDowngradeCase) {
                push(
                  makeIssue({
                    table: key,
                    row: rowIndex,
                    field: pkField,
                    currentValue: pkVal,
                    code: 'PK_FORMAT_TYPO',
                    category: 'auto',
                    fixType: 'pk',
                    suggestedValue: target,
                    messageTh: `รหัสหลัก "${pkVal}" รูปแบบ/ตัวพิมพ์ไม่ตรงกับตารางอ้างอิง แก้เป็น "${target}" ได้อัตโนมัติ`,
                    messageEn: `Primary key "${pkVal}" casing/separator differs from child references; safe fix to "${target}".`,
                  }),
                )
              }
            }
          }

          if (seenPk.has(pkVal)) {
            const prevIdx = seenPk.get(pkVal)
            push(
              makeIssue({
                table: key,
                row: rowIndex,
                field: pkField,
                currentValue: pkVal,
                code: 'CONFLICTING_DUPLICATE_PK',
                category: 'manual',
                messageTh: `รหัส "${pkVal}" ซ้ำกับแถวที่ ${prevIdx + 1} แต่ข้อมูลคอลัมน์อื่นขัดแย้งกัน ห้ามเดาอัตโนมัติ`,
                messageEn: `Duplicate key "${pkVal}" (conflicts with row ${prevIdx + 1}) with differing fields. Manual review required.`,
              }),
            )
          } else {
            seenPk.set(pkVal, rowIndex)
            pkSets[key].add(pkVal)
          }
        }
      }

      // 1d. Table-specific field validation
      if (key === 'student_group') {
        if (!String(row.group_name ?? '').trim()) {
          push(
            makeIssue({
              table: key,
              row: rowIndex,
              field: 'group_name',
              currentValue: row.group_name,
              code: 'REQUIRED_EMPTY',
              category: 'manual',
              messageTh: `แถวที่ ${rowIndex + 1} ยังไม่ได้ระบุชื่อกลุ่มเรียน`,
              messageEn: `Row ${rowIndex + 1} is missing group name.`,
            }),
          )
        }
        if (!isValidStrictInteger(row.student_count, { min: 1, max: 200 })) {
          const suggested = suggestCleanInteger(row.student_count, { min: 1, max: 200 })
          if (suggested) {
            push(
              makeIssue({
                table: key,
                row: rowIndex,
                field: 'student_count',
                currentValue: row.student_count,
                code: 'CLEANABLE_INT',
                category: 'auto',
                fixType: 'cell',
                suggestedValue: suggested,
                messageTh: `จำนวนนักเรียน "${row.student_count}" มีหน่วยหรือรูปแบบตัวเลขพิเศษ แก้เป็น "${suggested}" ได้`,
                messageEn: `Student count "${row.student_count}" can be safely normalized to "${suggested}".`,
              }),
            )
          } else {
            push(
              makeIssue({
                table: key,
                row: rowIndex,
                field: 'student_count',
                currentValue: row.student_count,
                code: 'INVALID_INT',
                category: 'manual',
                messageTh: `จำนวนนักเรียน "${row.student_count}" ไม่ถูกต้อง (ต้องเป็นจำนวนเต็ม 1–200)`,
                messageEn: `Student count "${row.student_count}" is invalid (must be integer 1–200).`,
              }),
            )
          }
        }
      }

      if (key === 'teacher') {
        if (!String(row.teacher_name ?? '').trim()) {
          push(
            makeIssue({
              table: key,
              row: rowIndex,
              field: 'teacher_name',
              currentValue: row.teacher_name,
              code: 'REQUIRED_EMPTY',
              category: 'manual',
              messageTh: `แถวที่ ${rowIndex + 1} ยังไม่ได้ระบุชื่ออาจารย์`,
              messageEn: `Row ${rowIndex + 1} is missing teacher name.`,
            }),
          )
        }
        const roleVal = String(row.role ?? '').trim()
        if (roleVal !== 'Teacher' && roleVal !== 'Leader') {
          const mapped = ROLE_ALIAS_MAP[roleVal.toLowerCase()]
          if (mapped) {
            push(
              makeIssue({
                table: key,
                row: rowIndex,
                field: 'role',
                currentValue: roleVal,
                code: 'ENUM_ALIAS',
                category: 'auto',
                fixType: 'cell',
                suggestedValue: mapped,
                messageTh: `ตำแหน่ง "${roleVal}" แปลงเป็นมาตรฐาน "${mapped}" ได้อัตโนมัติ`,
                messageEn: `Role "${roleVal}" can be safely normalized to "${mapped}".`,
              }),
            )
          } else {
            push(
              makeIssue({
                table: key,
                row: rowIndex,
                field: 'role',
                currentValue: roleVal,
                code: 'INVALID_ENUM',
                category: 'manual',
                messageTh: `ตำแหน่ง "${roleVal}" ต้องเป็น Teacher หรือ Leader`,
                messageEn: `Role "${roleVal}" must be either Teacher or Leader.`,
              }),
            )
          }
        }
      }

      if (key === 'room') {
        if (!String(row.room_name ?? '').trim()) {
          push(
            makeIssue({
              table: key,
              row: rowIndex,
              field: 'room_name',
              currentValue: row.room_name,
              code: 'REQUIRED_EMPTY',
              category: 'manual',
              messageTh: `แถวที่ ${rowIndex + 1} ยังไม่ได้ระบุชื่อห้อง`,
              messageEn: `Row ${rowIndex + 1} is missing room name.`,
            }),
          )
        }
        const rtVal = String(row.room_type ?? '').trim()
        if (rtVal !== 'Theory' && rtVal !== 'Lab') {
          const mapped = ROOM_TYPE_ALIAS_MAP[rtVal.toLowerCase()]
          if (mapped) {
            push(
              makeIssue({
                table: key,
                row: rowIndex,
                field: 'room_type',
                currentValue: rtVal,
                code: 'ENUM_ALIAS',
                category: 'auto',
                fixType: 'cell',
                suggestedValue: mapped,
                messageTh: `ประเภทห้อง "${rtVal}" แปลงเป็น "${mapped}" ได้อัตโนมัติ`,
                messageEn: `Room type "${rtVal}" can be safely normalized to "${mapped}".`,
              }),
            )
          } else {
            push(
              makeIssue({
                table: key,
                row: rowIndex,
                field: 'room_type',
                currentValue: rtVal,
                code: 'INVALID_ENUM',
                category: 'manual',
                messageTh: `ประเภทห้อง "${rtVal}" ต้องเป็น Theory หรือ Lab`,
                messageEn: `Room type "${rtVal}" must be either Theory or Lab.`,
              }),
            )
          }
        }
        if (!isValidStrictInteger(row.capacity, { min: 1, max: 500 })) {
          const suggested = suggestCleanInteger(row.capacity, { min: 1, max: 500 })
          if (suggested) {
            push(
              makeIssue({
                table: key,
                row: rowIndex,
                field: 'capacity',
                currentValue: row.capacity,
                code: 'CLEANABLE_INT',
                category: 'auto',
                fixType: 'cell',
                suggestedValue: suggested,
                messageTh: `ความจุห้อง "${row.capacity}" แปลงเป็น "${suggested}" ได้อัตโนมัติ`,
                messageEn: `Room capacity "${row.capacity}" can be safely normalized to "${suggested}".`,
              }),
            )
          } else {
            push(
              makeIssue({
                table: key,
                row: rowIndex,
                field: 'capacity',
                currentValue: row.capacity,
                code: 'INVALID_INT',
                category: 'manual',
                messageTh: `ความจุห้อง "${row.capacity}" ไม่ถูกต้อง (ต้องเป็นจำนวนเต็ม 1–500)`,
                messageEn: `Room capacity "${row.capacity}" is invalid (must be integer 1–500).`,
              }),
            )
          }
        }
      }

      if (key === 'subject') {
        if (!String(row.subject_name ?? '').trim()) {
          push(
            makeIssue({
              table: key,
              row: rowIndex,
              field: 'subject_name',
              currentValue: row.subject_name,
              code: 'REQUIRED_EMPTY',
              category: 'manual',
              messageTh: `แถวที่ ${rowIndex + 1} ยังไม่ได้ระบุชื่อรายวิชา`,
              messageEn: `Row ${rowIndex + 1} is missing subject name.`,
            }),
          )
        }
        for (const hrField of ['theory_hours', 'practice_hours']) {
          if (!isValidStrictInteger(row[hrField], { min: 0, max: 20 })) {
            const suggested = suggestCleanInteger(row[hrField], { min: 0, max: 20 })
            if (suggested) {
              push(
                makeIssue({
                  table: key,
                  row: rowIndex,
                  field: hrField,
                  currentValue: row[hrField],
                  code: 'CLEANABLE_INT',
                  category: 'auto',
                  fixType: 'cell',
                  suggestedValue: suggested,
                  messageTh: `จำนวนคาบ (${hrField}) "${row[hrField]}" แปลงเป็น "${suggested}" ได้อัตโนมัติ`,
                  messageEn: `Hours (${hrField}) "${row[hrField]}" can be safely normalized to "${suggested}".`,
                }),
              )
            } else {
              push(
                makeIssue({
                  table: key,
                  row: rowIndex,
                  field: hrField,
                  currentValue: row[hrField],
                  code: 'INVALID_INT',
                  category: 'manual',
                  messageTh: `จำนวนคาบ (${hrField}) "${row[hrField]}" ต้องเป็นจำนวนเต็ม 0–20`,
                  messageEn: `Hours (${hrField}) "${row[hrField]}" must be an integer between 0 and 20.`,
                }),
              )
            }
          }
        }
        const tH = Number(row.theory_hours)
        const pH = Number(row.practice_hours)
        if (isValidStrictInteger(row.theory_hours, { min: 0, max: 20 }) && isValidStrictInteger(row.practice_hours, { min: 0, max: 20 }) && tH + pH <= 0) {
          push(
            makeIssue({
              table: key,
              row: rowIndex,
              field: 'theory_hours',
              currentValue: '0',
              code: 'ZERO_TOTAL_HOURS',
              category: 'manual',
              messageTh: `รายวิชา "${row.subject_id}" มีคาบรวมทฤษฎี+ปฏิบัติเป็น 0 คาบ`,
              messageEn: `Subject "${row.subject_id}" has 0 total theory + practice hours.`,
            }),
          )
        }
        const rtVal = String(row.room_type ?? '').trim()
        if (rtVal !== 'Theory' && rtVal !== 'Lab') {
          const mapped = ROOM_TYPE_ALIAS_MAP[rtVal.toLowerCase()]
          if (mapped) {
            push(
              makeIssue({
                table: key,
                row: rowIndex,
                field: 'room_type',
                currentValue: rtVal,
                code: 'ENUM_ALIAS',
                category: 'auto',
                fixType: 'cell',
                suggestedValue: mapped,
                messageTh: `ประเภทห้อง "${rtVal}" แปลงเป็น "${mapped}" ได้อัตโนมัติ`,
                messageEn: `Room type "${rtVal}" can be safely normalized to "${mapped}".`,
              }),
            )
          } else {
            push(
              makeIssue({
                table: key,
                row: rowIndex,
                field: 'room_type',
                currentValue: rtVal,
                code: 'INVALID_ENUM',
                category: 'manual',
                messageTh: `ประเภทห้อง "${rtVal}" ต้องเป็น Theory หรือ Lab`,
                messageEn: `Room type "${rtVal}" must be Theory or Lab.`,
              }),
            )
          }
        }
      }

      if (key === 'timeslot') {
        const dayVal = String(row.day ?? '').trim()
        if (!DAY_ORDER.includes(dayVal)) {
          const mapped = DAY_ALIAS_MAP[dayVal.toLowerCase()]
          if (mapped) {
            push(
              makeIssue({
                table: key,
                row: rowIndex,
                field: 'day',
                currentValue: dayVal,
                code: 'ENUM_ALIAS',
                category: 'auto',
                fixType: 'cell',
                suggestedValue: mapped,
                messageTh: `ชื่อวัน "${dayVal}" แปลงเป็น "${mapped}" ได้อัตโนมัติ`,
                messageEn: `Day "${dayVal}" can be safely normalized to "${mapped}".`,
              }),
            )
          } else {
            push(
              makeIssue({
                table: key,
                row: rowIndex,
                field: 'day',
                currentValue: dayVal,
                code: 'INVALID_DAY',
                category: 'manual',
                messageTh: `วัน "${dayVal}" ไม่ถูกต้อง (รองรับ Mon–Fri)`,
                messageEn: `Day "${dayVal}" is invalid (expected Mon–Fri).`,
              }),
            )
          }
        }
        if (!isValidStrictInteger(row.period, { min: 1, max: 14 })) {
          const suggested = suggestCleanInteger(row.period, { min: 1, max: 14 })
          if (suggested) {
            push(
              makeIssue({
                table: key,
                row: rowIndex,
                field: 'period',
                currentValue: row.period,
                code: 'CLEANABLE_INT',
                category: 'auto',
                fixType: 'cell',
                suggestedValue: suggested,
                messageTh: `คาบที่ "${row.period}" แปลงเป็น "${suggested}" ได้อัตโนมัติ`,
                messageEn: `Period "${row.period}" can be safely normalized to "${suggested}".`,
              }),
            )
          } else {
            push(
              makeIssue({
                table: key,
                row: rowIndex,
                field: 'period',
                currentValue: row.period,
                code: 'INVALID_PERIOD',
                category: 'manual',
                messageTh: `คาบที่ "${row.period}" ไม่ถูกต้อง (ต้องเป็นเลข 1–14)`,
                messageEn: `Period "${row.period}" is invalid (must be 1–14).`,
              }),
            )
          }
        }
        for (const timeField of ['start', 'end']) {
          const tVal = String(row[timeField] ?? '').trim()
          if (!isValidStrictTime(tVal)) {
            const suggested = suggestCleanTime(tVal)
            if (suggested) {
              push(
                makeIssue({
                  table: key,
                  row: rowIndex,
                  field: timeField,
                  currentValue: tVal,
                  code: 'CLEANABLE_TIME',
                  category: 'auto',
                  fixType: 'cell',
                  suggestedValue: suggested,
                  messageTh: `เวลา (${timeField}) "${tVal}" ปรับรูปแบบเป็น "${suggested}" ได้อัตโนมัติ`,
                  messageEn: `Time (${timeField}) "${tVal}" can be safely normalized to "${suggested}".`,
                }),
              )
            } else {
              push(
                makeIssue({
                  table: key,
                  row: rowIndex,
                  field: timeField,
                  currentValue: tVal,
                  code: 'INVALID_TIME',
                  category: 'manual',
                  messageTh: `เวลา (${timeField}) "${tVal}" ต้องอยู่ในรูปแบบ HH:MM`,
                  messageEn: `Time (${timeField}) "${tVal}" must be in HH:MM format.`,
                }),
              )
            }
          }
        }
      }
    })
  }

  // Pass 2: Foreign-key integrity in teach.csv (never invent/guess non-existent IDs!)
  const groupHours = new Map()
  const teacherHours = new Map()
  const subjectById = new Map((datasets.subject || []).map((s) => [String(s.subject_id ?? '').trim(), s]))
  const availableSlotsCount = (datasets.timeslot || []).length

  ;(datasets.teach || []).forEach((row, rowIndex) => {
    if (isCompletelyBlankRow(row, DATASET_SCHEMAS.teach.columns)) return

    const gid = String(row.group_id ?? '').trim()
    const sid = String(row.subject_id ?? '').trim()
    const tid = String(row.teacher_id ?? '').trim()

    if (!gid || !pkSets.student_group.has(gid)) {
      push(
        makeIssue({
          table: 'teach',
          row: rowIndex,
          field: 'group_id',
          currentValue: gid,
          code: 'MISSING_FK',
          category: 'manual',
          messageTh: `ไม่พบรหัสกลุ่มเรียน "${gid}" ในตารางกลุ่มเรียน (ห้ามเดารหัสอัตโนมัติ)`,
          messageEn: `Group ID "${gid}" does not exist in Student Groups table (never auto-guessed).`,
        }),
      )
    }

    if (!sid || !pkSets.subject.has(sid)) {
      push(
        makeIssue({
          table: 'teach',
          row: rowIndex,
          field: 'subject_id',
          currentValue: sid,
          code: 'MISSING_FK',
          category: 'manual',
          messageTh: `ไม่พบรหัสวิชา "${sid}" ในตารางรายวิชา (ห้ามเดารหัสอัตโนมัติ)`,
          messageEn: `Subject ID "${sid}" does not exist in Subjects table (never auto-guessed).`,
        }),
      )
    }

    if (!tid || !pkSets.teacher.has(tid)) {
      push(
        makeIssue({
          table: 'teach',
          row: rowIndex,
          field: 'teacher_id',
          currentValue: tid,
          code: 'MISSING_FK',
          category: 'manual',
          messageTh: `ไม่พบรหัสอาจารย์ "${tid}" ในตารางอาจารย์ (ห้ามเดารหัสอัตโนมัติ)`,
          messageEn: `Teacher ID "${tid}" does not exist in Teachers table (never auto-guessed).`,
        }),
      )
    }

    const subj = subjectById.get(sid)
    if (subj) {
      const hrs = (Number(subj.theory_hours) || 0) + (Number(subj.practice_hours) || 0)
      if (gid) groupHours.set(gid, (groupHours.get(gid) || 0) + hrs)
      if (tid) teacherHours.set(tid, (teacherHours.get(tid) || 0) + hrs)
    }
  })

  // Pass 3: Domain feasibility checks (workload exceeding available slots)
  if (availableSlotsCount > 0) {
    for (const [gid, hrs] of groupHours.entries()) {
      if (hrs > availableSlotsCount) {
        const rIdx = (datasets.student_group || []).findIndex((g) => g.group_id === gid)
        push(
          makeIssue({
            table: 'student_group',
            row: Math.max(0, rIdx),
            field: 'group_id',
            currentValue: gid,
            code: 'FEASIBILITY_OVERLOAD',
            category: 'manual',
            messageTh: `กลุ่มเรียน ${gid} มีคาบเรียนรวม ${hrs} คาบ เกินจำนวนคาบทั้งหมดที่มี (${availableSlotsCount} คาบ)`,
            messageEn: `Group ${gid} requires ${hrs} periods, exceeding total available slots (${availableSlotsCount}).`,
          }),
        )
      }
    }
    for (const [tid, hrs] of teacherHours.entries()) {
      if (hrs > availableSlotsCount) {
        const rIdx = (datasets.teacher || []).findIndex((t) => t.teacher_id === tid)
        push(
          makeIssue({
            table: 'teacher',
            row: Math.max(0, rIdx),
            field: 'teacher_id',
            currentValue: tid,
            code: 'FEASIBILITY_OVERLOAD',
            category: 'manual',
            messageTh: `อาจารย์ ${tid} มีภาระสอนรวม ${hrs} คาบ เกินจำนวนคาบทั้งหมดที่มี (${availableSlotsCount} คาบ)`,
            messageEn: `Teacher ${tid} is assigned ${hrs} periods, exceeding total available slots (${availableSlotsCount}).`,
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
  }
}
