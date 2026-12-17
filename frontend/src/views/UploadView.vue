<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { useRouter } from 'vue-router'
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Circle,
  Download,
  Eye,
  Loader2,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-vue-next'
import AutoFixPreviewModal from '../components/AutoFixPreviewModal.vue'
import UploadSummary from '../components/UploadSummary.vue'
import CsvFileUploader from '../components/CsvFileUploader.vue'
import SampleFilesModal from '../components/SampleFilesModal.vue'
import WorkspaceBackup from '../components/WorkspaceBackup.vue'
import { detectDatasetType, mapRowsToSchema, parseCsvText } from '../lib/csv'
import { mapBackendCleansingLog } from '../lib/cleaningPreview'
import { formatLabel, reviewUpload, uploadError, validateUpload } from '../lib/datasetUpload'
import { downloadExcelTemplate, downloadSampleFile, uploadDataset } from '../services/backendApi'
import { tr } from '../lib/preferences'
import { DATASET_ORDER, DATASET_SCHEMAS } from '../lib/schemas'
import { useAuth } from '../stores/auth'
import { useWorkspaceStore } from '../stores/workspace'

const router = useRouter()
const auth = useAuth()
const ws = useWorkspaceStore()

const loadingBackendSample = ref(false)
const sampleMenuOpen = ref(false)
const sampleMenuRef = ref(null)

const singleFileInput = ref(null)
const pendingSingleKey = ref(null)

const uploadFeedback = ref([])
const sampleModal = ref(null)
const modalRef = ref(null)

const summary = computed(() => ws.validationReport.summary)
const progressPct = computed(() =>
  Math.round((ws.loadedDatasetCount / DATASET_ORDER.length) * 100),
)

const checking = ref(false)
const saving = ref(false)
const pending = shallowRef(null)
const savedId = ref('')
const saveError = ref('')
const uploaded = ref(null)
const showHistory = ref(false)
const previewRequest = new AbortController()
const busy = computed(() => checking.value || saving.value || loadingBackendSample.value)
const confirmLabel = computed(() => {
  if (savedId.value) return tr('โหลดข้อมูลที่บันทึกแล้ว', 'Load saved dataset')
  if (!pending.value?.report.ok) return ''
  const count = pending.value.entries.length
  return count
    ? tr(`แก้ไขและบันทึกทั้งหมด (${count})`, `Apply all ${count} changes and save`)
    : tr('ยืนยันนำเข้าและบันทึก', 'Import and save')
})
const samples = computed(() => [
  { id: 'small', label: tr('ชุดเล็ก', 'Small'), detail: tr('3 กลุ่ม · 8 ครู', '3 groups · 8 teachers') },
  { id: 'medium', label: tr('ชุดกลาง', 'Medium'), detail: tr('6 กลุ่ม · 16 ครู', '6 groups · 16 teachers') },
  { id: 'large', label: tr('ชุดใหญ่', 'Large'), detail: tr('12 กลุ่ม · 28 ครู', '12 groups · 28 teachers') },
  ...(auth.backendOnline ? [{ id: 'data_a', label: 'DATA_A', detail: tr('ชุดเต็ม', 'Full dataset') }] : []),
])

async function downloadFile(sampleId, format) {
  sampleMenuOpen.value = false
  try {
    if (sampleId) await downloadSampleFile(sampleId, format)
    else await downloadExcelTemplate()
  } catch {
    await modalRef.value?.notify(tr('ดาวน์โหลดไม่ได้ กรุณาตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง', 'Download failed. Check your connection and try again.'))
  }
}

async function selectFiles(files) {
  if (busy.value || pending.value) return
  uploadFeedback.value = []
  const error = validateUpload(files, auth.isBackendSession)
  if (error) {
    uploadFeedback.value = [{ message: error }]
    return
  }
  checking.value = true
  try {
    if (!auth.isBackendSession) {
      await importCsvFiles(files)
      return
    }
    const report = reviewUpload(await uploadDataset(files, 'preview', { signal: previewRequest.signal }))
    pending.value = { files, report, entries: mapBackendCleansingLog(report.cleansingLog) }
  } catch (err) {
    if (err.name !== 'AbortError') uploadFeedback.value = [{ message: uploadError(err) }]
  } finally {
    checking.value = false
  }
}

