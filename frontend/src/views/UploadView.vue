<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Circle,
  Cloud,
  Eye,
  HardDrive,
  Loader2,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-vue-next'
import CsvFileUploader from '../components/CsvFileUploader.vue'
import SampleFilesModal from '../components/SampleFilesModal.vue'
import WorkspaceBackup from '../components/WorkspaceBackup.vue'
import { detectDatasetType, mapRowsToSchema, parseCsvText } from '../lib/csv'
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
const showBackup = ref(false)

const singleFileInput = ref(null)
const pendingSingleKey = ref(null)

const uploadFeedback = ref([])
const sampleModal = ref(null)
const modalRef = ref(null)

const summary = computed(() => ws.validationReport.summary)
const progressPct = computed(() =>
  Math.round((ws.loadedDatasetCount / DATASET_ORDER.length) * 100),
)

async function importFiles(fileList, onProgress = null, forcedKey = null) {
  const files = Array.from(fileList || [])
  if (files.length === 0) return { okCount: 0, failCount: 0 }

  const results = []
  let okCount = 0
  let failCount = 0

  for (let idx = 0; idx < files.length; idx += 1) {
    const file = files[idx]
    try {
      const text = await file.text()
      const { headers, rows } = parseCsvText(text)
      const detected = forcedKey || detectDatasetType(headers, file.name)
      if (!detected) {
        failCount += 1
        results.push({
          ok: false,
          message: tr(
            `ไม่รู้จักโครงสร้างหัวตารางของ "${file.name}" (พบคอลัมน์: ${headers.join(', ') || 'ว่าง'})`,
            `Unrecognized CSV headers in "${file.name}" (found: ${headers.join(', ') || 'empty'})`,
          ),
        })
      } else {
        const normalized = mapRowsToSchema(detected, rows)
        ws.setTableRows(detected, normalized, file.name)
        const schema = DATASET_SCHEMAS[detected]
        okCount += 1
        results.push({
          ok: true,
          message: tr(
            `นำเข้า "${file.name}" → ${schema.fileName} (${normalized.length} แถว) สำเร็จ`,
            `Imported "${file.name}" → ${schema.fileName} (${normalized.length} rows)`,
          ),
        })
      }
    } catch {
      failCount += 1
      results.push({
        ok: false,
        message: tr(`อ่านไฟล์ "${file.name}" ไม่สำเร็จ`, `Failed to read "${file.name}"`),
      })
    }
    onProgress?.(((idx + 1) / files.length) * 90)
  }

  uploadFeedback.value = results.filter((r) => !r.ok)
  return { okCount, failCount }
}

function triggerSingleUpload(key) {
  pendingSingleKey.value = key
  singleFileInput.value?.click()
}

function handleSinglePick(event) {
  const key = pendingSingleKey.value
  pendingSingleKey.value = null
  if (key) importFiles(event.target.files, null, key)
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
      'ต้องการล้างข้อมูลทั้ง 7 ไฟล์และผลตารางเรียนปัจจุบันทั้งหมดใช่หรือไม่? (ใช้เมื่อต้องการเริ่มต้นนำเข้าชุดข้อมูลใหม่)',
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
  document.removeEventListener('click', handleDocumentClick)
  document.removeEventListener('keydown', handleDocumentKeydown)
})
</script>

