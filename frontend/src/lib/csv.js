import Papa from 'papaparse'
import { DATASET_ORDER, DATASET_SCHEMAS } from './schemas'

const BOM = '\ufeff'

export function stripBom(text) {
  return String(text ?? '').replace(/^\uFEFF/, '')
}

function normalizeHeader(header) {
  return stripBom(header).trim().toLowerCase().replace(/[\s-]+/g, '_')
}

/**
 * Parse CSV text via PapaParse with BOM stripping and header/cell trimming.
 */
export function parseCsvText(rawText) {
  const cleaned = stripBom(rawText)
  const parsed = Papa.parse(cleaned, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (h) => normalizeHeader(h),
  })

  const headers = (parsed.meta?.fields || []).map((h) => normalizeHeader(h)).filter(Boolean)
  const rows = (parsed.data || []).map((rawRow) => {
    const row = {}
    for (const key of headers) {
      const val = rawRow[key]
      row[key] = val === undefined || val === null ? '' : String(val).trim()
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
 * Detect which schema a CSV belongs to by inspecting normalized column headers
 * first (falling back to filename hints only if headers tie).
 */
export function detectDatasetType(headers, fileName = '') {
  const headerSet = new Set(headers.map((h) => normalizeHeader(h)))
  let bestKey = null
  let bestScore = 0

  for (const key of DATASET_ORDER) {
    const schema = DATASET_SCHEMAS[key]
    const matched = schema.columns.filter((col) => headerSet.has(col)).length
    const ratio = matched / schema.columns.length
    const exactMatchBonus = matched === schema.columns.length ? 1 : 0
    const score = ratio + exactMatchBonus
    if (matched >= Math.min(2, schema.columns.length) && score > bestScore) {
      bestScore = score
      bestKey = key
    }
  }

  if (bestKey) return bestKey

  const lowerName = String(fileName || '').toLowerCase()
  for (const key of DATASET_ORDER) {
    if (lowerName.includes(key)) return key
  }
  return null
}

/**
 * Normalize parsed rows to match the target schema column list.
 */
export function mapRowsToSchema(key, rows) {
  const schema = DATASET_SCHEMAS[key]
  if (!schema) return rows
  return rows.map((raw) => {
    const mapped = {}
    for (const col of schema.columns) {
      mapped[col] = raw[col] !== undefined && raw[col] !== null ? String(raw[col]).trim() : ''
    }
    return mapped
  })
}

/**
 * Export rows to UTF-8 BOM CRLF CSV string so Thai characters open cleanly in Microsoft Excel.
 */
export function toUtf8BomCsv(columns, rows) {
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
  return `${BOM}${csv}`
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

export function downloadCsvFile(fileName, columns, rows) {
  const content = toUtf8BomCsv(columns, rows)
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' })
  triggerBlobDownload(blob, fileName)
}
