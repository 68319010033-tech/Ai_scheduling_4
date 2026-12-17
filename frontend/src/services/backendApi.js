import { apiDownloadFile, apiRequest } from './apiClient.js'
import { toCsvString } from '../lib/csv.js'
import { DATASET_ORDER, DATASET_SCHEMAS } from '../lib/schemas.js'

/**
 * Convert client-side 7-table row arrays into the `{ teacher: "...", ... }` CSV strings object
 * expected by POST /api/datasets/preview, POST /api/datasets, and PUT /api/datasets/:id.
 */
export function serializeDatasetsToCsvMap(datasets) {
  const files = {}
  for (const key of DATASET_ORDER) {
    const schema = DATASET_SCHEMAS[key]
    files[key] = toCsvString(schema.columns, datasets[key] || [], { withBom: false })
  }
  return files
}

/* ==================== Templates & Samples (Public) ==================== */

export function fetchBackendTemplates() {
  return apiRequest('/api/datasets/templates')
}

export function downloadBackendTemplateCsv(fileKey) {
  const filename = fileKey.endsWith('.csv') ? fileKey : `${fileKey}.csv`
  return apiDownloadFile(
    `/api/datasets/templates?file=${encodeURIComponent(fileKey)}&format=csv`,
    filename,
  )
}

export function fetchBackendSamplesCatalog() {
  return apiRequest('/api/datasets/samples')
}

export function downloadExcelTemplate() {
  return apiDownloadFile('/api/datasets/templates?format=xlsx', 'ai60_input_template.xlsx')
}

export function downloadSampleFile(sampleId, format) {
  return apiDownloadFile(
    `/api/datasets/samples/${encodeURIComponent(sampleId)}?format=${encodeURIComponent(format)}`,
    `${sampleId}_dataset.${format}`,
  )
}

export function fetchBackendSampleBundle(sampleId, { autoCleanse = false } = {}) {
  return apiRequest(
    `/api/datasets/samples/${encodeURIComponent(sampleId)}?autoCleanse=${autoCleanse ? 'true' : 'false'}`,
  )
}

/* ==================== Datasets (Cookie Auth) ==================== */

export function uploadDataset(files, mode = 'preview', { name, description, signal } = {}) {
  const body = new FormData()
  for (const file of files) body.append('files', file)
  body.set('mode', mode)
  body.set('autoCleanse', 'true')
  if (name) body.set('name', name)
  if (description) body.set('description', description)
  return apiRequest('/api/datasets/upload', { method: 'POST', body, signal })
}

export function previewDatasetOnBackend({ files = null, sampleId = null, autoCleanse = true }) {
  return apiRequest('/api/datasets/preview', {
    method: 'POST',
    body: {
      ...(files ? { files } : {}),
      ...(sampleId ? { sampleId } : {}),
      autoCleanse,
    },
  })
}

export function createDatasetOnBackend({
  name,
  description = '',
  files = null,
  sampleId = null,
  autoCleanse = true,
}) {
  return apiRequest('/api/datasets', {
    method: 'POST',
    body: {
      name,
      description,
      autoCleanse,
      ...(files ? { files } : {}),
      ...(sampleId ? { sampleId } : {}),
    },
  })
}

export function listDatasetsOnBackend() {
  return apiRequest('/api/datasets')
}

export function getDatasetOnBackend(datasetId, { includeRows = true } = {}) {
  return apiRequest(
    `/api/datasets/${encodeURIComponent(datasetId)}?includeRows=${includeRows ? 'true' : 'false'}`,
  )
}

export function updateDatasetOnBackend(
  datasetId,
  { expectedVersion, name, description, files, autoCleanse = true },
) {
  return apiRequest(`/api/datasets/${encodeURIComponent(datasetId)}`, {
    method: 'PUT',
    body: {
      expectedVersion,
      ...(name !== undefined ? { name } : {}),
      ...(description !== undefined ? { description } : {}),
      ...(files ? { files, autoCleanse } : {}),
    },
  })
}

export function deleteDatasetOnBackend(datasetId) {
  return apiRequest(`/api/datasets/${encodeURIComponent(datasetId)}`, {
    method: 'DELETE',
  })
}

export function downloadBackendCleansingLogCsv(datasetId) {
  return apiDownloadFile(
    `/api/datasets/${encodeURIComponent(datasetId)}/cleansing-log?format=csv`,
    `cleansing_log_${datasetId}.csv`,
  )
}

/* ==================== Scheduling Jobs (Cookie Auth) ==================== */

export function enqueueSolveJob({
  datasetId,
  specialRules = [],
  strategy = 'agentic',
  seed = 42,
  timeLimitSec = 20,
  optimizeSoft = true,
  label = '',
  idempotencyKey = '',
}) {
  return apiRequest('/api/jobs', {
    method: 'POST',
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
    body: {
      datasetId,
      specialRules,
      strategy,
      seed,
      timeLimitSec,
      optimizeSoft,
      label,
    },
  })
}

export function getJobStatus(jobId) {
  return apiRequest(`/api/jobs/${encodeURIComponent(jobId)}`)
}

export function getQueueStatus() {
  return apiRequest('/api/jobs/queue/status')
}

export function cancelSolveJob(jobId) {
  return apiRequest(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, {
    method: 'POST',
  })
}

/* ==================== Schedules, Edit/Undo & Exports (Cookie Auth) ==================== */

export function listSchedulesOnBackend(datasetId = null) {
  const qs = datasetId ? `?datasetId=${encodeURIComponent(datasetId)}` : ''
  return apiRequest(`/api/schedules${qs}`)
}

export function fetchScheduleFromBackend(scheduleId, query = {}) {
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== '') params.set(k, String(v))
  }
  const qs = params.toString() ? `?${params.toString()}` : ''
  return apiRequest(`/api/schedules/${encodeURIComponent(scheduleId)}${qs}`)
}

export function editScheduleOnBackend(
  scheduleId,
  { dryRun = false, expectedVersion, allowInvalid = false, edits = [] },
) {
  return apiRequest(`/api/schedules/${encodeURIComponent(scheduleId)}/edit`, {
    method: 'POST',
    body: {
      dryRun,
      ...(dryRun ? {} : { expectedVersion }),
      allowInvalid,
      edits,
    },
  })
}

export function undoScheduleOnBackend(scheduleId, { expectedVersion }) {
  return apiRequest(`/api/schedules/${encodeURIComponent(scheduleId)}/undo`, {
    method: 'POST',
    body: { expectedVersion },
  })
}

export function downloadBackendScheduleExport(scheduleId, format = 'csv', extraQuery = {}) {
  const params = new URLSearchParams({ format })
  for (const [k, v] of Object.entries(extraQuery)) {
    if (v !== undefined && v !== null && v !== '') params.set(k, String(v))
  }
  const ext = format === 'excel' ? 'xlsx' : format
  const fallback =
    ext === 'csv' ? `output_${scheduleId}.csv` : `timetable_${scheduleId}.${ext}`
  return apiDownloadFile(
    `/api/schedules/${encodeURIComponent(scheduleId)}/export?${params.toString()}`,
    fallback,
  )
}

/* ==================== AI vs Baseline Benchmarks (Cookie Auth) ==================== */

export function runBackendBenchmarkCompare({
  datasetId,
  specialRules = [],
  seed = 42,
  timeLimitSec = 15,
}) {
  return apiRequest('/api/benchmarks/compare', {
    method: 'POST',
    body: {
      datasetId,
      specialRules,
      seed,
      timeLimitSec,
    },
  })
}

export function listBackendBenchmarks() {
  return apiRequest('/api/benchmarks')
}
