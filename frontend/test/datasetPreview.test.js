import assert from 'node:assert/strict'
import test from 'node:test'
import { applyIssueFix, executeSafeAutoFixAll } from '../src/lib/autoCorrect.js'
import { describeChange, mapBackendCleansingLog, markWhitespace } from '../src/lib/cleaningPreview.js'
import { toCsvString } from '../src/lib/csv.js'
import { formatLabel, parseUploadBundle, parseUploadTables, validateUpload } from '../src/lib/datasetUpload.js'
import { createSizedSampleDatasets, DATASET_ORDER, DATASET_SCHEMAS } from '../src/lib/schemas.js'
import { validateDatasets } from '../src/lib/validate.js'

test('the 9-change preview does not mutate the sample and matches the confirmed changes', () => {
  const data = createSizedSampleDatasets('small', { withFormattingDefects: true })
  const before = structuredClone(data)
  const preview = executeSafeAutoFixAll(data)
  assert.deepEqual(data, before)
  assert.equal(preview.fixedCount, 9)
  assert.equal(validateDatasets(preview.datasets).autoCount, 0)
  assert.deepEqual(preview.datasets, executeSafeAutoFixAll(data).datasets)
  assert.equal(preview.logs.filter((item) => item.duplicateOfRow === 1).length, 3)
  const issue = validateDatasets(data).autoIssues.find((item) => item.code === 'EXACT_DUPLICATE_ROW')
  const { logEntry } = applyIssueFix(data, issue)
  assert.equal(logEntry.duplicateOfRow, 1)
  assert.equal(logEntry.row, issue.row + 1)
  assert.deepEqual(data, before)
})

test('trims precede bottom-up deletions and manual conflicts are never resolved automatically', () => {
  const row = { teacher_id: 'T1', teacher_name: 'A', role: 'Teacher' }
  const different = { ...row, teacher_name: 'B' }
  const data = { teacher: [row, {}, { ...row, role: ' Teacher ' }, different, row] }
  const { logs, datasets } = executeSafeAutoFixAll(data)
  assert.deepEqual(logs.map((item) => item.row), [3, 5, 3, 2])
  assert.deepEqual(datasets.teacher, [row, different])
  assert.equal(describeChange(logs.at(-1)).before, '(แถวว่าง)')
  assert.ok(validateDatasets(datasets).manualIssues.some((i) => i.code === 'CONFLICTING_DUPLICATE_PK'))
})

test('large batches include changes after the old 500-item cutoff', () => {
  const teacher = Array.from({ length: 501 }, (_, id) => ({
    teacher_id: String(id), teacher_name: ' Example ', role: 'Teacher',
  }))
  assert.equal(executeSafeAutoFixAll({ teacher }).fixedCount, 501)
})

test('visible whitespace preserves inner spaces and does not double all-space values', () => {
  assert.equal(markWhitespace('  '), '··')
  assert.equal(markWhitespace('\tA  B \r\n'), '⇥A  B·↵')
})

test('server preview and history show source lines, original duplicate and header edits', () => {
  const log = mapBackendCleansingLog([
    { file: 'teacher.csv', field: '*', row_number: 34, original_value: 'T1,A,Teacher',
      corrected_value: '(removed)', reason: 'Removed exact duplicate row (matches row 2)' },
    { file: 'room.csv', field: 'room_id', row_number: 1, original_value: ' room_id',
      corrected_value: 'room_id', reason: 'Trimmed leading/trailing whitespace in header' },
  ])
  const [duplicate, header] = log.map(describeChange)
  assert.equal(duplicate.location, 'บรรทัด 34')
  assert.equal(duplicate.retained, 'เก็บบรรทัด 2')
  assert.equal(duplicate.file, 'teacher.csv')
  assert.equal(header.before, '·room_id')
  assert.equal(header.after, 'room_id')
  assert.equal(describeChange({ source: 'manual', field: 'role', after: '(deleted)' }).isRow, false)
})

test('full uploads accept the four formats with a 15 MB limit per file', () => {
  const files = DATASET_ORDER.map((key) => ({ name: key + '.csv', size: 15 * 1024 ** 2 }))
  assert.equal(validateUpload(files, true), '')
  for (const name of ['a.XLSX', 'b.zip', 'c.json']) {
    assert.equal(validateUpload([{ name }], true), '')
    assert.ok(validateUpload([{ name }], false))
    assert.ok(validateUpload([{ name }, files[0]], true))
  }
  assert.ok(validateUpload([...files, files[0]], true))
  assert.ok(validateUpload([{ name: 'a.json', size: 15 * 1024 ** 2 + 1 }], true))
  assert.ok(validateUpload([{ name: 'a.xls' }], true))
  assert.ok(validateUpload(files.slice(1), true))
  assert.equal(validateUpload(files.slice(1), false), '')
  assert.equal(formatLabel('csv_multipart'), 'CSV × 7')
})

