<script setup>
import { computed, ref } from 'vue'
import { GripVertical, Lock, Move } from 'lucide-vue-next'
import { isDark, tr } from '../lib/preferences'
import { DAY_LABELS } from '../lib/schemas'
import { evaluateMoveTarget } from '../lib/mockSolver'
import { buildGridMatrix, getLessonChipVars } from '../lib/timetableFormat'
import { useWorkspaceStore } from '../stores/workspace'

const props = defineProps({
  entity: { type: Object, required: true },
  mode: { type: String, required: true }, // 'group' | 'teacher' | 'room'
  entries: { type: Array, default: () => [] },
  allEntries: { type: Array, default: () => [] },
  formalMode: { type: Boolean, default: false },
  mergeAdjacent: { type: Boolean, default: true },
  editMode: { type: Boolean, default: false },
  activeFilter: { type: String, default: 'all' },
  capturingPng: { type: Boolean, default: false },
})

const emit = defineEmits(['move-entry', 'inspect-lesson'])

const ws = useWorkspaceStore()
const gridRootRef = ref(null)
const selectedEntry = ref(null)

const effectiveMerge = computed(() => props.mergeAdjacent && !props.editMode)

const matrix = computed(() =>
  buildGridMatrix(props.entries, ws.datasets.timeslot, effectiveMerge.value),
)

const evaluationCache = computed(() => {
  const map = new Map()
  if (!props.editMode || !selectedEntry.value) return map
  for (const row of matrix.value.rows) {
    for (const cell of row.cells) {
      map.set(
        `${row.day}:${cell.period}`,
        evaluateMoveTarget(props.allEntries, selectedEntry.value, row.day, cell.period, ws),
      )
    }
  }
  return map
})

function matchesFilter(entry) {
  if (!entry) return true
  if (props.activeFilter === 'all') return true
  if (props.activeFilter === 'theory') return entry.sessionType === 'Theory'
  if (props.activeFilter === 'practice') return entry.sessionType === 'Practice'
  if (props.activeFilter === 'morning') return entry.period <= 4
  if (props.activeFilter === 'afternoon') return entry.period >= 6
  if (props.activeFilter === 'special') return entry.subject_id === 'HR01' || entry.subject_id === 'ACT01'
  if (props.activeFilter === 'moved') return Boolean(entry.manuallyMoved)
  return true
}

function getSlotEval(day, period) {
  return evaluationCache.value.get(`${day}:${period}`) || null
}

function getEntriesInCell(cell) {
  if (!cell.entry) return []
  const periodSet = new Set(cell.coveredPeriods || [cell.period])
  return props.entries
    .filter((e) => e.day === cell.day && periodSet.has(Number(e.period)))
    .sort((a, b) => Number(a.period) - Number(b.period))
}

function handleCellClick(row, cell) {
  // Normal view mode: clicking a scheduled cell opens the Lesson Detail Modal
  if (!props.editMode) {
    if (cell.entry) {
      emit('inspect-lesson', {
        day: row.day,
        entry: cell.entry,
        coveredPeriods: cell.coveredPeriods,
        entriesInSpan: getEntriesInCell(cell),
      })
    }
    return
  }

  // Interactive Move Mode
  if (!selectedEntry.value) {
    if (cell.entry) selectedEntry.value = cell.entry
    return
  }

  if (selectedEntry.value.id === cell.entry?.id) {
    selectedEntry.value = null
    return
  }

  const check = getSlotEval(row.day, cell.period)
  if (check?.valid) {
    emit('move-entry', {
      entryId: selectedEntry.value.id,
      day: row.day,
      period: cell.period,
      roomId: check.roomId,
      timeslotId: check.timeslotId,
    })
    selectedEntry.value = null
  } else if (cell.entry) {
    selectedEntry.value = cell.entry
  }
}

function handleCellKeydown(event, row, cell) {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    handleCellClick(row, cell)
  }
}

function handleDragStart(entry) {
  if (!props.editMode || !entry) return
  selectedEntry.value = entry
}

function handleDrop(day, period) {
  if (!props.editMode || !selectedEntry.value) return
  const check = getSlotEval(day, period)
  if (check?.valid) {
    emit('move-entry', {
      entryId: selectedEntry.value.id,
      day,
      period,
      roomId: check.roomId,
      timeslotId: check.timeslotId,
    })
  }
  selectedEntry.value = null
}

