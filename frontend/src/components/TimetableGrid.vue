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

const emit = defineEmits(['move-entry'])

const ws = useWorkspaceStore()
const gridRootRef = ref(null)
const selectedEntry = ref(null)

// In edit mode, disable cell merging so every individual period slot can be moved cleanly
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
  if (props.activeFilter === 'moved') return Boolean(entry.manuallyMoved)
  return true
}

function getSlotEval(day, period) {
  return evaluationCache.value.get(`${day}:${period}`) || null
}

function handleCellClick(day, period, entry) {
  if (!props.editMode) return

  if (!selectedEntry.value) {
    if (entry) selectedEntry.value = entry
    return
  }

  if (selectedEntry.value.id === entry?.id) {
    selectedEntry.value = null
    return
  }

  const check = getSlotEval(day, period)
  if (check?.valid) {
    emit('move-entry', {
      entryId: selectedEntry.value.id,
      day,
      period,
      roomId: check.roomId,
    })
    selectedEntry.value = null
  } else if (entry) {
    selectedEntry.value = entry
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
          Seed #{{ ws.scheduleResult.seed }}
        </span>
        <span class="ml-2">
          {{ tr(`รวม ${entries.length} คาบ/สัปดาห์`, `Total ${entries.length} periods/week`) }}
        </span>
      </div>
    </div>

    <!-- Interactive Edit Hint Bar -->
    <div
      v-if="editMode && !capturingPng"
      class="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-900"
    >
      <div class="flex items-center gap-2">
        <Move class="size-4 shrink-0 text-primary-700" />
        <span v-if="!selectedEntry">
          {{ tr('โหมดย้ายคาบเปิดอยู่: คลิกหรือลากวิชาที่ต้องการย้าย เพื่อดูช่องที่ว่าง (สีเขียว) และช่องที่ชน (สีแดง)', 'Move Mode active: Click or drag any lesson to inspect valid (emerald) vs blocked (red) slots.') }}
        </span>
        <span v-else class="font-semibold">
          {{
            tr(
              `กำลังย้าย: ${selectedEntry.subject_id} ${selectedEntry.subject_name} — คลิกช่องสีเขียวเพื่อวาง`,
              `Moving: ${selectedEntry.subject_id} ${selectedEntry.subject_name} — Click any green slot to drop`,
            )
          }}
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

    <!-- Matrix Table -->
    <div class="overflow-x-auto">
      <table class="w-full min-w-[780px] border-collapse font-table text-xs">
        <thead>
          <tr class="bg-slate-50 text-slate-700">
            <th class="w-24 border border-slate-200 px-2.5 py-2.5 text-left font-bold">
              {{ tr('วัน / คาบ', 'Day / Period') }}
            </th>
            <th
              v-for="p in matrix.periods"
              :key="p.period"
              class="border border-slate-200 px-2 py-2 text-center font-bold"
            >
              <div>{{ tr(`คาบ ${p.period}`, `P${p.period}`) }}</div>
              <div class="text-[10px] font-normal text-slate-500">
                {{ p.start }}–{{ p.end }}
              </div>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in matrix.rows" :key="row.day">
            <th class="border border-slate-200 bg-slate-50 px-2.5 py-3 text-left font-bold text-slate-700">
              {{ tr(DAY_LABELS[row.day]?.th || row.day, DAY_LABELS[row.day]?.en || row.day) }}
            </th>

            <td
              v-for="cell in row.cells"
              :key="`${row.day}-${cell.period}`"
              :colspan="cell.colspan"
              class="h-22 border border-slate-200 p-1.5 align-top transition-colors"
              :class="[
                ws.rules.lunchBreak && cell.period === 5 && !cell.entry ? 'bg-slate-50/80' : '',
                editMode && selectedEntry && getSlotEval(row.day, cell.period)?.valid
                  ? 'cursor-pointer !bg-emerald-100/75 ring-2 ring-inset ring-emerald-500'
                  : '',
                editMode &&
                selectedEntry &&
                !getSlotEval(row.day, cell.period)?.valid &&
                !getSlotEval(row.day, cell.period)?.isOrigin
                  ? '!bg-red-50/70'
                  : '',
              ]"
              :title="
                editMode && selectedEntry && getSlotEval(row.day, cell.period)
                  ? tr(getSlotEval(row.day, cell.period).reasonTh, getSlotEval(row.day, cell.period).reasonEn)
                  : ''
              "
              @click="handleCellClick(row.day, cell.period, cell.entry)"
              @dragover.prevent
              @drop.prevent="handleDrop(row.day, cell.period)"
            >
              <!-- Lesson Card -->
              <div
                v-if="cell.entry"
                :draggable="editMode"
                class="lesson-chip flex h-full flex-col justify-between rounded-lg border p-2 transition-all"
                :class="[
                  formalMode || capturingPng
                    ? 'border-slate-700 bg-white text-slate-950'
                    : 'colorful-chip',
                  editMode ? 'cursor-grab active:cursor-grabbing' : '',
                  selectedEntry?.id === cell.entry.id ? 'ring-2 ring-primary-700 ring-offset-1' : '',
                  !matchesFilter(cell.entry) ? 'opacity-25' : '',
                ]"
                :style="formalMode || capturingPng ? {} : getLessonChipVars(cell.entry.subject_id, isDark)"
                @dragstart="handleDragStart(cell.entry)"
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

                <p class="mt-0.5 line-clamp-2 text-[11px] font-semibold leading-snug">
                  {{ cell.entry.subject_name }}
                </p>

                <div class="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[10px] opacity-85">
                  <span v-if="mode === 'group'" class="truncate">{{ cell.entry.teacher_name }}</span>
                  <span v-else-if="mode === 'teacher'" class="truncate">{{ cell.entry.group_id }}</span>
                  <span v-else class="truncate">{{ cell.entry.group_id }} • {{ cell.entry.teacher_name }}</span>

                  <span class="font-mono font-bold">
                    {{ mode === 'room' ? cell.entry.sessionType : cell.entry.room_id }}
                  </span>
                </div>
              </div>

              <!-- Empty Lunch or Valid Slot Marker -->
              <div
                v-else
                class="flex h-full flex-col items-center justify-center text-center text-[10px]"
              >
                <span
                  v-if="editMode && selectedEntry && getSlotEval(row.day, cell.period)?.valid"
                  class="font-bold text-emerald-800"
                >
                  {{ tr('วางที่นี่ได้', 'Drop here') }}
                </span>
                <span
                  v-else-if="ws.rules.lunchBreak && cell.period === 5"
                  class="text-slate-400"
                >
                  {{ tr('พักกลางวัน', 'Lunch') }}
                </span>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped>
.colorful-chip {
  background-color: var(--lesson-fill);
  border-color: var(--lesson-edge);
  color: var(--lesson-ink);
}
</style>
