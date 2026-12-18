import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { applyIssueFix, executeSafeAutoFixAll } from '../lib/autoCorrect.js'
import { mapBackendCleansingLog } from '../lib/cleaningPreview.js'
import { mapRowsToSchema, parseCsvText } from '../lib/csv.js'
import {
  createSizedSampleDatasets,
  DATASET_ORDER,
  DATASET_SCHEMAS,
} from '../lib/schemas.js'
import { validateScheduleResult } from '../lib/scheduleValidator.js'
import { isSameSession, makeSplitBreakKey } from '../lib/timetableFormat.js'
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
const WORKSPACE_SESSION_KEY = 'ai60-active-workspace'
const SAVED_SCHEDULES_KEY = 'ai60-saved-results'
const SAVED_DATASETS_KEY = 'ai60-saved-datasets'
const SPLIT_BREAKS_KEY = 'ai60-split-breaks'
const LOGO_STORAGE_KEY = 'ai60-institution-logo'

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

function readSessionWorkspace() {
  try {
    const raw = sessionStorage.getItem(WORKSPACE_SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || !parsed.datasets) return null
    const restored = createEmptyDatasets()
    for (const key of DATASET_ORDER) {
      if (Array.isArray(parsed.datasets[key])) {
        restored[key] = parsed.datasets[key]
      }
    }
    return { ...parsed, datasets: restored }
  } catch {
    return null
  }
}

