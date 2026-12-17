import { buildTimetableGrids, enrichAssignments } from './scheduleService.js'

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
const PERIOD_LABELS = [
  '1<br><small>08:00-09:00</small>',
  '2<br><small>09:00-10:00</small>',
  '3<br><small>10:00-11:00</small>',
  '4<br><small>11:00-12:00</small>',
  '5<br><small>พักกลางวัน</small>',
  '6<br><small>13:00-14:00</small>',
  '7<br><small>14:00-15:00</small>',
  '8<br><small>15:00-16:00</small>',
  '9<br><small>16:00-17:00</small>',
  '10<br><small>17:00-18:00</small>',
]

function esc(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function buildPrintableHtml({ dataset, schedule, view = 'group', filterId = null }) {
  const mode = ['group', 'teacher', 'room'].includes(view) ? view : 'group'
  const enriched = enrichAssignments(dataset, schedule.assignments || [])
  const grids = buildTimetableGrids(dataset, enriched, mode, filterId)
  const val = schedule.validation

  const formatCell = (it) => {
    if (mode === 'teacher') {
      return `<div class="cell-item"><strong>${esc(it.subject_id)}</strong> (${esc(it.group_id)})<br><span>${esc(it.subject_name)}</span><br><small>ห้อง ${esc(it.room_id)}</small></div>`
    }
    if (mode === 'room') {
      return `<div class="cell-item"><strong>${esc(it.group_id)}</strong> · ${esc(it.subject_id)}<br><span>${esc(it.subject_name)}</span><br><small>ครู ${esc(it.teacher_id)}</small></div>`
    }
    return `<div class="cell-item"><strong>${esc(it.subject_id)}</strong><br><span>${esc(it.subject_name)}</span><br><small>${esc(it.teacher_id)} | ${esc(it.room_id)}</small></div>`
  }

  const tablesHtml = grids
    .map((ent) => {
      const bodyRows = DAYS.map((day) => {
        const tds = []
        for (let p = 1; p <= 10; p++) {
          if (p === 5) {
            tds.push('<td class="lunch">พัก</td>')
          } else {
            const items = ent.grid[day][p].items
            const cls = items.length > 1 ? 'conflict' : items.length === 1 ? 'busy' : 'empty'
            tds.push(`<td class="${cls}">${items.map(formatCell).join('')}</td>`)
          }
        }
        return `<tr><th>${day}</th>${tds.join('')}</tr>`
      }).join('')

      return `
        <section class="entity-card">
          <h2>${esc(ent.label)} <span class="badge">${ent.scheduledPeriods} คาบ</span></h2>
          <table>
            <thead>
              <tr><th>วัน/คาบ</th>${PERIOD_LABELS.map((l) => `<th>${l}</th>`).join('')}</tr>
            </thead>
            <tbody>${bodyRows}</tbody>
          </table>
        </section>
      `
    })
    .join('')

  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>ตารางเรียน/ตารางสอน — ${esc(schedule.name || schedule.id)}</title>
  <style>
    @page { size: A4 landscape; margin: 10mm; }
    * { box-sizing: border-box; }
    body { font-family: "Sarabun", "Noto Sans Thai", system-ui, sans-serif; color: #0f172a; margin: 16px; background: #f8fafc; }
    header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #0f766e; padding-bottom: 10px; margin-bottom: 16px; }
    h1 { margin: 0; font-size: 20px; color: #0f766e; }
    .meta { font-size: 13px; color: #475569; margin-top: 4px; }
    .status-pass { background: #dcfce7; color: #166534; padding: 6px 12px; border-radius: 999px; font-weight: 700; font-size: 13px; }
    .status-fail { background: #fee2e2; color: #991b1b; padding: 6px 12px; border-radius: 999px; font-weight: 700; font-size: 13px; }
    .entity-card { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; margin-bottom: 18px; page-break-inside: avoid; }
    .entity-card h2 { margin: 0 0 8px; font-size: 15px; display: flex; justify-content: space-between; align-items: center; }
    .badge { background: #f1f5f9; color: #334155; padding: 2px 8px; border-radius: 6px; font-size: 12px; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 11px; }
    th, td { border: 1px solid #cbd5e1; padding: 4px; text-align: center; vertical-align: middle; word-wrap: break-word; }
    thead th { background: #0f766e; color: #ffffff; font-weight: 600; }
    tbody th { background: #f1f5f9; width: 52px; }
    td.lunch { background: #fef3c7; color: #92400e; font-style: italic; width: 42px; }
    td.busy { background: #f0fdfa; }
    td.conflict { background: #fee2e2; }
    .cell-item strong { color: #0f766e; }
    .cell-item small { color: #475569; }
    @media print { body { background: #ffffff; margin: 0; } .entity-card { border: none; padding: 4px 0; } }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>ระบบจัดตารางสอนอัตโนมัติ AI60-FINAL (${esc(mode.toUpperCase())} View)</h1>
      <div class="meta">
        Dataset: <strong>${esc(schedule.datasetName || schedule.datasetId)}</strong> ·
        Strategy: <strong>${esc(schedule.strategy)}</strong> (seed=${esc(schedule.seed)}) ·
        Special Rules: <strong>${esc((schedule.specialRules || []).join(', ') || 'None')}</strong> ·
        Periods: <strong>${val.summary.scheduledPeriods}/${val.summary.requiredPeriods}</strong> ·
        Room Util: <strong>${val.kpis.overallRoomUtilizationPct}%</strong>
      </div>
    </div>
    <div class="${val.valid ? 'status-pass' : 'status-fail'}">
      ${val.valid ? 'PASS · 0 Conflicts' : `FAIL · ${val.summary.totalViolations} Violations`}
    </div>
  </header>
  ${tablesHtml || '<p>ไม่พบข้อมูลตารางตามเงื่อนไขที่เลือก</p>'}
</body>
</html>`
}