function closePreview() {
  pending.value = null
  savedId.value = ''
  saveError.value = ''
}

async function confirmUpload() {
  if (saving.value || !pending.value?.report.ok) return
  saving.value = true
  saveError.value = ''
  const { files, report } = pending.value
  try {
    // Commit returns a summary. If fetching the rows fails, retry only the GET.
    if (!savedId.value) {
      const result = await uploadDataset(files, 'commit')
      savedId.value = result.dataset.id
    }
    const dataset = await ws.loadBackendDatasetById(savedId.value)
    uploaded.value = { id: dataset.id, format: dataset.detectedFormat || report.detectedFormat }
    closePreview()
    void ws.refreshBackendDatasetsList()
  } catch (err) {
    if (!savedId.value && err.code === 'INVALID_DATASET') {
      pending.value = { ...pending.value, report: { ...report, ...err.details, ok: false } }
    }
    saveError.value = savedId.value
      ? tr('บันทึกแล้ว แต่โหลดตารางไม่สำเร็จ กดโหลดอีกครั้งได้โดยไม่ต้องอัปโหลดซ้ำ', 'Dataset saved. Retry loading the rows without uploading again.')
      : uploadError(err)
  } finally {
    saving.value = false
  }
}

async function importCsvFiles(fileList, forcedKey = null) {
  const files = Array.from(fileList || [])
  if (!files.length) return
  uploaded.value = null
  const results = []
  for (const file of files) {
    try {
      const error = validateUpload([file], false)
      if (error) {
        results.push({ message: error })
        continue
      }
      const { headers, rows } = parseCsvText(await file.text())
      const key = forcedKey || detectDatasetType(headers, file.name)
      if (!key || !DATASET_SCHEMAS[key].columns.every((column) => headers.includes(column))) {
        results.push({ message: tr(`หัวคอลัมน์ของ ${file.name} ไม่ตรงกับแม่แบบ CSV`, `Invalid CSV headers in ${file.name}`) })
        continue
      }
      ws.setTableRows(key, mapRowsToSchema(key, rows), file.name)
    } catch {
      results.push({ message: tr(`อ่านไฟล์ ${file.name} ไม่สำเร็จ`, `Failed to read ${file.name}`) })
    }
  }
  uploadFeedback.value = results
}

function triggerSingleUpload(key) {
  pendingSingleKey.value = key
  singleFileInput.value?.click()
}

function handleSinglePick(event) {
  const key = pendingSingleKey.value
  pendingSingleKey.value = null
  if (key && !busy.value) void importCsvFiles(event.target.files, key)
  event.target.value = ''
}

async function handleClearTable(key) {
  const schema = DATASET_SCHEMAS[key]
  const ok = await modalRef.value?.ask(
    tr(`ต้องการล้างข้อมูลไฟล์ "${schema.fileName}" ออกใช่หรือไม่?`, `Clear all rows from "${schema.fileName}"?`),
    tr('ล้างตาราง', 'Clear Table'),
    { title: tr('ยืนยันการล้างข้อมูลตาราง', 'Confirm Clear Table'), tone: 'danger' },
  )
  if (ok) ws.clearTable(key)
}

async function handleClearAll() {
  const ok = await modalRef.value?.ask(
    tr(
      'ต้องการล้างข้อมูลทั้ง 7 ตารางและผลตารางเรียนปัจจุบันทั้งหมดใช่หรือไม่?',
      'Clear all 7 datasets and active schedule? (Use before importing a new dataset)',
    ),
    tr('ล้างข้อมูลทั้งหมด', 'Clear All Data'),
    { title: tr('ยืนยันการล้างข้อมูลทั้งหมด', 'Confirm Reset Workspace'), tone: 'danger' },
  )
  if (ok) {
    ws.clearAllDatasets()
    uploadFeedback.value = []
  }
}

