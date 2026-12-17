import {
  AlignmentType,
  BorderStyle,
  Document,
  Packer,
  PageBreak,
  PageOrientation,
  Paragraph,
  ShadingType,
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
  buildEntitySubjectSummary,
  buildGridMatrix,
  getEntriesForEntity,
} from './timetableFormat'

const WORD_FONT = 'TH Sarabun New'

const TABLE_BORDERS = {
  top: { style: BorderStyle.SINGLE, size: 6, color: '1E293B' },
  bottom: { style: BorderStyle.SINGLE, size: 6, color: '1E293B' },
  left: { style: BorderStyle.SINGLE, size: 6, color: '1E293B' },
  right: { style: BorderStyle.SINGLE, size: 6, color: '1E293B' },
  insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: '475569' },
  insideVertical: { style: BorderStyle.SINGLE, size: 4, color: '475569' },
}

const CELL_MARGINS = { top: 60, bottom: 60, left: 80, right: 80 }

function makeRun(text, { bold = false, size = 24, color = '111111' } = {}) {
  return new TextRun({
    text: String(text ?? ''),
    font: WORD_FONT,
    bold,
    size,
    color,
  })
}

function makeCell(lines, { bold = false, align = AlignmentType.CENTER, shade = null, colSpan = 1, size = 22 } = {}) {
  const arr = Array.isArray(lines) ? lines : [lines]
  return new TableCell({
    columnSpan: colSpan,
    verticalAlign: VerticalAlign.CENTER,
    margins: CELL_MARGINS,
    shading: shade ? { type: ShadingType.CLEAR, color: 'auto', fill: shade } : undefined,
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
  timeslots,
  meta,
  lang = 'th',
  seed = null,
}) {
  const isEn = lang === 'en'
  const children = []

  entities.forEach((entity, entityIdx) => {
    if (entityIdx > 0) {
      children.push(new Paragraph({ children: [new PageBreak()] }))
    }

    const entityEntries = getEntriesForEntity(entries, mode, entity.id)
    const { periods, rows } = buildGridMatrix(entityEntries, timeslots, true)
    const summary = buildEntitySubjectSummary(entityEntries)

    // Header Title
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 60 },
        children: [
          makeRun(
            isEn ? `${meta.institutionEn} — ${meta.termEn}` : `${meta.institutionTh} — ${meta.termTh}`,
            { bold: true, size: 32, color: '064E3B' },
          ),
        ],
      }),
    )

    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 140 },
        children: [
          makeRun(
            `${isEn ? entity.metaEn : entity.metaTh}${seed !== null ? `  |  Seed #${seed}` : ''}`,
            { bold: true, size: 26 },
          ),
        ],
      }),
    )

    // Subject Summary Table
    const sumHeaderLabels = isEn
      ? ['Code', 'Subject Name', mode === 'group' ? 'Teacher' : 'Group', 'Theory', 'Practice', 'Total']
      : ['รหัสวิชา', 'ชื่อรายวิชา', mode === 'group' ? 'อาจารย์ผู้สอน' : 'กลุ่มเรียน', 'ทฤษฎี', 'ปฏิบัติ', 'รวม']

    const summaryRows = [
      new TableRow({
        tableHeader: true,
        children: sumHeaderLabels.map((lbl, idx) =>
          makeCell(lbl, {
            bold: true,
            shade: 'ECFDF5',
            align: idx >= 3 ? AlignmentType.CENTER : AlignmentType.LEFT,
            size: 22,
          }),
        ),
      }),
      ...summary.map(
        (s) =>
          new TableRow({
            children: [
              makeCell(s.subject_id, { align: AlignmentType.LEFT, size: 22 }),
              makeCell(s.subject_name, { align: AlignmentType.LEFT, size: 22 }),
              makeCell(mode === 'group' ? s.teacher_name : s.group_id, { align: AlignmentType.LEFT, size: 22 }),
              makeCell(String(s.theoryCount), { align: AlignmentType.CENTER, size: 22 }),
              makeCell(String(s.practiceCount), { align: AlignmentType.CENTER, size: 22 }),
              makeCell(String(s.total), { bold: true, align: AlignmentType.CENTER, size: 22 }),
            ],
          }),
      ),
    ]

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: TABLE_BORDERS,
        rows: summaryRows,
      }),
    )

    // Clean spacer paragraph
    children.push(new Paragraph({ spacing: { before: 120, after: 120 }, children: [] }))

    // Main Timetable Grid
    const gridRows = [
      new TableRow({
        tableHeader: true,
        children: [
          makeCell(isEn ? 'Day / Period' : 'วัน / คาบ', { bold: true, shade: 'F1F5F9', size: 22 }),
          ...periods.map((p) =>
            makeCell([`${isEn ? 'P' : 'คาบ '}${p.period}`, `${p.start}-${p.end}`], {
              bold: true,
              shade: 'F1F5F9',
              size: 20,
            }),
          ),
        ],
      }),
      ...rows.map(
        (dayRow) =>
          new TableRow({
            children: [
              makeCell(
                isEn ? DAY_LABELS[dayRow.day]?.en || dayRow.day : DAY_LABELS[dayRow.day]?.th || dayRow.day,
                { bold: true, shade: 'F8FAFC', size: 22 },
              ),
              ...dayRow.cells.map((cellInfo) => {
                if (!cellInfo.entry) {
                  return makeCell('', { colSpan: cellInfo.colspan || 1, size: 20 })
                }
                const e = cellInfo.entry
                const line3 =
                  mode === 'group'
                    ? `${e.teacher_name} (${e.room_id})`
                    : mode === 'teacher'
                      ? `${e.group_id} (${e.room_id})`
                      : `${e.group_id} • ${e.teacher_name}`
                return makeCell([e.subject_id, e.subject_name, line3], {
                  colSpan: cellInfo.colspan || 1,
                  size: 20,
                })
              }),
            ],
          }),
      ),
    ]

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: TABLE_BORDERS,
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
            margin: { top: 640, bottom: 640, left: 640, right: 640 },
          },
        },
        children,
      },
    ],
  })

  const blob = await Packer.toBlob(doc)
  triggerBlobDownload(blob, `timetable-${mode}.docx`)
}
