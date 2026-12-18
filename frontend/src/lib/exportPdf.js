import { toPng } from 'html-to-image'
import { jsPDF } from 'jspdf'
import { triggerBlobDownload } from './csv'
import { DAY_LABELS } from './schemas'
import {
  buildFormalEntityHeader,
  buildFormalEntitySummary,
  buildGridMatrix,
  formatFormalCellLines,
  getEntriesForEntity,
} from './timetableFormat'

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function formatDayFull(day, isEn) {
  if (isEn) return DAY_LABELS[day]?.en || day
  const th = DAY_LABELS[day]?.th || day
  return th.startsWith('วัน') ? th : `วัน${th}`
}

function buildPageHtml({ entity, mode, entityEntries, datasets, timeslots, meta, isEn, splitBreaks }) {
  const { periods, rows } = buildGridMatrix(entityEntries, timeslots, {
    mergeAdjacent: true,
    splitBreaks: splitBreaks || [],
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

  const sumCols = isEn
    ? ['Code', 'Subject', 'T', 'P', 'C', 'H']
    : ['รหัสวิชา', 'ชื่อวิชา', 'ท', 'ป', 'น', 'ช']

  const summaryBodyHtml = Array.from({ length: summary.rowCount }, (_, i) => {
    const left = summary.leftRows[i] || null
    const isTotalRow = i === summary.rowCount - 1
    const right = !isTotalRow ? summary.rightRows[i] || null : null

    const leftCells = left
      ? `
        <td style="border:1px solid #000;padding:1.5px 4px;text-align:center;white-space:nowrap;">${escapeHtml(left.subject_id)}</td>
        <td style="border:1px solid #000;padding:1.5px 4px;text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(left.subject_name)}</td>
        <td style="border:1px solid #000;padding:1.5px 2px;text-align:center;">${left.theory}</td>
        <td style="border:1px solid #000;padding:1.5px 2px;text-align:center;">${left.practice}</td>
        <td style="border:1px solid #000;padding:1.5px 2px;text-align:center;">${left.credit}</td>
        <td style="border:1px solid #000;padding:1.5px 2px;text-align:center;">${left.hours}</td>
      `
      : `
        <td style="border:1px solid #000;padding:1.5px 4px;">&nbsp;</td>
        <td style="border:1px solid #000;padding:1.5px 4px;">&nbsp;</td>
        <td style="border:1px solid #000;padding:1.5px 2px;">&nbsp;</td>
        <td style="border:1px solid #000;padding:1.5px 2px;">&nbsp;</td>
        <td style="border:1px solid #000;padding:1.5px 2px;">&nbsp;</td>
        <td style="border:1px solid #000;padding:1.5px 2px;">&nbsp;</td>
      `

    let rightCells = ''
    if (isTotalRow) {
      rightCells = `
        <td colspan="2" style="border:1px solid #000;padding:1.5px 4px;text-align:center;font-weight:700;">${isEn ? 'Total' : 'รวม'}</td>
        <td style="border:1px solid #000;padding:1.5px 2px;text-align:center;font-weight:700;">${summary.totals.theory}</td>
        <td style="border:1px solid #000;padding:1.5px 2px;text-align:center;font-weight:700;">${summary.totals.practice}</td>
        <td style="border:1px solid #000;padding:1.5px 2px;text-align:center;font-weight:700;">${summary.totals.credit}</td>
        <td style="border:1px solid #000;padding:1.5px 2px;text-align:center;font-weight:700;">${summary.totals.hours}</td>
      `
    } else if (right) {
      rightCells = `
        <td style="border:1px solid #000;padding:1.5px 4px;text-align:center;white-space:nowrap;">${escapeHtml(right.subject_id)}</td>
        <td style="border:1px solid #000;padding:1.5px 4px;text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(right.subject_name)}</td>
        <td style="border:1px solid #000;padding:1.5px 2px;text-align:center;">${right.theory}</td>
        <td style="border:1px solid #000;padding:1.5px 2px;text-align:center;">${right.practice}</td>
        <td style="border:1px solid #000;padding:1.5px 2px;text-align:center;">${right.credit}</td>
        <td style="border:1px solid #000;padding:1.5px 2px;text-align:center;">${right.hours}</td>
      `
    } else {
      rightCells = `
        <td style="border:1px solid #000;padding:1.5px 4px;">&nbsp;</td>
        <td style="border:1px solid #000;padding:1.5px 4px;">&nbsp;</td>
        <td style="border:1px solid #000;padding:1.5px 2px;">&nbsp;</td>
        <td style="border:1px solid #000;padding:1.5px 2px;">&nbsp;</td>
        <td style="border:1px solid #000;padding:1.5px 2px;">&nbsp;</td>
        <td style="border:1px solid #000;padding:1.5px 2px;">&nbsp;</td>
      `
    }

    return `<tr style="height:21px;">${leftCells}${rightCells}</tr>`
  }).join('')

  const infoRowsHtml = header.infoRows
    .map(
      (r) => `
      <tr>
        <td style="padding:2px 6px 2px 0;font-weight:700;white-space:nowrap;vertical-align:top;width:82px;">${escapeHtml(r.label)}</td>
        <td style="padding:2px 0;vertical-align:top;">${escapeHtml(r.value)}</td>
      </tr>
    `,
    )
    .join('')

  const logoHtml = meta?.logoDataUrl
    ? `<img src="${meta.logoDataUrl}" alt="logo" style="width:62px;height:62px;object-fit:contain;flex-shrink:0;" />`
    : ''

  const gridHeaderHtml = periods
    .map(
      (p) => `
      <th style="border:1px solid #000;padding:4px 2px;text-align:center;vertical-align:middle;background:#ffffff;">
        <div style="font-size:12px;font-weight:700;line-height:1.2;">${p.period}</div>
        <div style="font-size:9.5px;font-weight:700;line-height:1.2;margin-top:1px;">${escapeHtml(p.start)}-${escapeHtml(p.end)}</div>
      </th>
    `,
    )
    .join('')

  const gridBodyHtml = rows
    .map((dayRow) => {
      const dayLabel = formatDayFull(dayRow.day, isEn)
      const cellsHtml = dayRow.cells
        .map((c) => {
          const spanAttr = c.colspan > 1 ? ` colspan="${c.colspan}"` : ''
          if (!c.entry) {
            if (c.period === 5) {
              return `<td${spanAttr} style="border:1px solid #000;padding:4px 2px;height:78px;text-align:center;vertical-align:middle;font-size:13px;font-weight:700;background:#ffffff;">${isEn ? 'Break' : 'พัก'}</td>`
            }
            return `<td${spanAttr} style="border:1px solid #000;padding:4px 2px;height:78px;background:#ffffff;"></td>`
          }
          const [l1, l2, l3] = formatFormalCellLines(c.entry, mode)
          return `
            <td${spanAttr} style="border:1px solid #000;padding:4px 3px;height:78px;text-align:center;vertical-align:middle;background:#ffffff;">
              <div style="font-size:11px;font-weight:700;line-height:1.25;color:#000000;">${escapeHtml(l1)}</div>
              <div style="font-size:11.5px;font-weight:500;line-height:1.25;color:#000000;margin-top:4px;">${escapeHtml(l2)}</div>
              <div style="font-size:11px;font-weight:400;line-height:1.25;color:#000000;margin-top:4px;">${escapeHtml(l3)}</div>
            </td>
          `
        })
        .join('')

      return `
        <tr>
          <th style="border:1px solid #000;padding:4px 6px;text-align:center;vertical-align:middle;font-size:12px;font-weight:700;white-space:nowrap;background:#ffffff;">
            ${escapeHtml(dayLabel)}
          </th>
          ${cellsHtml}
        </tr>
      `
    })
    .join('')

  return `
    <div class="pdf-page" style="width:1122px;min-height:794px;box-sizing:border-box;padding:20px 24px;background:#ffffff;color:#000000;font-family:'Sarabun','TH Sarabun New','Noto Sans Thai',sans-serif;">
      <!-- Top Split Section: Left Institution/Logo/Metadata + Right 2-Column Subject Summary -->
      <div style="display:flex;align-items:stretch;width:100%;border:1.5px solid #000;border-bottom:none;box-sizing:border-box;">
        <div style="width:34%;box-sizing:border-box;padding:8px 10px;border-right:1px solid #000;display:flex;flex-direction:column;justify-content:space-between;">
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
            ${logoHtml}
            <div style="flex:1;text-align:center;">
              <div style="font-size:16px;font-weight:700;line-height:1.25;color:#000000;">${escapeHtml(header.institution)}</div>
              <div style="font-size:13.5px;font-weight:700;line-height:1.25;margin-top:2px;color:#000000;">${escapeHtml(header.docTitle)}</div>
              ${
                header.effectiveDate
                  ? `<div style="font-size:11px;font-weight:600;line-height:1.25;margin-top:2px;color:#000000;">${escapeHtml(header.effectiveDate)}</div>`
                  : ''
              }
            </div>
          </div>
          <table style="width:100%;border-collapse:collapse;font-size:11.5px;line-height:1.35;color:#000000;">
            <tbody>${infoRowsHtml}</tbody>
          </table>
        </div>

        <div style="width:66%;box-sizing:border-box;">
          <table style="width:100%;height:100%;border-collapse:collapse;table-layout:fixed;font-size:10.5px;color:#000000;">
            <colgroup>
              <col style="width:12%;" />
              <col style="width:24%;" />
              <col style="width:3.5%;" />
              <col style="width:3.5%;" />
              <col style="width:3.5%;" />
              <col style="width:3.5%;" />
              <col style="width:12%;" />
              <col style="width:24%;" />
              <col style="width:3.5%;" />
              <col style="width:3.5%;" />
              <col style="width:3.5%;" />
              <col style="width:3.5%;" />
            </colgroup>
            <thead>
              <tr style="height:22px;font-weight:700;">
                ${[...sumCols, ...sumCols]
                  .map(
                    (lbl) =>
                      `<th style="border:1px solid #000;border-top:none;padding:2px 2px;text-align:center;font-weight:700;background:#ffffff;">${escapeHtml(lbl)}</th>`,
                  )
                  .join('')}
              </tr>
            </thead>
            <tbody>${summaryBodyHtml}</tbody>
          </table>
        </div>
      </div>

      <!-- Bottom Section: Full-Width Sharp Square Timetable Grid -->
      <table style="width:100%;border-collapse:collapse;table-layout:fixed;border:1.5px solid #000;color:#000000;">
        <thead>
          <tr>
            <th style="border:1px solid #000;padding:4px 4px;text-align:center;vertical-align:middle;width:82px;font-size:11px;font-weight:700;background:#ffffff;">
              ${isEn ? 'Day/Period/Time' : 'วัน/คาบ/เวลา'}
            </th>
            ${gridHeaderHtml}
          </tr>
        </thead>
        <tbody>${gridBodyHtml}</tbody>
      </table>
    </div>
  `
}

function buildPortraitPageHtml({ entity, mode, entityEntries, datasets, timeslots, meta, isEn, splitBreaks }) {
  const { periods, rows } = buildGridMatrix(entityEntries, timeslots, {
    mergeAdjacent: true,
    splitBreaks: splitBreaks || [],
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

  const sumCols = isEn
    ? ['Code', 'Subject Name', 'T', 'P', 'C', 'H']
    : ['รหัสวิชา', 'ชื่อรายวิชา', 'ท', 'ป', 'น', 'ช']

  const summaryRowsHtml = summary.rows
    .map(
      (s) => `
      <tr style="height:21px;">
        <td style="border:1px solid #000;padding:2px 5px;text-align:center;white-space:nowrap;">${escapeHtml(s.subject_id)}</td>
        <td style="border:1px solid #000;padding:2px 6px;text-align:left;">${escapeHtml(s.subject_name)}</td>
        <td style="border:1px solid #000;padding:2px 4px;text-align:center;">${s.theory}</td>
        <td style="border:1px solid #000;padding:2px 4px;text-align:center;">${s.practice}</td>
        <td style="border:1px solid #000;padding:2px 4px;text-align:center;">${s.credit}</td>
        <td style="border:1px solid #000;padding:2px 4px;text-align:center;">${s.hours}</td>
      </tr>
    `,
    )
    .join('')

  const totalRowHtml = `
    <tr style="height:22px;font-weight:700;">
      <td colspan="2" style="border:1px solid #000;padding:2px 6px;text-align:center;font-weight:700;">${isEn ? 'Total' : 'รวม'}</td>
      <td style="border:1px solid #000;padding:2px 4px;text-align:center;font-weight:700;">${summary.totals.theory}</td>
      <td style="border:1px solid #000;padding:2px 4px;text-align:center;font-weight:700;">${summary.totals.practice}</td>
      <td style="border:1px solid #000;padding:2px 4px;text-align:center;font-weight:700;">${summary.totals.credit}</td>
      <td style="border:1px solid #000;padding:2px 4px;text-align:center;font-weight:700;">${summary.totals.hours}</td>
    </tr>
  `

  const infoGridHtml = header.infoRows
    .map(
      (r) => `
      <div style="display:flex;gap:6px;font-size:11.5px;line-height:1.35;">
        <span style="font-weight:700;white-space:nowrap;">${escapeHtml(r.label)}:</span>
        <span>${escapeHtml(r.value)}</span>
      </div>
    `,
    )
    .join('')

  const logoHtml = meta?.logoDataUrl
    ? `<img src="${meta.logoDataUrl}" alt="logo" style="width:60px;height:60px;object-fit:contain;flex-shrink:0;" />`
    : ''

  const gridHeaderHtml = periods
    .map(
      (p) => `
      <th style="border:1px solid #000;padding:4px 1px;text-align:center;vertical-align:middle;background:#ffffff;">
        <div style="font-size:11px;font-weight:700;line-height:1.15;">${p.period}</div>
        <div style="font-size:8.5px;font-weight:700;line-height:1.15;margin-top:1px;">${escapeHtml(p.start)}-${escapeHtml(p.end)}</div>
      </th>
    `,
    )
    .join('')

  const gridBodyHtml = rows
    .map((dayRow) => {
      const dayLabel = formatDayFull(dayRow.day, isEn)
      const cellsHtml = dayRow.cells
        .map((c) => {
          const spanAttr = c.colspan > 1 ? ` colspan="${c.colspan}"` : ''
          if (!c.entry) {
            if (c.period === 5) {
              return `<td${spanAttr} style="border:1px solid #000;padding:3px 2px;height:86px;text-align:center;vertical-align:middle;font-size:12px;font-weight:700;background:#ffffff;">${isEn ? 'Break' : 'พัก'}</td>`
            }
            return `<td${spanAttr} style="border:1px solid #000;padding:3px 2px;height:86px;background:#ffffff;"></td>`
          }
          const [l1, l2, l3] = formatFormalCellLines(c.entry, mode)
          return `
            <td${spanAttr} style="border:1px solid #000;padding:3px 2px;height:86px;text-align:center;vertical-align:middle;background:#ffffff;">
              <div style="font-size:9.5px;font-weight:700;line-height:1.2;color:#000000;word-break:break-word;">${escapeHtml(l1)}</div>
              <div style="font-size:9.5px;font-weight:500;line-height:1.2;color:#000000;margin-top:3px;word-break:break-word;">${escapeHtml(l2)}</div>
              <div style="font-size:9px;font-weight:400;line-height:1.2;color:#000000;margin-top:3px;word-break:break-word;">${escapeHtml(l3)}</div>
            </td>
          `
        })
        .join('')

      return `
        <tr>
          <th style="border:1px solid #000;padding:4px 3px;text-align:center;vertical-align:middle;font-size:11px;font-weight:700;white-space:nowrap;background:#ffffff;">
            ${escapeHtml(dayLabel)}
          </th>
          ${cellsHtml}
        </tr>
      `
    })
    .join('')

  return `
    <div class="pdf-page" style="width:794px;min-height:1122px;box-sizing:border-box;padding:24px 24px;background:#ffffff;color:#000000;font-family:'Sarabun','TH Sarabun New','Noto Sans Thai',sans-serif;">
      <!-- Portrait Header: Logo + Institution + Metadata -->
      <div style="border:1.5px solid #000;padding:10px 14px;margin-bottom:10px;">
        <div style="display:flex;align-items:center;gap:12px;">
          ${logoHtml}
          <div style="flex:1;text-align:center;">
            <div style="font-size:17px;font-weight:700;line-height:1.25;color:#000000;">${escapeHtml(header.institution)}</div>
            <div style="font-size:14px;font-weight:700;line-height:1.25;margin-top:2px;color:#000000;">${escapeHtml(header.docTitle)}</div>
            ${
              header.effectiveDate
                ? `<div style="font-size:11px;font-weight:600;line-height:1.25;margin-top:2px;color:#000000;">${escapeHtml(header.effectiveDate)}</div>`
                : ''
            }
          </div>
          ${logoHtml ? '<div style="width:60px;flex-shrink:0;"></div>' : ''}
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 16px;border-top:1px solid #000;margin-top:8px;padding-top:8px;">
          ${infoGridHtml}
        </div>
      </div>

      <!-- Portrait Subject Summary Table -->
      <table style="width:100%;border-collapse:collapse;table-layout:fixed;border:1.5px solid #000;font-size:11px;margin-bottom:12px;color:#000000;">
        <colgroup>
          <col style="width:17%;" />
          <col style="width:55%;" />
          <col style="width:7%;" />
          <col style="width:7%;" />
          <col style="width:7%;" />
          <col style="width:7%;" />
        </colgroup>
        <thead>
          <tr style="height:24px;font-weight:700;">
            ${sumCols
              .map(
                (lbl) =>
                  `<th style="border:1px solid #000;padding:2px 4px;text-align:center;font-weight:700;background:#ffffff;">${escapeHtml(lbl)}</th>`,
              )
              .join('')}
          </tr>
        </thead>
        <tbody>
          ${summaryRowsHtml}
          ${totalRowHtml}
        </tbody>
      </table>

      <!-- Portrait Full-Width Timetable Grid -->
      <table style="width:100%;border-collapse:collapse;table-layout:fixed;border:1.5px solid #000;color:#000000;">
        <thead>
          <tr>
            <th style="border:1px solid #000;padding:4px 2px;text-align:center;vertical-align:middle;width:62px;font-size:10px;font-weight:700;background:#ffffff;">
              ${isEn ? 'Day/Time' : 'วัน/คาบ'}
            </th>
            ${gridHeaderHtml}
          </tr>
        </thead>
        <tbody>${gridBodyHtml}</tbody>
      </table>
    </div>
  `
}

async function waitForImages(container) {
  const imgs = [...container.querySelectorAll('img')]
  await Promise.all(
    imgs.map((img) =>
      img.complete
        ? Promise.resolve()
        : new Promise((resolve) => {
            img.onload = resolve
            img.onerror = resolve
          }),
    ),
  )
}

/**
 * Direct PDF download without invoking window.print().
 * Renders crisp white-isolated .pdf-render-stage pages matching official Thai timetable layout.
 */
export async function exportTimetablePdf({
  entities,
  mode,
  entries,
  datasets = {},
  timeslots,
  meta,
  lang = 'th',
  splitBreaks = [],
  orientation = 'landscape',
}) {
  const isEn = lang === 'en'
  const pdfOrientation = orientation === 'portrait' ? 'portrait' : 'landscape'
  const stage = document.createElement('div')
  stage.className = 'pdf-render-stage'
  stage.style.cssText =
    'position:fixed;left:-12000px;top:0;z-index:-1;background:#ffffff;color:#000000;color-scheme:light;pointer-events:none;'
  document.body.appendChild(stage)

  try {
    const pdf = new jsPDF({
      orientation: pdfOrientation,
      unit: 'mm',
      format: 'a4',
      compress: true,
    })

    const pageWidthMm = pdf.internal.pageSize.getWidth()
    const pageHeightMm = pdf.internal.pageSize.getHeight()

    for (let i = 0; i < entities.length; i += 1) {
      const entity = entities[i]
      const entityEntries = getEntriesForEntity(entries, mode, entity.id)
      const renderFn = pdfOrientation === 'portrait' ? buildPortraitPageHtml : buildPageHtml
      stage.innerHTML = renderFn({
        entity,
        mode,
        entityEntries,
        datasets,
        timeslots,
        meta,
        isEn,
        splitBreaks,
      })

      await waitForImages(stage)

      const pageEl = stage.querySelector('.pdf-page')
      const dataUrl = await toPng(pageEl, {
        cacheBust: true,
        pixelRatio: 2,
        backgroundColor: '#ffffff',
      })

      if (i > 0) pdf.addPage('a4', pdfOrientation)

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
    triggerBlobDownload(pdfBlob, `timetable-${mode}-${pdfOrientation}.pdf`)
  } finally {
    if (stage.parentNode) stage.parentNode.removeChild(stage)
  }
}