function handleLoadSample({ size, withFormattingDefects = false }) {
  sampleMenuOpen.value = false
  ws.loadSampleData(size, { withFormattingDefects })
  uploadFeedback.value = []
}

async function handleLoadBackendSample(sampleId = 'data_a') {
  sampleMenuOpen.value = false
  loadingBackendSample.value = true
  try {
    await ws.loadSampleFromBackend(sampleId, { autoCleanse: false })
    uploadFeedback.value = []
  } catch (err) {
    await modalRef.value?.notify(
      err?.message || tr('ไม่สามารถดึงชุดข้อมูลตัวอย่างได้ในขณะนี้', 'Could not load sample dataset right now.'),
      { title: tr('โหลดข้อมูลตัวอย่างไม่สำเร็จ', 'Sample Load Error'), tone: 'error' },
    )
  } finally {
    loadingBackendSample.value = false
  }
}

function handleDocumentClick(event) {
  if (sampleMenuOpen.value && sampleMenuRef.value && !sampleMenuRef.value.contains(event.target)) {
    sampleMenuOpen.value = false
  }
}

function handleDocumentKeydown(event) {
  if (event.key === 'Escape' && sampleMenuOpen.value) {
    sampleMenuOpen.value = false
  }
}

onMounted(() => {
  document.addEventListener('click', handleDocumentClick)
  document.addEventListener('keydown', handleDocumentKeydown)
})

onBeforeUnmount(() => {
  previewRequest.abort()
  document.removeEventListener('click', handleDocumentClick)
  document.removeEventListener('keydown', handleDocumentKeydown)
})
</script>

