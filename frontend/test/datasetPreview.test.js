import assert from 'node:assert/strict'
import test from 'node:test'
import { applyIssueFix, executeSafeAutoFixAll } from '../src/lib/autoCorrect.js'
import { describeChange, mapBackendCleansingLog, markWhitespace } from '../src/lib/cleaningPreview.js'
import { formatLabel, reviewUpload, validateUpload } from '../src/lib/datasetUpload.js'
import { createSizedSampleDatasets, DATASET_ORDER } from '../src/lib/schemas.js'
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

test('header-only templates cannot replace the workspace, even if the API accepts them', () => {
  const rawRowCounts = Object.fromEntries(DATASET_ORDER.map((key) => [key, 0]))
  const report = { ok: true, summary: { rawRowCounts } }
  const result = reviewUpload(report)
  assert.equal(result.ok, false)
  assert.equal(result.errors.length, 7)
  assert.equal(report.ok, true)
  const failed = { ok: false, errors: [{ code: 'MISSING_FILE' }] }
  assert.equal(reviewUpload(failed), failed)
})
