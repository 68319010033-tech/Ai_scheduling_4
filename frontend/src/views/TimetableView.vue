<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { toPng } from 'html-to-image'
import {
  ArrowRight,
  Camera,
  Columns2,
  Move,
  Palette,
  Printer,
  Search,
  Sparkles,
  Undo2,
} from 'lucide-vue-next'
import TimetableGrid from '../components/TimetableGrid.vue'
import WorkflowHeader from '../components/WorkflowHeader.vue'
import { triggerBlobDownload } from '../lib/csv'
import { tr } from '../lib/preferences'
import {
  buildEntitySubjectSummary,
  getEntitiesByMode,
  getEntriesForEntity,
} from '../lib/timetableFormat'
import { useWorkspaceStore } from '../stores/workspace'

const router = useRouter()
const ws = useWorkspaceStore()

const mode = ref('group') // 'group' | 'teacher' | 'room'
const secondaryFilter = ref('')
const searchQuery = ref('')
const selectedEntityId = ref('')

const formalMode = ref(false)
const mergeAdjacent = ref(true)
const editMode = ref(false)
const activeFilter = ref('all')
const capturingPng = ref(false)

const gridComp = ref(null)
const modalRef = ref(null)

const allEntities = computed(() => getEntitiesByMode(ws.datasets, mode.value))

const secondaryOptions = computed(() => {
  const vals = new Set(allEntities.value.map((e) => e.filterGroup).filter(Boolean))
  return [...vals].sort()
})

const filteredEntities = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  return allEntities.value.filter((item) => {
    if (secondaryFilter.value && item.filterGroup !== secondaryFilter.value) return false
    if (!q) return true
    return (
      item.id.toLowerCase().includes(q) ||
      item.name.toLowerCase().includes(q) ||
      item.sublabel.toLowerCase().includes(q)
    )
  })
})

watch(
  [mode, filteredEntities],
  () => {
    if (!filteredEntities.value.some((e) => e.id === selectedEntityId.value)) {
      selectedEntityId.value = filteredEntities.value[0]?.id || ''
    }
  },
  { immediate: true },
)

watch(mode, () => {
  secondaryFilter.value = ''
  searchQuery.value = ''
  gridComp.value?.cancelSelection()
})

const activeEntity = computed(
  () => allEntities.value.find((e) => e.id === selectedEntityId.value) || null,
)

const activeEntries = computed(() =>
  getEntriesForEntity(ws.scheduleResult?.entries || [], mode.value, selectedEntityId.value),
)

const summaryRows = computed(() => buildEntitySubjectSummary(activeEntries.value))

const filterChips = computed(() => [
  { key: 'all', label: tr('ทั้งหมด', 'All') },
  { key: 'theory', label: tr('ทฤษฎี', 'Theory') },
  { key: 'practice', label: tr('ปฏิบัติ / Lab', 'Practice / Lab') },
  { key: 'morning', label: tr('ช่วงเช้า (1–4)', 'Morning (1–4)') },
  { key: 'afternoon', label: tr('ช่วงบ่าย (6–8)', 'Afternoon (6–8)') },
  { key: 'moved', label: tr('ที่ย้ายเอง', 'Manually Moved') },
])

function secondaryFilterLabel() {
  if (mode.value === 'teacher') return tr('ทุกแผนกวิชา', 'All Departments')
  if (mode.value === 'room') return tr('ทุกประเภทห้อง', 'All Room Types')
  return tr('ครูที่ปรึกษาทั้งหมด', 'All Advisors')
}

function handleMoveEntry({ entryId, day, period, roomId }) {
  ws.moveScheduleEntry(entryId, day, period, roomId)
}

async function handleExportPng() {
  const targetEl = gridComp.value?.gridRootRef
  if (!targetEl || !activeEntity.value) return
  capturingPng.value = true
  await nextTick()
  try {
    const dataUrl = await toPng(targetEl, {
      cacheBust: true,
      pixelRatio: 2,
      backgroundColor: '#ffffff',
    })
    const res = await fetch(dataUrl)
    const blob = await res.blob()
    triggerBlobDownload(blob, `timetable-${mode.value}-${activeEntity.value.code}.png`)
  } catch {
    await modalRef.value?.notify(
      tr('ไม่สามารถจับภาพตารางเป็นไฟล์ PNG ได้ในขณะนี้', 'Could not capture PNG snapshot right now.'),
      { title: tr('ส่งออก PNG ไม่สำเร็จ', 'PNG Capture Failed'), tone: 'error' },
    )
  } finally {
    capturingPng.value = false
  }
}
</script>

