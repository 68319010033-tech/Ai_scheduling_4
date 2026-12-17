import ExcelJS from 'exceljs'
import { triggerBlobDownload } from './csv'
import { DAY_LABELS } from './schemas'
import {
  buildEntitySubjectSummary,
  buildGridMatrix,
  getEntriesForEntity,
} from './timetableFormat'

const THIN_EDGE = { style: 'thin', color: { argb: 'FF334155' } }
const FONT_NAME = 'TH Sarabun New'

function sanitizeSheetName(raw, usedNames) {
  const base = String(raw || 'Sheet')
    .replace(/[\\/*?:[\]]/g, '_')
    .trim()
    .slice(0, 28) || 'Sheet'
  let name = base
  let idx = 2
  while (usedNames.has(name)) {
    name = `${base.slice(0, 25)}_${idx++}`
  }
  usedNames.add(name)
  return name
}

/**
 * Paint outer-only borders on a merged range so adjacent rows never get stray inner borders.
 */
function paintOuterBorders(sheet, r1, c1, r2, c2, borderStyle = THIN_EDGE) {
  for (let r = r1; r <= r2; r += 1) {
    for (let c = c1; c <= c2; c += 1) {
      const cell = sheet.getCell(r, c)
      const current = cell.border ? { ...cell.border } : {}
      if (r === r1) current.top = borderStyle
      if (r === r2) current.bottom = borderStyle
      if (c === c1) current.left = borderStyle
      if (c === c2) current.right = borderStyle
      cell.border = current
    }
  }
}

/**
 * Estimate wrapped line count for Thai/EN text so Excel row height never clips diacritics.
 */
function estimateRowHeight(texts, colWidths, baseLineHeight = 16, minHeight = 22) {
  let maxLines = 1
  texts.forEach((text, idx) => {
    const str = String(text ?? '')
    if (!str) return
    const width = Math.max(8, colWidths[idx] || 14)
    const paragraphs = str.split('\n')
    let lines = 0
    for (const p of paragraphs) {
      lines += Math.max(1, Math.ceil(p.length / Math.max(6, width * 0.85)))
    }
    if (lines > maxLines) maxLines = lines
  })
  return Math.max(minHeight, maxLines * baseLineHeight + 8)
}

export async function exportTimetableExcel({
  entities,
  mode,
  entries,
  timeslots,
  meta,
  lang = 'th',
  seed = null,
}) {
  const isEn = lang === 'en'
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'Ai_scheduling_4'
  workbook.created = new Date()

  const usedSheetNames = new Set()

  for (const entity of entities) {
    const entityEntries = getEntriesForEntity(entries, mode, entity.id)
    const { periods, rows } = buildGridMatrix(entityEntries, timeslots, true)
    const summary = buildEntitySubjectSummary(entityEntries)

    const totalCols = Math.max(6, periods.length + 1)
    const sheetName = sanitizeSheetName(entity.code || entity.name, usedSheetNames)
    const sheet = workbook.addWorksheet(sheetName, {
      pageSetup: {
        paperSize: 9,
        orientation: 'landscape',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 1,
      },
    })

    // Compact column grid (Day column + evenly sized period columns)
    const colWidths = [15, ...Array.from({ length: totalCols - 1 }, () => 18)]
    sheet.columns = colWidths.map((w) => ({ width: w }))

    // Row 1: Institution & Term Title
    sheet.mergeCellsWithoutStyle(1, 1, 1, totalCols)
    const titleCell = sheet.getCell(1, 1)
    titleCell.value = isEn
      ? `${meta.institutionEn} — ${meta.termEn}`
      : `${meta.institutionTh} — ${meta.termTh}`
    titleCell.font = { name: FONT_NAME, size: 16, bold: true, color: { argb: 'FF064E3B' } }
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' }
    sheet.getRow(1).height = 28

    // Row 2: Entity Metadata
    sheet.mergeCellsWithoutStyle(2, 1, 2, totalCols)
    const subCell = sheet.getCell(2, 1)
    const seedLabel = seed !== null ? `  |  Seed #${seed}` : ''
    subCell.value = `${isEn ? entity.metaEn : entity.metaTh}${seedLabel}`
    subCell.font = { name: FONT_NAME, size: 13, bold: true, color: { argb: 'FF1E293B' } }
    subCell.alignment = { horizontal: 'center', vertical: 'middle' }
    sheet.getRow(2).height = 22

    // Row 3: Clean 1-row spacer
    sheet.getRow(3).height = 10

    // Subject Summary Table starting at Row 4
    let cursorRow = 4
    const sumHeaders = isEn
      ? ['Code', 'Subject Name', mode === 'group' ? 'Teacher' : 'Group', 'Theory', 'Practice', 'Total']
      : ['รหัสวิชา', 'ชื่อรายวิชา', mode === 'group' ? 'อาจารย์ผู้สอน' : 'กลุ่มเรียน', 'ทฤษฎี', 'ปฏิบัติ', 'รวมคาบ']

    const sumColSpans = [
      [1, 1],
      [2, Math.max(2, totalCols - 4)],
      [Math.max(3, totalCols - 3), Math.max(3, totalCols - 3)],
      [totalCols - 2, totalCols - 2],
      [totalCols - 1, totalCols - 1],
      [totalCols, totalCols],
    ]

    sumHeaders.forEach((label, idx) => {
      const [cStart, cEnd] = sumColSpans[idx]
      if (cEnd > cStart) sheet.mergeCellsWithoutStyle(cursorRow, cStart, cursorRow, cEnd)
      const cell = sheet.getCell(cursorRow, cStart)
      cell.value = label
      cell.font = { name: FONT_NAME, size: 12, bold: true }
      cell.alignment = { horizontal: idx >= 3 ? 'center' : 'left', vertical: 'middle' }
      for (let c = cStart; c <= cEnd; c += 1) {
        sheet.getCell(cursorRow, c).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFECFDF5' },
        }
      }
      paintOuterBorders(sheet, cursorRow, cStart, cursorRow, cEnd)
    })
    sheet.getRow(cursorRow).height = 22
    cursorRow += 1

    for (const item of summary) {
      const vals = [
        item.subject_id,
        item.subject_name,
        mode === 'group' ? item.teacher_name : item.group_id,
        item.theoryCount,
        item.practiceCount,
        item.total,
      ]
      vals.forEach((val, idx) => {
        const [cStart, cEnd] = sumColSpans[idx]
        if (cEnd > cStart) sheet.mergeCellsWithoutStyle(cursorRow, cStart, cursorRow, cEnd)
        const cell = sheet.getCell(cursorRow, cStart)
        cell.value = val
        cell.font = { name: FONT_NAME, size: 12, bold: idx === 5 }
        cell.alignment = {
          horizontal: idx >= 3 ? 'center' : 'left',
          vertical: 'middle',
          wrapText: true,
        }
        paintOuterBorders(sheet, cursorRow, cStart, cursorRow, cEnd)
      })
      sheet.getRow(cursorRow).height = estimateRowHeight([item.subject_name], [38], 15, 20)
      cursorRow += 1
    }

    // Clean 1-row spacer between summary table and main schedule grid
    sheet.getRow(cursorRow).height = 12
    cursorRow += 1

    // Main Schedule Grid Header
    const dayHead = sheet.getCell(cursorRow, 1)
    dayHead.value = isEn ? 'Day / Period' : 'วัน / คาบ'
    dayHead.font = { name: FONT_NAME, size: 12, bold: true }
    dayHead.alignment = { horizontal: 'center', vertical: 'middle' }
    dayHead.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } }
    paintOuterBorders(sheet, cursorRow, 1, cursorRow, 1)

    periods.forEach((p, idx) => {
      const col = idx + 2
      const cell = sheet.getCell(cursorRow, col)
      cell.value = `${isEn ? 'P' : 'คาบ '}${p.period}\n${p.start}-${p.end}`
      cell.font = { name: FONT_NAME, size: 11, bold: true }
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } }
      paintOuterBorders(sheet, cursorRow, col, cursorRow, col)
    })
    sheet.getRow(cursorRow).height = 34
    cursorRow += 1

    // Main Schedule Grid Rows
    for (const dayRow of rows) {
      const dayCell = sheet.getCell(cursorRow, 1)
      dayCell.value = isEn
        ? DAY_LABELS[dayRow.day]?.en || dayRow.day
        : DAY_LABELS[dayRow.day]?.th || dayRow.day
      dayCell.font = { name: FONT_NAME, size: 12, bold: true }
      dayCell.alignment = { horizontal: 'center', vertical: 'middle' }
      dayCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } }
      paintOuterBorders(sheet, cursorRow, 1, cursorRow, 1)

      let colCursor = 2
      const rowTexts = [dayCell.value]
      const rowTextWidths = [colWidths[0]]

      for (const cellInfo of dayRow.cells) {
        const span = cellInfo.colspan || 1
        const cStart = colCursor
        const cEnd = colCursor + span - 1
        if (span > 1) {
          sheet.mergeCellsWithoutStyle(cursorRow, cStart, cursorRow, cEnd)
        }
        const xlCell = sheet.getCell(cursorRow, cStart)
        if (cellInfo.entry) {
          const e = cellInfo.entry
          const thirdLine =
            mode === 'group'
              ? `${e.teacher_name} (${e.room_id})`
              : mode === 'teacher'
                ? `${e.group_id} (${e.room_id})`
                : `${e.group_id} • ${e.teacher_name}`
          const text = `${e.subject_id}\n${e.subject_name}\n${thirdLine}`
          xlCell.value = text
          rowTexts.push(text)
          rowTextWidths.push(span * 18)
        } else {
          xlCell.value = ''
          rowTexts.push('')
          rowTextWidths.push(span * 18)
        }
        xlCell.font = { name: FONT_NAME, size: 11 }
        xlCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
        paintOuterBorders(sheet, cursorRow, cStart, cursorRow, cEnd)
        colCursor += span
      }

      sheet.getRow(cursorRow).height = estimateRowHeight(rowTexts, rowTextWidths, 15, 48)
      cursorRow += 1
    }
  }

  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  triggerBlobDownload(blob, `timetable-${mode}.xlsx`)
}
