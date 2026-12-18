<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { AlertCircle, CheckCircle2, Columns2, Lock, Move, Scissors, X } from 'lucide-vue-next'
import { isDark, tr } from '../lib/preferences'
import { DAY_LABELS } from '../lib/schemas'
import { evaluateBlockMoveTarget } from '../lib/mockSolver'
import {
  buildGridMatrix,
  getLessonChipVars,
  getSpecialEmptyCellBadge,
  matchesSpecialRuleFilter,
} from '../lib/timetableFormat'
import { useWorkspaceStore } from '../stores/workspace'

const HOLD_DELAY_MS = 350
const HOLD_MOVE_CANCEL_PX = 8

const props = defineProps({
  entity: { type: Object, required: true },
  mode: { type: String, required: true }, // 'group' | 'teacher' | 'room'
  entries: { type: Array, default: () => [] },
  allEntries: { type: Array, default: () => [] },
  formalMode: { type: Boolean, default: false },
  toolMode: { type: String, default: 'normal' }, // 'normal' | 'split' | 'merge'
  splitBreaks: { type: Array, default: () => [] },
  activeFilter: { type: String, default: 'all' },
  capturingPng: { type: Boolean, default: false },
})

const emit = defineEmits([
  'move-block',
  'split-block',
  'merge-block',
  'merge-all',
  'cancel-tool',
  'inspect-lesson',
])

const ws = useWorkspaceStore()
const gridRootRef = ref(null)
const tableWrapRef = ref(null)

// Press-and-hold / drag-to-move state
const movingEntries = ref([])
const isDragging = ref(false)
const pressingKey = ref('')
const pointerPos = ref({ x: 0, y: 0 })
const hoveredTarget = ref(null) // { day, period } | null
const hoveredCutKey = ref('') // `${day}:${cutAfterPeriod}` when hovering in split mode
const moveFeedback = ref(null) // { th, en } | null

let holdTimer = null
let feedbackTimer = null
let suppressNextClick = false
let suppressTimer = null
let holdOriginPos = { x: 0, y: 0 }
let latestHoldPos = { x: 0, y: 0 }

const matrix = computed(() =>
  buildGridMatrix(props.entries, ws.datasets.timeslot, {
    mergeAdjacent: true,
    splitBreaks: props.splitBreaks,
  }),
)

const isMoving = computed(() => movingEntries.value.length > 0)
const movingPrimary = computed(() => movingEntries.value[0] || null)
const movingIdSet = computed(() => new Set(movingEntries.value.map((e) => e.id)))
const movingSpan = computed(() => movingEntries.value.length)

const hasSplittableCells = computed(() =>
  matrix.value.rows.some((row) => row.cells.some((c) => c.canSplit)),
)
const hasMergeableCells = computed(() =>
  matrix.value.rows.some((row) => row.cells.some((c) => c.canMerge)),
)

// Evaluate every (day, period) across the grid while moving a 1..N period block
const evaluationCache = computed(() => {
  const map = new Map()
  if (!isMoving.value) return map
  for (const row of matrix.value.rows) {
    for (const pInfo of matrix.value.periods) {
      map.set(
        `${row.day}:${pInfo.period}`,
        evaluateBlockMoveTarget(props.allEntries, movingEntries.value, row.day, pInfo.period, ws),
      )
    }
  }
  return map
})

const hoveredEval = computed(() => {
  if (!isMoving.value || !hoveredTarget.value) return null
  return getSlotEval(hoveredTarget.value.day, hoveredTarget.value.period)
})

const hoveredPreviewKeys = computed(() => {
  const set = new Set()
  if (!hoveredTarget.value || !hoveredEval.value) return set
  if (hoveredEval.value.valid && Array.isArray(hoveredEval.value.targetPeriods)) {
    for (const p of hoveredEval.value.targetPeriods) {
      set.add(`${hoveredTarget.value.day}:${p}`)
    }
  } else if (!hoveredEval.value.isOrigin) {
    set.add(`${hoveredTarget.value.day}:${hoveredTarget.value.period}`)
  }
  return set
})

function getSlotEval(day, period) {
  return evaluationCache.value.get(`${day}:${period}`) || null
}

function isOriginCell(cell) {
  if (!isMoving.value || !cell.entry) return false
  return cell.entriesInSpan.some((e) => movingIdSet.value.has(e.id))
}

function isHoveredPreviewCell(row, cell) {
  if (hoveredPreviewKeys.value.size === 0) return false
  return cell.coveredPeriods.some((p) => hoveredPreviewKeys.value.has(`${row.day}:${p}`))
}

function isValidEmptyTarget(row, cell) {
  if (!isMoving.value || cell.entry || cell.period === 5) return false
  return Boolean(getSlotEval(row.day, cell.period)?.valid)
}

function isBlockedEmptyTarget(row, cell) {
  if (!isMoving.value || cell.entry || cell.period === 5) return false
  const ev = getSlotEval(row.day, cell.period)
  return Boolean(ev && !ev.valid && !ev.isOrigin)
}

function line1Text(entry) {
  return entry?.subject_id || ''
}

function line2Text(entry) {
  if (!entry) return ''
  return entry.subject_name || entry.subject_id || ''
}

function line3Text(entry) {
  if (!entry) return ''
  if (props.mode === 'teacher') return entry.group_name || entry.group_id || ''
  return entry.teacher_name || entry.teacher_id || ''
}

