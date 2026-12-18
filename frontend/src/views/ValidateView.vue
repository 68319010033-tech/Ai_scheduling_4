<script setup>
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  CheckCircle2,
  Cloud,
  Download,
  Eye,
  GitCompareArrows,
  History,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Undo2,
  WandSparkles,
} from 'lucide-vue-next'
import CleaningChanges from '../components/CleaningChanges.vue'
import { applyIssueFix, executeSafeAutoFixAll } from '../lib/autoCorrect'
import { markWhitespace, trimMethod } from '../lib/cleaningPreview'
import { formatLabel } from '../lib/datasetUpload'
import WorkflowHeader from '../components/WorkflowHeader.vue'
import { downloadCleanedDataZip } from '../lib/exportCleaned'
import { tr } from '../lib/preferences'
import { DATASET_ORDER, DATASET_SCHEMAS } from '../lib/schemas'
import { downloadBackendCleansingLogCsv } from '../services/backendApi'
import { useAuth } from '../stores/auth'
import { useWorkspaceStore } from '../stores/workspace'

const router = useRouter()
const auth = useAuth()
const ws = useWorkspaceStore()
const syncingToBackend = ref(false)

const activeTab = ref('teacher')
const highlightedCell = shallowRef(null)
const showAuditLog = ref(false)
const showGroupSummary = ref(false)
const review = shallowRef(null)
const autoCard = ref(null)
const reviewCard = ref(null)
const auditCard = ref(null)
const completionStackRef = ref(null)
const saveDatasetCardRef = ref(null)
const saveNameInputRef = ref(null)
const datasetSaveName = ref(ws.backendDatasetName || '')
const savedDatasetNotice = ref(null) // { name, version, cloud } | null
const history = computed(() => [...ws.cleansingLog].reverse())
const inspector = ref(null)
const modalRef = ref(null)
const bannerMessage = ref('')

const activeSchema = computed(() => DATASET_SCHEMAS[activeTab.value])
const activeRows = computed(() => ws.datasets[activeTab.value] || [])
const summary = computed(() => ws.validationReport.summary)

const issueCellMap = computed(() => {
  const map = new Map()
  for (const issue of ws.validationReport.byTable[activeTab.value] || []) {
    const key = `${issue.row}:${issue.field}`
    if (!map.has(key)) map.set(key, issue)
  }
  return map
})

function getCellIssue(rowIndex, col) {
  return issueCellMap.value.get(`${rowIndex}:${col}`) || null
}

async function jumpToIssue(issue) {
  activeTab.value = issue.table
  const cell = { table: issue.table, row: issue.row, field: issue.field }
  highlightedCell.value = cell
  await nextTick()
  const input = inspector.value?.querySelector(`[data-cell="${issue.row}:${issue.field}"]`)
  input?.scrollIntoView({ block: 'center', inline: 'center' })
  input?.focus({ preventScroll: true })
  setTimeout(() => {
    if (highlightedCell.value === cell) highlightedCell.value = null
  }, 3000)
}

// The table remains editable while the comparison is open. Never apply an
// old row number after a manual edit, deletion or undo.
watch(() => ws.datasets, (current) => {
  if (review.value && review.value.datasets !== current) review.value = null
  savedDatasetNotice.value = null
})

watch(
  () => ws.isReadyToGenerate,
  async (ready, prevReady) => {
    if (ready && prevReady === false) {
      review.value = null
      showAuditLog.value = false
      await nextTick()
      scrollToCompletionStack()
    }
  },
)

async function focusPanel(panel) {
  await nextTick()
  panel.value?.focus({ preventScroll: true })
  panel.value?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
}

async function scrollToCompletionStack() {
  await nextTick()
  await new Promise((resolve) => requestAnimationFrame(resolve))
  completionStackRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  completionStackRef.value?.focus({ preventScroll: true })
}

async function scrollToSaveDataset() {
  await nextTick()
  saveDatasetCardRef.value?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  setTimeout(() => {
    saveNameInputRef.value?.focus()
  }, 220)
}

function showHistory() {
  showAuditLog.value = true
  if (ws.isReadyToGenerate) {
    scrollToCompletionStack()
  } else {
    focusPanel(auditCard)
  }
}

function openFixPreview(event, issue = null) {
  const entries = issue
    ? [applyIssueFix(ws.datasets, issue).logEntry].filter(Boolean)
    : executeSafeAutoFixAll(ws.datasets).logs
  if (!entries.length) return
  bannerMessage.value = ''
  review.value = { issue, entries, datasets: ws.datasets, trigger: event.currentTarget }
  focusPanel(reviewCard)
}

async function closeReview() {
  const trigger = review.value?.trigger
  review.value = null
  await nextTick()
  if (trigger?.isConnected && !trigger.disabled) trigger.focus()
  else autoCard.value?.focus()
}

