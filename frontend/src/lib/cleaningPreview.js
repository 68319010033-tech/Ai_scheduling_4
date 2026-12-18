import { tr } from './preferences.js'
import { DATASET_SCHEMAS } from './schemas.js'

// Keep the server's physical CSV line numbers (including the header) distinct
// from one-based row numbers in the editable workspace.
export function mapBackendCleansingLog(log = [], timestamp = new Date().toISOString()) {
  return log.map((entry) => ({
    timestamp,
    source: 'backend-cleanse',
    table: String(entry.file || '').replace(/\.csv$/, ''),
    row: entry.row_number,
    field: entry.field,
    before: entry.original_value,
    after: entry.corrected_value,
    reason: entry.reason,
  }))
}

export function markWhitespace(value) {
  return String(value ?? '').replace(/^\s+|\s+$/gu, (spaces) =>
    spaces.replace(/\r\n|[\r\n]/g, '↵').replace(/\t/g, '⇥').replace(/\s/gu, '·'),
  )
}

function rowValues(raw) {
  try {
    const cells = JSON.parse(raw)
    return Object.entries(cells)
      .filter(([, v]) => String(v ?? '').trim())
      .map(([field, v]) => field + ' = ' + markWhitespace(v))
      .join('\n')
  } catch {
    return raw
  }
}

export function trimMethod(value) {
  const raw = String(value ?? '')
  if (!raw.trim()) return tr('ล้างช่องว่างทั้งช่อง', 'Clear whitespace-only cell')
  if (raw.trimStart() === raw) return tr('ตัดช่องว่างท้ายข้อความ', 'Trim trailing spaces')
  if (raw.trimEnd() === raw) return tr('ตัดช่องว่างหน้าข้อความ', 'Trim leading spaces')
  return tr('ตัดช่องว่างหน้าและท้าย', 'Trim outer spaces')
}

export function describeChange(entry) {
  const { field, reason, source, row, table } = entry
  const fromServer = source === 'backend-cleanse'
  const location = (n) => fromServer ? tr('บรรทัด ', 'Line ') + n : tr('แถว ', 'Row ') + n
  const isRow = field === '(row)' || (fromServer && field === '*')
  const original = entry.duplicateOfRow || (fromServer && /matches row (\d+)/i.exec(reason)?.[1])
  let method
  if (reason === 'TRIM_WHITESPACE' || (fromServer && reason?.startsWith('Trimmed'))) {
    method = fromServer && reason.includes('header')
      ? tr('ตัดช่องว่างหัวคอลัมน์', 'Trim column header')
      : trimMethod(entry.before)
  } else if (reason === 'NORMALIZE_ENUM_CASE') {
    const rawBefore = String(entry.before ?? '')
    method = rawBefore !== rawBefore.trim()
      ? tr('ตัดช่องว่างและปรับตัวพิมพ์ให้ตรงมาตรฐาน', 'Trim spaces & normalize casing')
      : tr('ปรับตัวพิมพ์ใหญ่–เล็กให้ตรงมาตรฐาน', 'Normalize standard casing')
  } else if (reason === 'EXACT_DUPLICATE_ROW' || (fromServer && isRow)) {
    method = tr('ลบแถวซ้ำทุกช่อง', 'Remove exact duplicate')
  } else if (reason === 'BLANK_ROW') {
    method = tr('ลบแถวว่าง', 'Remove blank row')
  } else if (source === 'manual') {
    method = isRow ? tr('ลบแถวเอง', 'Manual deletion') : tr('แก้ไขเอง', 'Manual edit')
  } else {
    method = reason || tr('แก้ไขข้อมูล', 'Edit')
  }
  const before = field === '(row)' ? rowValues(entry.before) : markWhitespace(entry.before)
  return {
    file: DATASET_SCHEMAS[table]?.fileName || table + '.csv',
    location: location(row),
    field: isRow ? tr('ทั้งแถว', 'Entire row') : field,
    method,
    isRow,
    before: before || (isRow ? tr('(แถวว่าง)', '(blank row)') : tr('(ค่าว่าง)', '(empty)')),
    after: isRow
      ? tr('ลบแถวนี้', 'Remove row')
      : markWhitespace(entry.after) || tr('(ค่าว่าง)', '(empty)'),
    retained: original ? tr('เก็บ', 'Keep ') + location(original) : '',
  }
}