function matchesFilter(entry) {
  if (!entry) return true
  if (props.activeFilter === 'all') return true
  if (props.activeFilter === 'theory') return entry.sessionType === 'Theory'
  if (props.activeFilter === 'practice') return entry.sessionType === 'Practice'
  if (props.activeFilter === 'morning') return entry.period <= 4
  if (props.activeFilter === 'afternoon') return entry.period >= 6
  if (props.activeFilter === 'special') return entry.subject_id === 'HR01' || entry.subject_id === 'ACT01'
  if (props.activeFilter === 'moved') return Boolean(entry.manuallyMoved)
  if (String(props.activeFilter).startsWith('rule_') || String(props.activeFilter).startsWith('custom:')) {
    return matchesSpecialRuleFilter(entry, props.activeFilter, {
      datasets: ws.datasets,
      customConstraints: ws.customConstraints,
    })
  }
  return true
}

function getEmptyRuleBadge(row, cell) {
  if (cell.entry || props.capturingPng || isMoving.value) return null
  return getSpecialEmptyCellBadge(row.day, cell.period, {
    activeFilter: props.activeFilter,
    mode: props.mode,
    entity: props.entity,
    datasets: ws.datasets,
    customConstraints: ws.customConstraints,
  })
}

function isSpecialRuleMatchedCell(cell) {
  return Boolean(
    cell.entry &&
      !props.capturingPng &&
      (String(props.activeFilter).startsWith('rule_') || String(props.activeFilter).startsWith('custom:')) &&
      matchesFilter(cell.entry),
  )
}

function showFeedback(th, en) {
  if (!th && !en) return
  moveFeedback.value = { th: th || en, en: en || th }
  if (feedbackTimer) clearTimeout(feedbackTimer)
  feedbackTimer = setTimeout(() => {
    moveFeedback.value = null
    feedbackTimer = null
  }, 3600)
}

function clearHoldPending() {
  if (holdTimer) {
    clearTimeout(holdTimer)
    holdTimer = null
  }
  pressingKey.value = ''
  window.removeEventListener('pointermove', onHoldWaitMove)
  window.removeEventListener('pointerup', onHoldWaitEnd)
  window.removeEventListener('pointercancel', onHoldWaitEnd)
}

function detachDragListeners() {
  window.removeEventListener('pointermove', onDragMove)
  window.removeEventListener('pointerup', onDragEnd)
  window.removeEventListener('pointercancel', onDragCancel)
}

function cancelPickup() {
  clearHoldPending()
  detachDragListeners()
  window.removeEventListener('keydown', onEscapeKey)
  movingEntries.value = []
  isDragging.value = false
  hoveredTarget.value = null
}

function armClickSuppression() {
  suppressNextClick = true
  if (suppressTimer) clearTimeout(suppressTimer)
  suppressTimer = setTimeout(() => {
    suppressNextClick = false
    suppressTimer = null
  }, 260)
}

function resolveSlotFromPoint(clientX, clientY) {
  const el = document.elementFromPoint(clientX, clientY)
  const td = el?.closest?.('td[data-slot-day][data-slot-period]')
  if (!td) return null
  const day = td.getAttribute('data-slot-day')
  const startPeriod = Number(td.getAttribute('data-slot-period'))
  const span = Math.max(1, Number(td.getAttribute('data-slot-span') || 1))
  if (span > 1) {
    const rect = td.getBoundingClientRect()
    const ratio = rect.width > 0 ? (clientX - rect.left) / rect.width : 0
    const offset = Math.min(span - 1, Math.max(0, Math.floor(ratio * span)))
    return { day, period: startPeriod + offset }
  }
  return { day, period: startPeriod }
}

function onHoldWaitMove(event) {
  latestHoldPos = { x: event.clientX, y: event.clientY }
  const dist = Math.hypot(event.clientX - holdOriginPos.x, event.clientY - holdOriginPos.y)
  if (dist > HOLD_MOVE_CANCEL_PX) {
    clearHoldPending()
  }
}

function onHoldWaitEnd() {
  clearHoldPending()
}

function onEscapeKey(event) {
  if (event.key === 'Escape') {
    cancelPickup()
  }
}

function startPickup(cell) {
  clearHoldPending()
  if (!cell?.entry || !cell.entriesInSpan?.length) return
  armClickSuppression()
  movingEntries.value = [...cell.entriesInSpan]
  isDragging.value = true
  pointerPos.value = { ...latestHoldPos }
  hoveredTarget.value = { day: cell.day, period: cell.period }
  moveFeedback.value = null
  try {
    navigator.vibrate?.(15)
  } catch {
    /* ignore */
  }
  window.addEventListener('pointermove', onDragMove, { passive: true })
  window.addEventListener('pointerup', onDragEnd)
  window.addEventListener('pointercancel', onDragCancel)
  window.addEventListener('keydown', onEscapeKey)
}

