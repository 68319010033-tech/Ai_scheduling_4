import { toPng } from 'html-to-image'
import { jsPDF } from 'jspdf'
import { triggerBlobDownload } from './csv'
import { DAY_LABELS } from './schemas'
import {
  buildEntitySubjectSummary,
  buildGridMatrix,
  getEntriesForEntity,
} from './timetableFormat'

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function buildPageHtml({ entity, mode, entityEntries, timeslots, meta, isEn, seed }) {
  const { periods, rows } = buildGridMatrix(entityEntries, timeslots, true)
  const summary = buildEntitySubjectSummary(entityEntries)

  const summaryHtml = summary
    .map(
      (s) => `
      <tr>
        <td style="border:1px solid #334155;padding:4px 6px;font-family:monospace;font-weight:600;">${escapeHtml(s.subject_id)}</td>
        <td style="border:1px solid #334155;padding:4px 6px;">${escapeHtml(s.subject_name)}</td>
        <td style="border:1px solid #334155;padding:4px 6px;">${escapeHtml(mode === 'group' ? s.teacher_name : s.group_id)}</td>
        <td style="border:1px solid #334155;padding:4px 6px;text-align:center;">${s.theoryCount}</td>
        <td style="border:1px solid #334155;padding:4px 6px;text-align:center;">${s.practiceCount}</td>
        <td style="border:1px solid #334155;padding:4px 6px;text-align:center;font-weight:700;">${s.total}</td>
      </tr>
    `,
    )
    .join('')

  const gridHeaderHtml = periods
    .map(
      (p) => `
      <th style="border:1px solid #1e293b;background:#f1f5f9;padding:6px 4px;text-align:center;font-size:12px;">
        <div style="font-weight:700;">${isEn ? `P${p.period}` : `คาบ ${p.period}`}</div>
        <div style="font-size:10px;font-weight:400;color:#475569;">${escapeHtml(p.start)}-${escapeHtml(p.end)}</div>
      </th>
    `,
    )
    .join('')

  const gridBodyHtml = rows
    .map((dayRow) => {
      const dayLabel = isEn
        ? DAY_LABELS[dayRow.day]?.en || dayRow.day
        : DAY_LABELS[dayRow.day]?.th || dayRow.day

      const cellsHtml = dayRow.cells
        .map((c) => {
          const spanAttr = c.colspan > 1 ? ` colspan="${c.colspan}"` : ''
          if (!c.entry) {
            return `<td${spanAttr} style="border:1px solid #1e293b;padding:6px 4px;height:64px;background:#ffffff;"></td>`
          }
          const e = c.entry
          const line3 =
            mode === 'group'
              ? `${e.teacher_name} (${e.room_id})`
              : mode === 'teacher'
                ? `${e.group_id} (${e.room_id})`
                : `${e.group_id} • ${e.teacher_name}`
          return `
            <td${spanAttr} style="border:1px solid #1e293b;padding:6px 5px;height:64px;text-align:center;vertical-align:middle;background:#ffffff;">
              <div style="font-family:monospace;font-size:11px;font-weight:700;color:#111111;">${escapeHtml(e.subject_id)}</div>
              <div style="font-size:12px;font-weight:600;color:#111111;margin-top:2px;line-height:1.25;">${escapeHtml(e.subject_name)}</div>
              <div style="font-size:10px;color:#334155;margin-top:2px;">${escapeHtml(line3)}</div>
            </td>
          `
        })
        .join('')

      return `
        <tr>
          <th style="border:1px solid #1e293b;background:#f8fafc;padding:6px 8px;text-align:left;font-size:12px;font-weight:700;white-space:nowrap;">
            ${escapeHtml(dayLabel)}
          </th>
          ${cellsHtml}
        </tr>
      `
    })
    .join('')

  return `
    <div class="pdf-page" style="width:1122px;min-height:794px;box-sizing:border-box;padding:28px 32px;background:#ffffff;color:#111111;font-family:'Sarabun','Noto Sans Thai',sans-serif;">
      <div style="text-align:center;border-bottom:2px solid #064e3b;padding-bottom:8px;margin-bottom:12px;">
        <div style="font-size:19px;font-weight:700;color:#064e3b;">
          ${escapeHtml(isEn ? `${meta.institutionEn} — ${meta.termEn}` : `${meta.institutionTh} — ${meta.termTh}`)}
        </div>
        <div style="font-size:14px;font-weight:600;color:#111111;margin-top:3px;">
          ${escapeHtml(isEn ? entity.metaEn : entity.metaTh)}${seed !== null ? ` &nbsp;|&nbsp; Seed #${seed}` : ''}
        </div>
      </div>

      <table style="width:100%;border-collapse:collapse;font-size:12px;margin-bottom:14px;color:#111111;">
        <thead>
          <tr style="background:#ecfdf5;">
            <th style="border:1px solid #334155;padding:5px 6px;text-align:left;width:120px;">${isEn ? 'Code' : 'รหัสวิชา'}</th>
            <th style="border:1px solid #334155;padding:5px 6px;text-align:left;">${isEn ? 'Subject Name' : 'ชื่อรายวิชา'}</th>
            <th style="border:1px solid #334155;padding:5px 6px;text-align:left;width:190px;">${mode === 'group' ? (isEn ? 'Teacher' : 'อาจารย์ผู้สอน') : isEn ? 'Group' : 'กลุ่มเรียน'}</th>
            <th style="border:1px solid #334155;padding:5px 6px;text-align:center;width:64px;">${isEn ? 'Theory' : 'ทฤษฎี'}</th>
            <th style="border:1px solid #334155;padding:5px 6px;text-align:center;width:64px;">${isEn ? 'Practice' : 'ปฏิบัติ'}</th>
            <th style="border:1px solid #334155;padding:5px 6px;text-align:center;width:64px;">${isEn ? 'Total' : 'รวม'}</th>
          </tr>
        </thead>
        <tbody>${summaryHtml}</tbody>
      </table>

      <table style="width:100%;border-collapse:collapse;table-layout:fixed;color:#111111;">
        <thead>
          <tr>
            <th style="border:1px solid #1e293b;background:#f1f5f9;padding:6px 8px;text-align:left;width:86px;font-size:12px;">
              ${isEn ? 'Day / Period' : 'วัน / คาบ'}
            </th>
            ${gridHeaderHtml}
          </tr>
        </thead>
        <tbody>${gridBodyHtml}</tbody>
      </table>
    </div>
  `
}

/**
 * Direct PDF download without invoking window.print().
 * Renders white-isolated .pdf-render-stage pages so Thai diacritics & Dark Mode isolation stay crisp.
 */
export async function exportTimetablePdf({
  entities,
  mode,
  entries,
  timeslots,
  meta,
  lang = 'th',
  seed = null,
}) {
  const isEn = lang === 'en'
  const stage = document.createElement('div')
  stage.className = 'pdf-render-stage'
  stage.style.cssText =
    'position:fixed;left:-12000px;top:0;z-index:-1;background:#ffffff;color:#111111;color-scheme:light;pointer-events:none;'
  document.body.appendChild(stage)

  try {
    const pdf = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: 'a4',
      compress: true,
    })

    const pageWidthMm = pdf.internal.pageSize.getWidth()
    const pageHeightMm = pdf.internal.pageSize.getHeight()

    for (let i = 0; i < entities.length; i += 1) {
      const entity = entities[i]
      const entityEntries = getEntriesForEntity(entries, mode, entity.id)
      stage.innerHTML = buildPageHtml({
        entity,
        mode,
        entityEntries,
        timeslots,
        meta,
        isEn,
        seed,
      })

      const pageEl = stage.querySelector('.pdf-page')
      const dataUrl = await toPng(pageEl, {
        cacheBust: true,
        pixelRatio: 2,
        backgroundColor: '#ffffff',
      })

      if (i > 0) pdf.addPage('a4', 'landscape')

      const imgRatio = pageEl.offsetWidth / Math.max(1, pageEl.offsetHeight)
      const boxRatio = pageWidthMm / pageHeightMm
      let renderW = pageWidthMm
      let renderH = pageHeightMm
      if (imgRatio > boxRatio) {
        renderH = pageWidthMm / imgRatio
      } else {
        renderW = pageHeightMm * imgRatio
      }
      const xOffset = (pageWidthMm - renderW) / 2
      const yOffset = (pageHeightMm - renderH) / 2

      pdf.addImage(dataUrl, 'PNG', xOffset, yOffset, renderW, renderH, undefined, 'FAST')
    }

    const pdfBlob = pdf.output('blob')
    triggerBlobDownload(pdfBlob, `timetable-${mode}.pdf`)
  } finally {
    if (stage.parentNode) stage.parentNode.removeChild(stage)
  }
}
