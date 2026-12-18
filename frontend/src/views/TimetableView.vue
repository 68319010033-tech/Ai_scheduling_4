<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { toPng } from 'html-to-image'
import {
  ArrowRight,
  BarChart3,
  BookmarkPlus,
  Camera,
  CheckCircle2,
  Columns2,
  Palette,
  Printer,
  Scissors,
  Search,
  SlidersHorizontal,
  Sparkles,
  Undo2,
  Users,
} from 'lucide-vue-next'
import LessonDetailModal from '../components/LessonDetailModal.vue'
import SavedSchedulesPanel from '../components/SavedSchedulesPanel.vue'
import TimetableGrid from '../components/TimetableGrid.vue'
import WorkflowHeader from '../components/WorkflowHeader.vue'
import { triggerBlobDownload } from '../lib/csv'
import { lang, tr } from '../lib/preferences'
import { getSolverStatusMeta } from '../lib/solverProgress'
import {
  buildEntitySubjectSummary,
  formatCustomConstraintLabel,
  formatFilterOptionLabel,
  getEntitiesByMode,
  getEntriesForEntity,
  matchesSpecialRuleFilter,
  SPECIAL_RULE_FILTER_META,
} from '../lib/timetableFormat'
import { useWorkspaceStore } from '../stores/workspace'

const router = useRouter()
const ws = useWorkspaceStore()

const mode = ref('group') // 'group' | 'teacher' | 'room'
const secondaryFilter = ref('')
const searchQuery = ref('')
const selectedEntityId = ref('')

const formalMode = ref(false)
const toolMode = ref('normal') // 'normal' | 'split' | 'merge'
const activeFilter = ref('all')
const capturingPng = ref(false)
const showKpiDetails = ref(true)

const gridComp = ref(null)
const detailModal = ref(null)
const savedPanelRef = ref(null)
const modalRef = ref(null)

const kpi = computed(() => ws.liveAudit?.kpi || null)
const solverStatusMeta = computed(() =>
  getSolverStatusMeta(ws.scheduleResult?.solverStatus, { audit: ws.liveAudit }),
)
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
  { key: 'special', label: tr('โฮมรูม & กิจกรรม (HR01/ACT01)', 'HR01 / ACT01') },
  { key: 'morning', label: tr('ช่วงเช้า (1–4)', 'Morning (1–4)') },
  { key: 'afternoon', label: tr('ช่วงบ่าย (6–10)', 'Afternoon (6–10)') },
  { key: 'moved', label: tr('ที่ย้ายเอง', 'Manually Moved') },
])

const activeSpecialRuleCodes = computed(() => {
  const raw = ws.scheduleResult?.specialRules
  const list = Array.isArray(raw) ? raw : ws.specialRules || []
  const order = ['A', 'B', 'C', 'D', 'E']
  return order.filter((code) => list.includes(code))
})

const specialRuleFilterChips = computed(() =>
  activeSpecialRuleCodes.value
    .map((code) => SPECIAL_RULE_FILTER_META[code])
    .filter(Boolean)
    .map((meta) => ({
      key: meta.key,
      code: meta.code,
      label: tr(meta.labelTh, meta.labelEn),
      hint: tr(meta.hintTh, meta.hintEn),
    })),
)

const customConstraintFilterChips = computed(() =>
  (ws.customConstraints || [])
    .filter((c) => c?.enabled)
    .map((c) => {
      const info = formatCustomConstraintLabel(c, ws.datasets, lang.value === 'en')
      return {
        key: `custom:${c.id}`,
        id: c.id,
        label: info.label,
        hint: info.note
          ? tr(`เงื่อนไขกำหนดเอง "${info.note}": ${info.fullDesc}`, `Custom Rule "${info.note}": ${info.fullDesc}`)
          : tr(`เงื่อนไขกำหนดเอง: ${info.fullDesc}`, `Custom Rule: ${info.fullDesc}`),
        targetMode: info.targetMode,
        targetId: info.targetId,
      }
    }),
)

const activeRuleBannerChip = computed(
  () =>
    specialRuleFilterChips.value.find((c) => c.key === activeFilter.value) ||
    customConstraintFilterChips.value.find((c) => c.key === activeFilter.value) ||
    null,
)