function handleCellPointerDown(event, row, cell) {
  if (props.capturingPng || props.toolMode !== 'normal') return
  if (!cell.entry) return
  if (event.pointerType === 'mouse' && event.button !== 0) return
  // If already in click-to-place pickup mode, let click handle placement/cancel
  if (isMoving.value && !isDragging.value) return

  clearHoldPending()
  pressingKey.value = `${row.day}:${cell.period}`
  holdOriginPos = { x: event.clientX, y: event.clientY }
  latestHoldPos = { x: event.clientX, y: event.clientY }

  window.addEventListener('pointermove', onHoldWaitMove, { passive: true })
  window.addEventListener('pointerup', onHoldWaitEnd)
  window.addEventListener('pointercancel', onHoldWaitEnd)

  holdTimer = setTimeout(() => {
    startPickup(cell)
  }, HOLD_DELAY_MS)
}

function onDragMove(event) {
  pointerPos.value = { x: event.clientX, y: event.clientY }
  hoveredTarget.value = resolveSlotFromPoint(event.clientX, event.clientY)
}

function onDragEnd(event) {
  detachDragListeners()
  armClickSuppression()

  const target = resolveSlotFromPoint(event.clientX, event.clientY) || hoveredTarget.value
  isDragging.value = false

  if (!target) {
    cancelPickup()
    return
  }

  const check = getSlotEval(target.day, target.period)
  if (check?.isOrigin) {
    // User held and released in place -> stay picked up for easy click-to-place (e.g., trackpad)
    hoveredTarget.value = null
    return
  }

  if (check?.valid) {
    emit('move-block', {
      moves: check.targetSlots,
      allowSoftOverride: movingEntries.value.length === 1,
    })
    cancelPickup()
    return
  }

  showFeedback(check?.reasonTh, check?.reasonEn)
  cancelPickup()
}

function onDragCancel() {
  cancelPickup()
}

function getInternalCuts(cell) {
  if (!cell?.canSplit || !cell.coveredPeriods || cell.coveredPeriods.length < 2) return []
  const cuts = []
  const span = cell.colspan
  for (let idx = 1; idx < cell.coveredPeriods.length; idx += 1) {
    const cutAfter = cell.coveredPeriods[idx - 1]
    const nextPeriod = cell.coveredPeriods[idx]
    cuts.push({
      idx,
      cutAfter,
      nextPeriod,
      leftPct: (idx / span) * 100,
      key: `${cell.day}:${cutAfter}`,
    })
  }
  return cuts
}

function getNearestCutAfterPeriod(event, cell) {
  if (!cell?.canSplit || !cell.coveredPeriods || cell.coveredPeriods.length < 2) return null
  if (cell.colspan === 2 || !event?.currentTarget) return cell.coveredPeriods[0]
  const rect = event.currentTarget.getBoundingClientRect()
  const ratio = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0.5
  const idx = Math.min(cell.colspan - 1, Math.max(1, Math.round(ratio * cell.colspan)))
  return cell.coveredPeriods[idx - 1]
}

function emitSplitAt(cell, cutAfterPeriod) {
  if (!cell?.canSplit) return
  hoveredCutKey.value = ''
  emit('split-block', {
    entriesInSpan: cell.entriesInSpan,
    cutAfterPeriod,
  })
}

function emitMergeAt(cell, mergeAfterPeriod) {
  if (!cell?.entry) return
  emit('merge-block', {
    entry: cell.entry,
    mergeAfterPeriod,
  })
}

function handleCellMouseMove(event, row, cell) {
  if (props.toolMode === 'split' && cell.canSplit) {
    const cutAfter = getNearestCutAfterPeriod(event, cell)
    hoveredCutKey.value = cutAfter !== null ? `${row.day}:${cutAfter}` : ''
  }
}

function handleCellClick(event, row, cell) {
  if (suppressNextClick) {
    suppressNextClick = false
    return
  }

  // Click-to-place mode (after hold-and-release on origin)
  if (isMoving.value && !isDragging.value) {
    if (isOriginCell(cell)) {
      cancelPickup()
      return
    }
    const targetFromClick =
      event?.clientX !== undefined && cell.colspan > 1
        ? resolveSlotFromPoint(event.clientX, event.clientY)
        : null
    const targetDay = targetFromClick?.day || row.day
    const targetPeriod = targetFromClick?.period || cell.period
    const check = getSlotEval(targetDay, targetPeriod)
    if (check?.valid) {
      emit('move-block', {
        moves: check.targetSlots,
        allowSoftOverride: movingEntries.value.length === 1,
      })
      cancelPickup()
    } else if (check?.isOrigin) {
      cancelPickup()
    } else {
      showFeedback(check?.reasonTh, check?.reasonEn)
    }
    return
  }

  // Split Mode: cut ONLY the single boundary closest to the click
  if (props.toolMode === 'split') {
    if (cell.entry && cell.canSplit) {
      const cutAfter = getNearestCutAfterPeriod(event, cell)
      emitSplitAt(cell, cutAfter)
    }
    return
  }

  // Merge Mode: merge ONLY the single adjacent seam (left or right)
  if (props.toolMode === 'merge') {
    if (cell.entry && cell.canMerge) {
      const firstP = cell.coveredPeriods[0]
      const lastP = cell.coveredPeriods[cell.coveredPeriods.length - 1]
      let mergeAfter = null
      if (cell.canMergeLeft && !cell.canMergeRight) {
        mergeAfter = firstP - 1
      } else if (cell.canMergeRight && !cell.canMergeLeft) {
        mergeAfter = lastP
      } else if (cell.canMergeLeft && cell.canMergeRight) {
        const rect = event?.currentTarget?.getBoundingClientRect?.()
        const isLeftHalf = rect && rect.width > 0 ? event.clientX - rect.left < rect.width / 2 : false
        mergeAfter = isLeftHalf ? firstP - 1 : lastP
      }
      emitMergeAt(cell, mergeAfter)
    }
    return
  }

  // Normal click: open Lesson Detail Modal
  if (cell.entry) {
    emit('inspect-lesson', {
      day: row.day,
      entry: cell.entry,
      coveredPeriods: cell.coveredPeriods,
      entriesInSpan: cell.entriesInSpan,
      canSplit: cell.canSplit,
      canMerge: cell.canMerge,
    })
  }
}

