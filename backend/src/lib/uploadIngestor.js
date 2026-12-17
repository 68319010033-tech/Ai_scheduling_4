import path from 'node:path'
import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import multer from 'multer'
import { parseCsv, serializeCsv } from './csv.js'
import { AppError } from './errors.js'
import { INPUT_FILES } from './samples.js'

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024 // 15 MB per file
export const MAX_UPLOAD_FILES = 20
export const MAX_ZIP_ENTRIES = 100
export const MAX_ZIP_UNCOMPRESSED_BYTES = 20 * 1024 * 1024 // 20 MB zip-bomb defense

const SPEC_BY_KEY = new Map(INPUT_FILES.map((f) => [f.key, f]))

const TABLE_ALIASES = {
  teacher: 'teacher',
  teachers: 'teacher',
  room: 'room',
  rooms: 'room',
  student_group: 'student_group',
  student_groups: 'student_group',
  studentgroup: 'student_group',
  studentgroups: 'student_group',
  group: 'student_group',
  groups: 'student_group',
  teach: 'teach',
  teaches: 'teach',
  timeslot: 'timeslot',
  timeslots: 'timeslot',
  register: 'register',
  registers: 'register',
  subject: 'subject',
  subjects: 'subject',
}

export function resolveTableKey(rawName) {
  if (!rawName) return null
  const base = path.posix
    .basename(String(rawName).replaceAll('\\', '/'))
    .trim()
    .toLowerCase()
    .replace(/\.(csv|xlsx|json)$/i, '')
  return TABLE_ALIASES[base] || TABLE_ALIASES[base.replace(/[^a-z0-9]/g, '')] || null
}

export function parseBooleanField(val, fallback = true) {
  if (val === undefined || val === null || val === '') return fallback
  if (typeof val === 'boolean') return val
  const s = String(val).trim().toLowerCase()
  if (['false', '0', 'no', 'off'].includes(s)) return false
  if (['true', '1', 'yes', 'on'].includes(s)) return true
  return fallback
}

function excelCellToString(rawVal, headerName = '') {
  if (rawVal === null || rawVal === undefined) return ''

  // Excel formula object { formula, result }
  if (typeof rawVal === 'object' && !(rawVal instanceof Date)) {
    if ('result' in rawVal && rawVal.result !== undefined && rawVal.result !== null) {
      return excelCellToString(rawVal.result, headerName)
    }
    if (Array.isArray(rawVal.richText)) {
      return rawVal.richText.map((part) => part.text ?? '').join('')
    }
    if (typeof rawVal.text === 'string') {
      return rawVal.text
    }
    return String(rawVal)
  }

  // Excel stores HH:MM time cells either as Date (1899-12-30T...) or day fraction [0, 1)
  if (rawVal instanceof Date) {
    const hh = String(rawVal.getUTCHours()).padStart(2, '0')
    const mm = String(rawVal.getUTCMinutes()).padStart(2, '0')
    return `${hh}:${mm}`
  }

  const lowerHdr = String(headerName || '').trim().toLowerCase()
  if (typeof rawVal === 'number' && (lowerHdr === 'start' || lowerHdr === 'end') && rawVal >= 0 && rawVal < 1) {
    const totalMins = Math.round(rawVal * 24 * 60)
    const hh = String(Math.floor(totalMins / 60) % 24).padStart(2, '0')
    const mm = String(totalMins % 60).padStart(2, '0')
    return `${hh}:${mm}`
  }

  return String(rawVal)
}

export function tablesObjectToCsvFiles(tablesObj) {
  if (!tablesObj || typeof tablesObj !== 'object' || Array.isArray(tablesObj)) {
    throw new AppError(400, 'INVALID_TABLES_PAYLOAD', 'tables must be an object mapping table names to row arrays')
  }

  const out = {}
  for (const [rawKey, value] of Object.entries(tablesObj)) {
    const key = resolveTableKey(rawKey)
    if (!key) continue
    const spec = SPEC_BY_KEY.get(key)

    if (typeof value === 'string') {
      out[key] = value
      continue
    }

    if (!Array.isArray(value)) {
      throw new AppError(400, 'INVALID_TABLES_PAYLOAD', `Table '${rawKey}' must be an array of row objects or CSV text`)
    }

    const rows = value.map((row) => {
      if (!row || typeof row !== 'object') {
        throw new AppError(400, 'INVALID_TABLES_PAYLOAD', `Each row in table '${rawKey}' must be an object`)
      }
      return spec.headers.map((h) => (row[h] === undefined || row[h] === null ? '' : String(row[h])))
    })
    out[key] = serializeCsv(spec.headers, rows)
  }

  return out
}

