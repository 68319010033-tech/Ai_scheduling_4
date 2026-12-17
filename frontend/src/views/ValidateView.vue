<script setup>
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  CheckCircle2,
  Cloud,
  Download,
  History,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Undo2,
  Wand2,
} from 'lucide-vue-next'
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
const highlightedCell = ref(null)
const showAuditLog = ref(false)
const showGroupSummary = ref(false)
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

function jumpToIssue(issue) {
  activeTab.value = issue.table
  highlightedCell.value = { table: issue.table, row: issue.row, field: issue.field }
  setTimeout(() => {
    highlightedCell.value = null
  }, 3000)
}

function handleAutoFixSingle(issue) {
  const ok = ws.applySingleAutoFix(issue)
  if (ok) {
    bannerMessage.value = tr(
      `แก้ไขรายการใน ${DATASET_SCHEMAS[issue.table].fileName} แถวที่ ${issue.row + 1} และบันทึกใน CLEANSING_LOG เรียบร้อยแล้ว`,
      `Fixed ${DATASET_SCHEMAS[issue.table].fileName} row ${issue.row + 1} and recorded in CLEANSING_LOG.`,
    )
  }
}

async function handleAutoFixAll() {
  const count = ws.validationReport.autoCount
  if (count === 0) return
  const confirmed = await modalRef.value?.ask(
    tr(
      `ระบบจะทำความสะอาดข้อมูลอัตโนมัติ ${count} รายการ โดยตัดช่องว่างส่วนเกินหน้า/หลังและลบแถวที่ซ้ำกันทุกช่อง (ไม่แก้ไขเนื้อหาข้อมูลจริง) พร้อมบันทึกประวัติและสามารถกดย้อนกลับได้`,
      `Apply safe automatic cleaning (${count} items): trim leading/trailing spaces first, then remove exact duplicates/blank rows bottom-up without altering factual data. Recorded with full Undo.`,
    ),
    tr('ทำความสะอาดข้อมูลทั้งหมด', 'Clean All Automatically'),
    { title: tr('ยืนยันการทำความสะอาดข้อมูลอัตโนมัติ', 'Confirm Automatic Data Cleaning') },
  )
  if (!confirmed) return
  const fixed = ws.runAutoFixAll()
  bannerMessage.value = tr(
    `ทำความสะอาดอัตโนมัติสำเร็จ ${fixed} รายการ (บันทึกใน CLEANSING_LOG แล้ว สามารถโหลด Cleaned ZIP หรือกด Undo ได้)`,
    `Safely cleaned ${fixed} formatting issue(s) (logged in CLEANSING_LOG; Cleaned ZIP & Undo ready).`,
  )
}