function handleCellKeydown(event, row, cell) {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    handleCellClick(null, row, cell)
  }
}

function handleCellMouseEnter(row, cell) {
  if (isMoving.value && !isDragging.value) {
    hoveredTarget.value = { day: row.day, period: cell.period }
  }
}

function handleCellMouseLeave() {
  hoveredCutKey.value = ''
  if (isMoving.value && !isDragging.value) {
    hoveredTarget.value = null
  }
}

function formatDayShort(day) {
  return tr(DAY_LABELS[day]?.th || day, DAY_LABELS[day]?.en || day)
}

function formatHoverRange() {
  if (!hoveredTarget.value || !hoveredEval.value) return ''
  const dayLabel = formatDayShort(hoveredTarget.value.day)
  if (hoveredEval.value.valid && hoveredEval.value.targetPeriods?.length > 1) {
    const first = hoveredEval.value.targetPeriods[0]
    const last = hoveredEval.value.targetPeriods[hoveredEval.value.targetPeriods.length - 1]
    return tr(`${dayLabel} คาบ ${first}–${last}`, `${dayLabel} P${first}–${last}`)
  }
  return tr(`${dayLabel} คาบ ${hoveredTarget.value.period}`, `${dayLabel} P${hoveredTarget.value.period}`)
}

watch(
  () => [props.toolMode, props.mode, props.entity?.id],
  () => {
    hoveredCutKey.value = ''
    cancelPickup()
  },
)

onBeforeUnmount(() => {
  cancelPickup()
  if (feedbackTimer) clearTimeout(feedbackTimer)
  if (suppressTimer) clearTimeout(suppressTimer)
})

defineExpose({ gridRootRef, tableWrapRef, cancelSelection: cancelPickup })
</script>

