export function parseCsv(text) {
  const input = String(text ?? '').replace(/^\uFEFF/, '')
  const rawRows = []
  let row = []
  let field = ''
  let inQuotes = false
  let rowStartLine = 1
  let currentLine = 1

  for (let i = 0; i < input.length; i++) {
    const ch = input[i]
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        if (ch === '\n') currentLine += 1
        field += ch
      }
      continue
    }

    if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      row.push(field)
      field = ''
    } else if (ch === '\r') {
      if (input[i + 1] === '\n') i += 1
      row.push(field)
      rawRows.push({ rowNumber: rowStartLine, values: row })
      row = []
      field = ''
      currentLine += 1
      rowStartLine = currentLine
    } else if (ch === '\n') {
      row.push(field)
      rawRows.push({ rowNumber: rowStartLine, values: row })
      row = []
      field = ''
      currentLine += 1
      rowStartLine = currentLine
    } else {
      field += ch
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field)
    rawRows.push({ rowNumber: rowStartLine, values: row })
  }

  // Drop trailing completely empty lines
  const nonEmpty = rawRows.filter(
    (r) => !(r.values.length === 1 && r.values[0] === '')
  )

  if (nonEmpty.length === 0) {
    return { rawHeaders: [], headers: [], rows: [] }
  }

  const headerRow = nonEmpty[0]
  const rawHeaders = headerRow.values
  const headers = rawHeaders.map((h) => h.trim())

  const rows = nonEmpty.slice(1).map((r) => {
    const record = {}
    for (let i = 0; i < headers.length; i++) {
      record[headers[i]] = r.values[i] ?? ''
    }
    return {
      rowNumber: r.rowNumber,
      values: r.values,
      record,
    }
  })

  return { rawHeaders, headers, rows }
}

export function escapeCsvCell(value) {
  const s = value === null || value === undefined ? '' : String(value)
  if (/[",\r\n]/.test(s)) {
    return `"${s.replaceAll('"', '""')}"`
  }
  return s
}

export function serializeCsv(headers, rows) {
  const lines = [headers.map(escapeCsvCell).join(',')]
  for (const row of rows) {
    if (Array.isArray(row)) {
      lines.push(row.map(escapeCsvCell).join(','))
    } else {
      lines.push(headers.map((h) => escapeCsvCell(row[h])).join(','))
    }
  }
  return `${lines.join('\n')}\n`
}