async function confirmFix() {
  if (!review.value || review.value.applied || review.value.datasets !== ws.datasets) return
  const { issue, trigger } = review.value
  const count = issue ? Number(ws.applySingleAutoFix(issue)) : ws.runAutoFixAll()
  if (!count) {
    review.value = null
    return
  }
  if (ws.isReadyToGenerate) {
    review.value = null
    showAuditLog.value = false
    await scrollToCompletionStack()
    return
  }
  review.value = { applied: true, entries: ws.cleansingLog.slice(-count), datasets: ws.datasets, trigger }
  focusPanel(reviewCard)
}

function handleUndo() {
  const fromReview = reviewCard.value?.contains(document.activeElement)
  if (ws.undoDatasetEdit()) {
    if (!ws.cleansingLog.length) showAuditLog.value = false
    bannerMessage.value = tr('ย้อนกลับการแก้ไขล่าสุดเรียบร้อยแล้ว', 'Reverted the latest edit.')
    if (fromReview) focusPanel(autoCard)
  }
}

async function handleDeleteRow(rowIndex) {
  const ok = await modalRef.value?.ask(
    tr(`ต้องการลบแถวที่ ${rowIndex + 1} ออกจากตารางนี้หรือไม่?`, `Delete row ${rowIndex + 1} from this table?`),
    tr('ลบแถว', 'Delete Row'),
    { title: tr('ยืนยันการลบแถวข้อมูล', 'Confirm Delete Row'), tone: 'danger' },
  )
  if (ok) ws.deleteRow(activeTab.value, rowIndex)
}

async function handleDownloadZip() {
  await downloadCleanedDataZip(ws.datasets, ws.cleansingLog)
}

async function handleSaveDatasetWithName() {
  if (!ws.isReadyToGenerate || syncingToBackend.value) return
  const fallbackName = tr(
    ws.meta.termTh || 'ชุดข้อมูลตารางเรียน',
    ws.meta.termEn || 'Cleaned Dataset',
  )
  const chosenName = datasetSaveName.value.trim() || fallbackName
  syncingToBackend.value = true
  try {
    if (auth.isBackendSession) {
      const saved = await ws.syncDatasetToBackend({ name: chosenName, autoCleanse: true })
      const finalName = saved?.name || chosenName
      datasetSaveName.value = finalName
      savedDatasetNotice.value = {
        name: finalName,
        version: saved?.version || 1,
        cloud: true,
      }
    } else {
      const saved = ws.saveDatasetLocal(chosenName)
      datasetSaveName.value = saved.name
      savedDatasetNotice.value = {
        name: saved.name,
        version: 1,
        cloud: false,
      }
    }
  } catch (err) {
    await modalRef.value?.notify(
      err?.message || tr('ไม่สามารถบันทึกชุดข้อมูลได้ในขณะนี้', 'Could not save dataset right now.'),
      { title: tr('บันทึกไม่สำเร็จ', 'Save Failed'), tone: 'error' },
    )
  } finally {
    syncingToBackend.value = false
  }
}

async function handleDownloadBackendLog() {
  if (!ws.backendDatasetId) return
  try {
    await downloadBackendCleansingLogCsv(ws.backendDatasetId)
  } catch (err) {
    await modalRef.value?.notify(err?.message || tr('ดาวน์โหลด Cleansing Log ไม่สำเร็จ', 'Failed to download Cleansing Log'), {
      title: tr('เกิดข้อผิดพลาด', 'Error'),
      tone: 'error',
    })
  }
}
</script>

