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

async function rotateDataUrl90CCW(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onerror = () => reject(new Error('ROTATE_IMAGE_FAILED'))
    img.onload = () => {
      const w = img.naturalWidth || img.width
      const h = img.naturalHeight || img.height
      const canvas = document.createElement('canvas')
      canvas.width = h
      canvas.height = w
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        reject(new Error('CANVAS_UNAVAILABLE'))
        return
      }
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.translate(0, w)
      ctx.rotate(-Math.PI / 2)
      ctx.drawImage(img, 0, 0)
      resolve({
        dataUrl: canvas.toDataURL('image/png'),
        width: canvas.width,
        height: canvas.height,
      })
    }
    img.src = dataUrl
  })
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
      // Always render the wide formal horizontal timetable layout;
      // when Portrait paper is selected, rotate it 90° CCW so the landscape table fills the vertical A4 sheet.
      stage.innerHTML = buildPageHtml({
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
      let finalDataUrl = await toPng(pageEl, {
        cacheBust: true,
        pixelRatio: 2,
        backgroundColor: '#ffffff',
      })
      let imgW = pageEl.offsetWidth
      let imgH = Math.max(1, pageEl.offsetHeight)

      if (pdfOrientation === 'portrait') {
        const rotated = await rotateDataUrl90CCW(finalDataUrl)
        finalDataUrl = rotated.dataUrl
        imgW = rotated.width
        imgH = Math.max(1, rotated.height)
      }

      if (i > 0) pdf.addPage('a4', pdfOrientation)

      const imgRatio = imgW / imgH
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

      pdf.addImage(finalDataUrl, 'PNG', xOffset, yOffset, renderW, renderH, undefined, 'FAST')
    }

    const pdfBlob = pdf.output('blob')
    triggerBlobDownload(pdfBlob, `timetable-${mode}-${pdfOrientation}.pdf`)
  } finally {
    if (stage.parentNode) stage.parentNode.removeChild(stage)
  }
}