<template>
  <div
    ref="gridRootRef"
    class="overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
    :class="{ 'timetable-formal paper-surface': formalMode }"
  >
    <!-- Document Header (Shown on screen only; excluded from full-bleed PNG export) -->
    <div class="mb-4 flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-3">
      <div>
        <p class="text-xs font-bold uppercase tracking-wider text-primary-700">
          {{ tr(ws.meta.institutionTh, ws.meta.institutionEn) }} • {{ tr(ws.meta.termTh, ws.meta.termEn) }}
        </p>
        <h2 class="mt-0.5 text-lg font-bold sm:text-xl">
          {{ tr(entity.metaTh, entity.metaEn) }}
        </h2>
      </div>
      <div class="text-right text-xs text-slate-500">
        <span v-if="ws.scheduleResult" class="font-mono font-semibold">
          Seed #{{ ws.scheduleResult.seed }} • [{{ (ws.scheduleResult.specialRules || []).join('+') || 'H1–H10' }}]
        </span>
        <span class="ml-2 font-semibold">
          {{ tr(`รวม ${entries.length} คาบ/สัปดาห์`, `Total ${entries.length} periods/week`) }}
        </span>
      </div>
    </div>

    <!-- Split Tool Hint Banner -->
    <div
      v-if="toolMode === 'split' && !capturingPng"
      class="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900"
    >
      <div class="flex items-center gap-2">
        <Scissors class="size-4 shrink-0" />
        <span v-if="hasSplittableCells">
          {{
            tr(
              'โหมดตัดแบ่งคาบ: คลิกที่เส้นกรรไกรตรงรอยต่อระหว่างคาบเพื่อตัดแบ่งทีละจุด (เช่น 3 คาบ แบ่งเป็น 1+2 หรือ 2+1 คาบ)',
              'Split Mode: Click any vertical scissors divider between periods to cut one boundary at a time (e.g. split 3 periods into 1+2 or 2+1).',
            )
          }}
        </span>
        <span v-else>
          {{
            tr(
              'ไม่มีคาบที่รวมกันอยู่ในตารางนี้ (ทุกวิชาถูกแยกเป็นคาบเดี่ยวแล้ว)',
              'No merged blocks available to split in this timetable.',
            )
          }}
        </span>
      </div>
      <button
        type="button"
        class="cursor-pointer rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
        @click="emit('cancel-tool')"
      >
        {{ tr('เสร็จสิ้น', 'Done') }}
      </button>
    </div>

    <!-- Merge Tool Hint Banner -->
    <div
      v-if="toolMode === 'merge' && !capturingPng"
      class="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs text-sky-900"
    >
      <div class="flex items-center gap-2">
        <Columns2 class="size-4 shrink-0" />
        <span v-if="hasMergeableCells">
          {{
            tr(
              'โหมดรวมคาบ: คลิกปุ่มรวมคาบตรงรอยต่อระหว่าง 2 ช่องที่ติดกันเพื่อรวมทีละคู่ หรือกด "รวมทั้งหมดกลับคืน"',
              'Merge Mode: Click the merge button on any seam between two adjacent cells to merge one pair at a time, or click "Merge All".',
            )
          }}
        </span>
        <span v-else>
          {{
            tr(
              'คาบที่เหมือนกันและติดกันในตารางนี้ถูกรวมเรียบร้อยแล้ว',
              'All matching adjacent periods in this timetable are already merged.',
            )
          }}
        </span>
      </div>
      <div class="flex items-center gap-1.5">
        <button
          v-if="splitBreaks.length > 0"
          type="button"
          class="cursor-pointer rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-xs font-semibold text-sky-900 hover:bg-sky-100"
          @click="emit('merge-all')"
        >
          {{ tr('รวมทั้งหมดกลับคืน', 'Merge All') }}
        </button>
        <button
          type="button"
          class="cursor-pointer rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-xs font-semibold text-sky-900 hover:bg-sky-100"
          @click="emit('cancel-tool')"
        >
          {{ tr('เสร็จสิ้น', 'Done') }}
        </button>
      </div>
    </div>

    <!-- Active Press-and-Hold Move Banner -->
    <div
      v-if="isMoving && !capturingPng"
      class="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-300 bg-slate-100 px-3.5 py-2 text-xs text-slate-800"
    >
      <div class="flex items-center gap-2">
        <Move class="size-4 shrink-0 text-primary-700" />
        <span class="font-semibold">
          {{
            tr(
              `กำลังย้าย: ${movingPrimary.subject_id} (${movingSpan} คาบ) — ${isDragging ? 'ลากปล่อยที่ช่องว่างสีเขียวที่ต้องการ' : 'คลิกช่องว่างสีเขียวเพื่อวาง หรือกด Esc เพื่อยกเลิก'}`,
              `Moving: ${movingPrimary.subject_id} (${movingSpan} period${movingSpan > 1 ? 's' : ''}) — ${isDragging ? 'Release over a valid green slot' : 'Click a valid green slot to place, or press Esc to cancel'}`,
            )
          }}
        </span>
      </div>
      <button
        type="button"
        class="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        @click="cancelPickup"
      >
        <X class="size-3.5" />
        <span>{{ tr('ยกเลิก', 'Cancel') }}</span>
      </button>
    </div>

    <!-- Inline Move Conflict Notice -->
    <div
      v-if="moveFeedback && !isMoving && !capturingPng"
      class="mb-3 flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-800"
    >
      <div class="flex items-center gap-2">
        <AlertCircle class="size-4 shrink-0" />
        <span>{{ tr(`วางไม่ได้: ${moveFeedback.th}`, `Cannot place: ${moveFeedback.en}`) }}</span>
      </div>
      <button
        type="button"
        class="cursor-pointer rounded p-0.5 text-red-700 hover:bg-red-100"
        :aria-label="tr('ปิดข้อความแจ้งเตือน', 'Dismiss notice')"
        @click="moveFeedback = null"
      >
        <X class="size-3.5" />
      </button>
    </div>

    <!-- Pure Full-Bleed Sharp Square Timetable (Only this inner wrapper is captured for PNG) -->
    <div class="overflow-x-auto">
      <div
        ref="tableWrapRef"
        class="timetable-square-wrap inline-block min-w-full bg-white"
        :class="{
          'timetable-formal paper-surface': formalMode,
          'capturing-png paper-surface': capturingPng,
        }"
      >
        <table class="timetable-square-table w-full min-w-[960px] table-fixed border-collapse font-table text-xs">
          <thead>
            <tr class="bg-slate-100 text-slate-900">
              <th class="w-24 px-2 py-2.5 text-center font-bold">
                {{ tr('วัน/เวลา', 'Day/Time') }}
              </th>
              <th
                v-for="p in matrix.periods"
                :key="p.period"
                class="px-1 py-2 text-center"
                :class="p.period === 5 ? 'bg-slate-200/55' : ''"
              >
                <div class="text-[11px] font-medium tabular-nums leading-tight">
                  {{ p.start }}–{{ p.end }}
                </div>
                <div class="mt-0.5 text-xs font-bold tabular-nums leading-tight">
                  {{ p.period }}
                </div>
              </th>
            </tr>
          </thead>

          <tbody>
            <tr v-for="row in matrix.rows" :key="row.day">
              <th class="bg-slate-50 px-2 py-3 text-center font-bold text-slate-900">
                {{ tr(DAY_LABELS[row.day]?.th || row.day, DAY_LABELS[row.day]?.en || row.day) }}
              </th>

              <td
                v-for="cell in row.cells"
                :key="`${row.day}-${cell.period}-${cell.colspan}`"
                :colspan="cell.colspan"
                :data-slot-day="row.day"
                :data-slot-period="cell.period"
                :data-slot-span="cell.colspan"
                :tabindex="
                  cell.entry || (isMoving && isValidEmptyTarget(row, cell))
                    ? 0
                    : -1
                "
                :role="cell.entry ? 'button' : undefined"
                :aria-label="
                  cell.entry
                    ? tr(
                        `${line1Text(cell.entry)} ${line2Text(cell.entry)} ${line3Text(cell.entry)}`,
                        `${line1Text(cell.entry)} ${line2Text(cell.entry)} ${line3Text(cell.entry)}`,
                      )
                    : undefined
                "
                class="timetable-cell relative h-[90px] select-none p-0 align-middle transition-colors"
                :class="[
                  cell.entry
                    ? formalMode
                      ? 'bg-white text-slate-950'
                      : 'colorful-cell'
                    : cell.period === 5
                      ? 'lunch-cell bg-slate-100/75'
                      : 'bg-white',
                  cell.entry && toolMode === 'normal' && !isMoving
                    ? 'cursor-pointer hover:brightness-95'
                    : '',
                  toolMode === 'split' && cell.canSplit
                    ? 'cursor-pointer !outline !outline-2 !-outline-offset-2 !outline-dashed !outline-amber-500 hover:brightness-95'
                    : '',
                  toolMode === 'split' && cell.entry && !cell.canSplit ? 'opacity-50' : '',
                  toolMode === 'merge' && cell.canMerge
                    ? 'cursor-pointer !outline !outline-2 !-outline-offset-2 !outline-dashed !outline-sky-500 hover:brightness-95'
                    : '',
                  toolMode === 'merge' && cell.entry && !cell.canMerge ? 'opacity-50' : '',
                  cell.entry && !matchesFilter(cell.entry) ? 'opacity-25' : '',
                  isSpecialRuleMatchedCell(cell) ? 'slot-special-highlight' : '',
                  getEmptyRuleBadge(row, cell) ? 'slot-special-empty' : '',
                  pressingKey === `${row.day}:${cell.period}` ? 'cell-pressing' : '',
                  isOriginCell(cell) ? 'opacity-45 !outline !outline-2 !-outline-offset-2 !outline-dashed !outline-slate-600' : '',
                  isValidEmptyTarget(row, cell) && !isHoveredPreviewCell(row, cell)
                    ? 'cursor-pointer slot-valid-empty'
                    : '',
                  isBlockedEmptyTarget(row, cell) && !isHoveredPreviewCell(row, cell)
                    ? 'cursor-not-allowed slot-blocked-empty'
                    : '',
                  isHoveredPreviewCell(row, cell) && hoveredEval?.valid
                    ? 'slot-valid-hover'
                    : '',
                  isHoveredPreviewCell(row, cell) && hoveredEval && !hoveredEval.valid && !hoveredEval.isOrigin
                    ? 'slot-blocked-hover'
                    : '',
                  isDragging ? 'touch-none' : '',
                ]"
                :style="
                  cell.entry && !formalMode
                    ? getLessonChipVars(cell.entry.subject_id, isDark && !capturingPng)
                    : {}
                "
                :title="
                  isMoving && getSlotEval(row.day, cell.period)
                    ? tr(getSlotEval(row.day, cell.period).reasonTh, getSlotEval(row.day, cell.period).reasonEn)
                    : toolMode === 'split' && cell.canSplit
                      ? tr('คลิกตรงตำแหน่งรอยต่อที่ต้องการตัดแบ่งคาบทีละจุด', 'Click the boundary where you want to split this block')
                      : toolMode === 'merge' && cell.canMerge
                        ? tr('คลิกที่ปุ่มรอยต่อเพื่อรวมคาบที่ติดกันทีละคู่', 'Click the seam button to merge two adjacent blocks')
                        : cell.entry
                          ? tr('คลิกเพื่อดูรายละเอียด • กดค้างเพื่อย้ายคาบ', 'Click for details • Press & hold to move')
                          : ''
                "
                @pointerdown="handleCellPointerDown($event, row, cell)"
                @click="handleCellClick($event, row, cell)"
                @keydown="handleCellKeydown($event, row, cell)"
                @mouseenter="handleCellMouseEnter(row, cell)"
                @mousemove="handleCellMouseMove($event, row, cell)"
                @mouseleave="handleCellMouseLeave"
              >
                <!-- Classic Centered 3-Line Lesson Cell -->
                <div
                  v-if="cell.entry"
                  class="flex h-full w-full flex-col items-center justify-center gap-0.5 px-1.5 py-1.5 text-center leading-snug"
                >
                  <div class="max-w-full truncate font-mono text-xs font-bold leading-tight">
                    {{ line1Text(cell.entry) }}
                  </div>
                  <div class="line-clamp-2 w-full break-words text-[11px] font-medium leading-tight">
                    {{ line2Text(cell.entry) }}
                  </div>
                  <div class="max-w-full truncate text-[11px] leading-tight opacity-90">
                    {{ line3Text(cell.entry) }}
                  </div>
                </div>

                <!-- Interactive Per-Boundary Cut Dividers (Split Mode only; never captured in PNG) -->
                <template v-if="cell.entry && !capturingPng && toolMode === 'split' && cell.canSplit">
                  <button
                    v-for="cut in getInternalCuts(cell)"
                    :key="cut.key"
                    type="button"
                    class="group/cut absolute inset-y-0 z-20 flex w-7 -translate-x-1/2 cursor-pointer flex-col items-center justify-start pt-1 focus:outline-none"
                    :style="{ left: `${cut.leftPct}%` }"
                    :title="
                      tr(
                        `ตัดแบ่งระหว่าง คาบ ${cut.cutAfter} | คาบ ${cut.nextPeriod}`,
                        `Split between P${cut.cutAfter} | P${cut.nextPeriod}`,
                      )
                    "
                    :aria-label="
                      tr(
                        `ตัดแบ่งระหว่าง คาบ ${cut.cutAfter} และคาบ ${cut.nextPeriod}`,
                        `Split between Period ${cut.cutAfter} and Period ${cut.nextPeriod}`,
                      )
                    "
                    @click.stop="emitSplitAt(cell, cut.cutAfter)"
                    @mouseenter="hoveredCutKey = cut.key"
                  >
                    <span
                      class="pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 border-l-2 border-dashed transition-colors"
                      :class="
                        hoveredCutKey === cut.key
                          ? 'border-amber-600 opacity-100'
                          : 'border-amber-500/70 opacity-75 group-hover/cut:border-amber-600 group-hover/cut:opacity-100'
                      "
                    />
                    <span
                      class="relative z-10 inline-flex size-5 items-center justify-center rounded-full shadow-sm transition-transform"
                      :class="
                        hoveredCutKey === cut.key
                          ? 'scale-115 bg-amber-600 text-white'
                          : 'bg-amber-500/90 text-white group-hover/cut:scale-115 group-hover/cut:bg-amber-600'
                      "
                    >
                      <Scissors class="size-3" />
                    </span>
                  </button>
                </template>

                <!-- Interactive Per-Seam Merge Button (Merge Mode only; sits cleanly on right border) -->
                <button
                  v-if="cell.entry && !capturingPng && toolMode === 'merge' && cell.canMergeRight"
                  type="button"
                  class="absolute right-0 top-1/2 z-20 inline-flex size-6 translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-white bg-sky-600 text-white shadow-md transition-transform hover:scale-115 hover:bg-sky-700 focus:outline-none"
                  :title="
                    tr(
                      `รวมคาบ ${cell.coveredPeriods[cell.coveredPeriods.length - 1]} กับคาบ ${cell.coveredPeriods[cell.coveredPeriods.length - 1] + 1}`,
                      `Merge Period ${cell.coveredPeriods[cell.coveredPeriods.length - 1]} with Period ${cell.coveredPeriods[cell.coveredPeriods.length - 1] + 1}`,
                    )
                  "
                  :aria-label="
                    tr(
                      `รวมคาบ ${cell.coveredPeriods[cell.coveredPeriods.length - 1]} กับคาบ ${cell.coveredPeriods[cell.coveredPeriods.length - 1] + 1}`,
                      `Merge Period ${cell.coveredPeriods[cell.coveredPeriods.length - 1]} with Period ${cell.coveredPeriods[cell.coveredPeriods.length - 1] + 1}`,
                    )
                  "
                  @click.stop="emitMergeAt(cell, cell.coveredPeriods[cell.coveredPeriods.length - 1])"
                >
                  <Columns2 class="size-3.5" />
                </button>

                <!-- Pinned Status Icon -->
                <span
                  v-if="cell.entry && cell.entry.isPinned && !capturingPng && toolMode === 'normal'"
                  class="pointer-events-none absolute right-1 top-1 opacity-60"
                >
                  <Lock class="size-3" />
                </span>

                <!-- Empty / Lunch / Drop Hint -->
                <div
                  v-if="!cell.entry"
                  class="flex h-full w-full items-center justify-center px-1 py-1 text-center"
                >
                  <span
                    v-if="(isValidEmptyTarget(row, cell) || (isHoveredPreviewCell(row, cell) && hoveredEval?.valid)) && !capturingPng"
                    class="inline-flex items-center gap-1 rounded-full bg-emerald-700 px-2.5 py-0.5 text-[11px] font-bold text-white shadow-xs"
                  >
                    <CheckCircle2 class="size-3 shrink-0" />
                    <span>{{ tr('วางได้', 'Valid') }}</span>
                  </span>
                  <div
                    v-else-if="isBlockedEmptyTarget(row, cell) && !capturingPng"
                    class="flex max-h-full w-full flex-col items-center justify-center gap-0.5 overflow-hidden px-0.5 text-center"
                  >
                    <span class="inline-flex items-center gap-0.5 text-[10px] font-bold text-red-700">
                      <AlertCircle class="size-3 shrink-0" />
                      <span>{{ tr('วางไม่ได้', 'Blocked') }}</span>
                    </span>
                    <span class="line-clamp-3 w-full break-words text-[9.5px] font-medium leading-tight text-red-800">
                      {{ tr(getSlotEval(row.day, cell.period)?.reasonTh, getSlotEval(row.day, cell.period)?.reasonEn) }}
                    </span>
                  </div>
                  <span
                    v-else-if="getEmptyRuleBadge(row, cell)"
                    class="inline-flex items-center justify-center rounded-full border px-2 py-0.5 text-[10px] font-bold leading-tight"
                    :class="
                      getEmptyRuleBadge(row, cell).tone === 'emerald'
                        ? 'border-emerald-300 bg-emerald-100 text-emerald-900'
                        : 'border-amber-300 bg-amber-50 text-amber-800'
                    "
                  >
                    {{ tr(getEmptyRuleBadge(row, cell).th, getEmptyRuleBadge(row, cell).en) }}
                  </span>
                  <span
                    v-else-if="cell.period === 5"
                    class="text-xs font-bold text-slate-700"
                  >
                    {{ tr('พัก', 'Break') }}
                  </span>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Bottom Usage Hint (excluded from PNG) -->
    <p v-if="!capturingPng && toolMode === 'normal' && !isMoving" class="mt-2.5 text-[11px] text-slate-500">
      {{
        tr(
          'คลิกช่องรายวิชาเพื่อดูรายละเอียด / ตัดแบ่งหรือรวมคาบ • กดค้างที่ช่องรายวิชา (~0.35 วินาที) แล้วลากเพื่อย้ายคาบได้ทันทีโดยไม่ต้องเปิดโหมดย้าย',
          'Click any lesson cell for details or split/merge • Press & hold (~0.35s) and drag any cell to move it directly.',
        )
      }}
    </p>

    <!-- Floating Drag Ghost Pill (follows pointer while press-and-holding) -->
    <Teleport to="body">
      <div
        v-if="isDragging && movingPrimary"
        class="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-[125%] rounded-xl border px-3 py-2 text-xs shadow-xl backdrop-blur-xs"
        :class="
          hoveredEval?.valid
            ? 'border-emerald-500 bg-emerald-950/90 text-white'
            : hoveredEval && !hoveredEval.isOrigin
              ? 'border-red-400 bg-red-950/90 text-white'
              : 'border-slate-600 bg-slate-900/90 text-white'
        "
        :style="{ left: `${pointerPos.x}px`, top: `${pointerPos.y}px` }"
      >
        <div class="flex items-center gap-1.5 font-bold">
          <CheckCircle2 v-if="hoveredEval?.valid" class="size-3.5 shrink-0 text-emerald-300" />
          <AlertCircle
            v-else-if="hoveredEval && !hoveredEval.isOrigin"
            class="size-3.5 shrink-0 text-red-300"
          />
          <Move v-else class="size-3.5 shrink-0 text-slate-300" />
          <span class="font-mono">{{ movingPrimary.subject_id }}</span>
          <span class="rounded bg-white/15 px-1.5 py-0.5 text-[10px]">
            {{ tr(`${movingSpan} คาบ`, `${movingSpan}p`) }}
          </span>
        </div>
        <div class="mt-0.5 max-w-[260px] truncate text-[11px] opacity-90">
          <template v-if="hoveredEval?.valid">
            {{ tr(`วางที่ ${formatHoverRange()}`, `Drop at ${formatHoverRange()}`) }}
          </template>
          <template v-else-if="hoveredEval && !hoveredEval.isOrigin">
            {{ tr(hoveredEval.reasonTh, hoveredEval.reasonEn) }}
          </template>
          <template v-else>
            {{ tr('ลากไปยังช่องว่างที่ต้องการวาง', 'Drag to an available slot') }}
          </template>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.timetable-square-wrap {
  border: 1.5px solid #475569;
  border-radius: 0;
}