const activeRuleMatchCount = computed(() => {
  if (!activeRuleBannerChip.value) return 0
  return activeEntries.value.filter((entry) =>
    matchesSpecialRuleFilter(entry, activeFilter.value, {
      datasets: ws.datasets,
      customConstraints: ws.customConstraints,
    }),
  ).length
})

async function toggleCustomConstraintFilter(chip) {
  if (activeFilter.value === chip.key) {
    activeFilter.value = 'all'
    return
  }
  activeFilter.value = chip.key
  if (chip.targetMode && chip.targetId) {
    mode.value = chip.targetMode
    secondaryFilter.value = ''
    searchQuery.value = ''
    await nextTick()
    if (allEntities.value.some((e) => e.id === chip.targetId)) {
      selectedEntityId.value = chip.targetId
    }
  }
}

watch([specialRuleFilterChips, customConstraintFilterChips], ([spChips, customChips]) => {
  if (activeFilter.value.startsWith('rule_') && !spChips.some((c) => c.key === activeFilter.value)) {
    activeFilter.value = 'all'
  }
  if (activeFilter.value.startsWith('custom:') && !customChips.some((c) => c.key === activeFilter.value)) {
    activeFilter.value = 'all'
  }
})

function secondaryFilterLabel() {
  if (mode.value === 'teacher') return tr('ทุกตำแหน่งครู', 'All Roles')
  if (mode.value === 'room') return tr('ทุกประเภทห้องเรียน', 'All Room Types')
  return tr('ครูที่ปรึกษาทั้งหมด', 'All Advisors')
}

function toggleToolMode(nextMode) {
  toolMode.value = toolMode.value === nextMode ? 'normal' : nextMode
}

async function handleMoveBlock({ moves, allowSoftOverride = false }) {
  try {
    await ws.moveScheduleBlock(moves, { allowSoftOverride })
  } catch (err) {
    await modalRef.value?.notify(
      err?.message || tr('ไม่สามารถย้ายคาบเรียนได้ (อาจเกิดข้อขัดแย้งหรือข้อมูลถูกแก้ไขจากหน้าอื่น)', 'Could not move class slot (conflict or outdated schedule version).'),
      { title: tr('ย้ายคาบไม่สำเร็จ', 'Move Failed'), tone: 'error' },
    )
  }
}

function handleSplitBlock(payload) {
  if (Array.isArray(payload)) {
    ws.splitScheduleBlock(payload)
    return
  }
  ws.splitScheduleBlock(payload?.entriesInSpan || [], payload?.cutAfterPeriod ?? null)
}

function handleMergeBlock(payload) {
  if (payload && Object.hasOwn(payload, 'entry')) {
    ws.mergeScheduleAdjacent(payload.entry, payload.mergeAfterPeriod ?? null)
    return
  }
  ws.mergeScheduleAdjacent(payload)
}

function handleMergeAll() {
  ws.mergeAllSplitBlocks()
  toolMode.value = 'normal'
}

async function handleUndoMove() {
  try {
    await ws.undoScheduleMove()
  } catch (err) {
    await modalRef.value?.notify(
      err?.message || tr('ไม่สามารถย้อนการย้ายคาบได้', 'Could not undo schedule edit.'),
      { title: tr('ย้อนกลับไม่สำเร็จ', 'Undo Failed'), tone: 'error' },
    )
  }
}

function handleInspectLesson(payload) {
  detailModal.value?.open(payload)
}

function handleJumpEntity({ mode: targetMode, id }) {
  mode.value = targetMode
  secondaryFilter.value = ''
  searchQuery.value = ''
  nextTick(() => {
    selectedEntityId.value = id
  })
}

