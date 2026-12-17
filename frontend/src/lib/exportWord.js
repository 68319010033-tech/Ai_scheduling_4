import {
  AlignmentType,
  BorderStyle,
  Document,
  ImageRun,
  Packer,
  PageBreak,
  PageOrientation,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx'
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

const WORD_FONT = 'TH Sarabun New'

const BLACK_BORDERS = {
  top: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
  bottom: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
  left: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
  right: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
  insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
  insideVertical: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
}

const NO_BORDERS = {
  top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
}

const CELL_MARGINS = { top: 36, bottom: 36, left: 48, right: 48 }
const TIGHT_MARGINS = { top: 20, bottom: 20, left: 32, right: 32 }

function formatDayFull(day, isEn) {
  if (isEn) return DAY_LABELS[day]?.en || day
  const th = DAY_LABELS[day]?.th || day
  return th.startsWith('วัน') ? th : `วัน${th}`
}

function makeRun(text, { bold = false, size = 22, color = '000000' } = {}) {
  return new TextRun({
    text: String(text ?? ''),
    font: WORD_FONT,
    bold,
    size,
    color,
  })
}

function makeCell(
  lines,
  { bold = false, align = AlignmentType.CENTER, colSpan = 1, size = 20, margins = CELL_MARGINS, widthPct = null } = {},
) {
  const arr = Array.isArray(lines) ? lines : [lines]
  return new TableCell({
    columnSpan: colSpan,
    width: widthPct ? { size: widthPct, type: WidthType.PERCENTAGE } : undefined,
    verticalAlign: VerticalAlign.CENTER,
    margins,
    children: arr.map(
      (line, idx) =>
        new Paragraph({
          alignment: align,
          spacing: { before: 0, after: 0 },
          children: [makeRun(line, { bold: bold || (arr.length > 1 && idx === 0), size })],
        }),
    ),
  })
}

export async function exportTimetableWord({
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
  const parsedLogo = parseImageDataUrl(meta?.logoDataUrl)
  const children = []

  entities.forEach((entity, entityIdx) => {
    if (entityIdx > 0) {
      children.push(new Paragraph({ children: [new PageBreak()] }))
    }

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

    // --- LEFT HEADER PANE ---
    const titleParagraphs = [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 0, after: 20 },
        children: [makeRun(header.institution, { bold: true, size: 28 })],
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 0, after: 20 },
        children: [makeRun(header.docTitle, { bold: true, size: 24 })],
      }),
    ]
    if (header.effectiveDate) {
      titleParagraphs.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 0, after: 20 },
          children: [makeRun(header.effectiveDate, { bold: true, size: 20 })],
        }),
      )
    }

    const topBannerRow = parsedLogo
      ? new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          borders: NO_BORDERS,
          rows: [
            new TableRow({
              children: [
                new TableCell({
                  width: { size: 24, type: WidthType.PERCENTAGE },
                  verticalAlign: VerticalAlign.CENTER,
                  margins: { top: 0, bottom: 0, left: 0, right: 60 },
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      spacing: { before: 0, after: 0 },
                      children: [
                        new ImageRun({
                          type: parsedLogo.ext === 'png' ? 'png' : 'jpg',
                          data: parsedLogo.bytes,
                          transformation: { width: 56, height: 56 },
                        }),
                      ],
                    }),
                  ],
                }),
                new TableCell({
                  width: { size: 76, type: WidthType.PERCENTAGE },
                  verticalAlign: VerticalAlign.CENTER,
                  children: titleParagraphs,
                }),
              ],
            }),
          ],
        })
      : new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          borders: NO_BORDERS,
          rows: [
            new TableRow({
              children: [
                new TableCell({
                  width: { size: 100, type: WidthType.PERCENTAGE },
                  verticalAlign: VerticalAlign.CENTER,
                  children: titleParagraphs,
                }),
              ],
            }),
          ],
        })

    const infoTable = new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: NO_BORDERS,
      rows: header.infoRows.map(
        (r) =>
          new TableRow({
            children: [
              new TableCell({
                width: { size: 28, type: WidthType.PERCENTAGE },
                margins: { top: 15, bottom: 15, left: 0, right: 40 },
                children: [
                  new Paragraph({
                    spacing: { before: 0, after: 0 },
                    children: [makeRun(r.label, { bold: true, size: 20 })],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 72, type: WidthType.PERCENTAGE },
                margins: { top: 15, bottom: 15, left: 0, right: 0 },
                children: [
                  new Paragraph({
                    spacing: { before: 0, after: 0 },
                    children: [makeRun(r.value, { size: 20 })],
                  }),
                ],
              }),
            ],
          }),
      ),
    })

    // --- RIGHT 2-COLUMN SUBJECT SUMMARY TABLE ---
    const sumCols = isEn
      ? ['Code', 'Subject', 'T', 'P', 'C', 'H']
      : ['รหัสวิชา', 'ชื่อวิชา', 'ท', 'ป', 'น', 'ช']
    const halfWidths = [12, 24, 3.5, 3.5, 3.5, 3.5]

    const summaryTableRows = [
      new TableRow({
        tableHeader: true,
        children: [...sumCols, ...sumCols].map((lbl, idx) =>
          makeCell(lbl, {
            bold: true,
            align: AlignmentType.CENTER,
            size: 18,
            margins: TIGHT_MARGINS,
            widthPct: halfWidths[idx % 6],
          }),
        ),
      }),
      ...Array.from({ length: summary.rowCount }, (_, i) => {
        const left = summary.leftRows[i]
        const isTotalRow = i === summary.rowCount - 1
        const right = !isTotalRow ? summary.rightRows[i] : null

        const leftCells = left
          ? [
              makeCell(left.subject_id, { size: 18, margins: TIGHT_MARGINS, widthPct: halfWidths[0] }),
              makeCell(left.subject_name, {
                align: AlignmentType.LEFT,
                size: 18,
                margins: TIGHT_MARGINS,
                widthPct: halfWidths[1],
              }),
              makeCell(String(left.theory), { size: 18, margins: TIGHT_MARGINS, widthPct: halfWidths[2] }),
              makeCell(String(left.practice), { size: 18, margins: TIGHT_MARGINS, widthPct: halfWidths[3] }),
              makeCell(String(left.credit), { size: 18, margins: TIGHT_MARGINS, widthPct: halfWidths[4] }),
              makeCell(String(left.hours), { size: 18, margins: TIGHT_MARGINS, widthPct: halfWidths[5] }),
            ]
          : halfWidths.map((w) => makeCell('', { size: 18, margins: TIGHT_MARGINS, widthPct: w }))

        let rightCells = []
        if (isTotalRow) {
          rightCells = [
            makeCell(isEn ? 'Total' : 'รวม', {
              bold: true,
              colSpan: 2,
              size: 18,
              margins: TIGHT_MARGINS,
              widthPct: halfWidths[0] + halfWidths[1],
            }),
            makeCell(String(summary.totals.theory), {
              bold: true,
              size: 18,
              margins: TIGHT_MARGINS,
              widthPct: halfWidths[2],
            }),
            makeCell(String(summary.totals.practice), {
              bold: true,
              size: 18,
              margins: TIGHT_MARGINS,
              widthPct: halfWidths[3],
            }),
            makeCell(String(summary.totals.credit), {
              bold: true,
              size: 18,
              margins: TIGHT_MARGINS,
              widthPct: halfWidths[4],
            }),
            makeCell(String(summary.totals.hours), {
              bold: true,
              size: 18,
              margins: TIGHT_MARGINS,
              widthPct: halfWidths[5],
            }),
          ]
        } else if (right) {
          rightCells = [
            makeCell(right.subject_id, { size: 18, margins: TIGHT_MARGINS, widthPct: halfWidths[0] }),
            makeCell(right.subject_name, {
              align: AlignmentType.LEFT,
              size: 18,
              margins: TIGHT_MARGINS,
              widthPct: halfWidths[1],
            }),
            makeCell(String(right.theory), { size: 18, margins: TIGHT_MARGINS, widthPct: halfWidths[2] }),
            makeCell(String(right.practice), { size: 18, margins: TIGHT_MARGINS, widthPct: halfWidths[3] }),
            makeCell(String(right.credit), { size: 18, margins: TIGHT_MARGINS, widthPct: halfWidths[4] }),
            makeCell(String(right.hours), { size: 18, margins: TIGHT_MARGINS, widthPct: halfWidths[5] }),
          ]
        } else {
          rightCells = halfWidths.map((w) => makeCell('', { size: 18, margins: TIGHT_MARGINS, widthPct: w }))
        }

        return new TableRow({ children: [...leftCells, ...rightCells] })
      }),
    ]

    const topCompositeTable = new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: BLACK_BORDERS,
      rows: [
        new TableRow({
          children: [
            new TableCell({
              width: { size: 34, type: WidthType.PERCENTAGE },
              verticalAlign: VerticalAlign.TOP,
              margins: { top: 80, bottom: 60, left: 90, right: 90 },
              children: [
                topBannerRow,
                new Paragraph({ spacing: { before: 60, after: 40 }, children: [] }),
                infoTable,
              ],
            }),
            new TableCell({
              width: { size: 66, type: WidthType.PERCENTAGE },
              verticalAlign: VerticalAlign.TOP,
              margins: { top: 0, bottom: 0, left: 0, right: 0 },
              children: [
                new Table({
                  width: { size: 100, type: WidthType.PERCENTAGE },
                  borders: BLACK_BORDERS,
                  rows: summaryTableRows,
                }),
              ],
            }),
          ],
        }),
      ],
    })

    children.push(topCompositeTable)

    // Minimal tight spacer so Word keeps top and bottom tables cleanly distinct
    children.push(new Paragraph({ spacing: { before: 40, after: 40 }, children: [] }))

    // --- BOTTOM MAIN TIMETABLE GRID ---
    const gridRows = [
      new TableRow({
        tableHeader: true,
        children: [
          makeCell(isEn ? 'Day/Period/Time' : 'วัน/คาบ/เวลา', { bold: true, size: 20 }),
          ...periods.map((p) =>
            makeCell([String(p.period), `${p.start}-${p.end}`], {
              bold: true,
              size: 18,
            }),
          ),
        ],
      }),
      ...rows.map(
        (dayRow) =>
          new TableRow({
            children: [
              makeCell(formatDayFull(dayRow.day, isEn), { bold: true, size: 21 }),
              ...dayRow.cells.map((cellInfo) => {
                if (!cellInfo.entry) {
                  if (cellInfo.period === 5) {
                    return makeCell(isEn ? 'Break' : 'พัก', {
                      bold: true,
                      colSpan: cellInfo.colspan || 1,
                      size: 21,
                    })
                  }
                  return makeCell('', { colSpan: cellInfo.colspan || 1, size: 19 })
                }
                const lines = formatFormalCellLines(cellInfo.entry, mode)
                return makeCell(lines, {
                  colSpan: cellInfo.colspan || 1,
                  size: 19,
                })
              }),
            ],
          }),
      ),
    ]

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: BLACK_BORDERS,
        rows: gridRows,
      }),
    )
  })

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            size: {
              orientation: PageOrientation.LANDSCAPE,
            },
            margin: { top: 480, bottom: 480, left: 480, right: 480 },
          },
        },
        children,
      },
    ],
  })

  const blob = await Packer.toBlob(doc)
  triggerBlobDownload(blob, `timetable-${mode}.docx`)
}