.timetable-square-table {
  border-collapse: collapse;
  border-style: hidden;
  border-radius: 0;
}

.timetable-square-table th,
.timetable-square-table td {
  border: 1px solid #64748b;
  border-radius: 0;
}

.colorful-cell {
  background-color: var(--lesson-fill);
  color: var(--lesson-ink);
}

.cell-pressing {
  transform: scale(0.97);
  transition: transform 0.2s ease;
}

.timetable-cell:focus-visible {
  outline: 2px solid #334155;
  outline-offset: -2px;
}

.slot-special-highlight {
  box-shadow: inset 0 0 0 2.5px #047857;
}

.slot-special-empty {
  background-color: #ecfdf5 !important;
  box-shadow: inset 0 0 0 2px #10b981;
}

.slot-valid-empty {
  background-color: #a7f3d0 !important;
  box-shadow: inset 0 0 0 2px #10b981;
}

.slot-valid-hover {
  background-color: #6ee7b7 !important;
  box-shadow: inset 0 0 0 2.5px #047857;
}

.slot-blocked-empty {
  background-color: #fee2e2 !important;
  box-shadow: inset 0 0 0 1.5px #f87171;
}

.slot-blocked-hover {
  background-color: #fecaca !important;
  box-shadow: inset 0 0 0 2.5px #dc2626;
}
</style>