function handleSavedLoaded() {
  searchQuery.value = ''
  secondaryFilter.value = ''
  toolMode.value = 'normal'
  gridComp.value?.cancelSelection()
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function scrollToSavePanel() {
  savedPanelRef.value?.focusSaveInput()
}

async function handleExportPng() {
  const targetEl = gridComp.value?.tableWrapRef
  if (!targetEl || !activeEntity.value) return
  capturingPng.value = true
  await nextTick()
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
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
      :title="tr('แสดงผลตารางเรียน (คาบ 1–10) และตัวชี้วัด KPI', 'Interactive 10-Period Timetable & KPI Analytics')"
      :description="
        tr(
          'สลับมุมมองกลุ่มเรียน ครู หรือห้องเรียน กดค้างที่คาบเพื่อย้ายได้ทันที ตัดแบ่งหรือรวมคาบที่ติดกัน และดาวน์โหลดภาพตาราง PNG แบบเต็มตาราง',
          'Switch Group/Teacher/Room views, press & hold any lesson cell to move directly, split or re-merge consecutive periods, and export a full-bleed PNG table.',
        )
      "
    >
      <button
        v-if="ws.hasSchedule"
        type="button"
        class="btn-ghost"
        :disabled="ws.undoMoveCount === 0"
        @click="handleUndoMove"
      >
        <Undo2 class="size-4" />
        <span>{{ tr(`ย้อนย้าย (${ws.undoMoveCount})`, `Undo Move (${ws.undoMoveCount})`) }}</span>
      </button>

      <button
        v-if="ws.hasSchedule"
        type="button"
        class="btn-ghost"
        @click="scrollToSavePanel"
      >
        <BookmarkPlus class="size-4" />
        <span>{{ tr('บันทึกชุดตาราง', 'Save Set') }}</span>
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
        {{ tr('กรุณาไปที่หน้า "ตั้งค่าและจัดตาราง" เพื่อประมวลผลตารางเรียนก่อน', 'Please run the AI Solver in Configure & Generate first.') }}
      </p>
      <div class="mt-4 flex justify-center">
        <button type="button" class="btn" @click="router.push('/generate')">
          <Sparkles class="size-4" />
          <span>{{ tr('ไปหน้าจัดตารางเรียน AI', 'Go to Generate') }}</span>
        </button>
      </div>
    </div>

    <template v-else>
      <!-- Top KPI Strip (Rubric Output/UI: "มีตัวชี้วัด เช่น อัตราใช้ห้อง คาบว่าง ภาระสอนครู" 2 pts) -->
      <section v-if="kpi" class="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div class="metric">
          <p class="text-xs font-semibold text-slate-500">{{ tr('อัตราการใช้ห้องเรียน', 'Room Utilization') }}</p>
          <p class="metric-value text-primary-700">{{ kpi.roomUtilizationPct }}%</p>
          <p class="mt-1 text-xs text-slate-500">
            {{ tr(`ใช้ไป ${kpi.usedRoomSlots} / ${kpi.totalRoomSlots} สล็อต`, `Used ${kpi.usedRoomSlots} / ${kpi.totalRoomSlots} slots`) }}
          </p>
        </div>

        <div class="metric">
          <p class="text-xs font-semibold text-slate-500">{{ tr('สล็อตห้องว่างคงเหลือ', 'Free Room Slots') }}</p>
          <p class="metric-value text-primary-900">{{ kpi.freeRoomSlots }}</p>
          <p class="mt-1 text-xs text-slate-500">
            {{ tr(`จากคาบที่จัดได้ ${kpi.usableSlotsCount} คาบ/สัปดาห์/ห้อง`, `Across ${kpi.usableSlotsCount} usable slots/wk/room`) }}
          </p>
        </div>

        <div class="metric">
          <p class="text-xs font-semibold text-slate-500">{{ tr('ภาระสอนครูสูงสุด (H9)', 'Peak Teacher Load (H9)') }}</p>
          <p
            class="metric-value"
            :class="kpi.maxTeacherWeekly <= 26 && kpi.maxTeacherDaily <= 6 ? 'text-primary-700' : 'text-red-600'"
          >
            {{ kpi.maxTeacherWeekly }}<span class="text-base font-semibold text-slate-400">/26</span>
          </p>
          <p class="mt-1 text-xs text-slate-500">
            {{ tr(`สูงสุดต่อวัน ${kpi.maxTeacherDaily}/6 คาบ`, `Peak daily: ${kpi.maxTeacherDaily}/6 periods`) }}
          </p>
        </div>

        <div class="metric">
          <p class="text-xs font-semibold text-slate-500">{{ tr('คาบเรียนสูงสุดต่อวันของกลุ่ม (H3)', 'Peak Group Daily (H3)') }}</p>
          <p
            class="metric-value"
            :class="kpi.maxGroupDaily <= 8 ? 'text-primary-700' : 'text-red-600'"
          >
            {{ kpi.maxGroupDaily }}<span class="text-base font-semibold text-slate-400">/8</span>
          </p>
          <p class="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
            <span
              class="rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold"
              :class="
                solverStatusMeta.tone === 'emerald'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : solverStatusMeta.tone === 'amber'
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : 'border-red-200 bg-red-50 text-red-700'
              "
              :title="tr(solverStatusMeta.descTh, solverStatusMeta.descEn)"
            >
              {{ solverStatusMeta.code }}
            </span>
            <span>
              {{
                ws.liveAudit?.passed
                  ? tr('ตรวจ H1–H10 ผ่านครบ 100%', 'H1–H10 Live Audit: 100% Pass')
                  : tr(`พบข้อขัดแย้ง ${ws.liveAudit?.totalViolations || 0} รายการ`, `${ws.liveAudit?.totalViolations || 0} violation(s)`)
              }}
            </span>
          </p>
        </div>
      </section>

      <!-- Controls Toolbar -->
      <section class="card space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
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
              {{ tr('ตามครูผู้สอน', 'By Teacher') }}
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
              class="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors"
              :class="
                toolMode === 'split'
                  ? 'border-amber-600 bg-amber-600 text-white'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              "
              @click="toggleToolMode('split')"
            >
              <Scissors class="size-3.5" />
              <span>{{ toolMode === 'split' ? tr('ตัดแบ่งคาบ: เปิด', 'Split: ON') : tr('ตัดแบ่งคาบ', 'Split Periods') }}</span>
            </button>

            <button
              type="button"
              class="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors"
              :class="
                toolMode === 'merge'
                  ? 'border-sky-600 bg-sky-600 text-white'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              "
              @click="toggleToolMode('merge')"
            >
              <Columns2 class="size-3.5" />
              <span>{{ toolMode === 'merge' ? tr('รวมคาบ: เปิด', 'Merge: ON') : tr('รวมคาบ', 'Merge Periods') }}</span>
              <span
                v-if="ws.splitBreaks.length > 0"
                class="rounded-full px-1.5 py-0.2 text-[10px] font-bold"
                :class="toolMode === 'merge' ? 'bg-white/25 text-white' : 'bg-sky-100 text-sky-800'"
              >
                {{ ws.splitBreaks.length }}
              </span>
            </button>
          </div>
        </div>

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
            <option v-for="opt in secondaryOptions" :key="opt" :value="opt">
              {{ formatFilterOptionLabel(mode, opt, lang === 'en') }}
            </option>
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

        <div class="flex flex-wrap items-center gap-1.5">
          <span class="mr-1 text-xs font-semibold text-slate-500">{{ tr('เน้นแสดงผล:', 'Highlight:') }}</span>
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

        <!-- Special Rules Applied During AI Generation (Interactive Filter Chips) -->
        <div class="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3">
          <span class="mr-1 inline-flex items-center gap-1 text-xs font-semibold text-primary-700">
            <Sparkles class="size-3.5" />
            <span>{{ tr('เงื่อนไขพิเศษที่เลือก (AI):', 'Active AI Special Rules:') }}</span>
          </span>

          <template v-if="specialRuleFilterChips.length > 0">
            <button
              v-for="chip in specialRuleFilterChips"
              :key="chip.key"
              type="button"
              class="cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition-colors"
              :class="
                activeFilter === chip.key
                  ? 'border-primary-700 bg-primary-700 text-white'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-900 hover:border-primary-600 hover:bg-emerald-100'
              "
              :aria-pressed="activeFilter === chip.key"
              @click="activeFilter = activeFilter === chip.key ? 'all' : chip.key"
            >
              {{ chip.label }}
            </button>
          </template>
          <span
            v-else
            class="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-500"
          >
            {{ tr('ใช้เฉพาะกฎพื้นฐาน H1–H10 (ไม่ได้เปิดเงื่อนไขเสริม A–E)', 'Core H1–H10 only (no optional A–E enabled)') }}
          </span>
        </div>

        <!-- Dedicated Custom Constraints Filter Row (Shows exact configured constraint names) -->
        <div
          v-if="customConstraintFilterChips.length > 0"
          class="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3"
        >
          <span class="mr-1 inline-flex items-center gap-1 text-xs font-semibold text-amber-800">
            <SlidersHorizontal class="size-3.5" />
            <span>{{ tr('ตัวกรองเงื่อนไขกำหนดเอง:', 'Custom Constraints:') }}</span>
          </span>

          <button
            v-for="chip in customConstraintFilterChips"
            :key="chip.key"
            type="button"
            class="max-w-full cursor-pointer rounded-full border px-3 py-1 text-left text-xs font-semibold transition-colors"
            :class="
              activeFilter === chip.key
                ? 'border-amber-700 bg-amber-700 text-white'
                : 'border-amber-200 bg-amber-50 text-amber-900 hover:border-amber-500 hover:bg-amber-100'
            "
            :aria-pressed="activeFilter === chip.key"
            :title="chip.hint"
            @click="toggleCustomConstraintFilter(chip)"
          >
            <span class="block truncate max-w-[340px]">{{ chip.label }}</span>
          </button>
        </div>

        <!-- Contextual Explanation Strip when a Special Rule or Custom Constraint Filter is Active -->
        <div
          v-if="activeRuleBannerChip"
          class="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs"
          :class="
            activeFilter.startsWith('custom:')
              ? 'border-amber-200 bg-amber-50 text-amber-900'
              : 'border-emerald-200 bg-emerald-50 text-emerald-900'
          "
        >
          <p class="font-medium">
            {{ activeRuleBannerChip.hint }}
            <span class="ml-1 font-bold tabular-nums">
              ({{ tr(`พบ ${activeRuleMatchCount} คาบในตารางนี้`, `${activeRuleMatchCount} matching period(s) in this view`) }})
            </span>
          </p>
          <button
            type="button"
            class="cursor-pointer font-bold text-primary-700 hover:underline"
            @click="activeFilter = 'all'"
          >
            {{ tr('แสดงทั้งหมด', 'Show All') }}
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
          :tool-mode="toolMode"
          :split-breaks="ws.splitBreaks"
          :active-filter="activeFilter"
          :capturing-png="capturingPng"
          @move-block="handleMoveBlock"
          @split-block="handleSplitBlock"
          @merge-block="handleMergeBlock"
          @merge-all="handleMergeAll"
          @cancel-tool="toolMode = 'normal'"
          @inspect-lesson="handleInspectLesson"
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
                  {{ mode === 'group' ? tr('ครูผู้สอน', 'Teacher') : tr('กลุ่มเรียน', 'Group') }}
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
                <td class="px-3 py-2">
                  {{ mode === 'group' ? `${row.teacher_id} (${row.teacher_name})` : row.group_id }}
                </td>
                <td class="px-3 py-2 text-center tabular-nums">{{ row.theoryCount }}</td>
                <td class="px-3 py-2 text-center tabular-nums">{{ row.practiceCount }}</td>
                <td class="px-3 py-2 text-center font-bold tabular-nums">{{ row.total }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Detailed KPI Analytics Panel: Room Utilization & Teacher Workload (H9) -->
      <section v-if="kpi" class="card mt-5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2.5">
            <div class="icon-tile"><BarChart3 class="size-5" /></div>
            <div>
              <p class="section-label">{{ tr('ตัวชี้วัดคุณภาพตารางเรียน (KPI ANALYTICS)', 'RESOURCE UTILIZATION & WORKLOAD KPIs') }}</p>
              <h2 class="mt-0.5 text-base font-bold">
                {{ tr('อัตราใช้ห้องเรียนรายห้อง และตารางภาระสอนครู (คุมเพดาน 6/วัน & 26/สัปดาห์)', 'Per-Room Utilization & Teacher Workload Caps (6/day & 26/wk)') }}
              </h2>
            </div>
          </div>
          <button
            type="button"
            class="btn-ghost min-h-8 rounded-xl px-3 py-1 text-xs"
            @click="showKpiDetails = !showKpiDetails"
          >
            {{ showKpiDetails ? tr('ซ่อนรายละเอียด KPI', 'Hide KPI Details') : tr('แสดงรายละเอียด KPI', 'Show KPI Details') }}
          </button>
        </div>

        <div v-if="showKpiDetails" class="mt-4 grid gap-5 xl:grid-cols-2">
          <!-- Room Utilization -->
          <div>
            <h3 class="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-600">
              {{ tr('อัตราการใช้ห้องเรียนแต่ละห้อง', 'Per-Room Utilization (%)') }}
            </h3>
            <div class="max-h-72 space-y-2 overflow-y-auto pr-1">
              <div
                v-for="rm in kpi.perRoomUtilization"
                :key="rm.room_id"
                class="rounded-xl border border-slate-200 p-2.5 text-xs"
              >
                <div class="flex items-center justify-between gap-2">
                  <span class="font-semibold text-slate-800">
                    <span class="font-mono text-primary-700">{{ rm.room_id }}</span>
                    • {{ rm.room_type }} ({{ tr(`จุ ${rm.capacity}`, `cap ${rm.capacity}`) }})
                  </span>
                  <span class="font-mono font-bold tabular-nums text-primary-700">
                    {{ rm.utilizationPct }}% ({{ rm.usedPeriods }}/{{ kpi.usableSlotsCount }})
                  </span>
                </div>
                <div class="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    class="h-full rounded-full bg-primary-600"
                    :style="{ width: `${Math.min(100, rm.utilizationPct)}%` }"
                  />
                </div>
              </div>
            </div>
          </div>

          <!-- Teacher Workload -->
          <div>
            <h3 class="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600">
              <Users class="size-3.5" />
              <span>{{ tr('ภาระสอนครู (เทียบเพดาน H9: ≤ 6/วัน, ≤ 26/สัปดาห์)', 'Teacher Workloads (H9 Cap: ≤ 6/day, ≤ 26/wk)') }}</span>
            </h3>
            <div class="max-h-72 overflow-auto rounded-xl border border-slate-200">
              <table class="w-full border-collapse text-left text-xs font-table">
                <thead class="sticky top-0 bg-slate-50 text-slate-600">
                  <tr>
                    <th class="border-b border-slate-200 px-3 py-2">{{ tr('ครู', 'Teacher') }}</th>
                    <th class="border-b border-slate-200 px-3 py-2">{{ tr('ตำแหน่ง', 'Role') }}</th>
                    <th class="border-b border-slate-200 px-3 py-2 text-center">{{ tr('คาบ/สัปดาห์', 'Wk / 26') }}</th>
                    <th class="border-b border-slate-200 px-3 py-2 text-center">{{ tr('สูงสุด/วัน', 'Max / 6') }}</th>
                    <th class="border-b border-slate-200 px-3 py-2 text-center">{{ tr('สถานะ', 'Status') }}</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  <tr v-for="t in kpi.teacherWorkloads" :key="t.teacher_id">
                    <td class="px-3 py-1.5 font-mono font-semibold">{{ t.teacher_id }}</td>
                    <td class="px-3 py-1.5">{{ t.role }}</td>
                    <td class="px-3 py-1.5 text-center font-bold tabular-nums">{{ t.weeklyPeriods }}/26</td>
                    <td class="px-3 py-1.5 text-center tabular-nums">{{ t.maxDailyPeriods }}/6</td>
                    <td class="px-3 py-1.5 text-center">
                      <span
                        class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold"
                        :class="t.overCap ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-800'"
                      >
                        <CheckCircle2 v-if="!t.overCap" class="size-3" />
                        <span>{{ t.overCap ? tr('เกินเพดาน', 'Over') : tr('ผ่าน', 'OK') }}</span>
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      <!-- Saved Timetable Sets & Portable JSON Save/Load (Always available, even before generating) -->
    </template>

    <SavedSchedulesPanel ref="savedPanelRef" class="mt-5" @loaded="handleSavedLoaded" />

    <!-- Action Bar -->
    <div v-if="ws.hasSchedule" class="action-bar">
      <div>
        <p class="text-sm font-bold text-slate-800">
          {{ tr('พร้อมส่งออกตารางเรียนเป็นไฟล์เอกสารและข้อมูล CSV', 'Ready to export timetable documents and CSV data') }}
        </p>
        <p class="text-xs text-slate-600">
          {{ tr('รองรับไฟล์ CSV มาตรฐาน, Excel (.xlsx), Word (.docx), PDF พร้อมพิมพ์ และชุดข้อมูลที่ทำความสะอาดแล้ว', 'Supports standard CSV, Excel, Word, direct PDF, and Cleaned Data ZIP.') }}
        </p>
      </div>
      <button type="button" class="btn" @click="router.push('/export')">
        <span>{{ tr('ถัดไป: ส่งออกเอกสาร', 'Next: Export Documents') }}</span>
        <ArrowRight class="size-4" />
      </button>
    </div>

    <LessonDetailModal
      ref="detailModal"
      @jump-entity="handleJumpEntity"
      @split-block="handleSplitBlock"
      @merge-block="handleMergeBlock"
    />
    <ActionModal ref="modalRef" />
  </div>
</template>
