import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { applyIssueFix, executeSafeAutoFixAll } from '../lib/autoCorrect'
import {
  createCleanSampleDatasets,
  createDirtySampleDatasets,
  DATASET_ORDER,
  DATASET_SCHEMAS,
} from '../lib/schemas'
import { validateDatasets } from '../lib/validate'

const SCHEDULE_SESSION_KEY = 'ai-sched-active-result'
const SAVED_SCHEDULES_KEY = 'ai-sched-saved-results'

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

export const useWorkspaceStore = defineStore('workspace', () => {
  const datasets = ref(createEmptyDatasets())
  const fileNames = ref({})

  const meta = ref({
    institutionTh: 'วิทยาลัยเทคนิคตัวอย่าง',
    institutionEn: 'Demo Technical College',
    termTh: 'ภาคเรียนที่ 1 ปีการศึกษา 2569',
    termEn: 'Semester 1 / 2026',
  })

  const rules = ref({
    lunchBreak: true,
    spreadSubjects: true,
    balanceDailyLoad: true,
    morningTheory: true,
    labBlock: true,
    advisorHomeRoom: false,
  })

  const customConstraints = ref([])
  const seedMode = ref('fixed') // 'fixed' | 'random'
  const fixedSeed = ref(2569)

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

  const enabledRulesCount = computed(
    () => Object.values(rules.value).filter(Boolean).length,
  )

  const enabledCustomConstraintsCount = computed(
    () => customConstraints.value.filter((c) => c.enabled).length,
  )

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
    if (undoStack.value.length > 40) {
      undoStack.value.shift()
    }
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
    clearStaleSchedule()
  }

  function clearTable(key) {
    if (!DATASET_SCHEMAS[key]) return
    datasets.value = {
      ...datasets.value,
      [key]: [],
    }
    const nextNames = { ...fileNames.value }
    delete nextNames[key]
    fileNames.value = nextNames
    clearStaleSchedule()
  }

  function clearAllDatasets() {
    datasets.value = createEmptyDatasets()
    fileNames.value = {}
    undoStack.value = []
    cleansingLog.value = []
    scheduleResult.value = null
    scheduleUndoStack.value = []
    writeSessionSchedule(null)
  }

  function loadSampleData(mode = 'clean') {
    const sample = mode === 'dirty' ? createDirtySampleDatasets() : createCleanSampleDatasets()
    datasets.value = cloneDatasets(sample)
    const names = {}
    for (const key of DATASET_ORDER) {
      names[key] =
        mode === 'dirty'
          ? `sample_dirty_${DATASET_SCHEMAS[key].fileName}`
          : `sample_${DATASET_SCHEMAS[key].fileName}`
    }
    fileNames.value = names
    undoStack.value = []
    cleansingLog.value = []
    scheduleResult.value = null
    scheduleUndoStack.value = []
    writeSessionSchedule(null)
  }

  function updateCell(tableKey, rowIndex, field, value, source = 'manual') {
    const rows = datasets.value[tableKey]
    if (!rows || !rows[rowIndex]) return
    const before = String(rows[rowIndex][field] ?? '')
    const after = String(value ?? '').trim()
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
    clearStaleSchedule()
  }

  function applySingleAutoFix(issue) {
    pushDatasetUndo(`fix:${issue.code}`)
    const { datasets: next, logEntry } = applyIssueFix(datasets.value, issue)
    datasets.value = next
    if (logEntry) cleansingLog.value.push(logEntry)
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

  function saveCurrentSchedule(name) {
    if (!scheduleResult.value) return
    const snapshot = {
      id: `saved-${Date.now()}`,
      name: name || `Seed ${scheduleResult.value.seed}`,
      savedAt: new Date().toISOString(),
      meta: { ...meta.value },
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

  function moveScheduleEntry(entryId, targetDay, targetPeriod, targetRoomId = null) {
    if (!scheduleResult.value?.entries) return false
    const idx = scheduleResult.value.entries.findIndex((e) => e.id === entryId)
    if (idx === -1) return false

    scheduleUndoStack.value.push(JSON.parse(JSON.stringify(scheduleResult.value.entries)))
    if (scheduleUndoStack.value.length > 30) scheduleUndoStack.value.shift()

    const nextEntries = scheduleResult.value.entries.map((entry) => {
      if (entry.id !== entryId) return entry
      const nextRoom = targetRoomId
        ? datasets.value.room.find((r) => r.room_id === targetRoomId)
        : null
      return {
        ...entry,
        day: targetDay,
        period: Number(targetPeriod),
        room_id: nextRoom ? nextRoom.room_id : entry.room_id,
        room_name: nextRoom ? nextRoom.room_name : entry.room_name,
        manuallyMoved: true,
      }
    })

    scheduleResult.value = {
      ...scheduleResult.value,
      entries: nextEntries,
    }
    writeSessionSchedule(scheduleResult.value)
    return true
  }

  function undoScheduleMove() {
    if (!scheduleResult.value || scheduleUndoStack.value.length === 0) return false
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
      version: 1,
      exportedAt: new Date().toISOString(),
      meta: meta.value,
      datasets: datasets.value,
      fileNames: fileNames.value,
      rules: rules.value,
      customConstraints: customConstraints.value,
      seedMode: seedMode.value,
      fixedSeed: fixedSeed.value,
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
    if (payload.rules) rules.value = { ...rules.value, ...payload.rules }
    if (Array.isArray(payload.customConstraints)) {
      customConstraints.value = payload.customConstraints.map((c) => ({ ...c }))
    }
    if (payload.seedMode === 'fixed' || payload.seedMode === 'random') {
      seedMode.value = payload.seedMode
    }
    if (Number.isInteger(payload.fixedSeed)) {
      fixedSeed.value = payload.fixedSeed
    }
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
    rules,
    customConstraints,
    seedMode,
    fixedSeed,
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
    enabledRulesCount,
    enabledCustomConstraintsCount,
    setTableRows,
    clearTable,
    clearAllDatasets,
    loadSampleData,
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
    saveCurrentSchedule,
    loadSavedSchedule,
    deleteSavedSchedule,
    moveScheduleEntry,
    undoScheduleMove,
    exportWorkspacePayload,
    importWorkspacePayload,
  }
})
