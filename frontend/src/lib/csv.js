import Papa from 'papaparse'
import { DATASET_ORDER, DATASET_SCHEMAS } from './schemas.js'

const BOM = '\ufeff'

export const OUTPUT_CSV_COLUMNS = [
  'group_id',
  'timeslot_id',
  'subject_id',
  'teacher_id',
  'room_id',
]

export function stripBom(text) {
  return String(text ?? '').replace(/^\uFEFF/, '')
}

function normalizeHeader(header) {
  return stripBom(header).trim().toLowerCase().replace(/[\s-]+/g, '_')
}

/**
 * Parse CSV text via PapaParse.
 * Intentionally preserves raw cell leading/trailing spaces so ValidateView can detect
 * and record whitespace trimming in CLEANSING_LOG.csv per Competition Rule 4.2.
 */
export function parseCsvText(rawText) {
  const cleaned = stripBom(rawText)
  const parsed = Papa.parse(cleaned, {
    header: true,
    skipEmptyLines: false,
    transformHeader: (h) => normalizeHeader(h),
  })

  const headers = (parsed.meta?.fields || []).map((h) => normalizeHeader(h)).filter(Boolean)
  const rawRows = parsed.data || []

  // PapaParse adds one synthetic record after a final newline. Keep actual
  // blank records (including a trailing ",,") for the validation screen.
  const trimmedTail = /[\r\n]$/.test(cleaned) && rawRows.at(-1) &&
    Object.values(rawRows.at(-1)).every((v) => v == null || v === '')
    ? rawRows.slice(0, -1)
    : rawRows

  const rows = trimmedTail.map((rawRow) => {
    const row = {}
    for (const key of headers) {
      const val = rawRow[key]
      row[key] = val === undefined || val === null ? '' : String(val)
    }
    return row
  })

  return {
    headers,
    rows,
    errors: parsed.errors || [],
  }
}

/**
 * Detect dataset type across all 7 AI60-FINAL CSV schemas by exact column signatures.
 */
export function detectDatasetType(headers, fileName = '') {
  const headerList = headers.map((h) => normalizeHeader(h))
  const headerSet = new Set(headerList)
  const lowerName = String(fileName || '').toLowerCase()

  let bestKey = null
  let bestScore = 0

  for (const key of DATASET_ORDER) {
    const schema = DATASET_SCHEMAS[key]
    const matched = schema.columns.filter((col) => headerSet.has(col)).length
    const missing = schema.columns.length - matched
    const extra = Math.max(0, headerSet.size - matched)

    if (matched === schema.columns.length && extra === 0) {
      return key
    }

    const ratio = matched / schema.columns.length
    const filenameBonus = lowerName.includes(key) ? 0.25 : 0
    const score = ratio - missing * 0.2 - extra * 0.05 + filenameBonus
    if (matched >= Math.min(2, schema.columns.length) && score > bestScore) {
      bestScore = score
      bestKey = key
    }
  }

  if (bestKey) return bestKey

  for (const key of DATASET_ORDER) {
    if (lowerName.includes(key)) return key
  }
  return null
}

/**
 * Map rows to target schema columns while preserving original cell strings for auditability.
 */
export function mapRowsToSchema(key, rows) {
  const schema = DATASET_SCHEMAS[key]
  if (!schema) return rows
  return rows.map((raw) => {
    const mapped = {}
    for (const col of schema.columns) {
      mapped[col] = raw[col] !== undefined && raw[col] !== null ? String(raw[col]) : ''
    }
    return mapped
  })
}

export function toCsvString(columns, rows, { withBom = true } = {}) {
  const safeRows = rows.map((row) =>
    columns.map((col) => (row[col] === undefined || row[col] === null ? '' : String(row[col]))),
  )
  const csv = Papa.unparse(
    {
      fields: columns,
      data: safeRows,
    },
    { newline: '\r\n' },
  )
  return withBom ? `${BOM}${csv}` : csv
}

export function toUtf8BomCsv(columns, rows) {
  return toCsvString(columns, rows, { withBom: true })
}

export function triggerBlobDownload(blob, fileName) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

export function downloadCsvFile(fileName, columns, rows, { withBom = true } = {}) {
  const content = toCsvString(columns, rows, { withBom })
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' })
  triggerBlobDownload(blob, fileName)
}

/**
 * Download exact 5-column competition grading file (output.csv) — plain UTF-8, NO extra columns!
 */
export function downloadCompetitionOutputCsv(entries, fileName = 'output.csv') {
  const rows = (entries || []).map((e) => ({
    group_id: String(e.group_id ?? '').trim(),
    timeslot_id: String(e.timeslot_id ?? '').trim(),
    subject_id: String(e.subject_id ?? '').trim(),
    teacher_id: String(e.teacher_id ?? '').trim(),
    room_id: String(e.room_id ?? '').trim(),
  }))
  downloadCsvFile(fileName, OUTPUT_CSV_COLUMNS, rows, { withBom: false })
}

/**
 * Download header-only output_template.csv matching exact grading format.
 */
export function downloadOutputTemplateCsv() {
  const content = `${OUTPUT_CSV_COLUMNS.join(',')}\r\n`
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' })
  triggerBlobDownload(blob, 'output_template.csv')
}