<template>
  <div class="upload-stage flex min-h-[calc(100dvh-6rem)] flex-col items-center justify-center py-4">
    <!-- Centered Main Uploader Card -->
    <section class="upload-main-card w-full max-w-2xl rounded-3xl border border-slate-200/90 bg-white p-6 shadow-xl sm:p-9 animate-fade-in">
      <!-- Centered Title + Sample Dropdown -->
      <div class="text-center">
        <h1 class="text-2xl font-bold tracking-tight sm:text-3xl">
          {{ tr('นำเข้าไฟล์ข้อมูลตารางเรียน', 'Upload CSV Files') }}
        </h1>
        <p class="mt-1.5 text-xs text-slate-500 sm:text-sm">
          {{
            tr(
              'อัปโหลดไฟล์ CSV ทั้ง 7 ตาราง หรือเลือกโหลดชุดข้อมูลตัวอย่างเพื่อเริ่มต้นใช้งานทันที',
              'Upload all 7 CSV datasets or pick a ready-made sample dataset to get started right away.',
            )
          }}
        </p>

        <!-- Sample Dataset Dropdown Pill -->
        <div class="mt-4 flex flex-wrap items-center justify-center gap-2">
          <div ref="sampleMenuRef" class="relative">
            <button
              type="button"
              class="sample-trigger-btn inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-4 py-1.5 text-xs font-bold text-primary-800 shadow-2xs transition-all hover:border-primary-600 hover:bg-emerald-100"
              :disabled="loadingBackendSample"
              :aria-expanded="sampleMenuOpen"
              aria-haspopup="menu"
              @click="sampleMenuOpen = !sampleMenuOpen"
            >
              <Loader2 v-if="loadingBackendSample" class="size-3.5 animate-spin" />
              <Sparkles v-else class="size-3.5 text-primary-700" />
              <span>{{ tr('ชุดข้อมูลตัวอย่าง', 'Sample Datasets') }}</span>
              <ChevronDown
                class="size-3.5 transition-transform duration-200"
                :class="sampleMenuOpen ? 'rotate-180' : ''"
              />
            </button>

            <div
              v-if="sampleMenuOpen"
              role="menu"
              class="sample-dropdown-menu absolute left-1/2 z-30 mt-2 w-72 -translate-x-1/2 rounded-2xl border border-slate-200 bg-white p-1.5 text-left shadow-xl"
            >
              <p class="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                {{ tr('เลือกขนาดชุดข้อมูลตัวอย่าง', 'Choose Sample Size') }}
              </p>

              <button
                type="button"
                role="menuitem"
                class="sample-dropdown-item flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-emerald-50"
                @click="handleLoadSample({ size: 'small' })"
              >
                <div>
                  <p class="text-sm font-bold text-slate-800">{{ tr('ชุดเล็ก', 'Small Sample') }}</p>
                  <p class="text-[11px] text-slate-500">{{ tr('3 กลุ่ม • 8 ครู • 4 ห้อง • 10 วิชา', '3 groups • 8 teachers • 4 rooms') }}</p>
                </div>
                <span class="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">S</span>
              </button>

              <button
                type="button"
                role="menuitem"
                class="sample-dropdown-item flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-emerald-50"
                @click="handleLoadSample({ size: 'medium' })"
              >
                <div>
                  <p class="text-sm font-bold text-slate-800">{{ tr('ชุดกลาง', 'Medium Sample') }}</p>
                  <p class="text-[11px] text-slate-500">{{ tr('6 กลุ่ม • 16 ครู • 8 ห้อง • 16 วิชา', '6 groups • 16 teachers • 8 rooms') }}</p>
                </div>
                <span class="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">M</span>
              </button>

              <button
                type="button"
                role="menuitem"
                class="sample-dropdown-item flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-emerald-50"
                @click="handleLoadSample({ size: 'large' })"
              >
                <div>
                  <p class="text-sm font-bold text-slate-800">{{ tr('ชุดใหญ่', 'Large Sample') }}</p>
                  <p class="text-[11px] text-slate-500">{{ tr('12 กลุ่ม • 28 ครู • 14 ห้อง • 24 วิชา', '12 groups • 28 teachers • 14 rooms') }}</p>
                </div>
                <span class="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">L</span>
              </button>

              <template v-if="auth.backendOnline">
                <div class="my-1.5 border-t border-slate-100" />
                <button
                  type="button"
                  role="menuitem"
                  class="sample-dropdown-item flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-emerald-50"
                  @click="handleLoadBackendSample('data_a')"
                >
                  <div>
                    <p class="flex items-center gap-1.5 text-sm font-bold text-primary-700">
                      <Cloud class="size-3.5" />
                      <span>{{ tr('ชุดข้อมูลตัวอย่างชุดเต็ม', 'Full Realistic Sample') }}</span>
                    </p>
                    <p class="text-[11px] text-slate-500">{{ tr('ข้อมูลจำลองสถานศึกษาแบบครบชุด', 'Complete realistic school dataset') }}</p>
                  </div>
                </button>
              </template>
            </div>
          </div>

          <button
            type="button"
            class="backup-toggle-btn inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-100"
            @click="showBackup = !showBackup"
          >
            <HardDrive class="size-3.5" />
            <span>{{ tr('สำรอง / กู้คืน (.json)', 'Backup / Restore') }}</span>
          </button>
        </div>
      </div>

      <!-- Embedded Dropzone + File Pills + Progress + Upload Button + Toast -->
      <div class="mt-6">
        <CsvFileUploader
          embedded
          :has-loaded-data="ws.loadedDatasetCount > 0"
          :on-import-files="importFiles"
          @clear-all="handleClearAll"
        />
      </div>

      <input ref="singleFileInput" type="file" accept=".csv,text/csv" class="hidden" @change="handleSinglePick" />

      <!-- Error Feedback Only (Success uses Floating Toast) -->
      <div v-if="uploadFeedback.length > 0" class="mt-4 space-y-1.5">
        <div
          v-for="(item, idx) in uploadFeedback"
          :key="idx"
          class="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
        >
          {{ item.message }}
        </div>
      </div>

      <!-- Compact 7-Table Readiness Checklist inside the card -->
      <div class="mt-6 border-t border-slate-100 pt-5">
        <div class="flex items-center justify-between gap-2 text-xs">
          <span class="font-bold text-slate-700">
            {{ tr(`สถานะไฟล์ทั้ง 7 ตาราง (${ws.loadedDatasetCount} / ${DATASET_ORDER.length})`, `7 Required Tables (${ws.loadedDatasetCount} / ${DATASET_ORDER.length})`) }}
          </span>
          <span
            v-if="ws.loadedDatasetCount > 0"
            class="font-medium text-slate-500"
          >
            {{
              tr(
                `${summary.totalRequiredPeriods} คาบ • ${summary.counts.student_group} กลุ่ม • ${summary.counts.teacher} ครู • ${summary.counts.room} ห้อง`,
                `${summary.totalRequiredPeriods} periods • ${summary.counts.student_group} groups • ${summary.counts.teacher} teachers • ${summary.counts.room} rooms`,
              )
            }}
          </span>
        </div>

        <div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            class="h-full rounded-full bg-primary-600 transition-all duration-300"
            :style="{ width: `${progressPct}%` }"
          />
        </div>

        <div class="mt-3.5 grid gap-2 sm:grid-cols-2">
          <div
            v-for="key in DATASET_ORDER"
            :key="key"
            class="compact-file-item flex items-center justify-between gap-2 rounded-xl border px-3 py-2 transition-colors"
            :class="
              ws.datasetCounts[key] > 0
                ? 'compact-file-loaded border-emerald-200 bg-emerald-50/65'
                : 'compact-file-empty border-slate-200 bg-slate-50/70'
            "
          >
            <button
              type="button"
              class="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
              :title="tr('คลิกเพื่ออัปโหลดหรือเปลี่ยนไฟล์นี้', 'Click to upload or replace this file')"
              @click="triggerSingleUpload(key)"
            >
              <CheckCircle2 v-if="ws.datasetCounts[key] > 0" class="size-4 shrink-0 text-primary-700" />
              <Circle v-else class="size-4 shrink-0 text-slate-300" />
              <div class="min-w-0">
                <p class="truncate font-mono text-xs font-bold text-slate-800">
                  {{ DATASET_SCHEMAS[key].fileName }}
                </p>
                <p class="truncate text-[11px] text-slate-500">
                  {{ tr(DATASET_SCHEMAS[key].titleTh, DATASET_SCHEMAS[key].titleEn) }}
                  <span v-if="ws.datasetCounts[key] > 0" class="font-semibold text-primary-700">
                    • {{ tr(`${ws.datasetCounts[key]} แถว`, `${ws.datasetCounts[key]} rows`) }}
                  </span>
                </p>
              </div>
            </button>

            <div class="flex shrink-0 items-center gap-1">
              <button
                type="button"
                class="compact-action-btn inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:border-primary-600 hover:bg-emerald-50 hover:text-primary-700"
                :aria-label="tr(`อัปโหลด ${DATASET_SCHEMAS[key].fileName}`, `Upload ${DATASET_SCHEMAS[key].fileName}`)"
                :title="ws.datasetCounts[key] > 0 ? tr('เปลี่ยนไฟล์', 'Replace') : tr('อัปโหลด', 'Upload')"
                @click="triggerSingleUpload(key)"
              >
                <UploadCloud class="size-3.5" />
              </button>
              <button
                type="button"
                class="compact-sample-btn inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 transition-colors hover:border-primary-700 hover:bg-primary-700 hover:text-white"
                :aria-label="tr(`ดูตัวอย่าง ${DATASET_SCHEMAS[key].fileName}`, `Preview ${DATASET_SCHEMAS[key].fileName}`)"
                :title="tr('ดูตัวอย่างโครงสร้างไฟล์', 'Preview schema & sample')"
                @click="sampleModal?.open(key)"
              >
                <Eye class="size-3.5" />
              </button>
              <button
                v-if="ws.datasetCounts[key] > 0"
                type="button"
                class="compact-delete-btn inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-600 transition-colors hover:border-rose-600 hover:bg-rose-600 hover:text-white"
                :aria-label="tr(`ล้าง ${DATASET_SCHEMAS[key].fileName}`, `Clear ${DATASET_SCHEMAS[key].fileName}`)"
                :title="tr('ล้างข้อมูลตารางนี้', 'Clear table')"
                @click="handleClearTable(key)"
              >
                <Trash2 class="size-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Next Step CTA -->
      <div v-if="ws.loadedDatasetCount > 0" class="mt-6 border-t border-slate-100 pt-5">
        <button
          type="button"
          class="btn min-h-11 w-full rounded-xl text-sm shadow-sm"
          @click="router.push('/validate')"
        >
          <span>{{ tr('ถัดไป: ตรวจสอบคุณภาพข้อมูล', 'Next: Validate & Clean Data') }}</span>
          <ArrowRight class="size-4" />
        </button>
      </div>
    </section>

    <!-- Collapsible Workspace Backup Panel -->
    <div v-if="showBackup" class="mt-4 w-full max-w-2xl animate-fade-in">
      <WorkspaceBackup />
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

.upload-main-card {
  background: linear-gradient(180deg, #ffffff 0%, #f6fcf9 100%);
  box-shadow: 0 18px 45px -18px rgba(6, 78, 59, 0.16), 0 4px 12px -4px rgba(15, 23, 42, 0.06);
}

:global(:root[data-theme="dark"]) .upload-main-card {
  background: linear-gradient(180deg, #13211e 0%, #101b18 100%);
  border-color: #29423b;
  box-shadow: 0 20px 50px -18px rgba(0, 0, 0, 0.55);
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

:global(:root[data-theme="dark"]) .backup-toggle-btn {
  background-color: #182824;
  border-color: #2e453f;
  color: #cbd5e1;
}

:global(:root[data-theme="dark"]) .backup-toggle-btn:hover {
  background-color: #213631;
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