<template>
  <div class="workspace">
    <WorkflowHeader
      :title="tr('ตรวจสอบคุณภาพและทำความสะอาดข้อมูล', 'Data Quality Check & Cleaning')"
      :description="
        tr(
          'ตรวจข้อมูลทั้ง 7 ตาราง เลือกแก้ไขทีละรายการหรือทั้งหมด ดูค่าก่อนและหลังแก้ไข แล้วกดยืนยัน',
          'Check all 7 tables. Choose one fix or all fixes, then compare the original and proposed values before confirming.',
        )
      "
    >
      <button type="button" class="btn-ghost" :disabled="ws.undoStack.length === 0" @click="handleUndo">
        <Undo2 class="size-4" />
        <span>{{ tr(`ย้อนกลับ (${ws.undoStack.length})`, `Undo (${ws.undoStack.length})`) }}</span>
      </button>

      <button type="button" class="btn-ghost" :disabled="ws.loadedDatasetCount === 0" @click="handleDownloadZip">
        <Archive class="size-4" />
        <span>{{ tr('โหลดข้อมูลปัจจุบัน (.zip)', 'Download current data (.zip)') }}</span>
      </button>

      <button
        v-if="auth.isBackendSession && ws.backendDatasetId"
        type="button"
        class="btn-ghost"
        @click="handleDownloadBackendLog"
      >
        <Download class="size-4" />
        <span>{{ tr('ประวัติการแก้ไข (.csv)', 'Cleaning Log (.csv)') }}</span>
      </button>

      <button
        v-if="ws.isReadyToGenerate"
        type="button"
        class="btn-ghost"
        :disabled="syncingToBackend"
        @click="scrollToSaveDataset"
      >
        <Loader2 v-if="syncingToBackend" class="size-4 animate-spin" />
        <Cloud v-else class="size-4 text-primary-700" />
        <span>{{ tr('บันทึกข้อมูล', 'Save Dataset') }}</span>
      </button>

      <button
        type="button"
        class="btn"
        :disabled="ws.validationReport.autoCount === 0"
        @click="openFixPreview($event)"
      >
        <WandSparkles class="size-4" />
        <span>
          {{
            tr(
              `แก้ไขทั้งหมด (${ws.validationReport.autoCount})`,
              `Fix all (${ws.validationReport.autoCount})`,
            )
          }}
        </span>
      </button>
    </WorkflowHeader>

    <!-- Empty State -->
    <div v-if="ws.loadedDatasetCount === 0" class="empty-state">
      <p class="text-base font-bold text-slate-800">{{ tr('ยังไม่มีข้อมูลสำหรับตรวจสอบ', 'No datasets loaded yet') }}</p>
      <p class="mt-1 text-sm text-slate-600">
        {{ tr('นำเข้าข้อมูลทั้ง 7 ตาราง หรือโหลดชุดตัวอย่างเพื่อทดลองตรวจสอบและล้างข้อมูล', 'Upload all 7 tables or load a sample dataset to try data validation.') }}
      </p>
      <div class="mt-4 flex flex-wrap justify-center gap-2">
        <button type="button" class="btn-ghost" @click="router.push('/upload')">
          {{ tr('ไปหน้านำเข้าข้อมูล', 'Go to Upload') }}
        </button>
        <button
          type="button"
          class="btn"
          @click="ws.loadSampleData('small', { withFormattingDefects: true })"
        >
          <Sparkles class="size-4" />
          <span>{{ tr('โหลดชุดทดสอบล้างข้อมูล', 'Load Cleaning Demo') }}</span>
        </button>
      </div>
    </div>

    <template v-else>
      <div
        v-if="bannerMessage"
        class="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800"
      >
        <span role="status">{{ bannerMessage }}</span>
        <div class="flex items-center gap-2">
          <button
            v-if="ws.cleansingLog.length > 0"
            type="button"
            class="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-xs font-bold text-primary-700 hover:bg-emerald-100"
            @click="showHistory"
          >
            <Eye class="size-3.5" />
            <span>{{ tr(`ดูสิ่งที่แก้ไข (${ws.cleansingLog.length})`, `View changes (${ws.cleansingLog.length})`) }}</span>
          </button>
          <button type="button" class="cursor-pointer text-xs font-bold underline" @click="bannerMessage = ''">
            {{ tr('ปิด', 'Dismiss') }}
          </button>
        </div>
      </div>

      <!-- KPI Summary Row -->
      <section class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div class="metric">
          <p class="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-500">
            {{ tr('พบข้อผิดปกติรวม', 'Total Issues') }}
            <span v-if="ws.datasetFormat" class="rounded-md bg-emerald-50 px-2 py-0.5 text-emerald-800">{{ formatLabel(ws.datasetFormat) }}</span>
          </p>
          <p class="metric-value" :class="ws.validationReport.totalCount === 0 ? 'text-primary-700' : 'text-amber-700'">
            {{ ws.validationReport.totalCount }}
          </p>
          <p class="mt-1 text-xs text-slate-500">
            {{ tr(`แก้ไขอัตโนมัติได้: ${ws.validationReport.autoCount} • ตรวจเอง: ${ws.validationReport.manualCount}`, `Auto-fix: ${ws.validationReport.autoCount} • Manual: ${ws.validationReport.manualCount}`) }}
          </p>
        </div>

        <div class="metric">
          <p class="text-xs font-semibold text-slate-500">{{ tr('คาบเรียนที่ต้องจัดรวม', 'Total Required Periods') }}</p>
          <p class="metric-value text-primary-700">{{ summary.totalRequiredPeriods }}</p>
          <p class="mt-1 text-xs text-slate-500">
            {{ tr(`ทฤษฎี ${summary.totalTheoryPeriods} • ปฏิบัติ ${summary.totalPracticePeriods}`, `Theory ${summary.totalTheoryPeriods} • Practice ${summary.totalPracticePeriods}`) }}
          </p>
        </div>

        <div class="metric">
          <p class="text-xs font-semibold text-slate-500">{{ tr('คู่ลงทะเบียน / คาบว่างต่อสัปดาห์', 'Registrations / Usable Slots') }}</p>
          <p class="metric-value text-primary-900">{{ summary.counts.register }}</p>
          <p class="mt-1 text-xs text-slate-500">
            {{ tr(`${summary.counts.usableSlots} คาบใช้ได้/สัปดาห์ (เว้นคาบ 5)`, `${summary.counts.usableSlots} usable slots/wk (excl. P5)`) }}
          </p>
        </div>

        <div class="metric">
          <p class="text-xs font-semibold text-slate-500">{{ tr('บันทึก CLEANSING_LOG', 'Audit Log Entries') }}</p>
          <p class="metric-value text-primary-900">{{ ws.cleansingLog.length }}</p>
          <p class="mt-1 text-xs text-slate-500">
            {{
              ws.cleansingLog.length > 0
                ? tr(`บันทึกการแก้ไขแล้ว ${ws.cleansingLog.length} รายการ`, `${ws.cleansingLog.length} edit(s) recorded`)
                : tr('ยังไม่มีรายการแก้ไข', 'No edits yet')
            }}
          </p>
        </div>
      </section>

      <!-- Section 4.4 Post-Clean Per-Group Required Periods Summary -->
      <section class="card mt-5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p class="section-label">{{ tr('สรุปข้อมูลปัจจุบัน', 'Current data summary') }}</p>
            <h2 class="mt-0.5 text-base font-bold">
              {{
                tr(
                  `กลุ่มเรียน ${summary.counts.student_group} กลุ่ม • ครู ${summary.counts.teacher} คน • ห้อง ${summary.counts.room} ห้อง • คาบที่ต้องจัดรวม ${summary.totalRequiredPeriods} คาบ`,
                  `${summary.counts.student_group} Groups • ${summary.counts.teacher} Teachers • ${summary.counts.room} Rooms • ${summary.totalRequiredPeriods} Total Required Periods`,
                )
              }}
            </h2>
          </div>
          <button
            type="button"
            class="btn-ghost min-h-8 rounded-xl px-3 py-1 text-xs"
            @click="showGroupSummary = !showGroupSummary"
          >
            {{ showGroupSummary ? tr('ซ่อนรายละเอียดรายกลุ่ม', 'Hide Group Breakdown') : tr('ดูจำนวนคาบรายกลุ่ม', 'Show Per-Group Periods') }}
          </button>
        </div>

        <div v-if="showGroupSummary" class="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <div
            v-for="g in summary.perGroup"
            :key="g.group_id"
            class="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
          >
            <div class="flex items-center justify-between gap-1">
              <span class="font-mono font-bold text-primary-700">{{ g.group_id }}</span>
              <span class="status-chip bg-emerald-50 text-emerald-800">
                {{ tr(`${g.requiredPeriods} คาบ`, `${g.requiredPeriods} periods`) }}
              </span>
            </div>
            <p class="mt-1 truncate text-slate-700">{{ g.group_name }}</p>
            <p class="text-[11px] text-slate-500">
              {{ tr(`นักศึกษา ${g.student_count} คน`, `${g.student_count} students`) }}
            </p>
          </div>
        </div>
      </section>

      <!-- Issues Panel (Shown only while issues remain or an active fix preview is open) -->
      <section v-if="ws.validationReport.totalCount || review" class="mt-5 grid gap-4 lg:grid-cols-2">
        <!-- Safe Auto-Fixable Panel -->
        <div
          v-if="ws.validationReport.autoCount || (!review && ws.validationReport.manualCount)"
          ref="autoCard"
          tabindex="-1"
          class="card min-w-0 scroll-mt-20"
          :class="{ 'self-start': !ws.validationReport.autoCount }"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-base font-bold">
                {{ tr(`แก้ไขอัตโนมัติได้ (${ws.validationReport.autoCount})`, `Automatic fixes (${ws.validationReport.autoCount})`) }}
              </h2>
            </div>
            <button v-if="ws.validationReport.autoCount" type="button" class="btn" @click="openFixPreview($event)">
              <WandSparkles class="size-4" />{{ tr('แก้ไขทั้งหมด', 'Fix all') }}
            </button>
          </div>

          <p v-if="ws.validationReport.autoCount === 0" class="mt-3 flex items-center gap-2 text-sm font-semibold text-primary-700">
            <CheckCircle2 class="size-4 shrink-0" />
            {{ tr('ไม่มีรายการที่ต้องแก้ไขอัตโนมัติแล้ว', 'No automatic fixes remaining.') }}
          </p>

          <ul v-else class="mt-3 max-h-80 space-y-2.5 overflow-y-auto pr-1">
            <li
              v-for="issue in ws.validationReport.autoIssues"
              :key="issue.id"
              class="flex items-start justify-between gap-3 rounded-xl border p-3"
              :class="review?.issue?.id === issue.id
                ? 'border-primary-700 bg-emerald-100'
                : 'border-emerald-200 bg-emerald-50'"
            >
              <div class="min-w-0 flex-1 text-xs [overflow-wrap:anywhere]">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="font-bold text-slate-800">
                    {{ DATASET_SCHEMAS[issue.table].fileName }}
                    • {{ tr(`แถว ${issue.row + 1}`, `Row ${issue.row + 1}`) }}
                    <span v-if="issue.fixType === 'trim'" class="font-mono"> • {{ issue.field }}</span>
                  </span>
                </div>
                <p v-if="issue.fixType === 'trim'" class="mt-1 text-slate-600">
                  {{ trimMethod(issue.currentValue) }}
                </p>
                <p v-else class="mt-1 text-slate-600">{{ tr(issue.messageTh, issue.messageEn) }}</p>
                <div class="mt-1.5 flex flex-wrap items-center gap-1.5 [overflow-wrap:anywhere]">
                  <span class="rounded bg-red-50 px-1.5 py-0.5 font-mono whitespace-pre-wrap text-red-800">{{ issue.fixType === 'trim'
                    ? markWhitespace(issue.currentValue)
                    : issue.rowSummary || tr('(แถวว่าง)', '(blank row)') }}</span>
                  <ArrowRight class="size-3.5 text-slate-500" />
                  <span class="rounded bg-emerald-100 px-1.5 py-0.5 font-medium whitespace-pre-wrap text-emerald-800">{{ issue.fixType === 'trim'
                    ? issue.suggestedValue || tr('(ค่าว่าง)', '(empty)')
                    : issue.duplicateOfRow
                      ? tr(`ลบแถวนี้ เก็บแถว ${issue.duplicateOfRow}`, `Remove this row, keep row ${issue.duplicateOfRow}`)
                      : tr('ลบแถวว่าง', 'Remove blank row') }}</span>
                </div>
              </div>
              <div class="flex shrink-0 flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  :aria-label="tr('ดูตำแหน่งในตาราง', 'Locate in table')"
                  class="btn-ghost min-h-8 rounded-lg px-2 py-1 text-xs"
                  :title="tr('ดูตำแหน่งในตาราง', 'Locate in table')"
                  @click="jumpToIssue(issue)"
                >
                  <Eye class="size-3.5" />
                </button>
                <button
                  type="button"
                  class="btn-ghost min-h-8 rounded-lg px-2.5 py-1 text-xs"
                  :aria-pressed="review?.issue?.id === issue.id"
                  @click="openFixPreview($event, issue)"
                >
                  {{ tr('แก้ไข', 'Fix') }}
                </button>
              </div>
            </li>
          </ul>
        </div>

        <!-- Keep the confirmed changes visible even when the last issue is resolved. -->
        <section
          v-if="review"
          ref="reviewCard"
          tabindex="-1"
          aria-labelledby="review-title"
          class="card flex min-w-0 scroll-mt-20 scroll-mb-4 flex-col gap-3"
          :class="{ 'self-start': review.entries.length === 1 }"
          @keydown.esc="closeReview"
        >
          <h2 id="review-title" class="flex items-center gap-2 text-base font-bold" aria-live="polite">
            <CheckCircle2 v-if="review.applied" class="size-5 shrink-0 text-primary-700" />
            <GitCompareArrows v-else class="size-5 shrink-0 text-primary-700" />
            {{ review.applied
              ? tr(`แก้ไขแล้ว ${review.entries.length} รายการ`, `Changes applied (${review.entries.length})`)
              : tr('เปรียบเทียบก่อนและหลังแก้ไข', 'Before and after') }}
          </h2>
          <CleaningChanges
            :key="review.applied ? 'applied' : review.issue?.id || 'all'"
            :entries="review.entries"
            :pending="!review.applied"
            compact
          />
          <div class="mt-auto flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-3">
            <button v-if="review.applied" type="button" class="btn-ghost mr-auto" @click="handleUndo">
              <Undo2 class="size-4" />{{ tr('ย้อนกลับล่าสุด', 'Undo latest') }}
            </button>
            <button type="button" class="btn-ghost" @click="closeReview">
              {{ review.applied ? tr('ปิด', 'Close') : tr('ยกเลิก', 'Cancel') }}
            </button>
            <button v-if="!review.applied" type="button" class="btn" @click="confirmFix">
              {{ review.issue
                ? tr('ยืนยันการแก้ไข', 'Confirm fix')
                : tr(`ยืนยันแก้ไขทั้งหมด (${review.entries.length})`, `Confirm all (${review.entries.length})`) }}
            </button>
          </div>
        </section>

        <!-- Manual issues stay accessible below an active comparison. -->
        <div v-if="ws.validationReport.manualCount || (!review && ws.validationReport.autoCount)" class="card min-w-0" :class="{ 'lg:col-span-2': review }">
          <p class="section-label text-amber-700">{{ tr('ต้องตรวจสอบและแก้ไขด้วยตนเอง', 'MANUAL REVIEW REQUIRED') }}</p>
          <h2 class="mt-0.5 text-base font-bold">
            {{ tr(`ข้อมูลขัดแย้ง / คีย์ไม่ครบ (${ws.validationReport.manualCount})`, `Factual Conflicts / Missing Values (${ws.validationReport.manualCount})`) }}
          </h2>

          <p v-if="ws.validationReport.manualCount === 0" class="mt-3 flex items-center gap-2 text-xs font-semibold text-primary-700">
            <CheckCircle2 class="size-4" />
            <span>{{ tr('ไม่พบข้อมูลขัดแย้งหรือค่าที่ขาดหาย', 'No factual conflicts or missing required values.') }}</span>
          </p>

          <ul v-else class="mt-3 max-h-72 space-y-2 overflow-y-auto pr-1">
            <li
              v-for="issue in ws.validationReport.manualIssues"
              :key="issue.id"
              class="flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3"
            >
              <div class="min-w-0 text-xs [overflow-wrap:anywhere]">
                <p class="flex items-center gap-1.5 font-bold text-slate-800">
                  <AlertTriangle class="size-3.5 shrink-0 text-amber-700" />
                  <span>
                    {{ DATASET_SCHEMAS[issue.table].fileName }}
                    • {{ tr(`แถว ${issue.row + 1}`, `Row ${issue.row + 1}`) }}
                    • <span class="font-mono">{{ issue.field }}</span>
                  </span>
                </p>
                <p class="mt-0.5 text-slate-600">{{ tr(issue.messageTh, issue.messageEn) }}</p>
              </div>
              <button
                type="button"
                class="btn-ghost min-h-8 shrink-0 rounded-lg px-2.5 py-1 text-xs"
                @click="jumpToIssue(issue)"
              >
                {{ tr('ไปที่แถวนี้', 'Jump') }}
              </button>
            </li>
          </ul>
        </div>
      </section>

      <!-- Inline Editable 7-Table Inspector -->
      <section class="card mt-5">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="key in DATASET_ORDER"
              :key="key"
              type="button"
              class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors"
              :class="
                activeTab === key
                  ? 'border-primary-700 bg-primary-700 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              "
              @click="activeTab = key"
            >
              <span class="font-mono">{{ DATASET_SCHEMAS[key].fileName }}</span>
              <span
                v-if="(ws.validationReport.byTable[key]?.length || 0) > 0"
                class="rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                :class="activeTab === key ? 'bg-white/25 text-white' : 'bg-amber-100 text-amber-800'"
              >
                {{ ws.validationReport.byTable[key].length }}
              </span>
            </button>
          </div>

          <button type="button" class="btn-ghost min-h-8 rounded-xl px-3 py-1 text-xs" @click="ws.addEmptyRow(activeTab)">
            <Plus class="size-3.5" />
            <span>{{ tr('เพิ่มแถว', 'Add Row') }}</span>
          </button>
        </div>

        <div ref="inspector" class="mt-4 max-h-[420px] overflow-auto rounded-xl border border-slate-200">
          <table class="w-full border-collapse text-left text-xs font-table">
            <thead class="sticky top-0 bg-slate-50 text-slate-600">
              <tr>
                <th class="w-12 border-b border-slate-200 px-3 py-2 font-semibold">#</th>
                <th v-for="col in activeSchema.columns" :key="col" class="border-b border-slate-200 px-3 py-2 font-semibold">
                  <div>{{ col }}</div>
                  <div class="font-sans text-[10px] font-normal text-slate-500">
                    {{ tr(activeSchema.columnLabels[col].th, activeSchema.columnLabels[col].en) }}
                  </div>
                </th>
                <th class="w-12 border-b border-slate-200 px-3 py-2 text-right font-semibold">{{ tr('ลบ', 'Del') }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr v-if="activeRows.length === 0">
                <td :colspan="activeSchema.columns.length + 2" class="px-4 py-8 text-center text-slate-500">
                  {{ tr('ยังไม่มีข้อมูลในไฟล์นี้', 'No rows in this dataset yet.') }}
                </td>
              </tr>
              <tr v-for="(row, rIdx) in activeRows" :key="rIdx" class="hover:bg-slate-50/70">
                <td class="px-3 py-1.5 font-mono text-slate-400">{{ rIdx + 1 }}</td>
                <td v-for="col in activeSchema.columns" :key="col" class="px-2 py-1">
                  <input
                    type="text"
                    :value="row[col]"
                    :data-cell="`${rIdx}:${col}`"
                    :aria-label="`${activeTab} row ${rIdx + 1} ${col}`"
                    class="w-full min-w-[92px] rounded-lg border px-2 py-1 text-xs transition-colors"
                    :class="[
                      getCellIssue(rIdx, col)
                        ? getCellIssue(rIdx, col).category === 'auto'
                          ? 'border-emerald-300 bg-emerald-50/60'
                          : 'border-red-300 bg-red-50/70'
                        : 'border-slate-200 bg-white',
                      highlightedCell &&
                      highlightedCell.table === activeTab &&
                      highlightedCell.row === rIdx &&
                      highlightedCell.field === col
                        ? 'ring-2 ring-primary-600'
                        : '',
                    ]"
                    :title="
                      getCellIssue(rIdx, col)
                        ? tr(getCellIssue(rIdx, col).messageTh, getCellIssue(rIdx, col).messageEn)
                        : ''
                    "
                    @change="ws.updateCell(activeTab, rIdx, col, $event.target.value)"
                  />
                </td>
                <td class="px-2 py-1 text-right">
                  <button
                    type="button"
                    class="cursor-pointer rounded-lg p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    :aria-label="tr(`ลบแถวที่ ${rIdx + 1}`, `Delete row ${rIdx + 1}`)"
                    @click="handleDeleteRow(rIdx)"
                  >
                    <Trash2 class="size-3.5" />
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- 3-Card Completion Flow (Shown when all 7 tables are 100% clean) -->
      <section
        v-if="ws.isReadyToGenerate"
        ref="completionStackRef"
        tabindex="-1"
        class="mt-6 space-y-4 scroll-mt-6 focus:outline-none"
      >
        <!-- Card 1: Validation 100% Success + Details & Undo -->
        <div class="card border-emerald-200 bg-emerald-50/45">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="flex items-start gap-3">
              <div class="icon-tile shrink-0 !bg-white">
                <CheckCircle2 class="size-5 text-primary-700" />
              </div>
              <div>
                <h2 class="text-base font-bold text-emerald-950">
                  {{ tr('ตรวจสอบข้อมูลสำเร็จ 100%', 'Data Validation 100% Complete') }}
                </h2>
                <p class="mt-0.5 text-xs text-slate-600">
                  {{
                    tr(
                      'ข้อมูลครบทั้ง 7 ตาราง พร้อมสำหรับจัดตารางเรียน AI',
                      'All 7 tables are complete and ready for AI timetable scheduling.',
                    )
                  }}
                </p>
              </div>
            </div>
          </div>

          <div class="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-emerald-200/70 pt-3">
            <p class="text-xs font-semibold text-slate-700">
              {{
                ws.cleansingLog.length > 0
                  ? tr(`แก้ไขแล้ว ${ws.cleansingLog.length} รายการ`, `Applied ${ws.cleansingLog.length} change(s)`)
                  : tr('ข้อมูลสะอาดครบถ้วน ไม่พบข้อผิดพลาด', 'Data is clean — 0 issues found')
              }}
            </p>
            <div class="flex flex-wrap items-center gap-2">
              <button
                v-if="history.length > 0"
                type="button"
                class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
                :aria-expanded="showAuditLog"
                @click="showAuditLog = !showAuditLog"
              >
                <Eye class="size-3.5" />
                <span>{{ showAuditLog ? tr('ซ่อนรายละเอียด', 'Hide Details') : tr('ดูรายละเอียด', 'View Details') }}</span>
              </button>
              <button
                v-if="ws.undoStack.length > 0"
                type="button"
                class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
                @click="handleUndo"
              >
                <Undo2 class="size-3.5" />
                <span>{{ tr('ย้อนกลับ', 'Undo') }}</span>
              </button>
            </div>
          </div>

          <div v-if="showAuditLog && history.length > 0" class="mt-4 border-t border-emerald-200/70 pt-4">
            <CleaningChanges :entries="history" />
          </div>
        </div>

        <!-- Card 2: Optional Save Named Dataset -->
        <div ref="saveDatasetCardRef" class="card">
          <div class="flex items-start gap-3">
            <div class="icon-tile shrink-0">
              <Cloud class="size-5" />
            </div>
            <div class="min-w-0 flex-1">
              <h2 class="text-base font-bold text-slate-800">
                {{ tr('ต้องการบันทึกชุดข้อมูลนี้ไว้หรือไม่?', 'Save this dataset for later use?') }}
              </h2>
              <p class="mt-0.5 text-xs text-slate-600">
                {{
                  tr(
                    'บันทึกเพื่อนำกลับมาใช้งานโดยไม่ต้องอัปโหลดใหม่',
                    'Save this cleaned dataset so you can reuse it without re-uploading.',
                  )
                }}
              </p>

              <form class="mt-3.5" @submit.prevent="handleSaveDatasetWithName">
                <label for="save-dataset-name" class="block text-xs font-semibold text-slate-700">
                  {{ tr('ชื่อชุดข้อมูล', 'Dataset Name') }}
                </label>
                <div class="mt-1.5 flex flex-wrap items-center gap-2">
                  <input
                    id="save-dataset-name"
                    ref="saveNameInputRef"
                    v-model="datasetSaveName"
                    type="text"
                    class="min-w-[220px] flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm"
                    :placeholder="tr('เช่น ภาคเรียนที่ 1 ปีการศึกษา 2569', 'e.g. Semester 1 / 2026')"
                  />
                  <button
                    type="submit"
                    class="btn min-h-10 rounded-xl px-5 text-xs"
                    :disabled="syncingToBackend"
                  >
                    <Loader2 v-if="syncingToBackend" class="size-4 animate-spin" />
                    <Cloud v-else class="size-4" />
                    <span>{{ tr('บันทึก', 'Save') }}</span>
                  </button>
                </div>
              </form>

              <div
                v-if="savedDatasetNotice"
                role="status"
                class="mt-2.5 flex items-center gap-1.5 text-xs font-semibold text-primary-700"
              >
                <CheckCircle2 class="size-4 shrink-0" />
                <span>
                  {{
                    savedDatasetNotice.cloud
                      ? tr(
                          `บันทึกชุดข้อมูล "${savedDatasetNotice.name}" เรียบร้อยแล้ว (เวอร์ชัน ${savedDatasetNotice.version})`,
                          `Saved dataset "${savedDatasetNotice.name}" to cloud (v${savedDatasetNotice.version}).`,
                        )
                      : tr(
                          `บันทึกชุดข้อมูล "${savedDatasetNotice.name}" ลงในเครื่องเรียบร้อยแล้ว`,
                          `Saved dataset "${savedDatasetNotice.name}" locally.`,
                        )
                  }}
                </span>
              </div>
              <p v-else class="mt-2 text-xs text-slate-500">
                {{ tr('สามารถข้ามขั้นตอนนี้ได้', 'You can skip this step and continue directly.') }}
              </p>
            </div>
          </div>
        </div>

        <!-- Card 3: Ready to Generate Action Bar -->
        <div class="action-bar !mt-0 border-primary-700/25">
          <div>
            <p class="text-sm font-bold text-slate-800">
              {{ tr('พร้อมจัดตารางเรียนแล้ว', 'Ready to generate timetable') }}
            </p>
            <p class="text-xs text-slate-600">
              {{
                tr(
                  `${ws.loadedDatasetCount}/${DATASET_ORDER.length} ตาราง • ${summary.totalRequiredPeriods} คาบ`,
                  `${ws.loadedDatasetCount}/${DATASET_ORDER.length} tables • ${summary.totalRequiredPeriods} periods`,
                )
              }}
            </p>
          </div>

          <button type="button" class="btn" @click="router.push('/generate')">
            <span>{{ tr('ถัดไป ตั้งค่าและจัดตาราง AI', 'Next: Configure & Run AI') }}</span>
            <ArrowRight class="size-4" />
          </button>
        </div>
      </section>

      <!-- When still resolving issues: keep Audit Log + Bottom Status Bar -->
      <template v-else>
        <section v-if="history.length > 0" ref="auditCard" tabindex="-1" class="card mt-5 scroll-mt-20">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-2.5">
              <History class="size-4 text-primary-700" />
              <h2 class="text-sm font-bold">
                {{ tr(`ประวัติการแก้ไขข้อมูล (${ws.cleansingLog.length} รายการ)`, `Data Cleaning History (${ws.cleansingLog.length} entries)`) }}
              </h2>
            </div>
            <div class="flex flex-wrap gap-2">
              <button v-if="showAuditLog && ws.undoStack.length" type="button" class="btn-ghost" @click="handleUndo">
                <Undo2 class="size-4" />{{ tr('ย้อนกลับล่าสุด', 'Undo latest') }}
              </button>
              <button type="button" class="btn-ghost" :aria-expanded="showAuditLog" @click="showAuditLog = !showAuditLog">
                {{ showAuditLog ? tr('ซ่อนรายละเอียด', 'Hide details') : tr('ดูรายละเอียด', 'View details') }}
              </button>
            </div>
          </div>
          <CleaningChanges v-if="showAuditLog" class="mt-4" :entries="history" />
        </section>

        <div class="action-bar">
          <div>
            <p class="text-sm font-bold text-slate-800">
              {{ tr('กรุณาแก้รายการที่เหลือให้เรียบร้อยก่อนจัดตาราง', 'Resolve remaining validation items before scheduling') }}
            </p>
            <p class="text-xs text-slate-600">
              {{ tr(`นำเข้าครบ ${ws.loadedDatasetCount}/${DATASET_ORDER.length} ตาราง • คงเหลือปัญหา ${ws.validationReport.totalCount} รายการ`, `Tables ${ws.loadedDatasetCount}/${DATASET_ORDER.length} • Remaining issues: ${ws.validationReport.totalCount}`) }}
            </p>
          </div>

          <button type="button" class="btn" disabled>
            <span>{{ tr('ถัดไป ตั้งค่าและจัดตาราง AI', 'Next: Configure & Run AI') }}</span>
            <ArrowRight class="size-4" />
          </button>
        </div>
      </template>
    </template>

    <ActionModal ref="modalRef" />
  </div>
</template>