function cancelSelection() {
  selectedEntry.value = null
}

defineExpose({ gridRootRef, cancelSelection })
</script>

<template>
  <div
    ref="gridRootRef"
    class="overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
    :class="{
      'timetable-formal paper-surface': formalMode,
      'capturing-png': capturingPng,
    }"
  >
    <!-- Document Header -->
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

    <!-- Interactive Move Mode Hint -->
    <div
      v-if="editMode && !capturingPng"
      class="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-900"
    >
      <div class="flex items-center gap-2">
        <Move class="size-4 shrink-0 text-primary-700" />
        <span v-if="!selectedEntry">
          {{ tr('โหมดย้ายคาบ (ตรวจสดตาม H2–H9 และ A–E): คลิกหรือลากช่องวิชาเพื่อดูช่องว่างสีเขียวและช่องชนสีแดง', 'Move Mode (live H2–H9 & A–E checks): Click or drag any lesson cell to highlight valid (emerald) vs blocked (red) slots.') }}
        </span>
        <span v-else class="font-semibold">
          {{ tr(`กำลังย้าย: ${selectedEntry.subject_id} ${selectedEntry.subject_name} — คลิกช่องสีเขียวเพื่อวาง`, `Moving: ${selectedEntry.subject_id} ${selectedEntry.subject_name} — Click a green slot to drop`) }}
        </span>
      </div>
      <button
        v-if="selectedEntry"
        type="button"
        class="cursor-pointer rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
        @click="cancelSelection"
      >
        {{ tr('ยกเลิกการเลือก', 'Cancel Selection') }}
      </button>
    </div>

    <!-- Flush 10-Period Table Grid -->
    <div class="overflow-x-auto rounded-xl border border-slate-300">
      <table class="w-full min-w-[960px] table-fixed border-collapse font-table text-xs">
        <thead>
          <tr class="bg-slate-100 text-slate-700">
            <th class="w-24 border-b border-r border-slate-300 px-2.5 py-2.5 text-left font-bold">
              {{ tr('วัน / คาบ', 'Day / Period') }}
            </th>
            <th
              v-for="(p, pIdx) in matrix.periods"
              :key="p.period"
              class="border-b border-slate-300 px-1.5 py-2 text-center font-bold"
              :class="[
                pIdx < matrix.periods.length - 1 ? 'border-r' : '',
                p.period === 5 ? 'bg-slate-200/60' : '',
              ]"
            >
              <div>{{ tr(`คาบ ${p.period}`, `P${p.period}`) }}</div>
              <div class="text-[10px] font-normal text-slate-500">
                {{ p.start }}–{{ p.end }}
              </div>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(row, rIdx) in matrix.rows"
            :key="row.day"
            :class="rIdx < matrix.rows.length - 1 ? 'border-b border-slate-300' : ''"
          >
            <th class="border-r border-slate-300 bg-slate-50 px-2.5 py-3 text-left font-bold text-slate-700">
              {{ tr(DAY_LABELS[row.day]?.th || row.day, DAY_LABELS[row.day]?.en || row.day) }}
            </th>

            <td
              v-for="(cell, cIdx) in row.cells"
              :key="`${row.day}-${cell.period}`"
              :colspan="cell.colspan"
              :draggable="editMode && Boolean(cell.entry)"
              :tabindex="cell.entry || (editMode && selectedEntry && getSlotEval(row.day, cell.period)?.valid) ? 0 : -1"
              :role="cell.entry ? 'button' : undefined"
              :aria-label="
                cell.entry
                  ? tr(
                      `ดูรายละเอียด ${cell.entry.subject_id} ${cell.entry.subject_name} ห้อง ${cell.entry.room_id}`,
                      `View details for ${cell.entry.subject_id} ${cell.entry.subject_name} Room ${cell.entry.room_id}`,
                    )
                  : undefined
              "
              class="timetable-cell h-[86px] p-0 align-top transition-colors"
              :class="[
                cIdx < row.cells.length - 1 ? 'border-r border-slate-300' : '',
                cell.entry
                  ? formalMode || capturingPng
                    ? 'bg-white text-slate-950'
                    : 'colorful-cell'
                  : cell.period === 5
                    ? 'bg-slate-100/75'
                    : 'bg-white',
                cell.entry && !editMode ? 'cursor-pointer hover:brightness-95' : '',
                cell.entry && editMode ? 'cursor-grab active:cursor-grabbing' : '',
                cell.entry && !matchesFilter(cell.entry) ? 'opacity-25' : '',
                selectedEntry?.id === cell.entry?.id ? 'ring-2 ring-inset ring-primary-700' : '',
                editMode && selectedEntry && getSlotEval(row.day, cell.period)?.valid
                  ? 'cursor-pointer !bg-emerald-100/80 ring-2 ring-inset ring-emerald-500'
                  : '',
                editMode &&
                selectedEntry &&
                !getSlotEval(row.day, cell.period)?.valid &&
                !getSlotEval(row.day, cell.period)?.isOrigin
                  ? '!bg-red-50/75'
                  : '',
              ]"
              :style="cell.entry && !formalMode && !capturingPng ? getLessonChipVars(cell.entry.subject_id, isDark) : {}"
              :title="
                editMode && selectedEntry && getSlotEval(row.day, cell.period)
                  ? tr(getSlotEval(row.day, cell.period).reasonTh, getSlotEval(row.day, cell.period).reasonEn)
                  : cell.entry
                    ? tr('คลิกเพื่อดูรายละเอียดคาบเรียน', 'Click to view lesson details')
                    : ''
              "
              @click="handleCellClick(row, cell)"
              @keydown="handleCellKeydown($event, row, cell)"
              @dragstart="handleDragStart(cell.entry)"
              @dragover.prevent
              @drop.prevent="handleDrop(row.day, cell.period)"
            >
              <!-- Flush Cell Content (No inner card border/padding gap) -->
              <div
                v-if="cell.entry"
                class="flex h-full w-full flex-col justify-between px-2.5 py-2"
              >
                <div class="flex items-start justify-between gap-1">
                  <span class="font-mono text-[11px] font-bold leading-tight">
                    {{ cell.entry.subject_id }}
                  </span>
                  <div class="flex items-center gap-0.5">
                    <Lock v-if="cell.entry.isPinned" class="size-3 opacity-75" />
                    <GripVertical v-if="editMode && !capturingPng" class="size-3.5 opacity-60" />
                  </div>
                </div>

                <p class="mt-0.5 line-clamp-2 text-xs font-semibold leading-snug">
                  {{ cell.entry.subject_name }}
                </p>

                <div class="mt-1.5 flex items-center justify-between gap-1 text-[10px] opacity-85">
                  <span v-if="mode === 'group'" class="truncate">{{ cell.entry.teacher_id }}</span>
                  <span v-else-if="mode === 'teacher'" class="truncate">{{ cell.entry.group_id }}</span>
                  <span v-else class="truncate">{{ cell.entry.group_id }} • {{ cell.entry.teacher_id }}</span>

                  <span class="shrink-0 font-mono font-bold">
                    {{ mode === 'room' ? cell.entry.sessionType : cell.entry.room_id }}
                  </span>
                </div>
              </div>

              <!-- Empty Lunch or Valid Slot Marker -->
              <div v-else class="flex h-full w-full items-center justify-center px-1 text-center text-[10px]">
                <span
                  v-if="editMode && selectedEntry && getSlotEval(row.day, cell.period)?.valid"
                  class="font-bold text-emerald-800"
                >
                  {{ tr('วางได้', 'Valid') }}
                </span>
                <span v-else-if="cell.period === 5" class="text-slate-400">
                  {{ tr('พักเที่ยง', 'Lunch') }}
                </span>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <p v-if="!editMode && !capturingPng" class="mt-2.5 text-[11px] text-slate-500">
      {{ tr('คลิกที่ช่องรายวิชาในตารางเพื่อเปิดดูรายละเอียดคาบเรียนทั้งหมด (ครูผู้สอน ห้องเรียน ความจุ หน่วยกิต และรหัส timeslot_id)', 'Click any scheduled cell to open full lesson details (teacher, room capacity, credits, and timeslot_id).') }}
    </p>
  </div>
</template>

<style scoped>
.colorful-cell {
  background-color: var(--lesson-fill);
  color: var(--lesson-ink);
  box-shadow: inset 3px 0 0 var(--lesson-edge);
}

.timetable-cell:focus-visible {
  outline: 2px solid #047857;
  outline-offset: -2px;
}
</style>