function rawSampleFiles() {
  const data = createSizedSampleDatasets('small', { withFormattingDefects: true })
  return Object.fromEntries(DATASET_ORDER.map((key) => [
    key, toCsvString(DATASET_SCHEMAS[key].columns, data[key]),
  ]))
}

test('import retains all nine fixes until the user confirms on the validation screen', () => {
  const { tables } = parseUploadBundle(rawSampleFiles())
  assert.equal(tables.teacher[1].role, '  Teacher ')
  assert.deepEqual(tables.teacher.at(-1), tables.teacher[0])
  assert.equal(validateDatasets(tables).autoCount, 9)
  const preview = executeSafeAutoFixAll(tables)
  assert.equal(preview.logs.length, 9)
  assert.equal(tables.teacher.length, preview.datasets.teacher.length + 1)
  assert.equal(tables.teacher[1].role, '  Teacher ')
})

test('manual conflicts and real blank rows reach validation, ignoring only the final newline', () => {
  const { tables } = parseUploadTables([{
    name: 'teacher.csv',
    text: 'teacher_id,teacher_name,role\r\nT1,A,Teacher\r\nT1,B,Teacher\r\n,,\r\n',
  }])
  assert.equal(tables.teacher.length, 3)
  const report = validateDatasets(tables)
  assert.ok(report.manualIssues.some((item) => item.code === 'CONFLICTING_DUPLICATE_PK'))
  assert.deepEqual(report.autoIssues.map((item) => item.code), ['BLANK_ROW'])
})

test('reject missing or header-only tables before the workspace is replaced', () => {
  const files = rawSampleFiles()
  assert.throws(() => parseUploadBundle({ ...files, teacher: 'teacher_id,teacher_name,role\n' }), /teacher.csv/)
  assert.throws(() => parseUploadBundle({ ...files, subject: undefined }), /subject.csv/)
  assert.throws(() => parseUploadBundle({ ...files, room: files.teacher }), /room.csv/)
})

test('standard enum casing defects (role, room_type, day) auto-fix cleanly while unknown values remain manual', () => {
  const data = {
    teacher: [
      { teacher_id: 'T1', teacher_name: 'A', role: 'leader' },
      { teacher_id: 'T2', teacher_name: 'B', role: 'TEACHER ' },
      { teacher_id: 'T3', teacher_name: 'C', role: 'Admin' },
    ],
    room: [
      { room_id: 'R1', room_name: 'Lab 1', room_type: 'LAB ', capacity: '30' },
      { room_id: 'R2', room_name: 'Room 2', room_type: 'theory', capacity: '35' },
      { room_id: 'R3', room_name: 'Room 3', room_type: 'Gym', capacity: '40' },
    ],
    timeslot: [
      { timeslot_id: 'TS1', day: 'mon', period: '1', start: '08:00', end: '09:00' },
      { timeslot_id: 'TS2', day: 'FRI ', period: '2', start: '09:00', end: '10:00' },
    ],
  }

  const report = validateDatasets(data)
  assert.equal(report.autoCount, 6)
  assert.ok(report.autoIssues.every((i) => i.code === 'NORMALIZE_ENUM_CASE'))
  // Unknown values 'Admin' and 'Gym' stay strictly manual!
  assert.equal(report.manualCount, 2)
  assert.ok(report.manualIssues.some((i) => i.currentValue === 'Admin'))
  assert.ok(report.manualIssues.some((i) => i.currentValue === 'Gym'))

  const fixed = executeSafeAutoFixAll(data)
  assert.equal(fixed.fixedCount, 6)
  assert.equal(fixed.datasets.teacher[0].role, 'Leader')
  assert.equal(fixed.datasets.teacher[1].role, 'Teacher')
  assert.equal(fixed.datasets.teacher[2].role, 'Admin')
  assert.equal(fixed.datasets.room[0].room_type, 'Lab')
  assert.equal(fixed.datasets.room[1].room_type, 'Theory')
  assert.equal(fixed.datasets.timeslot[0].day, 'Mon')
  assert.equal(fixed.datasets.timeslot[1].day, 'Fri')

  const afterReport = validateDatasets(fixed.datasets)
  assert.equal(afterReport.autoCount, 0)
  assert.equal(afterReport.manualCount, 2)

  const logDesc = describeChange(fixed.logs[1])
  assert.match(logDesc.method, /ตัดช่องว่างและปรับตัวพิมพ์/)
})
