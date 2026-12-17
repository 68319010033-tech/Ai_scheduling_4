<script setup>
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  CheckCircle2,
  History,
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
import { useWorkspaceStore } from '../stores/workspace'

const router = useRouter()
const ws = useWorkspaceStore()

const activeTab = ref('student_group')
const highlightedCell = ref(null) // { table, row, field }
const showAuditLog = ref(false)
const modalRef = ref(null)
const bannerMessage = ref('')

const activeSchema = computed(() => DATASET_SCHEMAS[activeTab.value])
const activeRows = computed(() => ws.datasets[activeTab.value] || [])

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
      `แก้ไขรายการในตาราง ${DATASET_SCHEMAS[issue.table].titleTh} แถวที่ ${issue.row + 1} เรียบร้อยแล้ว`,
      `Auto-fixed ${DATASET_SCHEMAS[issue.table].titleEn} row ${issue.row + 1}.`,
    )
  }
}

async function handleAutoFixAll() {
  const count = ws.validationReport.autoCount
  if (count === 0) return
  const confirmed = await modalRef.value?.ask(
    tr(
      `ระบบจะแก้ไขเฉพาะจุดที่รูปแบบชัดเจน ${count} รายการ (แก้รหัสหลักก่อน → แก้รูปแบบค่า → ลบแถวซ้ำ/แถวว่างจากล่างขึ้นบน) โดยไม่เดาข้อมูลที่ขาดหาย และสามารถกด Undo ย้อนกลับได้`,
      `Auto-fix ${count} unambiguous issues (Primary keys first → cell formatting → bottom-up duplicate/blank row removal). Missing or conflicting data will never be guessed, and you can Undo anytime.`,
    ),
    tr('ให้ระบบแก้ทั้งหมด', 'Auto-Fix All'),
    { title: tr('ยืนยันการแก้ไขอัตโนมัติอย่างปลอดภัย', 'Confirm Safe Auto-Fix All') },
  )
  if (!confirmed) return
  const fixed = ws.runAutoFixAll()
  bannerMessage.value = tr(
    `ระบบแก้ไขอัตโนมัติสำเร็จ ${fixed} รายการ (บันทึกใน Audit Log และสามารถกด Undo ได้)`,
    `Safely auto-fixed ${fixed} issues (recorded in Audit Log; Undo available).`,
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
</script>

<template>
  <div class="workspace">
    <WorkflowHeader
      :title="tr('ตรวจสอบและทำความสะอาดข้อมูล', 'Validate & Safe Auto-Correction')"
      :description="
        tr(
          'ตรวจสอบความถูกต้องครบทั้ง 6 ตาราง แยกจุดที่ระบบแก้อัตโนมัติได้อย่างปลอดภัยออกจากจุดที่ต้องตรวจเอง พร้อมตารางแก้ไขสด Undo และ Audit Log',
          'Real-time cross-table validation separating unambiguous auto-fixes from manual review, with inline editing, Undo stack, and cleansing audit log.',
        )
      "
    >
      <button
        type="button"
        class="btn-ghost"
        :disabled="ws.undoStack.length === 0"
        @click="handleUndo"
      >
        <Undo2 class="size-4" />
        <span>{{ tr(`ย้อนกลับ (${ws.undoStack.length})`, `Undo (${ws.undoStack.length})`) }}</span>
      </button>

      <button
        type="button"
        class="btn-ghost"
        :disabled="ws.loadedDatasetCount === 0"
        @click="handleDownloadZip"
      >
        <Archive class="size-4" />
        <span>{{ tr('โหลด Cleaned ZIP', 'Download Cleaned ZIP') }}</span>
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
      <p class="text-base font-bold text-slate-800">
        {{ tr('ยังไม่มีข้อมูลสำหรับตรวจสอบ', 'No datasets loaded yet') }}
      </p>
      <p class="mt-1 text-sm text-slate-600">
        {{ tr('กรุณานำเข้าไฟล์ CSV หรือโหลดชุดข้อมูลทดสอบ Auto-Fix ก่อน', 'Upload CSV files or load the dirty demo dataset to test Safe Auto-Fix.') }}
      </p>
      <div class="mt-4 flex flex-wrap justify-center gap-2">
        <button type="button" class="btn-ghost" @click="router.push('/upload')">
          {{ tr('ไปหน้านำเข้าข้อมูล', 'Go to Upload') }}
        </button>
        <button type="button" class="btn" @click="ws.loadSampleData('dirty')">
          <Sparkles class="size-4" />
          <span>{{ tr('โหลดชุดทดสอบ Auto-Fix', 'Load Dirty Demo') }}</span>
        </button>
      </div>
    </div>

    <template v-else>
      <!-- Banner Feedback -->
      <div
        v-if="bannerMessage"
        class="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800"
      >
        <span>{{ bannerMessage }}</span>
        <button
          type="button"
          class="cursor-pointer text-xs font-bold underline"
          @click="bannerMessage = ''"
        >
          {{ tr('ปิด', 'Dismiss') }}
        </button>
      </div>

      <!-- Summary KPI Row -->
      <section class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div class="metric">
          <p class="text-xs font-semibold text-slate-500">{{ tr('พบทั้งหมด', 'Total Issues') }}</p>
          <p
            class="metric-value"
            :class="ws.validationReport.totalCount === 0 ? 'text-primary-700' : 'text-amber-700'"
          >
            {{ ws.validationReport.totalCount }}
          </p>
        </div>
        <div class="metric">
          <p class="text-xs font-semibold text-slate-500">{{ tr('แก้ได้อัตโนมัติ (ปลอดภัย)', 'Safely Auto-Fixable') }}</p>
          <p class="metric-value text-primary-700">{{ ws.validationReport.autoCount }}</p>
        </div>
        <div class="metric">
          <p class="text-xs font-semibold text-slate-500">{{ tr('ต้องตรวจสอบเอง (ห้ามเดา)', 'Manual Review Only') }}</p>
          <p
            class="metric-value"
            :class="ws.validationReport.manualCount > 0 ? 'text-red-600' : 'text-primary-700'"
          >
            {{ ws.validationReport.manualCount }}
          </p>
        </div>
        <div class="metric">
          <p class="text-xs font-semibold text-slate-500">{{ tr('ประวัติการแก้ (Audit Log)', 'Cleansing Log') }}</p>
          <p class="metric-value text-primary-900">{{ ws.cleansingLog.length }}</p>
        </div>
      </section>

      <!-- Issues Panel -->
      <section v-if="ws.validationReport.totalCount > 0" class="mt-5 grid gap-4 xl:grid-cols-2">
        <!-- Safely Auto-Fixable List -->
        <div class="card">
          <div class="flex items-center justify-between gap-2">
            <div>
              <p class="section-label">{{ tr('แก้ไขอัตโนมัติอย่างปลอดภัย', 'SAFELY AUTO-FIXABLE') }}</p>
              <h2 class="mt-0.5 text-base font-bold">
                {{ tr(`รูปแบบที่ชัดเจน (${ws.validationReport.autoCount})`, `Unambiguous Fixes (${ws.validationReport.autoCount})`) }}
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
            {{ tr('ไม่มีรายการที่ต้องแก้ไขอัตโนมัติแล้ว', 'No remaining auto-fixable issues.') }}
          </p>

          <ul v-else class="mt-3 max-h-72 space-y-2 overflow-y-auto pr-1">
            <li
              v-for="issue in ws.validationReport.autoIssues"
              :key="issue.id"
              class="flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3"
            >
              <div class="min-w-0 text-xs">
                <p class="font-bold text-slate-800">
                  {{ tr(DATASET_SCHEMAS[issue.table].titleTh, DATASET_SCHEMAS[issue.table].titleEn) }}
                  • {{ tr(`แถว ${issue.row + 1}`, `Row ${issue.row + 1}`) }}
                  • <span class="font-mono">{{ issue.field }}</span>
                </p>
                <p class="mt-0.5 text-slate-600">{{ tr(issue.messageTh, issue.messageEn) }}</p>
                <p v-if="issue.suggestedValue !== null" class="mt-1 font-mono text-[11px]">
                  <span class="rounded bg-red-50 px-1.5 py-0.5 text-red-700 line-through">{{ issue.currentValue || '""' }}</span>
                  →
                  <span class="rounded bg-emerald-100 px-1.5 py-0.5 font-bold text-emerald-800">{{ issue.suggestedValue }}</span>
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

        <!-- Manual Review List -->
        <div class="card">
          <p class="section-label text-amber-700">{{ tr('ต้องตรวจสอบด้วยตนเอง', 'MANUAL REVIEW ONLY') }}</p>
          <h2 class="mt-0.5 text-base font-bold">
            {{ tr(`จุดที่ระบบห้ามเดา (${ws.validationReport.manualCount})`, `Never Auto-Guessed (${ws.validationReport.manualCount})`) }}
          </h2>

          <p v-if="ws.validationReport.manualCount === 0" class="mt-3 flex items-center gap-2 text-xs font-semibold text-primary-700">
            <CheckCircle2 class="size-4" />
            <span>{{ tr('ไม่พบข้อผิดพลาดที่ต้องแก้ไขด้วยตนเอง', 'No manual review issues detected.') }}</span>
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
                    {{ tr(DATASET_SCHEMAS[issue.table].titleTh, DATASET_SCHEMAS[issue.table].titleEn) }}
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
                {{ tr('ไปที่ช่องนี้', 'Jump') }}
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
          <div class="icon-tile !bg-white">
            <CheckCircle2 class="size-5" />
          </div>
          <div>
            <p class="text-sm font-bold text-emerald-950">
              {{ tr('ข้อมูลทั้ง 6 ตารางผ่านการตรวจสอบ 100% ไม่มีข้อผิดพลาด', 'All 6 datasets passed validation with 0 errors') }}
            </p>
            <p class="text-xs text-slate-600">
              {{ tr('สามารถดาวน์โหลด Cleaned ZIP หรือไปขั้นตั้งค่าและจัดตารางเรียนได้เลย', 'Download Cleaned ZIP or continue to Configure & Generate.') }}
            </p>
          </div>
        </div>
        <button type="button" class="btn" @click="router.push('/generate')">
          <span>{{ tr('ไปหน้าจัดตารางเรียน', 'Go to Generate') }}</span>
          <ArrowRight class="size-4" />
        </button>
      </section>

      <!-- Inline Editable Dataset Table -->
      <section class="card mt-5">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="key in DATASET_ORDER"
              :key="key"
              type="button"
              class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors"
              :class="
                activeTab === key
                  ? 'border-primary-700 bg-primary-700 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              "
              @click="activeTab = key"
            >
              <span>{{ tr(DATASET_SCHEMAS[key].titleTh, DATASET_SCHEMAS[key].titleEn) }}</span>
              <span
                v-if="(ws.validationReport.byTable[key]?.length || 0) > 0"
                class="rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                :class="activeTab === key ? 'bg-white/25 text-white' : 'bg-amber-100 text-amber-800'"
              >
                {{ ws.validationReport.byTable[key].length }}
              </span>
            </button>
          </div>

          <button
            type="button"
            class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
            @click="ws.addEmptyRow(activeTab)"
          >
            <Plus class="size-3.5" />
            <span>{{ tr('เพิ่มแถว', 'Add Row') }}</span>
          </button>
        </div>

        <div class="mt-4 overflow-x-auto rounded-xl border border-slate-200">
          <table class="w-full border-collapse text-left text-xs font-table">
            <thead class="bg-slate-50 text-slate-600">
              <tr>
                <th class="w-12 border-b border-slate-200 px-3 py-2.5 font-semibold">#</th>
                <th
                  v-for="col in activeSchema.columns"
                  :key="col"
                  class="border-b border-slate-200 px-3 py-2.5 font-semibold"
                >
                  <div>{{ col }}</div>
                  <div class="font-sans text-[10px] font-normal text-slate-500">
                    {{ tr(activeSchema.columnLabels[col].th, activeSchema.columnLabels[col].en) }}
                  </div>
                </th>
                <th class="w-12 border-b border-slate-200 px-3 py-2.5 text-right font-semibold">
                  {{ tr('ลบ', 'Del') }}
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr v-if="activeRows.length === 0">
                <td :colspan="activeSchema.columns.length + 2" class="px-4 py-8 text-center text-slate-500">
                  {{ tr('ยังไม่มีข้อมูลในตารางนี้', 'No rows in this table yet.') }}
                </td>
              </tr>
              <tr v-for="(row, rIdx) in activeRows" :key="rIdx" class="hover:bg-slate-50/70">
                <td class="px-3 py-2 font-mono text-slate-400">{{ rIdx + 1 }}</td>
                <td v-for="col in activeSchema.columns" :key="col" class="px-2 py-1.5">
                  <input
                    type="text"
                    :value="row[col]"
                    :aria-label="`${activeTab} row ${rIdx + 1} ${col}`"
                    class="w-full min-w-[92px] rounded-lg border px-2 py-1.5 text-xs transition-colors"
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
                <td class="px-2 py-1.5 text-right">
                  <button
                    type="button"
                    class="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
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

      <!-- Cleansing Audit Log Toggle -->
      <section class="card mt-5">
        <div class="flex items-center justify-between gap-3">
          <div class="flex items-center gap-2.5">
            <History class="size-4 text-primary-700" />
            <h2 class="text-sm font-bold">
              {{ tr(`บันทึกการทำความสะอาดข้อมูล (CLEANSING_LOG • ${ws.cleansingLog.length} รายการ)`, `Cleansing Audit Log (${ws.cleansingLog.length} entries)`) }}
            </h2>
          </div>
          <button
            type="button"
            class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
            @click="showAuditLog = !showAuditLog"
          >
            {{ showAuditLog ? tr('ซ่อนบันทึก', 'Hide Log') : tr('แสดงบันทึก', 'Show Log') }}
          </button>
        </div>

        <div v-if="showAuditLog" class="mt-4 overflow-x-auto rounded-xl border border-slate-200">
          <table class="w-full border-collapse text-left text-xs font-table">
            <thead class="bg-slate-50 text-slate-600">
              <tr>
                <th class="border-b border-slate-200 px-3 py-2">{{ tr('แหล่งที่มา', 'Source') }}</th>
                <th class="border-b border-slate-200 px-3 py-2">{{ tr('ตาราง', 'Table') }}</th>
                <th class="border-b border-slate-200 px-3 py-2">{{ tr('แถว/คอลัมน์', 'Row / Field') }}</th>
                <th class="border-b border-slate-200 px-3 py-2">{{ tr('เดิม', 'Before') }}</th>
                <th class="border-b border-slate-200 px-3 py-2">{{ tr('ใหม่', 'After') }}</th>
                <th class="border-b border-slate-200 px-3 py-2">{{ tr('เหตุผล', 'Reason') }}</th>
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
                <td class="px-3 py-2 font-mono">{{ entry.table }}</td>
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
                ? tr('ข้อมูลสมบูรณ์พร้อมจัดตารางเรียนแล้ว', 'Data is clean and ready for scheduling')
                : tr('กรุณาแก้ไขรายการที่เหลือให้ครบก่อนจัดตาราง', 'Resolve remaining validation issues before generating')
            }}
          </p>
          <p class="text-xs text-slate-600">
            {{
              tr(
                `ตารางครบ ${ws.loadedDatasetCount}/${DATASET_ORDER.length} • คงเหลือปัญหา ${ws.validationReport.totalCount} รายการ`,
                `Datasets ${ws.loadedDatasetCount}/${DATASET_ORDER.length} • Remaining issues: ${ws.validationReport.totalCount}`,
              )
            }}
          </p>
        </div>

        <button
          type="button"
          class="btn"
          :disabled="!ws.isReadyToGenerate"
          @click="router.push('/generate')"
        >
          <span>{{ tr('ถัดไป: ตั้งค่าและประมวลผล', 'Next: Configure & Generate') }}</span>
          <ArrowRight class="size-4" />
        </button>
      </div>
    </template>

    <ActionModal ref="modalRef" />
  </div>
</template>