export async function extractFilesFromExcelBuffer(buffer, { preserveBlankRows = false } = {}) {
  const wb = new ExcelJS.Workbook()
  try {
    await wb.xlsx.load(buffer)
  } catch (err) {
    throw new AppError(400, 'INVALID_UPLOAD_FILE', `Could not read Excel (.xlsx) workbook: ${err.message}`)
  }

  const files = {}
  for (const ws of wb.worksheets) {
    const key = resolveTableKey(ws.name)
    if (!key) continue

    const rawRows = []
    ws.eachRow({ includeEmpty: preserveBlankRows }, (row) => {
      if (!rawRows.length && !row.hasValues) return
      // row.values is 1-indexed in ExcelJS
      const vals = Array.isArray(row.values) ? row.values.slice(1) : []
      rawRows.push(vals)
    })

    if (rawRows.length === 0) {
      files[key] = ''
      continue
    }

    const headerCells = rawRows[0].map((c) => excelCellToString(c))
    const colCount = headerCells.length
    const dataRows = rawRows.slice(1).map((vals) => {
      const cells = []
      for (let c = 0; c < colCount; c++) {
        cells.push(excelCellToString(vals[c], headerCells[c]))
      }
      return cells
    })

    files[key] = serializeCsv(headerCells, dataRows)
  }

  return files
}

export async function extractFilesFromZipBuffer(buffer, options) {
  let zip
  try {
    zip = await JSZip.loadAsync(buffer)
  } catch (err) {
    throw new AppError(400, 'INVALID_UPLOAD_FILE', `Could not read ZIP archive: ${err.message}`)
  }

  const entries = Object.values(zip.files).filter((entry) => {
    if (entry.dir) return false
    const norm = entry.name.replaceAll('\\', '/')
    if (norm.startsWith('__MACOSX/') || norm.includes('/__MACOSX/')) return false
    const base = path.posix.basename(norm)
    if (base.startsWith('._') || base === '.DS_Store') return false
    return true
  })

  if (entries.length === 0) {
    throw new AppError(400, 'INVALID_UPLOAD_FILE', 'ZIP archive contains no readable files')
  }
  if (entries.length > MAX_ZIP_ENTRIES) {
    throw new AppError(400, 'TOO_MANY_FILES', `ZIP archive exceeds maximum allowed entries (${MAX_ZIP_ENTRIES})`)
  }

  let totalBytes = 0
  const files = {}
  let embeddedXlsx = null
  let embeddedJson = null

  for (const entry of entries) {
    const ext = path.posix.extname(entry.name).toLowerCase()
    const buf = await entry.async('nodebuffer')
    totalBytes += buf.length
    if (totalBytes > MAX_ZIP_UNCOMPRESSED_BYTES) {
      throw new AppError(
        413,
        'PAYLOAD_TOO_LARGE',
        `Uncompressed ZIP content exceeds maximum allowed limit (${Math.round(MAX_ZIP_UNCOMPRESSED_BYTES / (1024 * 1024))} MB)`
      )
    }

    if (ext === '.csv') {
      const key = resolveTableKey(entry.name)
      if (key) {
        files[key] = buf.toString('utf8')
      }
    } else if (ext === '.xlsx' && !embeddedXlsx) {
      embeddedXlsx = buf
    } else if (ext === '.json' && !embeddedJson) {
      embeddedJson = buf
    }
  }

  if (Object.keys(files).length > 0) {
    return files
  }
  if (embeddedXlsx) {
    return extractFilesFromExcelBuffer(embeddedXlsx, options)
  }
  if (embeddedJson) {
    return extractFilesFromJsonBuffer(embeddedJson)
  }

  throw new AppError(
    400,
    'INVALID_UPLOAD_FILE',
    'ZIP archive did not contain any recognized dataset files (teacher.csv..subject.csv, .xlsx, or .json)'
  )
}

export function extractFilesFromJsonBuffer(buffer) {
  let parsed
  try {
    parsed = JSON.parse(buffer.toString('utf8').replace(/^\uFEFF/, ''))
  } catch (err) {
    throw new AppError(400, 'INVALID_UPLOAD_FILE', `Uploaded JSON file is malformed: ${err.message}`)
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AppError(400, 'INVALID_UPLOAD_FILE', 'Uploaded JSON must be an object with files or tables')
  }

  if (parsed.files && typeof parsed.files === 'object') {
    return tablesObjectToCsvFiles(parsed.files)
  }
  if (parsed.tables && typeof parsed.tables === 'object') {
    return tablesObjectToCsvFiles(parsed.tables)
  }
  return tablesObjectToCsvFiles(parsed)
}

