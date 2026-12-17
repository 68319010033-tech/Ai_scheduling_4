import ExcelJS from 'exceljs'
import { triggerBlobDownload } from './csv'
import { DAY_LABELS } from './schemas'
import {
  buildFormalEntityHeader,
  buildFormalEntitySummary,
  buildGridMatrix,
  formatFormalCellLines,
  getEntriesForEntity,
  parseImageDataUrl,
} from './timetableFormat'

const BLACK_THIN = { style: 'thin', color: { argb: 'FF000000' } }
const BLACK_MEDIUM = { style: 'medium', color: { argb: 'FF000000' } }
const FONT_NAME = 'TH Sarabun New'

function sanitizeSheetName(raw, usedNames) {
  const base =
    String(raw || 'Sheet')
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

function formatDayFull(day, isEn) {
  if (isEn) return DAY_LABELS[day]?.en || day
  const th = DAY_LABELS[day]?.th || day
  return th.startsWith('วัน') ? th : `วัน${th}`
}

function paintOuterBorders(sheet, r1, c1, r2, c2, borderStyle = BLACK_THIN) {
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

function buildColumnLayout(periodCount) {
  // Exact 20-column layout for standard 10-period timetables:
  // Day = col 1 (14), every period P1-P10 has exact width 16,
  // Top Left Header = cols 1-3 (46), Top Right 2-col Subject Table = cols 4-20.
  if (periodCount === 10) {
    return {
      colWidths: [14, 16, 16, 12, 4, 16, 12, 4, 4, 4, 4, 4, 8, 8, 16, 16, 4, 4, 4, 4],
      headerSpan: [1, 3],
      headerLabelCol: 1,
      headerValueSpan: [2, 3],
      titleSpanWithLogo: [2, 3],
      leftSumSpans: [
        [4, 4], // code
        [5, 7], // name
        [8, 8], // T
        [9, 9], // P
        [10, 10], // C
        [11, 11], // H
      ],
      rightSumSpans: [
        [12, 13], // code
        [14, 16], // name
        [17, 17], // T
        [18, 18], // P
        [19, 19], // C
        [20, 20], // H
      ],
      periodSpans: [
        [2, 2],
        [3, 3],
        [4, 5],
        [6, 6],
        [7, 8],
        [9, 12],
        [13, 14],
        [15, 15],
        [16, 16],
        [17, 20],
      ],
      totalCols: 20,
    }
  }

  // Fallback dynamic layout if custom timeslot count !== 10
  const totalCols = Math.max(15, periodCount + 1)
  const colWidths = [14, ...Array.from({ length: totalCols - 1 }, () => 15)]
  const periodSpans = Array.from({ length: periodCount }, (_, idx) => [idx + 2, idx + 2])
  return {
    colWidths,
    headerSpan: [1, 3],
    headerLabelCol: 1,
    headerValueSpan: [2, 3],
    titleSpanWithLogo: [2, 3],
    leftSumSpans: [
      [4, 4],
      [5, 5],
      [6, 6],
      [7, 7],
      [8, 8],
      [9, 9],
    ],
    rightSumSpans: [
      [10, 10],
      [11, 11],
      [12, 12],
      [13, 13],
      [14, 14],
      [15, totalCols],
    ],
    periodSpans,
    totalCols,
  }
}

export async function exportTimetableExcel({
  entities,
  mode,
  entries,
  datasets = {},
  timeslots,
  meta = {},
  lang = 'th',
  splitBreaks = [],
}) {
  const isEn = lang === 'en'
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'Ai_scheduling_4'
  workbook.created = new Date()

  const parsedLogo = parseImageDataUrl(meta?.logoDataUrl)
  const logoImageId = parsedLogo
    ? workbook.addImage({
        base64: parsedLogo.base64,
        extension: parsedLogo.ext,
      })
    : null

  const usedSheetNames = new Set()

  for (const entity of entities) {
    const entityEntries = getEntriesForEntity(entries, mode, entity.id)
    const { periods, rows } = buildGridMatrix(entityEntries, timeslots, {
      mergeAdjacent: true,
      splitBreaks,
    })
    const summary = buildFormalEntitySummary(entityEntries, datasets?.subject || [])
    const header = buildFormalEntityHeader({
      entity,
      mode,
      datasets,
      entityEntries,
      meta,
      isEn,
    })

    const layout = buildColumnLayout(periods.length)
    const sheetName = sanitizeSheetName(entity.code || entity.name, usedSheetNames)
    const sheet = workbook.addWorksheet(sheetName, {
      pageSetup: {
        paperSize: 9,
        orientation: 'landscape',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 1,
        margins: { left: 0.25, right: 0.25, top: 0.25, bottom: 0.25, header: 0.1, footer: 0.1 },
      },
    })

    sheet.columns = layout.colWidths.map((w) => ({ width: w }))

    // Top block spans Rows 1 .. topEndRow (Row 1 = Subject Header, Rows 2..1+rowCount = Subject Rows)
    const topEndRow = 1 + summary.rowCount
    for (let r = 1; r <= topEndRow; r += 1) {
      sheet.getRow(r).height = r === 1 ? 22 : 20
    }

    // --- LEFT HEADER BLOCK (Logo + Institution + Title + Info Rows) ---
    if (logoImageId !== null) {
      sheet.addImage(logoImageId, {
        tl: { col: 0.15, row: 0.15 },
        ext: { width: 68, height: 68 },
      })
    }

    const [tStart, tEnd] = logoImageId !== null ? layout.titleSpanWithLogo : layout.headerSpan
    if (tEnd > tStart) sheet.mergeCellsWithoutStyle(1, tStart, 1, tEnd)
    const instCell = sheet.getCell(1, tStart)
    instCell.value = header.institution
    instCell.font = { name: FONT_NAME, size: 16, bold: true, color: { argb: 'FF000000' } }
    instCell.alignment = { horizontal: 'center', vertical: 'middle' }

    if (tEnd > tStart) sheet.mergeCellsWithoutStyle(2, tStart, 2, tEnd)
    const titleCell = sheet.getCell(2, tStart)
    titleCell.value = header.docTitle
    titleCell.font = { name: FONT_NAME, size: 14, bold: true, color: { argb: 'FF000000' } }
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' }

    if (header.effectiveDate) {
      if (tEnd > tStart) sheet.mergeCellsWithoutStyle(3, tStart, 3, tEnd)
      const effCell = sheet.getCell(3, tStart)
      effCell.value = header.effectiveDate
      effCell.font = { name: FONT_NAME, size: 11, bold: true, color: { argb: 'FF000000' } }
      effCell.alignment = { horizontal: 'center', vertical: 'middle' }
    }

    // Place metadata rows cleanly near the bottom of the Left Header Block
    const infoStartRow = Math.max(5, topEndRow - header.infoRows.length + 1)
    header.infoRows.forEach((info, idx) => {
      const r = infoStartRow + idx
      if (r > topEndRow) return
      const lblCell = sheet.getCell(r, layout.headerLabelCol)
      lblCell.value = info.label
      lblCell.font = { name: FONT_NAME, size: 12, bold: true, color: { argb: 'FF000000' } }
      lblCell.alignment = { horizontal: 'left', vertical: 'middle' }

      const [vStart, vEnd] = layout.headerValueSpan
      if (vEnd > vStart) sheet.mergeCellsWithoutStyle(r, vStart, r, vEnd)
      const valCell = sheet.getCell(r, vStart)
      valCell.value = info.value
      valCell.font = { name: FONT_NAME, size: 12, color: { argb: 'FF000000' } }
      valCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true }
    })

    paintOuterBorders(sheet, 1, layout.headerSpan[0], topEndRow, layout.headerSpan[1], BLACK_THIN)

    // --- RIGHT 2-COLUMN SUBJECT SUMMARY TABLE ---
    const sumColLabels = isEn
      ? ['Code', 'Subject', 'T', 'P', 'C', 'H']
      : ['รหัสวิชา', 'ชื่อวิชา', 'ท', 'ป', 'น', 'ช']

    const writeSummaryRowCells = (rowNum, spans, values, { bold = false, isHeader = false } = {}) => {
      spans.forEach(([c1, c2], idx) => {
        if (c2 > c1) sheet.mergeCellsWithoutStyle(rowNum, c1, rowNum, c2)
        const cell = sheet.getCell(rowNum, c1)
        cell.value = values[idx] ?? ''
        cell.font = { name: FONT_NAME, size: isHeader ? 12 : 11, bold: bold || isHeader, color: { argb: 'FF000000' } }
        cell.alignment = {
          horizontal: !isHeader && idx === 1 ? 'left' : 'center',
          vertical: 'middle',
          wrapText: false,
        }
        paintOuterBorders(sheet, rowNum, c1, rowNum, c2, BLACK_THIN)
      })
    }

    writeSummaryRowCells(1, layout.leftSumSpans, sumColLabels, { isHeader: true })
    writeSummaryRowCells(1, layout.rightSumSpans, sumColLabels, { isHeader: true })

    for (let i = 0; i < summary.rowCount; i += 1) {
      const r = 2 + i
      const left = summary.leftRows[i]
      const isTotalRow = i === summary.rowCount - 1
      const right = !isTotalRow ? summary.rightRows[i] : null

      writeSummaryRowCells(
        r,
        layout.leftSumSpans,
        left ? [left.subject_id, left.subject_name, left.theory, left.practice, left.credit, left.hours] : ['', '', '', '', '', ''],
      )

      if (isTotalRow) {
        // Merge right-side Code + Name for "รวม"
        const mergeStart = layout.rightSumSpans[0][0]
        const mergeEnd = layout.rightSumSpans[1][1]
        if (mergeEnd > mergeStart) sheet.mergeCellsWithoutStyle(r, mergeStart, r, mergeEnd)
        const totalLabelCell = sheet.getCell(r, mergeStart)
        totalLabelCell.value = isEn ? 'Total' : 'รวม'
        totalLabelCell.font = { name: FONT_NAME, size: 12, bold: true, color: { argb: 'FF000000' } }
        totalLabelCell.alignment = { horizontal: 'center', vertical: 'middle' }
        paintOuterBorders(sheet, r, mergeStart, r, mergeEnd, BLACK_THIN)

        const totalNums = [
          summary.totals.theory,
          summary.totals.practice,
          summary.totals.credit,
          summary.totals.hours,
        ]
        totalNums.forEach((num, nIdx) => {
          const [c1, c2] = layout.rightSumSpans[2 + nIdx]
          if (c2 > c1) sheet.mergeCellsWithoutStyle(r, c1, r, c2)
          const c = sheet.getCell(r, c1)
          c.value = num
          c.font = { name: FONT_NAME, size: 12, bold: true, color: { argb: 'FF000000' } }
          c.alignment = { horizontal: 'center', vertical: 'middle' }
          paintOuterBorders(sheet, r, c1, r, c2, BLACK_THIN)
        })
      } else {
        writeSummaryRowCells(
          r,
          layout.rightSumSpans,
          right ? [right.subject_id, right.subject_name, right.theory, right.practice, right.credit, right.hours] : ['', '', '', '', '', ''],
        )
      }
    }

    // --- BOTTOM MAIN TIMETABLE GRID (Starts immediately below top section) ---
    let cursorRow = topEndRow + 1

    const dayHead = sheet.getCell(cursorRow, 1)
    dayHead.value = isEn ? 'Day/Period/Time' : 'วัน/คาบ/เวลา'
    dayHead.font = { name: FONT_NAME, size: 12, bold: true, color: { argb: 'FF000000' } }
    dayHead.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    paintOuterBorders(sheet, cursorRow, 1, cursorRow, 1, BLACK_THIN)

    periods.forEach((p, idx) => {
      const [c1, c2] = layout.periodSpans[idx]
      if (c2 > c1) sheet.mergeCellsWithoutStyle(cursorRow, c1, cursorRow, c2)
      const cell = sheet.getCell(cursorRow, c1)
      cell.value = `${p.period}\n${p.start}-${p.end}`
      cell.font = { name: FONT_NAME, size: 11, bold: true, color: { argb: 'FF000000' } }
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
      paintOuterBorders(sheet, cursorRow, c1, cursorRow, c2, BLACK_THIN)
    })
    sheet.getRow(cursorRow).height = 34
    cursorRow += 1

    for (const dayRow of rows) {
      const dayCell = sheet.getCell(cursorRow, 1)
      dayCell.value = formatDayFull(dayRow.day, isEn)
      dayCell.font = { name: FONT_NAME, size: 13, bold: true, color: { argb: 'FF000000' } }
      dayCell.alignment = { horizontal: 'center', vertical: 'middle' }
      paintOuterBorders(sheet, cursorRow, 1, cursorRow, 1, BLACK_THIN)

      let pIdx = 0
      for (const cellInfo of dayRow.cells) {
        const span = cellInfo.colspan || 1
        const cStart = layout.periodSpans[pIdx][0]
        const cEnd = layout.periodSpans[Math.min(layout.periodSpans.length - 1, pIdx + span - 1)][1]
        if (cEnd > cStart) {
          sheet.mergeCellsWithoutStyle(cursorRow, cStart, cursorRow, cEnd)
        }
        const xlCell = sheet.getCell(cursorRow, cStart)
        if (cellInfo.entry) {
          const lines = formatFormalCellLines(cellInfo.entry, mode)
          xlCell.value = lines.join('\n')
          xlCell.font = { name: FONT_NAME, size: 12, color: { argb: 'FF000000' } }
        } else if (cellInfo.period === 5) {
          xlCell.value = isEn ? 'Break' : 'พัก'
          xlCell.font = { name: FONT_NAME, size: 13, bold: true, color: { argb: 'FF000000' } }
        } else {
          xlCell.value = ''
          xlCell.font = { name: FONT_NAME, size: 12, color: { argb: 'FF000000' } }
        }
        xlCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
        paintOuterBorders(sheet, cursorRow, cStart, cursorRow, cEnd, BLACK_THIN)
        pIdx += span
      }

      sheet.getRow(cursorRow).height = 60
      cursorRow += 1
    }

    // Crisp outer frame around entire sheet
    paintOuterBorders(sheet, 1, 1, cursorRow - 1, layout.totalCols, BLACK_MEDIUM)
  }

  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  triggerBlobDownload(blob, `timetable-${mode}.xlsx`)
}
