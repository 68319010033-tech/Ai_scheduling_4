import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { applyIssueFix, executeSafeAutoFixAll } from '../lib/autoCorrect.js'
import { mapRowsToSchema, parseCsvText } from '../lib/csv.js'
import {
  createSizedSampleDatasets,
  DATASET_ORDER,
  DATASET_SCHEMAS,
} from '../lib/schemas.js'
import { validateScheduleResult } from '../lib/scheduleValidator.js'
import { validateDatasets } from '../lib/validate.js'
import {
  createDatasetOnBackend,
  deleteDatasetOnBackend,
  editScheduleOnBackend,
  fetchBackendSampleBundle,
  fetchScheduleFromBackend,
  getDatasetOnBackend,
  listDatasetsOnBackend,
  serializeDatasetsToCsvMap,
  undoScheduleOnBackend,
  updateDatasetOnBackend,
} from '../services/backendApi.js'
import { useAuth } from './auth.js'

const SCHEDULE_SESSION_KEY = 'ai60-active-result'
const SAVED_SCHEDULES_KEY = 'ai60-saved-results'

function createEmptyDatasets() {
  const out = {}
  for (const key of DATASET_ORDER) out[key] = []
  return out
}

function cloneDatasets(datasets) {
  const copy = {}
  for (const key of DATASET_ORDER) {
    copy[key] = (datasets[key] || []).map((row) => ({ ...row }))
  }
  return copy
}