<style>
:root[data-theme="dark"] .timetable-square-wrap {
  border-color: #64748b;
}

:root[data-theme="dark"] .timetable-square-table th,
:root[data-theme="dark"] .timetable-square-table td {
  border-color: #475569;
}

:root[data-theme="dark"] .slot-special-highlight {
  box-shadow: inset 0 0 0 2.5px #34d399;
}

:root[data-theme="dark"] .slot-special-empty {
  background-color: rgba(16, 185, 129, 0.18) !important;
  box-shadow: inset 0 0 0 2px rgba(52, 211, 153, 0.7);
}

:root[data-theme="dark"] .slot-valid-empty {
  background-color: rgba(16, 185, 129, 0.32) !important;
  box-shadow: inset 0 0 0 2px rgba(52, 211, 153, 0.8);
}

:root[data-theme="dark"] .slot-valid-hover {
  background-color: rgba(16, 185, 129, 0.5) !important;
  box-shadow: inset 0 0 0 2.5px #34d399;
}

:root[data-theme="dark"] .slot-blocked-empty {
  background-color: rgba(239, 68, 68, 0.24) !important;
  box-shadow: inset 0 0 0 1.5px rgba(248, 113, 113, 0.7);
}

:root[data-theme="dark"] .slot-blocked-hover {
  background-color: rgba(239, 68, 68, 0.4) !important;
  box-shadow: inset 0 0 0 2.5px #f87171;
}
</style>
