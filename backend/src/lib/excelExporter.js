import ExcelJS from 'exceljs'
import { buildTimetableGrids, enrichAssignments } from './scheduleService.js'

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
const PERIOD_HEADERS = [
  'P1 (08-09)',
  'P2 (09-10)',
  'P3 (10-11)',
  'P4 (11-12)',
  'P5 Lunch',
  'P6 (13-14)',
  'P7 (14-15)',
  'P8 (15-16)',
  'P9 (16-17)',
  'P10 (17-18)',
]

function styleHeaderRow(row, fillHex = '0F766E') {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 }
  row.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
  row.height = 24
  row.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${fillHex}` } }
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    }
  })
}

function addEntityGridSheet(workbook, sheetName, grids, cellFormatter) {
  const ws = workbook.addWorksheet(sheetName)
  ws.columns = [
    { width: 12 },
    ...PERIOD_HEADERS.map(() => ({ width: 22 })),
  ]

  let cursorRow = 1
  for (const entity of grids) {
    const titleRow = ws.getRow(cursorRow)
    titleRow.getCell(1).value = `${entity.label} (${entity.scheduledPeriods} periods)`
    titleRow.font = { bold: true, size: 12, color: { argb: 'FF0F172A' } }
    ws.mergeCells(cursorRow, 1, cursorRow, 11)
    titleRow.height = 22
    cursorRow += 1

    const headerRow = ws.getRow(cursorRow)
    headerRow.values = ['Day', ...PERIOD_HEADERS]
    styleHeaderRow(headerRow)
    cursorRow += 1

    for (const day of DAYS) {
      const r = ws.getRow(cursorRow)
      r.getCell(1).value = day
      r.getCell(1).font = { bold: true }
      r.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' }
      r.height = 42

      for (let p = 1; p <= 10; p++) {
        const cell = r.getCell(p + 1)
        const slot = entity.grid[day][p]
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        }

        if (p === 5) {
          cell.value = 'พักกลางวัน'
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } }
          cell.font = { italic: true, color: { argb: 'FF92400E' }, size: 10 }
        } else if (slot.items.length > 0) {
          cell.value = slot.items.map(cellFormatter).join('\n---\n')
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: slot.items.length > 1 ? 'FFFEE2E2' : 'FFECFDF5' },
          }
          cell.font = { size: 9, color: { argb: 'FF0F172A' } }
        } else {
          cell.value = ''
        }
      }
      cursorRow += 1
    }
    cursorRow += 1
  }
}

export async function buildScheduleExcelBuffer({ dataset, schedule }) {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'AI Scheduling 4 Backend'
  wb.created = new Date()

  const enriched = enrichAssignments(dataset, schedule.assignments || [])
  const val = schedule.validation

  // Sheet 1: Summary & Validation Proof
  const summaryWs = wb.addWorksheet('Summary & KPIs')
  summaryWs.columns = [
    { width: 32 },
    { width: 28 },
    { width: 42 },
  ]
  const sTitle = summaryWs.addRow(['AI60-FINAL Timetable Validation & KPI Report'])
  sTitle.font = { bold: true, size: 15, color: { argb: 'FF0F766E' } }
  summaryWs.mergeCells('A1:C1')
  summaryWs.addRow([])

  const metaRows = [
    ['Schedule ID', schedule.id, ''],
    ['Dataset', schedule.datasetName || schedule.datasetId, ''],
    ['Strategy / Seed', `${schedule.strategy} (seed=${schedule.seed})`, 'Reproducible deterministic run'],
    ['Active Special Rules', (schedule.specialRules || []).join(', ') || 'None', 'Toggleable rules A-E'],
    ['Validation Status', val.valid ? 'PASS (0 Conflicts)' : `FAIL (${val.summary.totalViolations} violations)`, 'Verified by Independent JS Validator'],
    ['Scheduled / Required Periods', `${val.summary.scheduledPeriods} / ${val.summary.requiredPeriods}`, `${val.summary.completionPct}% completion`],
    ['Overall Room Utilization', `${val.kpis.overallRoomUtilizationPct}%`, 'Across active non-lunch timeslots'],
    ['Total Student Idle Gaps', val.kpis.totalStudentIdleGaps, 'Excludes period 5 lunch break'],
    ['Total Period 10 Classes', val.kpis.totalPeriod10Classes, '17:00-18:00 late slots'],
    ['Max Teacher Weekly / Daily Load', `${val.kpis.maxTeacherWeeklyLoad}/26 wk | ${val.kpis.maxTeacherDailyLoad}/6 day`, 'Hard limit H9'],
    ['Max Group Daily Load', `${val.kpis.maxGroupDailyLoad}/8 day`, 'Hard limit H3'],
  ]
  for (const mr of metaRows) {
    const r = summaryWs.addRow(mr)
    r.getCell(1).font = { bold: true }
  }

  summaryWs.addRow([])
  const ruleHdr = summaryWs.addRow(['Rule', 'Violations', 'Status'])
  styleHeaderRow(ruleHdr)
  const allRules = ['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'H7', 'H8', 'H9', 'H10', 'A', 'B', 'C', 'D', 'E']
  for (const rc of allRules) {
    const cnt = val.summary.violationCounts?.[rc] ?? 0
    const isSpecial = ['A', 'B', 'C', 'D', 'E'].includes(rc)
    const active = !isSpecial || (schedule.specialRules || []).includes(rc)
    summaryWs.addRow([rc, cnt, !active ? 'Not Active' : cnt === 0 ? 'PASS' : 'FAIL'])
  }

  // Sheet 2: Master Output (5 exact columns + readable helper columns)
  const masterWs = wb.addWorksheet('Master Schedule')
  masterWs.columns = [
    { header: 'group_id', key: 'group_id', width: 12 },
    { header: 'timeslot_id', key: 'timeslot_id', width: 12 },
    { header: 'subject_id', key: 'subject_id', width: 14 },
    { header: 'teacher_id', key: 'teacher_id', width: 12 },
    { header: 'room_id', key: 'room_id', width: 12 },
    { header: 'day', key: 'day', width: 8 },
    { header: 'period', key: 'period', width: 8 },
    { header: 'time', key: 'time', width: 14 },
    { header: 'subject_name', key: 'subject_name', width: 32 },
    { header: 'teacher_name', key: 'teacher_name', width: 22 },
    { header: 'room_name', key: 'room_name', width: 22 },
  ]
  styleHeaderRow(masterWs.getRow(1))
  for (const row of enriched) {
    masterWs.addRow({
      group_id: row.group_id,
      timeslot_id: row.timeslot_id,
      subject_id: row.subject_id,
      teacher_id: row.teacher_id,
      room_id: row.room_id,
      day: row.day,
      period: row.period,
      time: row.start && row.end ? `${row.start}-${row.end}` : '',
      subject_name: row.subject_name,
      teacher_name: row.teacher_name,
      room_name: row.room_name,
    })
  }

  // Sheet 3: By Student Group
  const groupGrids = buildTimetableGrids(dataset, enriched, 'group')
  addEntityGridSheet(
    wb,
    'By Group',
    groupGrids,
    (it) => `${it.subject_id}\n${it.subject_name}\n${it.teacher_id} | ${it.room_id}`
  )

  // Sheet 4: By Teacher
  const teacherGrids = buildTimetableGrids(dataset, enriched, 'teacher')
  addEntityGridSheet(
    wb,
    'By Teacher',
    teacherGrids,
    (it) => `${it.subject_id} (${it.group_id})\n${it.subject_name}\nRoom: ${it.room_id}`
  )

  // Sheet 5: By Room
  const roomGrids = buildTimetableGrids(dataset, enriched, 'room')
  addEntityGridSheet(
    wb,
    'By Room',
    roomGrids,
    (it) => `${it.group_id} | ${it.subject_id}\n${it.subject_name}\n${it.teacher_id}`
  )

  const buffer = await wb.xlsx.writeBuffer()
  return Buffer.from(buffer)
}