<template>
  <div class="workspace animate-fade-in">
    <!-- Full-Width Header Bar -->
    <header class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div class="min-w-0">
        <h1 class="text-2xl font-bold tracking-tight sm:text-3xl">
          {{ tr('นำเข้าไฟล์ข้อมูลตารางเรียน', 'Import scheduling data') }}
        </h1>
        <p class="mt-1 text-sm text-slate-600">
          {{
            tr(
              auth.isBackendSession ? 'นำเข้าข้อมูล 7 ตาราง ตรวจผลและพรีวิวสิ่งที่จะแก้ไขก่อนยืนยันบันทึก' : 'นำเข้าข้อมูล 7 ตาราง หรือเลือกชุดข้อมูลตัวอย่าง',
              auth.isBackendSession ? 'Upload seven tables and preview changes before saving.' : 'Import seven tables or open a sample dataset.',
            )
          }}
        </p>
      </div>

      <div class="relative flex flex-wrap items-center gap-2">
        <button
          v-if="auth.backendOnline" type="button" class="btn-ghost" @click="downloadFile()"
        >
          <Download class="size-4" />{{ tr('แม่แบบ Excel', 'Excel template') }}
        </button>
        <div ref="sampleMenuRef" class="sm:relative">
          <button
            type="button"
            class="sample-trigger-btn inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-semibold text-primary-700 hover:border-primary-600 hover:bg-emerald-100"
            :disabled="busy"
            :aria-expanded="sampleMenuOpen"
            @click="sampleMenuOpen = !sampleMenuOpen"
          >
            <Loader2 v-if="loadingBackendSample" class="size-4 animate-spin" />
            <Sparkles v-else class="size-4 text-primary-700" />
            <span>{{ tr('ชุดข้อมูลตัวอย่าง', 'Sample Datasets') }}</span>
            <ChevronDown
              class="size-4 transition-transform duration-200"
              :class="sampleMenuOpen ? 'rotate-180' : ''"
            />
          </button>

          <div
            v-if="sampleMenuOpen"
            class="sample-dropdown-menu absolute top-full left-0 z-30 mt-2 w-80 max-w-[calc(100vw-2.5rem)] rounded-2xl border border-slate-200 bg-white p-1.5 text-left shadow-xl sm:left-auto sm:right-0"
          >
            <p class="px-3 py-2 text-xs font-semibold text-slate-600">
              {{ tr('เลือกชุดเพื่อเปิด หรือดาวน์โหลดไฟล์', 'Open a sample or download a file') }}
            </p>
            <div v-for="sample in samples" :key="sample.id" class="flex items-center gap-1 border-t border-slate-100 py-1">
              <button
                type="button"
                class="sample-dropdown-item min-w-0 flex-1 cursor-pointer rounded-lg px-3 py-2 text-left hover:bg-emerald-50"
                @click="sample.id === 'data_a' ? handleLoadBackendSample() : handleLoadSample({ size: sample.id })"
              >
                <span class="block text-sm font-bold text-slate-800">{{ sample.label }}</span>
                <span class="block text-xs text-slate-600">{{ sample.detail }}</span>
              </button>
              <template v-if="auth.backendOnline">
                <button
                  v-for="format in ['xlsx', 'zip']" :key="format" type="button"
                  class="flex min-h-10 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs font-semibold text-primary-700 hover:bg-emerald-50"
                  :aria-label="tr(`ดาวน์โหลด ${sample.label} ${format}`, `Download ${sample.label} ${format}`)"
                  @click="downloadFile(sample.id, format)"
                >
                  <Download class="size-3.5" />{{ format.toUpperCase() }}
                </button>
              </template>
            </div>
          </div>
        </div>

        <button
          v-if="ws.loadedDatasetCount > 0"
          type="button"
          class="header-reset-btn inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-bold text-rose-600 transition-all hover:border-rose-600 hover:bg-rose-600 hover:text-white"
          :disabled="busy" @click="handleClearAll"
        >
          <Trash2 class="size-4" />
          <span>{{ tr('ล้างข้อมูลทั้งหมด', 'Reset All') }}</span>
        </button>
      </div>
    </header>

    <CsvFileUploader :online="auth.isBackendSession" :busy="busy" @select="selectFiles" />

    <div
      v-if="uploaded && ws.backendDatasetId === uploaded.id && !ws.backendDatasetDirty"
      class="mt-4 flex flex-wrap items-center gap-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
      role="status"
    >
      <CheckCircle2 class="size-5" />
      <strong>{{ tr('บันทึกและนำเข้าข้อมูลแล้ว', 'Saved and imported') }}</strong>
      <span class="status-chip bg-emerald-100" :title="uploaded.format">{{ formatLabel(uploaded.format) }}</span>
      <button
        v-if="ws.cleansingLog.length" type="button" class="ml-auto cursor-pointer font-semibold underline underline-offset-4"
        @click="showHistory = true"
      >
        {{ tr(`ดูสิ่งที่แก้ไข (${ws.cleansingLog.length})`, `Review changes (${ws.cleansingLog.length})`) }}
      </button>
    </div>

    <input ref="singleFileInput" type="file" accept=".csv,text/csv" class="hidden" @change="handleSinglePick" />

    <div v-if="uploadFeedback.length > 0" role="alert" class="mt-4 space-y-1.5">
      <div
        v-for="(item, idx) in uploadFeedback"
        :key="idx"
        class="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
      >
        {{ item.message }}
      </div>
    </div>

    <!-- Full-Width 7-Table Readiness Grid -->
    <section :inert="busy" class="mt-7 border-t border-slate-200/80 pt-6">
      <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span class="text-sm font-bold text-slate-800">
          {{ tr(`สถานะทั้ง 7 ตาราง (${ws.loadedDatasetCount} / ${DATASET_ORDER.length})`, `7 Required Tables (${ws.loadedDatasetCount} / ${DATASET_ORDER.length})`) }}
        </span>
        <span
          v-if="ws.loadedDatasetCount > 0"
          class="font-medium text-slate-600"
        >
          {{
            tr(
              `${summary.totalRequiredPeriods} คาบ • ${summary.counts.student_group} กลุ่ม • ${summary.counts.teacher} ครู • ${summary.counts.room} ห้อง`,
              `${summary.totalRequiredPeriods} periods • ${summary.counts.student_group} groups • ${summary.counts.teacher} teachers • ${summary.counts.room} rooms`,
            )
          }}
        </span>
      </div>

      <div class="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-200/80">
        <div
          class="h-full rounded-full bg-primary-600 transition-all duration-300"
          :style="{ width: `${progressPct}%` }"
        />
      </div>

      <div class="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        <div
          v-for="key in DATASET_ORDER"
          :key="key"
          class="compact-file-item flex items-center justify-between gap-2.5 rounded-2xl border px-4 py-3 transition-all hover:shadow-xs"
          :class="
            ws.datasetCounts[key] > 0
              ? 'compact-file-loaded border-emerald-200 bg-emerald-50/75'
              : 'compact-file-empty border-slate-200/90 bg-white'
          "
        >
          <button
            type="button"
            class="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
            :title="tr('คลิกเพื่ออัปโหลดหรือเปลี่ยนไฟล์นี้', 'Click to upload or replace this file')"
            @click="triggerSingleUpload(key)"
          >
            <CheckCircle2 v-if="ws.datasetCounts[key] > 0" class="size-4.5 shrink-0 text-primary-700" />
            <Circle v-else class="size-4.5 shrink-0 text-slate-300" />
            <div class="min-w-0">
              <p class="truncate font-mono text-xs font-bold text-slate-800">
                {{ DATASET_SCHEMAS[key].fileName }}
              </p>
              <p class="truncate text-xs text-slate-500">
                {{ tr(DATASET_SCHEMAS[key].titleTh, DATASET_SCHEMAS[key].titleEn) }}
                <span v-if="ws.datasetCounts[key] > 0" class="font-semibold text-primary-700">
                  • {{ tr(`${ws.datasetCounts[key]} แถว`, `${ws.datasetCounts[key]} rows`) }}
                </span>
              </p>
            </div>
          </button>

          <div class="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              class="compact-action-btn inline-flex size-8 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition-colors hover:border-primary-600 hover:bg-emerald-50 hover:text-primary-700"
              :aria-label="tr(`อัปโหลด ${DATASET_SCHEMAS[key].fileName}`, `Upload ${DATASET_SCHEMAS[key].fileName}`)"
              :title="ws.datasetCounts[key] > 0 ? tr('เปลี่ยนไฟล์', 'Replace') : tr('อัปโหลด', 'Upload')"
              @click="triggerSingleUpload(key)"
            >
              <UploadCloud class="size-4" />
            </button>
            <button
              type="button"
              class="compact-sample-btn inline-flex size-8 cursor-pointer items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 transition-colors hover:border-primary-700 hover:bg-primary-700 hover:text-white"
              :aria-label="tr(`ดูตัวอย่าง ${DATASET_SCHEMAS[key].fileName}`, `Preview ${DATASET_SCHEMAS[key].fileName}`)"
              :title="tr('ดูตัวอย่างโครงสร้างไฟล์', 'Preview schema & sample')"
              @click="sampleModal?.open(key)"
            >
              <Eye class="size-4" />
            </button>
            <button
              v-if="ws.datasetCounts[key] > 0"
              type="button"
              class="compact-delete-btn inline-flex size-8 cursor-pointer items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600 transition-colors hover:border-rose-600 hover:bg-rose-600 hover:text-white"
              :aria-label="tr(`ล้าง ${DATASET_SCHEMAS[key].fileName}`, `Clear ${DATASET_SCHEMAS[key].fileName}`)"
              :title="tr('ล้างข้อมูลตารางนี้', 'Clear table')"
              @click="handleClearTable(key)"
            >
              <Trash2 class="size-4" />
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- Workspace Backup / Restore (Always Visible) -->
    <div :inert="busy" class="mt-6">
      <WorkspaceBackup />
    </div>

    <!-- Full-Width Bottom Action Bar -->
    <div v-if="ws.loadedDatasetCount > 0" class="action-bar mt-6">
      <div>
        <p class="text-sm font-bold text-slate-800">
          {{ tr(`นำเข้าแล้ว ${ws.loadedDatasetCount} / ${DATASET_ORDER.length} ตาราง`, `Loaded ${ws.loadedDatasetCount} / ${DATASET_ORDER.length} tables`) }}
        </p>
        <p class="text-xs text-slate-600">
          {{
            ws.isAllDatasetsLoaded
              ? tr('ครบทั้ง 7 ตารางแล้ว พร้อมตรวจสอบคุณภาพข้อมูล', 'All 7 tables loaded. Ready to validate & clean.')
              : tr('สามารถไปตรวจข้อมูลที่นำเข้าแล้ว หรืออัปโหลดไฟล์ที่เหลือเพิ่มเติมได้', 'Proceed to validate loaded files or upload the remaining ones.')
          }}
        </p>
      </div>
      <button type="button" class="btn" @click="router.push('/validate')">
        <span>{{ tr('ถัดไป: ตรวจสอบคุณภาพข้อมูล', 'Next: Validate & Clean Data') }}</span>
        <ArrowRight class="size-4" />
      </button>
    </div>

    <AutoFixPreviewModal
      v-if="pending"
      :title="tr('ตรวจสอบก่อนนำเข้า', 'Review import')"
      :entries="pending.entries"
      :confirm-label="confirmLabel"
      :error="saveError"
      :busy="saving"
      @confirm="confirmUpload"
      @close="closePreview"
    >
      <UploadSummary :report="pending.report" :files="pending.files" :replaces-data="ws.loadedDatasetCount > 0 || ws.hasSchedule" />
    </AutoFixPreviewModal>
    <AutoFixPreviewModal
      v-if="showHistory"
      :title="tr('ประวัติการแก้ไขเมื่อนำเข้า', 'Import changes')"
      :entries="ws.cleansingLog"
      @close="showHistory = false"
    />
    <SampleFilesModal ref="sampleModal" @load-sample="handleLoadSample" />
    <ActionModal ref="modalRef" />
  </div>