function writeSessionWorkspace(payload) {
  try {
    const hasAnyRows =
      payload?.datasets && DATASET_ORDER.some((key) => (payload.datasets[key]?.length || 0) > 0)
    if (hasAnyRows) {
      sessionStorage.setItem(WORKSPACE_SESSION_KEY, JSON.stringify(payload))
    } else {
      sessionStorage.removeItem(WORKSPACE_SESSION_KEY)
    }
  } catch {
    /* ignore quota errors */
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
  const trimmed = list.slice(0, 50)
  for (let count = trimmed.length; count >= 1; count -= 1) {
    const slice = trimmed.slice(0, count).map((snap, idx) =>
      idx === 0 ? snap : { ...snap, meta: { ...(snap.meta || {}), logoDataUrl: '' } },
    )
    try {
      localStorage.setItem(SAVED_SCHEDULES_KEY, JSON.stringify(slice))
      return true
    } catch {
      /* trim oldest snapshot and retry */
    }
  }
  return false
}

function readSplitBreaks() {
  try {
    const raw = sessionStorage.getItem(SPLIT_BREAKS_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeSplitBreaks(list) {
  try {
    if (list && list.length > 0) sessionStorage.setItem(SPLIT_BREAKS_KEY, JSON.stringify(list))
    else sessionStorage.removeItem(SPLIT_BREAKS_KEY)
  } catch {
    /* ignore */
  }
}

function readStoredLogo() {
  try {
    return localStorage.getItem(LOGO_STORAGE_KEY) || ''
  } catch {
    return ''
  }
}

function writeStoredLogo(dataUrl) {
  try {
    if (dataUrl) localStorage.setItem(LOGO_STORAGE_KEY, dataUrl)
    else localStorage.removeItem(LOGO_STORAGE_KEY)
  } catch {
    /* ignore */
  }
}

function readSavedDatasetsLocal() {
  try {
    const raw = localStorage.getItem(SAVED_DATASETS_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeSavedDatasetsLocal(list) {
  const trimmed = list.slice(0, 50)
  for (let count = trimmed.length; count >= 1; count -= 1) {
    const slice = trimmed.slice(0, count).map((rec, idx) =>
      idx === 0 ? rec : { ...rec, meta: { ...(rec.meta || {}), logoDataUrl: '' } },
    )
    try {
      localStorage.setItem(SAVED_DATASETS_KEY, JSON.stringify(slice))
      return true
    } catch {
      /* trim oldest snapshot and retry */
    }
  }
  return false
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
  const sessionSnap = readSessionWorkspace()
  const initialDatasets = sessionSnap?.datasets || createEmptyDatasets()
  const hasRestoredCoreTables =
    initialDatasets.student_group.length > 0 &&
    initialDatasets.teacher.length > 0 &&
    initialDatasets.room.length > 0 &&
    initialDatasets.timeslot.length > 0

  const datasets = ref(initialDatasets)
  const fileNames = ref(
    sessionSnap?.fileNames && typeof sessionSnap.fileNames === 'object' ? { ...sessionSnap.fileNames } : {},
  )
  const datasetFormat = ref(String(sessionSnap?.datasetFormat || ''))

  const meta = ref({
    institutionTh: 'วิทยาลัยเทคโนโลยีศูนย์ภูมิภาค',
    institutionEn: 'Regional Technology College',
    termTh: 'ภาคเรียนที่ 1 ปีการศึกษา 2569',
    termEn: 'Semester 1 / 2026',
    effectiveDateTh: '',
    effectiveDateEn: '',
    logoDataUrl: readStoredLogo(),
  })

  function setInstitutionLogo(dataUrl = '') {
    meta.value.logoDataUrl = String(dataUrl || '')
    writeStoredLogo(meta.value.logoDataUrl)
  }

  // Backend integration sync state
  const backendDatasetId = ref(sessionSnap?.backendDatasetId ?? null)
  const backendDatasetVersion = ref(sessionSnap?.backendDatasetVersion ?? null)
  const backendDatasetName = ref(String(sessionSnap?.backendDatasetName || ''))
  const backendDatasetDirty = ref(Boolean(sessionSnap?.backendDatasetDirty))
  const backendDatasetsList = ref([])

  // Solve options
  const specialRules = ref(
    Array.isArray(sessionSnap?.specialRules) ? [...sessionSnap.specialRules] : ['A', 'D'],
  )
  const customConstraints = ref(
    Array.isArray(sessionSnap?.customConstraints) ? sessionSnap.customConstraints.map((c) => ({ ...c })) : [],
  )
  const seedMode = ref('fixed') // 'fixed' | 'random'
  const fixedSeed = ref(42)
  const solveStrategy = ref('agentic') // 'agentic' | 'cpsat' | 'greedy'
  const timeLimitSec = ref(20)

  const undoStack = ref([])
  const cleansingLog = ref(Array.isArray(sessionSnap?.cleansingLog) ? [...sessionSnap.cleansingLog] : [])

  // Only restore a cached schedule when its matching core tables are also present in session
  const restoredSchedule = hasRestoredCoreTables ? readSessionSchedule() : null
  if (!hasRestoredCoreTables) {
    writeSessionSchedule(null)
  }
  const scheduleResult = ref(restoredSchedule)
  const scheduleUndoStack = ref([])
  const savedSchedules = ref(readSavedSchedules())
  const savedDatasetsLocal = ref(readSavedDatasetsLocal())
  const splitBreaks = ref(hasRestoredCoreTables ? readSplitBreaks() : [])

  function persistSessionWorkspace() {
    writeSessionWorkspace({
      datasets: datasets.value,
      fileNames: fileNames.value,
      datasetFormat: datasetFormat.value,
      backendDatasetId: backendDatasetId.value,
      backendDatasetVersion: backendDatasetVersion.value,
      backendDatasetName: backendDatasetName.value,
      backendDatasetDirty: backendDatasetDirty.value,
      specialRules: specialRules.value,
      customConstraints: customConstraints.value,
      cleansingLog: cleansingLog.value,
    })
  }

  watch(
    [
      datasets,
      fileNames,
      datasetFormat,
      backendDatasetId,
      backendDatasetVersion,
      backendDatasetName,
      backendDatasetDirty,
      specialRules,
      customConstraints,
      cleansingLog,
    ],
    persistSessionWorkspace,
    { deep: true },
  )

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

  const hasCoreTables = computed(
    () =>
      (datasets.value.student_group?.length || 0) > 0 &&
      (datasets.value.teacher?.length || 0) > 0 &&
      (datasets.value.room?.length || 0) > 0 &&
      (datasets.value.timeslot?.length || 0) > 0,
  )

  const hasSchedule = computed(
    () => Boolean(scheduleResult.value?.entries?.length) && hasCoreTables.value,
  )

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
      splitBreaks.value = []
      writeSessionSchedule(null)
      writeSplitBreaks([])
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

  function importTables({ tables, names }, format, name = '') {
    const isComplete = DATASET_ORDER.every((key) => Object.hasOwn(tables, key))
    datasets.value = { ...datasets.value, ...tables }
    fileNames.value = { ...fileNames.value, ...names }
    datasetFormat.value = format
    // A new import must not overwrite a previously saved dataset or undo into it.
    backendDatasetId.value = null
    backendDatasetVersion.value = null
    backendDatasetName.value = name
    backendDatasetDirty.value = true
    undoStack.value = []
    cleansingLog.value = isComplete
      ? []
      : cleansingLog.value.filter((entry) => !Object.hasOwn(tables, entry.table))
    scheduleResult.value = null
    scheduleUndoStack.value = []
    splitBreaks.value = []
    writeSessionSchedule(null)
    writeSplitBreaks([])
  }

  function clearTable(key) {
    if (!DATASET_SCHEMAS[key]) return
    importTables({ tables: { [key]: [] }, names: {} }, '')
    delete fileNames.value[key]
  }

  function clearAllDatasets() {
    datasets.value = createEmptyDatasets()
    fileNames.value = {}
    datasetFormat.value = ''
    backendDatasetId.value = null
    backendDatasetVersion.value = null
    backendDatasetName.value = ''
    backendDatasetDirty.value = false
    undoStack.value = []
    cleansingLog.value = []
    scheduleResult.value = null
    scheduleUndoStack.value = []
    splitBreaks.value = []
    writeSessionSchedule(null)
    writeSplitBreaks([])
  }

  function loadSampleData(size = 'small', { withFormattingDefects = false } = {}) {
    const sample = createSizedSampleDatasets(size, { withFormattingDefects })
    const names = {}
    const prefix = withFormattingDefects ? `sample_${size}_dirty_` : `sample_${size}_`
    for (const key of DATASET_ORDER) {
      names[key] = `${prefix}${DATASET_SCHEMAS[key].fileName}`
    }
    importTables({ tables: sample, names }, 'sample', `Sample ${size.toUpperCase()}`)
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
    importTables({ tables: loaded, names }, 'sample', bundle?.sample?.name || sampleId.toUpperCase())
    return bundle
  }

  /**
   * Save current cleaned 7-table dataset locally (for Demo/Offline mode) with a custom name.
   */
  function saveDatasetLocal(name = '') {
    const dsName =
      String(name || '').trim() ||
      backendDatasetName.value ||
      `${meta.value.institutionTh} (${meta.value.termTh})`
    const record = {
      id: `local-ds-${Date.now()}`,
      name: dsName,
      version: 1,
      savedAt: new Date().toISOString(),
      datasets: cloneDatasets(datasets.value),
      cleansingLog: [...cleansingLog.value],
      meta: { ...meta.value },
    }
    savedDatasetsLocal.value = [record, ...savedDatasetsLocal.value].slice(0, 50)
    writeSavedDatasetsLocal(savedDatasetsLocal.value)
    backendDatasetName.value = dsName
    return record
  }

  function loadSavedDatasetLocal(id) {
    const found = savedDatasetsLocal.value.find((d) => d.id === id)
    if (!found || !found.datasets) return false
    datasets.value = cloneDatasets(found.datasets)
    const names = {}
    for (const key of DATASET_ORDER) names[key] = DATASET_SCHEMAS[key].fileName
    fileNames.value = names
    datasetFormat.value = ''
    if (found.meta) meta.value = { ...meta.value, ...found.meta }
    backendDatasetId.value = null
    backendDatasetVersion.value = null
    backendDatasetName.value = found.name || ''
    backendDatasetDirty.value = true
    undoStack.value = []
    cleansingLog.value = Array.isArray(found.cleansingLog) ? [...found.cleansingLog] : []
    scheduleResult.value = null
    scheduleUndoStack.value = []
    splitBreaks.value = []
    writeSessionSchedule(null)
    writeSplitBreaks([])
    return true
  }

  function deleteSavedDatasetLocal(id) {
    savedDatasetsLocal.value = savedDatasetsLocal.value.filter((d) => d.id !== id)
    writeSavedDatasetsLocal(savedDatasetsLocal.value)
  }

  function exportSavedDatasetLocalPayload(id) {
    const found = savedDatasetsLocal.value.find((d) => d.id === id)
    if (!found) return null
    return {
      version: 2,
      schema: 'AI60-FINAL',
      exportedAt: new Date().toISOString(),
      snapshotName: found.name,
      meta: found.meta || meta.value,
      datasets: found.datasets,
      fileNames: {},
      specialRules: specialRules.value,
      customConstraints: customConstraints.value,
      seedMode: seedMode.value,
      fixedSeed: fixedSeed.value,
      solveStrategy: solveStrategy.value,
      timeLimitSec: timeLimitSec.value,
      cleansingLog: found.cleansingLog || [],
      scheduleResult: null,
      splitBreaks: [],
    }
  }

  async function exportBackendDatasetPayload(datasetId) {
    const res = await getDatasetOnBackend(datasetId, { includeRows: true })
    const rec = res?.dataset
    if (!rec?.data) throw new Error('Dataset rows unavailable')
    return {
      version: 2,
      schema: 'AI60-FINAL',
      exportedAt: new Date().toISOString(),
      snapshotName: rec.name || datasetId,
      meta: meta.value,
      datasets: mapBackendDataToTables(rec.data),
      fileNames: {},
      specialRules: specialRules.value,
      customConstraints: customConstraints.value,
      seedMode: seedMode.value,
      fixedSeed: fixedSeed.value,
      solveStrategy: solveStrategy.value,
      timeLimitSec: timeLimitSec.value,
      cleansingLog: mapBackendCleansingLog(rec.cleansingLog, rec.createdAt),
      scheduleResult: null,
      splitBreaks: [],
    }
  }

  /**
   * Sync current cleaned 7-table workspace to Backend (`POST /api/datasets` or `PUT /api/datasets/:id`).
   */
  async function syncDatasetToBackend({ name = '', autoCleanse = true, forceCreate = false } = {}) {
    const auth = useAuth()
    if (!auth.isBackendSession) return null
    const files = serializeDatasetsToCsvMap(datasets.value)
    const trimmedName = String(name || '').trim()
    const dsName =
      trimmedName || backendDatasetName.value || `${meta.value.institutionTh} (${meta.value.termTh})`
    const nameChanged = Boolean(trimmedName && trimmedName !== backendDatasetName.value)

    if (
      !forceCreate &&
      backendDatasetId.value &&
      backendDatasetVersion.value &&
      !backendDatasetDirty.value &&
      !nameChanged
    ) {
      return {
        id: backendDatasetId.value,
        version: backendDatasetVersion.value,
        name: backendDatasetName.value || dsName,
      }
    }

    if (!forceCreate && backendDatasetId.value && backendDatasetVersion.value) {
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
    datasetFormat.value = rec.detectedFormat || ''
    backendDatasetId.value = rec.id
    backendDatasetVersion.value = rec.version
    backendDatasetName.value = rec.name
    backendDatasetDirty.value = false
    undoStack.value = []
    cleansingLog.value = mapBackendCleansingLog(rec.cleansingLog, rec.createdAt)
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
      cleansingLog.value = cleansingLog.value.concat(logs)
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
    splitBreaks.value = []
    writeSessionSchedule(result)
    writeSplitBreaks([])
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
    if (!scheduleResult.value) return null
    const snapshot = {
      id: `saved-${Date.now()}`,
      name:
        String(name || '').trim() ||
        `Seed #${scheduleResult.value.seed} [${(scheduleResult.value.specialRules || []).join('+') || 'H1–H10'}]`,
      savedAt: new Date().toISOString(),
      meta: { ...meta.value },
      specialRules: [...specialRules.value],
      customConstraints: customConstraints.value.map((c) => ({ ...c })),
      splitBreaks: [...splitBreaks.value],
      datasets: cloneDatasets(datasets.value),
      result: JSON.parse(JSON.stringify(scheduleResult.value)),
    }
    savedSchedules.value = [snapshot, ...savedSchedules.value].slice(0, 50)
    writeSavedSchedules(savedSchedules.value)
    return snapshot
  }

  function loadSavedSchedule(id) {
    const found = savedSchedules.value.find((s) => s.id === id)
    if (!found) return false
    datasets.value = cloneDatasets(found.datasets)
    meta.value = { ...meta.value, ...found.meta }
    if (typeof found.meta?.logoDataUrl === 'string') {
      writeStoredLogo(found.meta.logoDataUrl)
    }
    if (Array.isArray(found.specialRules)) specialRules.value = [...found.specialRules]
    if (Array.isArray(found.customConstraints)) {
      customConstraints.value = found.customConstraints.map((c) => ({ ...c }))
    }
    scheduleResult.value = {
      ...JSON.parse(JSON.stringify(found.result)),
      isLoadedSnapshot: true,
    }
    scheduleUndoStack.value = []
    splitBreaks.value = Array.isArray(found.splitBreaks) ? [...found.splitBreaks] : []
    writeSessionSchedule(scheduleResult.value)
    writeSplitBreaks(splitBreaks.value)
    return true
  }

  function exportSavedSchedulePayload(id) {
    const found = savedSchedules.value.find((s) => s.id === id)
    if (!found) return null
    return {
      version: 2,
      schema: 'AI60-FINAL',
      exportedAt: new Date().toISOString(),
      snapshotName: found.name,
      meta: found.meta || meta.value,
      datasets: found.datasets,
      fileNames: {},
      specialRules: found.specialRules || [],
      customConstraints: found.customConstraints || [],
      seedMode: 'fixed',
      fixedSeed: found.result?.seed ?? 42,
      solveStrategy: solveStrategy.value,
      timeLimitSec: timeLimitSec.value,
      cleansingLog: [],
      scheduleResult: found.result,
      splitBreaks: found.splitBreaks || [],
    }
  }

  function deleteSavedSchedule(id) {
    savedSchedules.value = savedSchedules.value.filter((s) => s.id !== id)
    writeSavedSchedules(savedSchedules.value)
  }

  /**
   * Split a merged consecutive lesson block (span >= 2).
   * - When `cutAfterPeriod` is provided, cuts ONLY that single boundary (e.g. 3 periods -> 1+2 or 2+1).
   * - When `cutAfterPeriod` is null/omitted, splits all internal boundaries into 1-period cells.
   */
  function splitScheduleBlock(entriesInSpan = [], cutAfterPeriod = null) {
    const sorted = [...(entriesInSpan || [])].sort((a, b) => Number(a.period) - Number(b.period))
    if (sorted.length < 2) return 0
    const next = new Set(splitBreaks.value)
    let added = 0

    if (cutAfterPeriod !== null && cutAfterPeriod !== undefined) {
      const targetPeriod = Number(cutAfterPeriod)
      const targetEntry = sorted.slice(0, -1).find((e) => Number(e.period) === targetPeriod)
      if (!targetEntry) return 0
      const key = makeSplitBreakKey(
        targetEntry.group_id,
        targetEntry.subject_id,
        targetEntry.day,
        targetEntry.period,
      )
      if (!next.has(key)) {
        next.add(key)
        added = 1
      }
    } else {
      for (let i = 0; i < sorted.length - 1; i += 1) {
        const curr = sorted[i]
        const key = makeSplitBreakKey(curr.group_id, curr.subject_id, curr.day, curr.period)
        if (!next.has(key)) {
          next.add(key)
          added += 1
        }
      }
    }

    splitBreaks.value = [...next]
    writeSplitBreaks(splitBreaks.value)
    return added
  }

  /**
   * Re-merge split lesson cells on the same day (never crossing Period 5 lunch break).
   * - When `mergeAfterPeriod` is provided, removes ONLY that single seam break (merges 1 adjacent pair).
   * - When `mergeAfterPeriod` is null/omitted, merges the entire contiguous matching cluster.
   */
  function mergeScheduleAdjacent(targetEntry, mergeAfterPeriod = null) {
    if (!targetEntry || !scheduleResult.value?.entries) return false

    if (mergeAfterPeriod !== null && mergeAfterPeriod !== undefined) {
      const seamKey = makeSplitBreakKey(
        targetEntry.group_id,
        targetEntry.subject_id,
        targetEntry.day,
        Number(mergeAfterPeriod),
      )
      const beforeLen = splitBreaks.value.length
      splitBreaks.value = splitBreaks.value.filter((k) => k !== seamKey)
      writeSplitBreaks(splitBreaks.value)
      return splitBreaks.value.length < beforeLen
    }

    const sameDayMatching = scheduleResult.value.entries
      .filter((e) => e.day === targetEntry.day && isSameSession(e, targetEntry))
      .sort((a, b) => Number(a.period) - Number(b.period))

    const idx = sameDayMatching.findIndex((e) => Number(e.period) === Number(targetEntry.period))
    if (idx === -1) return false

    let left = idx
    while (left > 0) {
      const curP = Number(sameDayMatching[left].period)
      const prevP = Number(sameDayMatching[left - 1].period)
      if (prevP !== curP - 1 || curP === 6) break
      left -= 1
    }

    let right = idx
    while (right < sameDayMatching.length - 1) {
      const curP = Number(sameDayMatching[right].period)
      const nextP = Number(sameDayMatching[right + 1].period)
      if (nextP !== curP + 1 || curP === 4) break
      right += 1
    }

    if (left === right) return false

    const keysToRemove = new Set()
    for (let i = left; i < right; i += 1) {
      const item = sameDayMatching[i]
      keysToRemove.add(makeSplitBreakKey(item.group_id, item.subject_id, item.day, item.period))
    }

    const beforeLen = splitBreaks.value.length
    splitBreaks.value = splitBreaks.value.filter((k) => !keysToRemove.has(k))
    writeSplitBreaks(splitBreaks.value)
    return splitBreaks.value.length < beforeLen
  }

  function mergeAllSplitBlocks() {
    if (splitBreaks.value.length === 0) return false
    splitBreaks.value = []
    writeSplitBreaks([])
    return true
  }

  function cleanupSplitBreaksAfterMove(resolvedMoves) {
    if (splitBreaks.value.length === 0 || !resolvedMoves.length) return
    const staleKeys = new Set()
    for (const m of resolvedMoves) {
      const { entry, day, period } = m
      staleKeys.add(makeSplitBreakKey(entry.group_id, entry.subject_id, entry.day, Number(entry.period)))
      staleKeys.add(makeSplitBreakKey(entry.group_id, entry.subject_id, entry.day, Number(entry.period) - 1))
      staleKeys.add(makeSplitBreakKey(entry.group_id, entry.subject_id, day, Number(period)))
      staleKeys.add(makeSplitBreakKey(entry.group_id, entry.subject_id, day, Number(period) - 1))
    }
    const next = splitBreaks.value.filter((k) => !staleKeys.has(k))
    if (next.length !== splitBreaks.value.length) {
      splitBreaks.value = next
      writeSplitBreaks(next)
    }
  }

  /**
   * Atomically move 1..N schedule entries (a single period OR an entire merged block).
   * Commits via POST /api/schedules/:id/edit in a single transaction when linked to Backend.
   */
  async function moveScheduleBlock(moves = [], { allowSoftOverride = false } = {}) {
    if (!scheduleResult.value?.entries || !Array.isArray(moves) || moves.length === 0) {
      return { ok: false }
    }

    const entryById = new Map(scheduleResult.value.entries.map((e) => [e.id, e]))
    const resolvedMoves = []

    for (const m of moves) {
      const entry = entryById.get(m.entryId)
      if (!entry) return { ok: false }
      const ts =
        (m.timeslotId
          ? datasets.value.timeslot.find((t) => String(t.timeslot_id).trim() === String(m.timeslotId))
          : null) ||
        datasets.value.timeslot.find(
          (t) => String(t.day).trim() === m.day && Number(t.period) === Number(m.period),
        )
      resolvedMoves.push({
        entry,
        ts,
        day: m.day,
        period: Number(m.period),
        resolvedTimeslotId: ts ? String(ts.timeslot_id).trim() : entry.timeslot_id,
        resolvedRoomId: m.roomId || entry.room_id,
      })
    }

    const auth = useAuth()
    const canUseBackend =
      auth.isBackendSession &&
      scheduleResult.value.backendScheduleId &&
      resolvedMoves.every((m) => Number.isInteger(m.entry.backendIndex))

    if (canUseBackend) {
      const edits = resolvedMoves.map((m) => ({
        op: 'move',
        index: m.entry.backendIndex,
        timeslot_id: m.resolvedTimeslotId,
        room_id: m.resolvedRoomId,
      }))

      const runBackendEdit = (allowInvalid) =>
        editScheduleOnBackend(scheduleResult.value.backendScheduleId, {
          dryRun: false,
          expectedVersion: scheduleResult.value.backendScheduleVersion || 1,
          allowInvalid,
          edits,
        })

      let editRes
      try {
        editRes = await runBackendEdit(false)
      } catch (err) {
        const vByRule = err?.details?.violationsByRule || {}
        const ruleKeys = Object.keys(vByRule)
        const onlySoftViolations =
          allowSoftOverride &&
          err?.code === 'SCHEDULE_CONFLICT' &&
          ruleKeys.length > 0 &&
          ruleKeys.every((code) => !/^H\d+/i.test(code))
        if (!onlySoftViolations) throw err
        editRes = await runBackendEdit(true)
      }

      const movedSignatures = new Set(
        resolvedMoves.map((m) => `${m.entry.group_id}::${m.resolvedTimeslotId}::${m.entry.subject_id}`),
      )
      const prevMovedSignatures = new Set(
        scheduleResult.value.entries
          .filter((e) => e.manuallyMoved)
          .map((e) => `${e.group_id}::${e.timeslot_id}::${e.subject_id}`),
      )

      const refreshed = await fetchScheduleFromBackend(scheduleResult.value.backendScheduleId, { view: 'list' })
      const entries = mapBackendAssignmentsToEntries(refreshed.assignments || []).map((e) => {
        const sig = `${e.group_id}::${e.timeslot_id}::${e.subject_id}`
        return movedSignatures.has(sig) || prevMovedSignatures.has(sig)
          ? { ...e, manuallyMoved: true }
          : e
      })

      scheduleResult.value = {
        ...scheduleResult.value,
        entries,
        backendScheduleVersion: editRes.schedule.version,
        backendUndoAvailable: editRes.schedule.undoAvailable,
      }
      cleanupSplitBreaksAfterMove(resolvedMoves)
      writeSessionSchedule(scheduleResult.value)
      return { ok: true, mode: 'backend', version: editRes.schedule.version }
    }

    // Offline / local fallback atomic block move (single Undo step)
    scheduleUndoStack.value.push(JSON.parse(JSON.stringify(scheduleResult.value.entries)))
    if (scheduleUndoStack.value.length > 30) scheduleUndoStack.value.shift()

    const moveById = new Map(resolvedMoves.map((m) => [m.entry.id, m]))
    const nextEntries = scheduleResult.value.entries.map((item) => {
      const m = moveById.get(item.id)
      if (!m) return item
      const nextRoom = m.resolvedRoomId
        ? datasets.value.room.find((r) => String(r.room_id).trim() === String(m.resolvedRoomId))
        : null
      return {
        ...item,
        timeslot_id: m.resolvedTimeslotId,
        day: m.day,
        period: m.period,
        start: m.ts ? String(m.ts.start).trim() : item.start,
        end: m.ts ? String(m.ts.end).trim() : item.end,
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
    cleanupSplitBreaksAfterMove(resolvedMoves)
    writeSessionSchedule(scheduleResult.value)
    return { ok: true, mode: 'local' }
  }

  /**
   * Move a single schedule entry (delegates to atomic moveScheduleBlock).
   */
  async function moveScheduleEntry(entryId, targetDay, targetPeriod, targetRoomId = null, targetTimeslotId = null) {
    return moveScheduleBlock([
      {
        entryId,
        day: targetDay,
        period: targetPeriod,
        roomId: targetRoomId,
        timeslotId: targetTimeslotId,
      },
    ])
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
      splitBreaks: splitBreaks.value,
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
    datasetFormat.value = ''
    fileNames.value = payload.fileNames && typeof payload.fileNames === 'object' ? { ...payload.fileNames } : {}
    if (payload.meta) {
      meta.value = { ...meta.value, ...payload.meta }
      if (typeof payload.meta.logoDataUrl === 'string') {
        writeStoredLogo(payload.meta.logoDataUrl)
      }
    }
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
    splitBreaks.value = Array.isArray(payload.splitBreaks) ? [...payload.splitBreaks] : []
    writeSessionSchedule(scheduleResult.value)
    writeSplitBreaks(splitBreaks.value)
  }

  return {
    datasets,
    fileNames,
    datasetFormat,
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
    savedDatasetsLocal,
    splitBreaks,
    datasetCounts,
    loadedDatasetCount,
    isAllDatasetsLoaded,
    validationReport,
    isReadyToGenerate,
    hasSchedule,
    liveAudit,
    enabledCustomConstraintsCount,
    undoMoveCount,
    importTables,
    setInstitutionLogo,
    clearTable,
    clearAllDatasets,
    loadSampleData,
    loadSampleFromBackend,
    saveDatasetLocal,
    loadSavedDatasetLocal,
    deleteSavedDatasetLocal,
    exportSavedDatasetLocalPayload,
    exportBackendDatasetPayload,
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
    exportSavedSchedulePayload,
    splitScheduleBlock,
    mergeScheduleAdjacent,
    mergeAllSplitBlocks,
    moveScheduleBlock,
    moveScheduleEntry,
    undoScheduleMove,
    exportWorkspacePayload,
    importWorkspacePayload,
  }
})
