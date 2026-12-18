<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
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
import CsvFileUploader from '../components/CsvFileUploader.vue'
import SampleFilesModal from '../components/SampleFilesModal.vue'
import WorkspaceBackup from '../components/WorkspaceBackup.vue'
import { formatLabel, parseUploadBundle, parseUploadTables, uploadError, validateUpload } from '../lib/datasetUpload'
import { downloadExcelTemplate, downloadSampleFile, extractDatasetFiles } from '../services/backendApi'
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

const importError = ref('')
const sampleModal = ref(null)
const modalRef = ref(null)

const summary = computed(() => ws.validationReport.summary)
const progressPct = computed(() =>
  Math.round((ws.loadedDatasetCount / DATASET_ORDER.length) * 100),
)

const importing = ref(false)
const importRequest = new AbortController()
const busy = computed(() => importing.value || loadingBackendSample.value)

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

async function selectFiles(files, forcedKey = null) {
  if (busy.value || !files.length) return
  const useServer = auth.isBackendSession && !forcedKey
  importError.value = validateUpload(files, useServer)
  if (importError.value) return

  const wasComplete = ws.isAllDatasetsLoaded
  importing.value = true
  try {
    let data
    let format = 'CSV'
    if (useServer) {
      const result = await extractDatasetFiles(files, importRequest.signal)
      data = parseUploadBundle(result.files)
      format = result.detectedFormat
    } else {
      const sources = await Promise.all(files.map(async (file) => ({
        key: forcedKey, name: file.name, text: await file.text(),
      })))
      data = parseUploadTables(sources)
    }
    if (importRequest.signal.aborted) return
    ws.importTables(data, format, useServer && files.length === 1 ? files[0].name : '')
    if (ws.isAllDatasetsLoaded && (!wasComplete || !forcedKey)) {
      await router.push('/validate')
    }
  } catch (err) {
    if (err.name !== 'AbortError') importError.value = uploadError(err)
  } finally {
    importing.value = false
  }
}

function triggerSingleUpload(key) {
  pendingSingleKey.value = key
  singleFileInput.value?.click()
}

function handleSinglePick(event) {
  const key = pendingSingleKey.value
  pendingSingleKey.value = null
  if (key) void selectFiles(Array.from(event.target.files || []), key)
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
    importError.value = ''
  }
}

function handleLoadSample({ size, withFormattingDefects = false }) {
  sampleMenuOpen.value = false
  ws.loadSampleData(size, { withFormattingDefects })
  importError.value = ''
}

async function handleLoadBackendSample(sampleId = 'data_a') {
  sampleMenuOpen.value = false
  loadingBackendSample.value = true
  try {
    await ws.loadSampleFromBackend(sampleId, { autoCleanse: false })
    importError.value = ''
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
  importRequest.abort()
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
              'นำเข้าข้อมูลตามไฟล์ต้นฉบับ เมื่อครบ 7 ตาราง ระบบจะเปิดหน้าตรวจสอบให้คุณเลือกว่าจะแก้ไขอะไร',
              'Import the original data. Once all 7 tables are ready, review the data and choose what to fix.',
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

    <input ref="singleFileInput" type="file" accept=".csv,text/csv" class="hidden" @change="handleSinglePick" />

    <p v-if="importError" role="alert" class="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
      {{ importError }}
    </p>

    <!-- Full-Width 7-Table Readiness Grid -->
    <section :inert="busy" class="mt-7 border-t border-slate-200/80 pt-6">
      <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span class="text-sm font-bold text-slate-800">
          <span v-if="ws.datasetFormat" class="status-chip mr-1 bg-emerald-50 text-emerald-800">{{ formatLabel(ws.datasetFormat) }}</span>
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
      <button type="button" class="btn" :disabled="busy" @click="router.push('/validate')">
        <span>{{ tr('ถัดไป: ตรวจสอบคุณภาพข้อมูล', 'Next: Validate & Clean Data') }}</span>
        <ArrowRight class="size-4" />
      </button>
    </div>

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