export async function extractFilesFromMultipart(uploadedFiles, options) {
  if (!Array.isArray(uploadedFiles) || uploadedFiles.length === 0) {
    throw new AppError(
      400,
      'MISSING_FILES',
      'Upload 7 CSV files, 1 multi-sheet .xlsx workbook, 1 .zip archive, or 1 .json bundle'
    )
  }

  if (uploadedFiles.length === 1) {
    const f = uploadedFiles[0]
    const ext = path.extname(f.originalname || '').toLowerCase()
    if (ext === '.zip') {
      const files = await extractFilesFromZipBuffer(f.buffer, options)
      return { files, detectedFormat: 'zip', sourceFilename: f.originalname }
    }
    if (ext === '.xlsx') {
      const files = await extractFilesFromExcelBuffer(f.buffer, options)
      return { files, detectedFormat: 'xlsx', sourceFilename: f.originalname }
    }
    if (ext === '.json') {
      const files = extractFilesFromJsonBuffer(f.buffer)
      return { files, detectedFormat: 'json_file', sourceFilename: f.originalname }
    }
    if (ext !== '.csv') {
      throw new AppError(
        400,
        'UNSUPPORTED_FILE_FORMAT',
        `Unsupported upload format '${ext || 'unknown'}'. Allowed formats: .csv, .xlsx, .zip, .json`
      )
    }
  }

  // Multiple files (or single CSV): map every CSV by filename or fieldname
  const files = {}
  for (const f of uploadedFiles) {
    const ext = path.extname(f.originalname || '').toLowerCase()
    if (ext && ext !== '.csv') {
      throw new AppError(
        400,
        'UNSUPPORTED_FILE_FORMAT',
        `Cannot mix '${ext}' with multi-file upload. Upload either multiple .csv files, or a single .xlsx / .zip / .json file.`
      )
    }
    const key = resolveTableKey(f.originalname) || resolveTableKey(f.fieldname)
    if (key) {
      files[key] = f.buffer.toString('utf8')
    }
  }

  return {
    files,
    detectedFormat: 'csv_multipart',
    sourceFilename: uploadedFiles.map((f) => f.originalname).join(', ').slice(0, 160),
  }
}

export async function buildExcelInputWorkbookBuffer(csvFiles = null) {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'AI Scheduling 4 Backend'
  wb.created = new Date()

  for (const spec of INPUT_FILES) {
    const ws = wb.addWorksheet(spec.key)
    const headerRow = ws.addRow(spec.headers)
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    headerRow.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } }
    })
    ws.columns = spec.headers.map((h) => ({ width: Math.max(16, h.length + 6) }))

    if (csvFiles && typeof csvFiles[spec.key] === 'string') {
      const parsed = parseCsv(csvFiles[spec.key])
      for (const row of parsed.rows) {
        ws.addRow(spec.headers.map((h) => row.record[h] ?? ''))
      }
    }
  }

  const buffer = await wb.xlsx.writeBuffer()
  return Buffer.from(buffer)
}

export async function buildZipInputBuffer(csvFiles, folderPrefix = '') {
  const zip = new JSZip()
  const prefix = folderPrefix ? `${folderPrefix.replace(/\/+$/, '')}/` : ''
  for (const spec of INPUT_FILES) {
    if (typeof csvFiles[spec.key] === 'string') {
      zip.file(`${prefix}${spec.filename}`, csvFiles[spec.key])
    }
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

const rawMulter = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: MAX_UPLOAD_FILES,
  },
}).any()

export function optionalMultipartMiddleware(req, res, next) {
  if (!req.is('multipart/form-data')) {
    return next()
  }
  rawMulter(req, res, (err) => {
    if (!err) return next()
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(
          new AppError(
            413,
            'PAYLOAD_TOO_LARGE',
            `Uploaded file exceeds maximum allowed size (${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB)`
          )
        )
      }
      if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
        return next(
          new AppError(400, 'TOO_MANY_FILES', `Too many uploaded files (max ${MAX_UPLOAD_FILES})`)
        )
      }
      return next(new AppError(400, 'UPLOAD_ERROR', err.message))
    }
    return next(err)
  })
}