function readSessionSchedule() {
  try {
    const raw = sessionStorage.getItem(SCHEDULE_SESSION_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function writeSessionSchedule(value) {
  try {
    if (value) sessionStorage.setItem(SCHEDULE_SESSION_KEY, JSON.stringify(value))
    else sessionStorage.removeItem(SCHEDULE_SESSION_KEY)
  } catch {
    /* ignore */
  }
}

function readSavedSchedules() {
  try {
    const raw = localStorage.getItem(SAVED_SCHEDULES_KEY)
    return raw ? JSON.parse(raw) : []
  } catch {
    return []
  }
}

function writeSavedSchedules(list) {
  try {
    localStorage.setItem(SAVED_SCHEDULES_KEY, JSON.stringify(list.slice(0, 12)))
  } catch {
    /* ignore */
  }
}

/**
 * Normalize Backend `GET /api/datasets/:id` `data` object (camelCase collections)
 * back to our 7 canonical CSV table arrays.
 */
function mapBackendDataToTables(data) {
  if (!data) return createEmptyDatasets()
  const str = (v) => (v === undefined || v === null ? '' : String(v))
  return {
    teacher: (data.teachers || []).map((t) => ({
      teacher_id: str(t.teacher_id),
      teacher_name: str(t.teacher_name),
      role: str(t.role),
    })),
    room: (data.rooms || []).map((r) => ({
      room_id: str(r.room_id),
      room_name: str(r.room_name),
      room_type: str(r.room_type),
      capacity: str(r.capacity),
    })),
    student_group: (data.studentGroups || []).map((g) => ({
      group_id: str(g.group_id),
      group_name: str(g.group_name),
      student_count: str(g.student_count),
      advisor: str(g.advisor),
    })),
    teach: (data.teaches || []).map((t) => ({
      teacher_id: str(t.teacher_id),
      subject_id: str(t.subject_id),
    })),
    timeslot: (data.timeslots || []).map((ts) => ({
      timeslot_id: str(ts.timeslot_id),
      day: str(ts.day),
      period: str(ts.period),
      start: str(ts.start),
      end: str(ts.end),
    })),
    register: (data.registers || []).map((r) => ({
      group_id: str(r.group_id),
      subject_id: str(r.subject_id),
    })),
    subject: (data.subjects || []).map((s) => ({
      subject_id: str(s.subject_id),
      subject_name: str(s.subject_name),
      theory: str(s.theory),
      practice: str(s.practice),
      credit: str(s.credit),
    })),
  }
}

export function mapBackendAssignmentsToEntries(assignments = []) {
  return assignments.map((a, idx) => ({
    id: `be-${a.index ?? idx}-${a.group_id}-${a.timeslot_id}`,
    backendIndex: Number.isInteger(a.index) ? a.index : idx,
    timeslot_id: String(a.timeslot_id ?? '').trim(),
    day: String(a.day ?? '').trim(),
    period: Number(a.period),
    start: String(a.start ?? '').trim(),
    end: String(a.end ?? '').trim(),
    group_id: String(a.group_id ?? '').trim(),
    group_name: String(a.group_name ?? a.group_id ?? '').trim(),
    teacher_id: String(a.teacher_id ?? '').trim(),
    teacher_name: String(a.teacher_name ?? a.teacher_id ?? '').trim(),
    teacher_role: String(a.teacher_role ?? 'Teacher').trim(),
    subject_id: String(a.subject_id ?? '').trim(),
    subject_name: String(a.subject_name ?? a.subject_id ?? '').trim(),
    room_id: String(a.room_id ?? '').trim(),
    room_name: String(a.room_name ?? a.room_id ?? '').trim(),
    room_type: String(a.room_type ?? '').trim(),
    sessionType: Number(a.practice) > 0 ? 'Practice' : 'Theory',
    isPinned: false,
    manuallyMoved: false,
  }))
}

export const useWorkspaceStore = defineStore('workspace', () => {
  const datasets = ref(createEmptyDatasets())
  const fileNames = ref({})

  const meta = ref({
    institutionTh: 'วิทยาลัยเทคโนโลยีศูนย์ภูมิภาค',
    institutionEn: 'Regional Technology College',
    termTh: 'ภาคเรียนที่ 1 ปีการศึกษา 2569',
    termEn: 'Semester 1 / 2026',
  })

  // Backend integration sync state
  const backendDatasetId = ref(null)
  const backendDatasetVersion = ref(null)
  const backendDatasetName = ref('')
  const backendDatasetDirty = ref(false)
  const backendDatasetsList = ref([])

  // Solve options
  const specialRules = ref(['A', 'D'])
  const customConstraints = ref([])
  const seedMode = ref('fixed') // 'fixed' | 'random'
  const fixedSeed = ref(42)
  const solveStrategy = ref('agentic') // 'agentic' | 'cpsat' | 'greedy'
  const timeLimitSec = ref(20)

  const undoStack = ref([])
  const cleansingLog = ref([])

  const scheduleResult = ref(readSessionSchedule())
  const scheduleUndoStack = ref([])
  const savedSchedules = ref(readSavedSchedules())

  const datasetCounts = computed(() => {
    const counts = {}
    for (const key of DATASET_ORDER) {
      counts[key] = datasets.value[key]?.length || 0
    }
    return counts
  })

  const loadedDatasetCount = computed(
    () => DATASET_ORDER.filter((key) => (datasets.value[key]?.length || 0) > 0).length,
  )

  const isAllDatasetsLoaded = computed(() => loadedDatasetCount.value === DATASET_ORDER.length)

  const validationReport = computed(() => validateDatasets(datasets.value))

  const isReadyToGenerate = computed(
    () => isAllDatasetsLoaded.value && validationReport.value.totalCount === 0,
  )

  const hasSchedule = computed(() => Boolean(scheduleResult.value?.entries?.length))

  const liveAudit = computed(() => {
    if (!scheduleResult.value?.entries) return null
    return validateScheduleResult({
      datasets: datasets.value,
      entries: scheduleResult.value.entries,
      specialRules: scheduleResult.value.specialRules || specialRules.value,
    })
  })

  const enabledCustomConstraintsCount = computed(
    () => customConstraints.value.filter((c) => c.enabled).length,
  )

  const undoMoveCount = computed(() => {
    if (scheduleResult.value?.backendScheduleId) {
      return Number(scheduleResult.value.backendUndoAvailable || 0)
    }
    return scheduleUndoStack.value.length
  })

  function markDatasetDirty() {
    backendDatasetDirty.value = true
  }

  function clearStaleSchedule() {
    if (scheduleResult.value && !scheduleResult.value.isLoadedSnapshot) {
      scheduleResult.value = null
      scheduleUndoStack.value = []
      writeSessionSchedule(null)
    }
  }

  function pushDatasetUndo(label) {
    undoStack.value.push({
      label,
      timestamp: new Date().toISOString(),
      datasets: cloneDatasets(datasets.value),
      logLength: cleansingLog.value.length,
    })
    if (undoStack.value.length > 40) undoStack.value.shift()
  }

  function setTableRows(key, rows, fileName = '') {
    if (!DATASET_SCHEMAS[key]) return
    datasets.value = {
      ...datasets.value,
      [key]: rows.map((row) => ({ ...row })),
    }
    fileNames.value = {
      ...fileNames.value,
      [key]: fileName || DATASET_SCHEMAS[key].fileName,
    }
    markDatasetDirty()
    clearStaleSchedule()
  }

  function clearTable(key) {
    if (!DATASET_SCHEMAS[key]) return
    datasets.value = { ...datasets.value, [key]: [] }
    const nextNames = { ...fileNames.value }
    delete nextNames[key]
    fileNames.value = nextNames
    markDatasetDirty()
    clearStaleSchedule()
  }

  function clearAllDatasets() {
    datasets.value = createEmptyDatasets()
    fileNames.value = {}
    backendDatasetId.value = null
    backendDatasetVersion.value = null
    backendDatasetName.value = ''
    backendDatasetDirty.value = false
    undoStack.value = []
    cleansingLog.value = []
    scheduleResult.value = null
    scheduleUndoStack.value = []
    writeSessionSchedule(null)
  }

  function loadSampleData(size = 'small', { withFormattingDefects = false } = {}) {
    const sample = createSizedSampleDatasets(size, { withFormattingDefects })
    datasets.value = cloneDatasets(sample)
    const names = {}
    const prefix = withFormattingDefects ? `sample_${size}_dirty_` : `sample_${size}_`
    for (const key of DATASET_ORDER) {
      names[key] = `${prefix}${DATASET_SCHEMAS[key].fileName}`
    }
    fileNames.value = names
    backendDatasetId.value = null
    backendDatasetVersion.value = null
    backendDatasetName.value = `Sample ${size.toUpperCase()}`
    backendDatasetDirty.value = true
    undoStack.value = []
    cleansingLog.value = []
    scheduleResult.value = null
    scheduleUndoStack.value = []
    writeSessionSchedule(null)
  }

  /**
   * Fetch sample directly from Backend (`small | medium | large | data_a`),
   * loading raw CSVs into workspace so ValidateView shows authentic cleansing defects (like DATA_A's 9 items).
   */
  async function loadSampleFromBackend(sampleId = 'data_a', { autoCleanse = false } = {}) {
    const bundle = await fetchBackendSampleBundle(sampleId, { autoCleanse })
    const files = bundle?.files || {}
    const loaded = createEmptyDatasets()
    const names = {}
    for (const key of DATASET_ORDER) {
      const csvText = files[key] || files[`${key}.csv`] || ''
      const { rows } = parseCsvText(csvText)
      loaded[key] = mapRowsToSchema(key, rows)
      names[key] = `${sampleId}_${DATASET_SCHEMAS[key].fileName}`
    }
    datasets.value = loaded
    fileNames.value = names
    backendDatasetId.value = null
    backendDatasetVersion.value = null
    backendDatasetName.value = bundle?.sample?.name || sampleId.toUpperCase()
    backendDatasetDirty.value = true
    undoStack.value = []
    cleansingLog.value = []
    scheduleResult.value = null
    scheduleUndoStack.value = []
    writeSessionSchedule(null)
    return bundle
  }

  /**
   * Sync current cleaned 7-table workspace to Backend (`POST /api/datasets` or `PUT /api/datasets/:id`).
   */
  async function syncDatasetToBackend({ name = '', autoCleanse = true } = {}) {
    const auth = useAuth()
    if (!auth.isBackendSession) return null
    const files = serializeDatasetsToCsvMap(datasets.value)
    const dsName = name || backendDatasetName.value || `${meta.value.institutionTh} (${meta.value.termTh})`

    if (backendDatasetId.value && backendDatasetVersion.value && !backendDatasetDirty.value) {
      return { id: backendDatasetId.value, version: backendDatasetVersion.value }
    }

    if (backendDatasetId.value && backendDatasetVersion.value) {
      try {
        const res = await updateDatasetOnBackend(backendDatasetId.value, {
          expectedVersion: backendDatasetVersion.value,
          name: dsName,
          files,
          autoCleanse,
        })
        backendDatasetId.value = res.dataset.id
        backendDatasetVersion.value = res.dataset.version
        backendDatasetName.value = res.dataset.name
        backendDatasetDirty.value = false
        await refreshBackendDatasetsList()
        return res.dataset
      } catch (err) {
        if (err?.code !== 'NOT_FOUND' && err?.code !== 'VERSION_CONFLICT') throw err
        // Fall through to create a fresh dataset snapshot
      }
    }

    const res = await createDatasetOnBackend({
      name: dsName,
      description: `${meta.value.institutionEn} — ${meta.value.termEn}`,
      files,
      autoCleanse,
    })
    backendDatasetId.value = res.dataset.id
    backendDatasetVersion.value = res.dataset.version
    backendDatasetName.value = res.dataset.name
    backendDatasetDirty.value = false
    await refreshBackendDatasetsList()
    return res.dataset
  }

  async function refreshBackendDatasetsList() {
    const auth = useAuth()
    if (!auth.isBackendSession) {
      backendDatasetsList.value = []
      return []
    }
    try {
      const res = await listDatasetsOnBackend()
      backendDatasetsList.value = res?.datasets || []
      return backendDatasetsList.value
    } catch {
      return []
    }
  }

  async function loadBackendDatasetById(datasetId) {
    const res = await getDatasetOnBackend(datasetId, { includeRows: true })
    const rec = res?.dataset
    if (!rec?.data) throw new Error('Dataset rows unavailable')
    datasets.value = mapBackendDataToTables(rec.data)
    const names = {}
    for (const key of DATASET_ORDER) names[key] = DATASET_SCHEMAS[key].fileName
    fileNames.value = names
    backendDatasetId.value = rec.id
    backendDatasetVersion.value = rec.version
    backendDatasetName.value = rec.name
    backendDatasetDirty.value = false
    undoStack.value = []
    cleansingLog.value = (rec.cleansingLog || []).map((c) => ({
      timestamp: rec.createdAt || new Date().toISOString(),
      source: 'backend-cleanse',
      table: String(c.file || '').replace(/\.csv$/, ''),
      row: c.row_number,
      field: c.field,
      before: c.original_value,
      after: c.corrected_value,
      reason: c.reason,
    }))
    clearStaleSchedule()
    return rec
  }

  async function removeBackendDataset(datasetId) {
    await deleteDatasetOnBackend(datasetId)
    if (backendDatasetId.value === datasetId) {
      backendDatasetId.value = null
      backendDatasetVersion.value = null
      backendDatasetDirty.value = true
    }
    await refreshBackendDatasetsList()
  }

  function toggleSpecialRule(code) {
    if (specialRules.value.includes(code)) {
      specialRules.value = specialRules.value.filter((c) => c !== code)
    } else {
      specialRules.value = [...specialRules.value, code].sort()
    }
  }

  function updateCell(tableKey, rowIndex, field, value, source = 'manual') {
    const rows = datasets.value[tableKey]
    if (!rows || !rows[rowIndex]) return
    const before = String(rows[rowIndex][field] ?? '')
    const after = String(value ?? '')
    if (before === after) return

    pushDatasetUndo(`${tableKey}[${rowIndex + 1}].${field}`)
    const updatedRows = rows.map((r, idx) => (idx === rowIndex ? { ...r, [field]: after } : r))
    datasets.value = { ...datasets.value, [tableKey]: updatedRows }
    cleansingLog.value.push({
      timestamp: new Date().toISOString(),
      source,
      table: tableKey,
      row: rowIndex + 1,
      field,
      before,
      after,
      reason: 'MANUAL_EDIT',
    })
    markDatasetDirty()
    clearStaleSchedule()
  }

  function addEmptyRow(tableKey) {
    const schema = DATASET_SCHEMAS[tableKey]
    if (!schema) return
    pushDatasetUndo(`add:${tableKey}`)
    const emptyRow = {}
    for (const col of schema.columns) emptyRow[col] = ''
    datasets.value = {
      ...datasets.value,
      [tableKey]: [...(datasets.value[tableKey] || []), emptyRow],
    }
    markDatasetDirty()
    clearStaleSchedule()
  }

  function deleteRow(tableKey, rowIndex, source = 'manual') {
    const rows = datasets.value[tableKey]
    if (!rows || rowIndex < 0 || rowIndex >= rows.length) return
    pushDatasetUndo(`delete:${tableKey}[${rowIndex + 1}]`)
    const removed = rows[rowIndex]
    const nextRows = rows.filter((_, idx) => idx !== rowIndex)
    datasets.value = { ...datasets.value, [tableKey]: nextRows }
    cleansingLog.value.push({
      timestamp: new Date().toISOString(),
      source,
      table: tableKey,
      row: rowIndex + 1,
      field: '(row)',
      before: JSON.stringify(removed),
      after: '(deleted)',
      reason: 'MANUAL_DELETE',
    })
    markDatasetDirty()
    clearStaleSchedule()
  }

  function applySingleAutoFix(issue) {
    pushDatasetUndo(`fix:${issue.code}`)
    const { datasets: next, logEntry } = applyIssueFix(datasets.value, issue)
    datasets.value = next
    if (logEntry) cleansingLog.value.push(logEntry)
    markDatasetDirty()
    clearStaleSchedule()
    return Boolean(logEntry)
  }

  function runAutoFixAll() {
    if (validationReport.value.autoCount === 0) return 0
    pushDatasetUndo('auto-fix-all')
    const { datasets: next, logs, fixedCount } = executeSafeAutoFixAll(datasets.value)
    if (fixedCount > 0) {
      datasets.value = next
      cleansingLog.value.push(...logs)
      markDatasetDirty()
      clearStaleSchedule()
    } else {
      undoStack.value.pop()
    }
    return fixedCount
  }

  function undoDatasetEdit() {
    const snap = undoStack.value.pop()
    if (!snap) return false
    datasets.value = cloneDatasets(snap.datasets)
    cleansingLog.value = cleansingLog.value.slice(0, snap.logLength)
    markDatasetDirty()
    clearStaleSchedule()
    return true
  }

  function addCustomConstraint(constraint) {
    customConstraints.value.push({
      id: `cc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      enabled: true,
      ...constraint,
    })
  }

  function toggleCustomConstraint(id) {
    const item = customConstraints.value.find((c) => c.id === id)
    if (item) item.enabled = !item.enabled
  }

  function removeCustomConstraint(id) {
    customConstraints.value = customConstraints.value.filter((c) => c.id !== id)
  }

  function setScheduleResult(result) {
    scheduleResult.value = result
    scheduleUndoStack.value = []
    writeSessionSchedule(result)
  }

  function attachBenchmarkResult(benchmarkData) {
    if (!scheduleResult.value) return
    scheduleResult.value = {
      ...scheduleResult.value,
      baselineBenchmark: benchmarkData,
    }
    writeSessionSchedule(scheduleResult.value)
  }

  function saveCurrentSchedule(name) {
    if (!scheduleResult.value) return
    const snapshot = {
      id: `saved-${Date.now()}`,
      name: name || `Seed ${scheduleResult.value.seed} [${(scheduleResult.value.specialRules || []).join('+')}]`,
      savedAt: new Date().toISOString(),
      meta: { ...meta.value },
      specialRules: [...specialRules.value],
      datasets: cloneDatasets(datasets.value),
      result: JSON.parse(JSON.stringify(scheduleResult.value)),
    }
    savedSchedules.value = [snapshot, ...savedSchedules.value].slice(0, 12)
    writeSavedSchedules(savedSchedules.value)
    return snapshot
  }

  function loadSavedSchedule(id) {
    const found = savedSchedules.value.find((s) => s.id === id)
    if (!found) return false
    datasets.value = cloneDatasets(found.datasets)
    meta.value = { ...meta.value, ...found.meta }
    if (Array.isArray(found.specialRules)) specialRules.value = [...found.specialRules]
    scheduleResult.value = {
      ...JSON.parse(JSON.stringify(found.result)),
      isLoadedSnapshot: true,
    }
    scheduleUndoStack.value = []
    writeSessionSchedule(scheduleResult.value)
    return true
  }

  function deleteSavedSchedule(id) {
    savedSchedules.value = savedSchedules.value.filter((s) => s.id !== id)
    writeSavedSchedules(savedSchedules.value)
  }

  /**
   * Move a schedule entry.
   * When linked to a Backend schedule (`backendScheduleId`), commits transactionally via
   * POST /api/schedules/:id/edit with optimistic concurrency (`expectedVersion`).
   */
  async function moveScheduleEntry(entryId, targetDay, targetPeriod, targetRoomId = null, targetTimeslotId = null) {
    if (!scheduleResult.value?.entries) return { ok: false }
    const entry = scheduleResult.value.entries.find((e) => e.id === entryId)
    if (!entry) return { ok: false }

    const ts =
      (targetTimeslotId
        ? datasets.value.timeslot.find((t) => String(t.timeslot_id).trim() === String(targetTimeslotId))
        : null) ||
      datasets.value.timeslot.find(
        (t) => String(t.day).trim() === targetDay && Number(t.period) === Number(targetPeriod),
      )

    const resolvedTimeslotId = ts ? String(ts.timeslot_id).trim() : entry.timeslot_id
    const resolvedRoomId = targetRoomId || entry.room_id

    const auth = useAuth()
    if (auth.isBackendSession && scheduleResult.value.backendScheduleId && Number.isInteger(entry.backendIndex)) {
      const editRes = await editScheduleOnBackend(scheduleResult.value.backendScheduleId, {
        dryRun: false,
        expectedVersion: scheduleResult.value.backendScheduleVersion || 1,
        allowInvalid: false,
        edits: [
          {
            op: 'move',
            index: entry.backendIndex,
            timeslot_id: resolvedTimeslotId,
            room_id: resolvedRoomId,
          },
        ],
      })
      const refreshed = await fetchScheduleFromBackend(scheduleResult.value.backendScheduleId, { view: 'list' })
      const entries = mapBackendAssignmentsToEntries(refreshed.assignments || []).map((e) =>
        e.group_id === entry.group_id && e.timeslot_id === resolvedTimeslotId && e.subject_id === entry.subject_id
          ? { ...e, manuallyMoved: true }
          : e,
      )
      scheduleResult.value = {
        ...scheduleResult.value,
        entries,
        backendScheduleVersion: editRes.schedule.version,
        backendUndoAvailable: editRes.schedule.undoAvailable,
      }
      writeSessionSchedule(scheduleResult.value)
      return { ok: true, mode: 'backend', version: editRes.schedule.version }
    }

    // Offline / local fallback move
    scheduleUndoStack.value.push(JSON.parse(JSON.stringify(scheduleResult.value.entries)))
    if (scheduleUndoStack.value.length > 30) scheduleUndoStack.value.shift()

    const nextEntries = scheduleResult.value.entries.map((item) => {
      if (item.id !== entryId) return item
      const nextRoom = resolvedRoomId
        ? datasets.value.room.find((r) => String(r.room_id).trim() === String(resolvedRoomId))
        : null
      return {
        ...item,
        timeslot_id: resolvedTimeslotId,
        day: targetDay,
        period: Number(targetPeriod),
        start: ts ? String(ts.start).trim() : item.start,
        end: ts ? String(ts.end).trim() : item.end,
        room_id: nextRoom ? String(nextRoom.room_id).trim() : item.room_id,
        room_name: nextRoom ? String(nextRoom.room_name).trim() : item.room_name,
        room_type: nextRoom ? String(nextRoom.room_type).trim() : item.room_type,
        manuallyMoved: true,
      }
    })

    scheduleResult.value = {
      ...scheduleResult.value,
      entries: nextEntries,
    }
    writeSessionSchedule(scheduleResult.value)
    return { ok: true, mode: 'local' }
  }

  /**
   * Undo the latest move (via Backend POST /api/schedules/:id/undo when linked, or local stack).
   */
  async function undoScheduleMove() {
    if (!scheduleResult.value) return false
    const auth = useAuth()

    if (auth.isBackendSession && scheduleResult.value.backendScheduleId) {
      if (!scheduleResult.value.backendUndoAvailable) return false
      const undoRes = await undoScheduleOnBackend(scheduleResult.value.backendScheduleId, {
        expectedVersion: scheduleResult.value.backendScheduleVersion || 1,
      })
      const refreshed = await fetchScheduleFromBackend(scheduleResult.value.backendScheduleId, { view: 'list' })
      scheduleResult.value = {
        ...scheduleResult.value,
        entries: mapBackendAssignmentsToEntries(refreshed.assignments || []),
        backendScheduleVersion: undoRes.schedule.version,
        backendUndoAvailable: undoRes.schedule.undoAvailable,
      }
      writeSessionSchedule(scheduleResult.value)
      return true
    }

    if (scheduleUndoStack.value.length === 0) return false
    const previous = scheduleUndoStack.value.pop()
    scheduleResult.value = {
      ...scheduleResult.value,
      entries: previous,
    }
    writeSessionSchedule(scheduleResult.value)
    return true
  }

  function exportWorkspacePayload() {
    return {
      version: 2,
      schema: 'AI60-FINAL',
      exportedAt: new Date().toISOString(),
      meta: meta.value,
      datasets: datasets.value,
      fileNames: fileNames.value,
      specialRules: specialRules.value,
      customConstraints: customConstraints.value,
      seedMode: seedMode.value,
      fixedSeed: fixedSeed.value,
      solveStrategy: solveStrategy.value,
      timeLimitSec: timeLimitSec.value,
      cleansingLog: cleansingLog.value,
      scheduleResult: scheduleResult.value,
    }
  }

  function importWorkspacePayload(payload) {
    if (!payload || typeof payload !== 'object' || !payload.datasets) {
      throw new Error('INVALID_BACKUP')
    }
    const nextDatasets = createEmptyDatasets()
    for (const key of DATASET_ORDER) {
      if (Array.isArray(payload.datasets[key])) {
        nextDatasets[key] = payload.datasets[key].map((r) => ({ ...r }))
      }
    }
    datasets.value = nextDatasets
    fileNames.value = payload.fileNames && typeof payload.fileNames === 'object' ? { ...payload.fileNames } : {}
    if (payload.meta) meta.value = { ...meta.value, ...payload.meta }
    if (Array.isArray(payload.specialRules)) specialRules.value = [...payload.specialRules]
    if (Array.isArray(payload.customConstraints)) {
      customConstraints.value = payload.customConstraints.map((c) => ({ ...c }))
    }
    if (payload.seedMode === 'fixed' || payload.seedMode === 'random') seedMode.value = payload.seedMode
    if (Number.isInteger(payload.fixedSeed)) fixedSeed.value = payload.fixedSeed
    if (payload.solveStrategy) solveStrategy.value = payload.solveStrategy
    if (Number.isFinite(payload.timeLimitSec)) timeLimitSec.value = payload.timeLimitSec
    backendDatasetId.value = null
    backendDatasetVersion.value = null
    backendDatasetDirty.value = true
    cleansingLog.value = Array.isArray(payload.cleansingLog) ? [...payload.cleansingLog] : []
    undoStack.value = []
    scheduleResult.value = payload.scheduleResult || null
    scheduleUndoStack.value = []
    writeSessionSchedule(scheduleResult.value)
  }

  return {
    datasets,
    fileNames,
    meta,
    backendDatasetId,
    backendDatasetVersion,
    backendDatasetName,
    backendDatasetDirty,
    backendDatasetsList,
    specialRules,
    customConstraints,
    seedMode,
    fixedSeed,
    solveStrategy,
    timeLimitSec,
    undoStack,
    cleansingLog,
    scheduleResult,
    scheduleUndoStack,
    savedSchedules,
    datasetCounts,
    loadedDatasetCount,
    isAllDatasetsLoaded,
    validationReport,
    isReadyToGenerate,
    hasSchedule,
    liveAudit,
    enabledCustomConstraintsCount,
    undoMoveCount,
    setTableRows,
    clearTable,
    clearAllDatasets,
    loadSampleData,
    loadSampleFromBackend,
    syncDatasetToBackend,
    refreshBackendDatasetsList,
    loadBackendDatasetById,
    removeBackendDataset,
    toggleSpecialRule,
    updateCell,
    addEmptyRow,
    deleteRow,
    applySingleAutoFix,
    runAutoFixAll,
    undoDatasetEdit,
    addCustomConstraint,
    toggleCustomConstraint,
    removeCustomConstraint,
    setScheduleResult,
    attachBenchmarkResult,
    saveCurrentSchedule,
    loadSavedSchedule,
    deleteSavedSchedule,
    moveScheduleEntry,
    undoScheduleMove,
    exportWorkspacePayload,
    importWorkspacePayload,
  }
})