<template>
  <div class="workspace">
    <WorkflowHeader
      :title="tr('แสดงผลและปรับตารางเรียน (Interactive Viewer)', 'Interactive Timetable Viewer')"
      :description="
        tr(
          'สลับมุมมองตามกลุ่มเรียน อาจารย์ หรือห้องเรียน เปลี่ยนโหมดสี/ขาวดำ เปิดโหมดย้ายคาบพร้อมตรวจชนสด และบันทึกเป็นภาพ PNG พื้นขาว',
          'Switch between Group, Teacher, and Room views, toggle Colorful vs Formal B&W, move slots with live conflict highlights, and export crisp PNGs.',
        )
      "
    >
      <button
        v-if="ws.hasSchedule"
        type="button"
        class="btn-ghost"
        :disabled="ws.scheduleUndoStack.length === 0"
        @click="ws.undoScheduleMove()"
      >
        <Undo2 class="size-4" />
        <span>{{ tr(`ย้อนย้าย (${ws.scheduleUndoStack.length})`, `Undo Move (${ws.scheduleUndoStack.length})`) }}</span>
      </button>

      <button
        v-if="ws.hasSchedule"
        type="button"
        class="btn"
        :disabled="capturingPng"
        @click="handleExportPng"
      >
        <Camera class="size-4" />
        <span>{{ tr('บันทึกภาพ PNG', 'Export PNG') }}</span>
      </button>
    </WorkflowHeader>

    <!-- Empty State -->
    <div v-if="!ws.hasSchedule" class="empty-state">
      <p class="text-base font-bold text-slate-800">
        {{ tr('ยังไม่มีผลตารางเรียนที่ประมวลผลแล้ว', 'No generated timetable yet') }}
      </p>
      <p class="mt-1 text-sm text-slate-600">
        {{ tr('กรุณาไปที่หน้า "ตั้งค่าและจัดตาราง" เพื่อประมวลผลตารางเรียนก่อน', 'Please run the scheduler in Configure & Generate first.') }}
      </p>
      <div class="mt-4 flex flex-wrap justify-center gap-2">
        <button type="button" class="btn" @click="router.push('/generate')">
          <Sparkles class="size-4" />
          <span>{{ tr('ไปหน้าจัดตารางเรียน', 'Go to Generate') }}</span>
        </button>
      </div>
    </div>

    <template v-else>
      <!-- Controls Toolbar -->
      <section class="card space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <!-- Entity Mode Tabs -->
          <div class="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-semibold">
            <button
              type="button"
              class="cursor-pointer rounded-lg px-3.5 py-2 transition-colors"
              :class="mode === 'group' ? 'bg-primary-700 text-white' : 'text-slate-600 hover:text-slate-900'"
              @click="mode = 'group'"
            >
              {{ tr('ตามกลุ่มเรียน', 'By Group') }}
            </button>
            <button
              type="button"
              class="cursor-pointer rounded-lg px-3.5 py-2 transition-colors"
              :class="mode === 'teacher' ? 'bg-primary-700 text-white' : 'text-slate-600 hover:text-slate-900'"
              @click="mode = 'teacher'"
            >
              {{ tr('ตามอาจารย์', 'By Teacher') }}
            </button>
            <button
              type="button"
              class="cursor-pointer rounded-lg px-3.5 py-2 transition-colors"
              :class="mode === 'room' ? 'bg-primary-700 text-white' : 'text-slate-600 hover:text-slate-900'"
              @click="mode = 'room'"
            >
              {{ tr('ตามห้องเรียน', 'By Room') }}
            </button>
          </div>

          <!-- View / Edit Toggles -->
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
              :class="formalMode ? '!border-primary-700 !bg-emerald-50 !text-primary-900' : ''"
              @click="formalMode = !formalMode"
            >
              <Printer v-if="formalMode" class="size-3.5" />
              <Palette v-else class="size-3.5" />
              <span>{{ formalMode ? tr('โหมดขาวดำทางการ', 'Formal B&W') : tr('โหมดสีพาสเทล', 'Colorful Mode') }}</span>
            </button>

            <button
              type="button"
              class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
              :class="mergeAdjacent && !editMode ? '!border-emerald-300 !bg-emerald-50' : ''"
              :disabled="editMode"
              @click="mergeAdjacent = !mergeAdjacent"
            >
              <Columns2 class="size-3.5" />
              <span>{{ tr('รวมคาบติดกัน', 'Merge Adjacent') }}</span>
            </button>

            <button
              type="button"
              class="min-h-9 cursor-pointer inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors"
              :class="
                editMode
                  ? 'border-primary-700 bg-primary-700 text-white'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              "
              @click="editMode = !editMode"
            >
              <Move class="size-3.5" />
              <span>{{ editMode ? tr('กำลังเปิดโหมดย้ายคาบ', 'Move Mode: ON') : tr('โหมดย้ายคาบ', 'Move Mode') }}</span>
            </button>
          </div>
        </div>

        <!-- Search + Secondary Filter + Entity Selector -->
        <div class="grid gap-3 md:grid-cols-3">
          <div class="relative">
            <Search class="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              v-model="searchQuery"
              type="text"
              class="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs"
              :placeholder="tr('ค้นหารหัสหรือชื่อ...', 'Search code or name...')"
            />
          </div>

          <select
            v-model="secondaryFilter"
            class="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
            :aria-label="secondaryFilterLabel()"
          >
            <option value="">{{ secondaryFilterLabel() }}</option>
            <option v-for="opt in secondaryOptions" :key="opt" :value="opt">{{ opt }}</option>
          </select>

          <select
            v-model="selectedEntityId"
            class="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
            :aria-label="tr('เลือกรายการแสดงตาราง', 'Select timetable entity')"
          >
            <option v-for="item in filteredEntities" :key="item.id" :value="item.id">
              {{ item.code }} — {{ item.name }}
            </option>
          </select>
        </div>

        <!-- Highlight Filter Chips -->
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="mr-1 text-xs font-semibold text-slate-500">
            {{ tr('เน้นแสดงผล:', 'Highlight:') }}
          </span>
          <button
            v-for="chip in filterChips"
            :key="chip.key"
            type="button"
            class="cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition-colors"
            :class="
              activeFilter === chip.key
                ? 'border-primary-700 bg-primary-700 text-white'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
            "
            @click="activeFilter = chip.key"
          >
            {{ chip.label }}
          </button>
        </div>
      </section>

      <!-- Main Timetable Grid -->
      <div v-if="activeEntity" class="mt-5">
        <TimetableGrid
          ref="gridComp"
          :entity="activeEntity"
          :mode="mode"
          :entries="activeEntries"
          :all-entries="ws.scheduleResult.entries"
          :formal-mode="formalMode"
          :merge-adjacent="mergeAdjacent"
          :edit-mode="editMode"
          :active-filter="activeFilter"
          :capturing-png="capturingPng"
          @move-entry="handleMoveEntry"
        />
      </div>

      <!-- Subject Summary Table -->
      <section v-if="activeEntity && summaryRows.length > 0" class="card mt-5">
        <p class="section-label">{{ tr('สรุปรายวิชาในตารางนี้', 'SUBJECT SUMMARY') }}</p>
        <h2 class="mt-0.5 text-base font-bold">
          {{ tr(`รายการวิชาทั้งหมด (${summaryRows.length} รายวิชา)`, `Scheduled Subjects (${summaryRows.length})`) }}
        </h2>

        <div class="mt-3 overflow-x-auto rounded-xl border border-slate-200">
          <table class="w-full border-collapse text-left text-xs font-table">
            <thead class="bg-slate-50 text-slate-600">
              <tr>
                <th class="border-b border-slate-200 px-3 py-2">{{ tr('รหัสวิชา', 'Code') }}</th>
                <th class="border-b border-slate-200 px-3 py-2">{{ tr('ชื่อรายวิชา', 'Subject Name') }}</th>
                <th class="border-b border-slate-200 px-3 py-2">
                  {{ mode === 'group' ? tr('อาจารย์ผู้สอน', 'Teacher') : tr('กลุ่มเรียน', 'Group') }}
                </th>
                <th class="border-b border-slate-200 px-3 py-2 text-center">{{ tr('ทฤษฎี', 'Theory') }}</th>
                <th class="border-b border-slate-200 px-3 py-2 text-center">{{ tr('ปฏิบัติ', 'Practice') }}</th>
                <th class="border-b border-slate-200 px-3 py-2 text-center">{{ tr('รวมคาบ', 'Total') }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr v-for="row in summaryRows" :key="`${row.subject_id}-${row.group_id}`">
                <td class="px-3 py-2 font-mono font-semibold">{{ row.subject_id }}</td>
                <td class="px-3 py-2">{{ row.subject_name }}</td>
                <td class="px-3 py-2">{{ mode === 'group' ? row.teacher_name : row.group_id }}</td>
                <td class="px-3 py-2 text-center tabular-nums">{{ row.theoryCount }}</td>
                <td class="px-3 py-2 text-center tabular-nums">{{ row.practiceCount }}</td>
                <td class="px-3 py-2 text-center font-bold tabular-nums">{{ row.total }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Action Bar -->
      <div class="action-bar">
        <div>
          <p class="text-sm font-bold text-slate-800">
            {{ tr('พร้อมส่งออกเอกสารตารางเรียนทางการแล้ว', 'Ready to export official timetable documents') }}
          </p>
          <p class="text-xs text-slate-600">
            {{ tr('รองรับไฟล์ Excel (.xlsx), Word (.docx), PDF โหลดตรง และ CSV', 'Supports styled Excel (.xlsx), Word (.docx), direct PDF download, and CSV.') }}
          </p>
        </div>
        <button type="button" class="btn" @click="router.push('/export')">
          <span>{{ tr('ถัดไป: ส่งออกเอกสาร', 'Next: Export Documents') }}</span>
          <ArrowRight class="size-4" />
        </button>
      </div>
    </template>

    <ActionModal ref="modalRef" />
  </div>
</template>
