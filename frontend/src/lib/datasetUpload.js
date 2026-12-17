import { detectDatasetType, mapRowsToSchema, parseCsvText } from './csv.js'
import { tr } from './preferences.js'
import { DATASET_ORDER, DATASET_SCHEMAS } from './schemas.js'

const extensions = ['csv', 'xlsx', 'zip', 'json']

// Check the file structure here. Only the validation screen handles cell values
// and duplicate or blank records. Parse the whole selection before replacing any table.
export function parseUploadTables(sources) {
  const tables = {}
  const names = {}
  for (const { key, name, text } of sources) {
    if (typeof text !== 'string' || !text.trim()) {
      throw new Error(tr(`ไม่พบข้อมูลใน ${name}`, `Missing or empty table: ${name}`))
    }
    const { headers, rows, errors } = parseCsvText(text)
    const table = key || detectDatasetType(headers, name)
    const columns = DATASET_SCHEMAS[table]?.columns
    if (!columns || !columns.every((column) => headers.includes(column))) {
      throw new Error(tr(`หัวคอลัมน์ของ ${name} ไม่ตรงกับแม่แบบ`, `Invalid column headers in ${name}`))
    }
    if (errors.some((error) => error.type === 'Quotes' || error.code === 'TooManyFields')) {
      throw new Error(tr(`อ่าน ${name} ไม่ได้ กรุณาตรวจเครื่องหมายคำพูดและจำนวนคอลัมน์`, `Check quotes and column counts in ${name}.`))
    }
    if (!rows.length) {
      throw new Error(tr(`${name} มีเฉพาะหัวตาราง กรุณาเพิ่มข้อมูล`, `${name} has headers but no data.`))
    }
    if (tables[table]) {
      throw new Error(tr(`เลือกตาราง ${table} ซ้ำ กรุณาเลือกเพียงไฟล์เดียวต่อตาราง`, `Select only one file for ${table}.`))
    }
    tables[table] = mapRowsToSchema(table, rows)
    names[table] = name
  }
  return { tables, names }
}

export function parseUploadBundle(files) {
  return parseUploadTables(DATASET_ORDER.map((key) => ({
    key, name: DATASET_SCHEMAS[key].fileName, text: files?.[key],
  })))
}

export function formatLabel(format) {
  return {
    csv_multipart: 'CSV × 7', xlsx: 'XLSX', zip: 'ZIP', json_file: 'JSON',
    json_csv: 'JSON · CSV', json_tables: 'JSON · Tables', sample: tr('ตัวอย่าง', 'Sample'),
  }[format] || format
}

export function uploadError(error) {
  if (error.status === 401) return tr('กรุณาเข้าสู่ระบบอีกครั้งก่อนอัปโหลด', 'Sign in again before uploading.')
  if (error.status === 413 || error.code === 'PAYLOAD_TOO_LARGE') {
    return tr('ไฟล์ใหญ่เกินกำหนด กรุณาเลือกไฟล์ขนาดไม่เกิน 15 MB ต่อไฟล์', 'Each file must be 15 MB or smaller.')
  }
  const messages = {
    UNSUPPORTED_FILE_FORMAT: tr('เลือก CSV 7 ไฟล์ หรือเลือก XLSX, ZIP หรือ JSON เพียง 1 ไฟล์ ห้ามผสมรูปแบบ', 'Choose 7 CSV files or one XLSX, ZIP or JSON file. Do not mix formats.'),
    TOO_MANY_FILES: tr('เลือกได้ไม่เกิน 7 ไฟล์สำหรับ CSV และ 1 ไฟล์สำหรับรูปแบบอื่น', 'Select at most 7 CSV files or one bundle.'),
    INVALID_UPLOAD_FILE: tr('อ่านไฟล์ไม่ได้ กรุณาตรวจสอบรูปแบบและข้อมูลให้ครบทั้ง 7 ตาราง', 'Cannot read this file. Check its format and all seven tables.'),
    INVALID_DATASET: tr('กรุณาแก้ไขข้อผิดพลาดในไฟล์ก่อนอัปโหลดอีกครั้ง', 'Correct the reported issues and upload again.'),
    NETWORK_ERROR: tr('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาลองอีกครั้ง', 'Cannot reach the server. Please try again.'),
  }
  return messages[error.code] || error.message || tr('ไม่สามารถนำเข้าข้อมูลได้', 'Could not import this dataset.')
}

export function validateUpload(files, online) {
  const types = files.map((file) => /\.([^.]+)$/.exec(file.name)?.[1].toLowerCase())
  if (files.some((file) => file.size > 15 * 1024 * 1024)) return uploadError({ code: 'PAYLOAD_TOO_LARGE' })
  if (files.length > DATASET_ORDER.length) return uploadError({ code: 'TOO_MANY_FILES' })
  if (!files.length || types.some((type) => !extensions.includes(type)) || new Set(types).size !== 1) {
    return uploadError({ code: 'UNSUPPORTED_FILE_FORMAT' })
  }
  if (types[0] === 'csv') {
    if (online && files.length !== DATASET_ORDER.length) {
      return tr('กรุณาเลือก CSV พร้อมกันทั้ง 7 ไฟล์ หรือใช้ปุ่มอัปโหลดในแต่ละตารางด้านล่าง', 'Select all 7 CSV files together or use the individual table buttons below.')
    }
  } else {
    if (files.length !== 1) return uploadError({ code: 'TOO_MANY_FILES' })
    if (!online) return tr('กรุณาเข้าสู่ระบบออนไลน์เพื่ออัปโหลด Excel, ZIP หรือ JSON', 'Sign in online to upload Excel, ZIP or JSON.')
  }
  return ''
}