</template>

<style scoped>
@keyframes fade-in {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.animate-fade-in {
  animation: fade-in 0.35s ease;
}

:global(:root[data-theme="dark"]) .sample-trigger-btn {
  background-color: rgba(16, 185, 129, 0.16);
  border-color: rgba(52, 211, 153, 0.42);
  color: #6ee7b7;
}

:global(:root[data-theme="dark"]) .sample-trigger-btn:hover {
  background-color: rgba(16, 185, 129, 0.24);
  border-color: #34d399;
}

:global(:root[data-theme="dark"]) .header-reset-btn {
  background-color: rgba(244, 63, 94, 0.16);
  border-color: rgba(251, 113, 133, 0.4);
  color: #fda4af;
}

:global(:root[data-theme="dark"]) .header-reset-btn:hover {
  background-color: #e11d48;
  border-color: #f43f5e;
  color: #ffffff;
}

:global(:root[data-theme="dark"]) .sample-dropdown-menu {
  background-color: #13211e;
  border-color: #2d463f;
}

:global(:root[data-theme="dark"]) .sample-dropdown-item:hover {
  background-color: rgba(16, 185, 129, 0.16);
}

:global(:root[data-theme="dark"]) .compact-file-loaded {
  background-color: rgba(16, 185, 129, 0.12);
  border-color: rgba(52, 211, 153, 0.35);
}

:global(:root[data-theme="dark"]) .compact-file-empty {
  background-color: #152320;
  border-color: #2a403a;
}

:global(:root[data-theme="dark"]) .compact-action-btn {
  background-color: #182925;
  border-color: #334f47;
  color: #cbd5e1;
}

:global(:root[data-theme="dark"]) .compact-action-btn:hover {
  background-color: #213832;
  border-color: #34d399;
  color: #ffffff;
}

:global(:root[data-theme="dark"]) .compact-sample-btn {
  background-color: rgba(16, 185, 129, 0.16);
  border-color: rgba(52, 211, 153, 0.4);
  color: #6ee7b7;
}

:global(:root[data-theme="dark"]) .compact-sample-btn:hover {
  background-color: #059669;
  border-color: #10b981;
  color: #ffffff;
}

:global(:root[data-theme="dark"]) .compact-delete-btn {
  background-color: rgba(244, 63, 94, 0.16);
  border-color: rgba(251, 113, 133, 0.4);
  color: #fda4af;
}

:global(:root[data-theme="dark"]) .compact-delete-btn:hover {
  background-color: #e11d48;
  border-color: #f43f5e;
  color: #ffffff;
}
</style>