function handleUndo() {
  if (ws.undoDatasetEdit()) {
    bannerMessage.value = tr('ย้อนกลับการแก้ไขล่าสุดเรียบร้อยแล้ว', 'Reverted the latest edit.')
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

async function handleSyncCleanedToBackend() {
  if (!auth.isBackendSession || !ws.isReadyToGenerate) return
  syncingToBackend.value = true
  try {
    const saved = await ws.syncDatasetToBackend({ autoCleanse: true })
    bannerMessage.value = tr(
      `บันทึกชุดข้อมูลที่ทำความสะอาดแล้วเรียบร้อย (เวอร์ชัน ${saved.version})`,
      `Saved clean dataset successfully (v${saved.version}).`,
    )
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
          'ตรวจสอบความครบถ้วน ข้อมูลซ้ำ และความเชื่อมโยงข้ามไฟล์ ระบบจะช่วยแก้ไขอัตโนมัติเฉพาะช่องว่างส่วนเกินและแถวซ้ำ พร้อมบันทึกประวัติการแก้ไขทุกครั้ง',
          'Validates all 7 tables, cross-file references, and feasibility. Safely auto-fixes whitespace and exact duplicates with a full edit log.',
        )
      "
    >
      <button type="button" class="btn-ghost" :disabled="ws.undoStack.length === 0" @click="handleUndo">
        <Undo2 class="size-4" />
        <span>{{ tr(`ย้อนกลับ (${ws.undoStack.length})`, `Undo (${ws.undoStack.length})`) }}</span>
      </button>

      <button type="button" class="btn-ghost" :disabled="ws.loadedDatasetCount === 0" @click="handleDownloadZip">
        <Archive class="size-4" />
        <span>{{ tr('โหลดไฟล์ที่ล้างแล้ว (.zip)', 'Cleaned ZIP + Log') }}</span>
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
        v-if="auth.isBackendSession && ws.isReadyToGenerate"
        type="button"
        class="btn-ghost"
        :disabled="syncingToBackend"
        @click="handleSyncCleanedToBackend"
      >
        <Loader2 v-if="syncingToBackend" class="size-4 animate-spin" />
        <Cloud v-else class="size-4 text-primary-700" />
        <span>{{ tr('บันทึกข้อมูล', 'Save Dataset') }}</span>
      </button>

      <button
        type="button"
        class="btn"
        :disabled="ws.validationReport.autoCount === 0"
        @click="handleAutoFixAll"
      >
        <Wand2 class="size-4" />
        <span>
          {{
            tr(
              `ให้ระบบแก้ทั้งหมด (${ws.validationReport.autoCount})`,
              `Auto-Fix All (${ws.validationReport.autoCount})`,
            )
          }}
        </span>
      </button>
    </WorkflowHeader>

    <!-- Empty State -->
    <div v-if="ws.loadedDatasetCount === 0" class="empty-state">
      <p class="text-base font-bold text-slate-800">{{ tr('ยังไม่มีข้อมูลสำหรับตรวจสอบ', 'No datasets loaded yet') }}</p>
      <p class="mt-1 text-sm text-slate-600">
        {{ tr('นำเข้าไฟล์ CSV ทั้ง 7 ตาราง หรือโหลดชุดตัวอย่างเพื่อทดลองตรวจสอบและล้างข้อมูล', 'Upload all 7 CSV files or load a sample dataset to try data validation.') }}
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
        class="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800"
      >
        <span>{{ bannerMessage }}</span>
        <button type="button" class="cursor-pointer text-xs font-bold underline" @click="bannerMessage = ''">
          {{ tr('ปิด', 'Dismiss') }}
        </button>
      </div>

      <!-- KPI Summary Row -->
      <section class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div class="metric">
          <p class="text-xs font-semibold text-slate-500">{{ tr('พบข้อผิดปกติรวม', 'Total Issues') }}</p>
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
            {{ tr('พร้อมส่งออกเป็น CLEANSING_LOG.csv', 'Exportable in cleaned-data.zip') }}
          </p>
        </div>
      </section>

      <!-- Section 4.4 Post-Clean Per-Group Required Periods Summary -->
      <section class="card mt-5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p class="section-label">{{ tr('สรุปจำนวนข้อมูลหลังทำความสะอาด', 'POST-CLEAN DATA SUMMARY') }}</p>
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

      <!-- Issues Panel -->
      <section v-if="ws.validationReport.totalCount > 0" class="mt-5 grid gap-4 xl:grid-cols-2">
        <!-- Rule 4.2 Auto-Fixable -->
        <div class="card">
          <div class="flex items-center justify-between gap-2">
            <div>
              <p class="section-label">{{ tr('แก้ไขอัตโนมัติได้อย่างปลอดภัย', 'SAFE AUTO-FIXABLE') }}</p>
              <h2 class="mt-0.5 text-base font-bold">
                {{ tr(`ตัดช่องว่าง & ลบแถวซ้ำทุกช่อง (${ws.validationReport.autoCount})`, `Whitespace & Exact Duplicates (${ws.validationReport.autoCount})`) }}
              </h2>
            </div>
            <button
              v-if="ws.validationReport.autoCount > 0"
              type="button"
              class="btn min-h-9 rounded-xl px-3 py-1.5 text-xs"
              @click="handleAutoFixAll"
            >
              <Wand2 class="size-3.5" />
              <span>{{ tr('แก้ทั้งหมด', 'Fix All') }}</span>
            </button>
          </div>

          <p v-if="ws.validationReport.autoCount === 0" class="mt-3 text-xs text-slate-500">
            {{ tr('ไม่มีรายการช่องว่างหรือแถวซ้ำคงเหลือแล้ว', 'No remaining whitespace or exact duplicate issues.') }}
          </p>

          <ul v-else class="mt-3 max-h-72 space-y-2 overflow-y-auto pr-1">
            <li
              v-for="issue in ws.validationReport.autoIssues"
              :key="issue.id"
              class="flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3"
            >
              <div class="min-w-0 text-xs">
                <p class="font-bold text-slate-800">
                  {{ DATASET_SCHEMAS[issue.table].fileName }}
                  • {{ tr(`แถว ${issue.row + 1}`, `Row ${issue.row + 1}`) }}
                  • <span class="font-mono">{{ issue.field }}</span>
                </p>
                <p class="mt-0.5 text-slate-600">{{ tr(issue.messageTh, issue.messageEn) }}</p>
                <p v-if="issue.suggestedValue !== null" class="mt-1 font-mono text-[11px]">
                  <span class="rounded bg-red-50 px-1.5 py-0.5 text-red-700">"{{ issue.currentValue }}"</span>
                  →
                  <span class="rounded bg-emerald-100 px-1.5 py-0.5 font-bold text-emerald-800">"{{ issue.suggestedValue }}"</span>
                </p>
              </div>
              <button
                type="button"
                class="btn-ghost min-h-8 shrink-0 rounded-lg px-2.5 py-1 text-xs"
                @click="handleAutoFixSingle(issue)"
              >
                {{ tr('แก้', 'Fix') }}
              </button>
            </li>
          </ul>
        </div>

        <!-- Manual Review Only -->
        <div class="card">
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
              class="flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/40 p-3"
            >
              <div class="min-w-0 text-xs">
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

      <!-- All Clean Banner -->
      <section
        v-else-if="ws.isAllDatasetsLoaded"
        class="card mt-5 flex flex-wrap items-center justify-between gap-3 border-emerald-200 bg-emerald-50/50"
      >
        <div class="flex items-center gap-3">
          <div class="icon-tile !bg-white"><CheckCircle2 class="size-5" /></div>
          <div>
            <p class="text-sm font-bold text-emerald-950">
              {{ tr('ข้อมูลทั้ง 7 ไฟล์สะอาดและผ่านการตรวจสอบครบ 100%', 'All 7 CSV datasets passed quality audit with 0 issues') }}
            </p>
            <p class="text-xs text-slate-600">
              {{ tr(`พร้อมประมวลผลจัดตาราง ${summary.totalRequiredPeriods} คาบตามเงื่อนไขที่กำหนด`, `Ready to schedule ${summary.totalRequiredPeriods} periods with your selected rules.`) }}
            </p>
          </div>
        </div>
        <button type="button" class="btn" @click="router.push('/generate')">
          <span>{{ tr('ไปหน้าตั้งค่าและจัดตาราง AI', 'Go to AI Generate') }}</span>
          <ArrowRight class="size-4" />
        </button>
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

        <div class="mt-4 max-h-[420px] overflow-auto rounded-xl border border-slate-200">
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

      <!-- Cleansing Audit Log -->
      <section class="card mt-5">
        <div class="flex items-center justify-between gap-3">
          <div class="flex items-center gap-2.5">
            <History class="size-4 text-primary-700" />
            <h2 class="text-sm font-bold">
              {{ tr(`บันทึกการแก้ไขข้อมูล (CLEANSING_LOG.csv • ${ws.cleansingLog.length} รายการ)`, `Cleansing Audit Log (${ws.cleansingLog.length} entries)`) }}
            </h2>
          </div>
          <button type="button" class="btn-ghost min-h-8 rounded-xl px-3 py-1 text-xs" @click="showAuditLog = !showAuditLog">
            {{ showAuditLog ? tr('ซ่อนบันทึก', 'Hide Log') : tr('แสดงบันทึก', 'Show Log') }}
          </button>
        </div>

        <div v-if="showAuditLog" class="mt-3 overflow-x-auto rounded-xl border border-slate-200">
          <table class="w-full border-collapse text-left text-xs font-table">
            <thead class="bg-slate-50 text-slate-600">
              <tr>
                <th class="border-b border-slate-200 px-3 py-2">{{ tr('แหล่งที่มา', 'Source') }}</th>
                <th class="border-b border-slate-200 px-3 py-2">{{ tr('ไฟล์', 'File') }}</th>
                <th class="border-b border-slate-200 px-3 py-2">{{ tr('แถว / คอลัมน์', 'Row / Field') }}</th>
                <th class="border-b border-slate-200 px-3 py-2">{{ tr('เดิม', 'Before') }}</th>
                <th class="border-b border-slate-200 px-3 py-2">{{ tr('ใหม่', 'After') }}</th>
                <th class="border-b border-slate-200 px-3 py-2">{{ tr('รหัส', 'Reason') }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr v-if="ws.cleansingLog.length === 0">
                <td colspan="6" class="px-4 py-6 text-center text-slate-500">
                  {{ tr('ยังไม่มีรายการแก้ไขข้อมูล', 'No cleansing edits recorded yet.') }}
                </td>
              </tr>
              <tr v-for="(entry, idx) in [...ws.cleansingLog].reverse()" :key="idx">
                <td class="px-3 py-2 font-mono">{{ entry.source }}</td>
                <td class="px-3 py-2 font-mono">{{ entry.table }}.csv</td>
                <td class="px-3 py-2 font-mono">#{{ entry.row }} • {{ entry.field }}</td>
                <td class="max-w-[200px] truncate px-3 py-2 text-red-700">{{ entry.before }}</td>
                <td class="max-w-[200px] truncate px-3 py-2 font-semibold text-emerald-700">{{ entry.after }}</td>
                <td class="px-3 py-2 font-mono">{{ entry.reason }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Action Bar -->
      <div class="action-bar">
        <div>
          <p class="text-sm font-bold text-slate-800">
            {{
              ws.isReadyToGenerate
                ? tr('ข้อมูลครบ 7 ไฟล์และสะอาดพร้อมจัดตารางแล้ว', 'All 7 files are clean and ready for AI scheduling')
                : tr('กรุณาแก้รายการที่เหลือให้เรียบร้อยก่อนจัดตาราง', 'Resolve remaining validation items before scheduling')
            }}
          </p>
          <p class="text-xs text-slate-600">
            {{ tr(`นำเข้าครบ ${ws.loadedDatasetCount}/${DATASET_ORDER.length} ไฟล์ • คงเหลือปัญหา ${ws.validationReport.totalCount} รายการ`, `Files ${ws.loadedDatasetCount}/${DATASET_ORDER.length} • Remaining issues: ${ws.validationReport.totalCount}`) }}
          </p>
        </div>

        <button type="button" class="btn" :disabled="!ws.isReadyToGenerate" @click="router.push('/generate')">
          <span>{{ tr('ถัดไป: ตั้งค่าเงื่อนไขและจัดตาราง', 'Next: Configure Rules & Generate') }}</span>
          <ArrowRight class="size-4" />
        </button>
      </div>
    </template>

    <ActionModal ref="modalRef" />
  </div>
</template>
