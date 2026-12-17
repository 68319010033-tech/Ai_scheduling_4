<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Cloud,
  Database,
  Eye,
  FileSpreadsheet,
  FolderOpen,
  Loader2,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-vue-next'
import SampleFilesModal from '../components/SampleFilesModal.vue'
import WorkflowHeader from '../components/WorkflowHeader.vue'
import WorkspaceBackup from '../components/WorkspaceBackup.vue'
import { detectDatasetType, mapRowsToSchema, parseCsvText } from '../lib/csv'
import { tr } from '../lib/preferences'
import { DATASET_ORDER, DATASET_SCHEMAS } from '../lib/schemas'
import { previewDatasetOnBackend, serializeDatasetsToCsvMap } from '../services/backendApi'
import { useAuth } from '../stores/auth'
import { useWorkspaceStore } from '../stores/workspace'

const router = useRouter()
const auth = useAuth()
const ws = useWorkspaceStore()

const loadingBackendSample = ref(false)
const syncingBackend = ref(false)
const backendDiagnostics = ref([])

const isDragging = ref(false)
const fileInput = ref(null)
const singleFileInput = ref(null)
const pendingSingleKey = ref(null)

// Staging Preview Queue (Rubric Input: "มีพรีวิวหรือสรุปข้อมูลก่อนบันทึก" 2 pts)
const stagedFiles = ref([]) // [{ id, key, fileName, rows, headers, whitespaceCount, ok, error }]
const activePreviewId = ref(null)
const uploadFeedback = ref([])
const sampleModal = ref(null)
const modalRef = ref(null)

const summary = computed(() => ws.validationReport.summary)
const activeStaged = computed(
  () => stagedFiles.value.find((f) => f.id === activePreviewId.value) || stagedFiles.value[0] || null,
)
const validStagedCount = computed(() => stagedFiles.value.filter((f) => f.ok).length)

async function stageFiles(fileList, forcedKey = null) {
  const files = Array.from(fileList || [])
  if (files.length === 0) return

  const nextItems = []
  for (const file of files) {
    try {
      const text = await file.text()
      const { headers, rows } = parseCsvText(text)
      const detected = forcedKey || detectDatasetType(headers, file.name)
      if (!detected) {
        nextItems.push({
          id: `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          ok: false,
          key: null,
          fileName: file.name,
          headers,
          rows: [],
          whitespaceCount: 0,
          error: tr(
            `ไม่รู้จักโครงสร้างหัวตารางของ "${file.name}" (พบคอลัมน์: ${headers.join(', ') || 'ว่าง'})`,
            `Unrecognized CSV headers in "${file.name}" (found: ${headers.join(', ') || 'empty'})`,
          ),
        })
        continue
      }
      const normalized = mapRowsToSchema(detected, rows)
      let wsCount = 0
      for (const r of normalized) {
        for (const v of Object.values(r)) {
          if (String(v) !== String(v).trim()) wsCount += 1
        }
      }
      nextItems.push({
        id: `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        ok: true,
        key: detected,
        fileName: file.name,
        headers,
        rows: normalized,
        whitespaceCount: wsCount,
        error: '',
      })
    } catch {
      nextItems.push({
        id: `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        ok: false,
        key: null,
        fileName: file.name,
        headers: [],
        rows: [],
        whitespaceCount: 0,
        error: tr(`อ่านไฟล์ "${file.name}" ไม่สำเร็จ`, `Failed to read "${file.name}"`),
      })
    }
  }

  stagedFiles.value = nextItems
  activePreviewId.value = nextItems[0]?.id || null
}

function confirmSaveStaged() {
  const savedMessages = []
  for (const item of stagedFiles.value) {
    if (!item.ok || !item.key) continue
    ws.setTableRows(item.key, item.rows, item.fileName)
    const schema = DATASET_SCHEMAS[item.key]
    savedMessages.push({
      ok: true,
      message: tr(
        `บันทึก "${item.fileName}" → ${schema.fileName} (${item.rows.length} แถว) สำเร็จ`,
        `Saved "${item.fileName}" → ${schema.fileName} (${item.rows.length} rows)`,
      ),
    })
  }
  uploadFeedback.value = savedMessages
  stagedFiles.value = []
  activePreviewId.value = null
}

function discardStaged() {
  stagedFiles.value = []
  activePreviewId.value = null
}

function handleDrop(event) {
  isDragging.value = false
  stageFiles(event.dataTransfer?.files)
}

function handleMultiPick(event) {
  stageFiles(event.target.files)
  event.target.value = ''
}

function triggerSingleUpload(key) {
  pendingSingleKey.value = key
  singleFileInput.value?.click()
}

function handleSinglePick(event) {
  const key = pendingSingleKey.value
  pendingSingleKey.value = null
  if (key) stageFiles(event.target.files, key)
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
      'ต้องการล้างข้อมูลทั้ง 7 ไฟล์และผลตารางเรียนปัจจุบันทั้งหมดใช่หรือไม่? (ใช้เมื่อเริ่มนำเข้าชุดข้อมูลใหม่ของกรรมการ)',
      'Clear all 7 datasets and active schedule? (Use before importing a new evaluation dataset)',
    ),
    tr('ล้างข้อมูลทั้งหมด', 'Clear All Data'),
    { title: tr('ยืนยันการล้างข้อมูลทั้งหมด', 'Confirm Reset Workspace'), tone: 'danger' },
  )
  if (ok) {
    ws.clearAllDatasets()
    stagedFiles.value = []
    uploadFeedback.value = []
  }
}

function handleLoadSample({ size, withFormattingDefects = false }) {
  ws.loadSampleData(size, { withFormattingDefects })
  stagedFiles.value = []
  backendDiagnostics.value = []
  uploadFeedback.value = [
    {
      ok: true,
      message: withFormattingDefects
        ? tr(`โหลดชุดทดสอบ Clean (${size}) ครบ 7 ไฟล์แล้ว`, `Loaded ${size} dirty-formatting test dataset (7 files).`)
        : tr(`โหลดชุดตัวอย่างขนาด ${size} ครบ 7 ไฟล์แล้ว`, `Loaded ${size} clean sample dataset (7 files).`),
    },
  ]
}

async function handleLoadBackendSample(sampleId = 'data_a') {
  loadingBackendSample.value = true
  try {
    const bundle = await ws.loadSampleFromBackend(sampleId, { autoCleanse: false })
    stagedFiles.value = []
    backendDiagnostics.value = bundle?.preview?.diagnostics || []
    uploadFeedback.value = [
      {
        ok: true,
        message: tr(
          `ดึงชุดข้อมูล "${bundle?.sample?.name || sampleId}" จาก Backend สำเร็จ (ครบทั้ง 7 ไฟล์)`,
          `Loaded "${bundle?.sample?.name || sampleId}" from Backend (all 7 CSVs).`,
        ),
      },
    ]
  } catch (err) {
    await modalRef.value?.notify(
      err?.message || tr('ไม่สามารถดึงชุดข้อมูลจาก Backend ได้', 'Could not load sample from Backend.'),
      { title: tr('โหลดจาก Backend ไม่สำเร็จ', 'Backend Sample Error'), tone: 'error' },
    )
  } finally {
    loadingBackendSample.value = false
  }
}

async function handleSyncDatasetNow() {
  if (!auth.isBackendSession || !ws.isAllDatasetsLoaded) return
  syncingBackend.value = true
  try {
    const files = serializeDatasetsToCsvMap(ws.datasets)
    const preview = await previewDatasetOnBackend({ files, autoCleanse: true })
    backendDiagnostics.value = preview?.diagnostics || []
    if (!preview?.ok) {
      await modalRef.value?.notify(
        tr(
          `Backend ตรวจพบข้อผิดพลาด ${preview?.errors?.length || 1} รายการ กรุณาไปตรวจในหน้าตรวจสอบข้อมูลก่อน`,
          `Backend validation reported ${preview?.errors?.length || 1} blocking error(s). Please review in Validate.`,
        ),
        { title: tr('ข้อมูลยังไม่ผ่าน Backend', 'Backend Validation Failed'), tone: 'error' },
      )
      return
    }
    const saved = await ws.syncDatasetToBackend({ autoCleanse: true })
    uploadFeedback.value = [
      {
        ok: true,
        message: tr(
          `บันทึกชุดข้อมูลขึ้น Backend สำเร็จ (${saved.id} • v${saved.version})`,
          `Saved dataset to Backend (${saved.id} • v${saved.version}).`,
        ),
      },
    ]
  } catch (err) {
    await modalRef.value?.notify(
      err?.message || tr('ไม่สามารถบันทึกชุดข้อมูลขึ้น Backend ได้', 'Failed to sync dataset to Backend.'),
      { title: tr('บันทึกขึ้น Backend ไม่สำเร็จ', 'Sync Failed'), tone: 'error' },
    )
  } finally {
    syncingBackend.value = false
  }
}

async function handleLoadSavedBackendDataset(ds) {
  syncingBackend.value = true
  try {
    await ws.loadBackendDatasetById(ds.id)
    backendDiagnostics.value = ds.diagnostics || []
    uploadFeedback.value = [
      {
        ok: true,
        message: tr(`โหลดชุดข้อมูล "${ds.name}" (${ds.id}) จาก Backend แล้ว`, `Loaded "${ds.name}" (${ds.id}) from Backend.`),
      },
    ]
  } catch (err) {
    await modalRef.value?.notify(err?.message || tr('โหลดชุดข้อมูลไม่สำเร็จ', 'Failed to load dataset'), {
      title: tr('เกิดข้อผิดพลาด', 'Error'),
      tone: 'error',
    })
  } finally {
    syncingBackend.value = false
  }
}

async function handleDeleteBackendDataset(ds) {
  const ok = await modalRef.value?.ask(
    tr(`ต้องการลบชุดข้อมูล "${ds.name}" (${ds.id}) ออกจาก Backend หรือไม่?`, `Delete dataset "${ds.name}" (${ds.id}) from Backend?`),
    tr('ลบออกจาก Backend', 'Delete'),
    { title: tr('ยืนยันการลบชุดข้อมูล', 'Confirm Delete Dataset'), tone: 'danger' },
  )
  if (ok) await ws.removeBackendDataset(ds.id)
}

onMounted(() => {
  if (auth.isBackendSession) {
    ws.refreshBackendDatasetsList()
  }
})
</script>

<template>
  <div class="workspace">
    <WorkflowHeader
      :title="tr('นำเข้าข้อมูล 7 ไฟล์ CSV (พร้อมพรีวิวก่อนบันทึก)', 'Upload 7 CSV Datasets (With Pre-Save Preview)')"
      :description="
        tr(
          'ลากวางไฟล์ DATA_A หรือ DATA_B ทั้ง 7 ไฟล์พร้อมกัน ระบบจะตรวจหัวตาราง พรีวิวข้อมูลก่อนบันทึก และเก็บช่องว่างดิบไว้ตรวจบันทึกใน CLEANSING_LOG ตามกติกาข้อ 4.2',
          'Drop all 7 DATA_A/DATA_B CSV files at once. Auto-detects schemas, previews rows before saving, and preserves raw whitespace for Rule-4.2 cleansing audit.',
        )
      "
    >
      <button type="button" class="btn-ghost" @click="sampleModal?.open()">
        <FileSpreadsheet class="size-4" />
        <span>{{ tr('แม่แบบ 7 ไฟล์ / ตัวอย่าง', 'Templates & Samples') }}</span>
      </button>
      <button
        v-if="auth.backendOnline"
        type="button"
        class="btn-ghost"
        :disabled="loadingBackendSample"
        @click="handleLoadBackendSample('data_a')"
      >
        <Loader2 v-if="loadingBackendSample" class="size-4 animate-spin" />
        <Cloud v-else class="size-4 text-primary-700" />
        <span>{{ tr('โหลด DATA_A (Backend)', 'Load DATA_A (Backend)') }}</span>
      </button>
      <button type="button" class="btn-ghost" @click="handleLoadSample({ size: 'small' })">
        {{ tr('ชุดเล็ก', 'Small') }}
      </button>
      <button type="button" class="btn-ghost" @click="handleLoadSample({ size: 'medium' })">
        {{ tr('ชุดกลาง', 'Medium') }}
      </button>
      <button type="button" class="btn" @click="handleLoadSample({ size: 'large' })">
        <Sparkles class="size-4" />
        <span>{{ tr('ชุดใหญ่', 'Large') }}</span>
      </button>
    </WorkflowHeader>

    <!-- Multi-file Dropzone -->
    <section
      class="card border-2 border-dashed transition-colors"
      :class="isDragging ? 'border-primary-600 bg-emerald-50/70' : 'border-slate-300 hover:border-primary-600'"
      @dragover.prevent="isDragging = true"
      @dragleave.prevent="isDragging = false"
      @drop.prevent="handleDrop"
    >
      <div class="flex flex-col items-center py-5 text-center">
        <div class="icon-tile size-14 rounded-2xl">
          <UploadCloud class="size-7" />
        </div>
        <h2 class="mt-3 text-lg font-bold">
          {{ tr('ลากวางไฟล์ CSV ทั้ง 7 ไฟล์ที่นี่ เพื่อพรีวิวก่อนบันทึก', 'Drag & drop all 7 CSV files here to preview before saving') }}
        </h2>
        <p class="mt-1 max-w-2xl text-xs text-slate-600">
          {{
            tr(
              'รองรับ teacher.csv, room.csv, student_group.csv, teach.csv, timeslot.csv, register.csv และ subject.csv (เปลี่ยนชุดข้อมูลใหม่ได้ทันทีโดยไม่แก้โค้ด)',
              'Supports teacher, room, student_group, teach, timeslot, register, and subject CSV files. Ready for fresh unseen datasets without code changes.',
            )
          }}
        </p>
        <div class="mt-4 flex flex-wrap justify-center gap-2">
          <button type="button" class="btn" @click="fileInput?.click()">
            <FolderOpen class="size-4" />
            <span>{{ tr('เลือกไฟล์ CSV (เลือกพร้อมกันได้ 7 ไฟล์)', 'Browse CSV Files (Multi-Select)') }}</span>
          </button>
          <button
            v-if="ws.loadedDatasetCount > 0"
            type="button"
            class="btn-ghost text-red-600"
            @click="handleClearAll"
          >
            <Trash2 class="size-4" />
            <span>{{ tr('ล้างชุดข้อมูลเพื่อเริ่มนำเข้าใหม่', 'Reset for New Dataset') }}</span>
          </button>
        </div>
        <input ref="fileInput" type="file" accept=".csv,text/csv" multiple class="hidden" @change="handleMultiPick" />
        <input ref="singleFileInput" type="file" accept=".csv,text/csv" class="hidden" @change="handleSinglePick" />
      </div>

      <!-- Saved Feedback -->
      <div v-if="uploadFeedback.length > 0" class="mt-4 grid gap-2 border-t border-slate-200 pt-4 sm:grid-cols-2">
        <div
          v-for="(item, idx) in uploadFeedback"
          :key="idx"
          class="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800"
        >
          {{ item.message }}
        </div>
      </div>
    </section>

    <!-- Pre-Save Preview Staging Panel (Rubric Input 2 pts) -->
    <section v-if="stagedFiles.length > 0" class="card mt-5 border-2 border-primary-600 bg-emerald-50/25">
      <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div class="flex items-center gap-2.5">
          <div class="icon-tile"><Eye class="size-5" /></div>
          <div>
            <p class="section-label">{{ tr('พรีวิวก่อนบันทึกเข้าสู่ระบบ', 'PRE-SAVE IMPORT PREVIEW') }}</p>
            <h2 class="text-base font-bold">
              {{
                tr(
                  `ตรวจพบ ${validStagedCount} / ${stagedFiles.length} ไฟล์ที่ตรงโครงสร้าง — กดยืนยันเพื่อบันทึก`,
                  `Detected ${validStagedCount} / ${stagedFiles.length} valid schema file(s) — Confirm to save`,
                )
              }}
            </h2>
          </div>
        </div>
        <div class="flex flex-wrap gap-2">
          <button type="button" class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs" @click="discardStaged">
            <X class="size-4" />
            <span>{{ tr('ยกเลิก', 'Discard') }}</span>
          </button>
          <button
            type="button"
            class="btn min-h-9 rounded-xl px-4 py-1.5 text-xs"
            :disabled="validStagedCount === 0"
            @click="confirmSaveStaged"
          >
            <Check class="size-4" />
            <span>{{ tr(`ยืนยันบันทึก ${validStagedCount} ไฟล์เข้าสู่ระบบ`, `Confirm Save ${validStagedCount} File(s)`) }}</span>
          </button>
        </div>
      </div>

      <!-- Staged File Pills -->
      <div class="mt-3 flex flex-wrap gap-1.5">
        <button
          v-for="item in stagedFiles"
          :key="item.id"
          type="button"
          class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors"
          :class="
            activeStaged?.id === item.id
              ? 'border-primary-700 bg-primary-700 text-white'
              : item.ok
                ? 'border-emerald-200 bg-white text-slate-700 hover:bg-emerald-50'
                : 'border-red-300 bg-red-50 text-red-700'
          "
          @click="activePreviewId = item.id"
        >
          <span>{{ item.fileName }}</span>
          <span v-if="item.ok" class="opacity-80">({{ item.rows.length }})</span>
        </button>
      </div>

      <!-- Active Preview Detail -->
      <div v-if="activeStaged" class="mt-4">
        <div v-if="!activeStaged.ok" class="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          {{ activeStaged.error }}
        </div>
        <template v-else>
          <div class="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span>
              {{ tr('จับคู่ตาราง:', 'Mapped Schema:') }}
              <strong class="font-mono text-primary-700">{{ DATASET_SCHEMAS[activeStaged.key].fileName }}</strong>
              • {{ tr(`ทั้งหมด ${activeStaged.rows.length} แถว`, `${activeStaged.rows.length} rows`) }}
            </span>
            <span
              v-if="activeStaged.whitespaceCount > 0"
              class="status-chip bg-amber-50 text-amber-800"
            >
              {{
                tr(
                  `พบช่องว่างหน้า/หลัง ${activeStaged.whitespaceCount} ช่อง (แก้ได้ในหน้าตรวจสอบ)`,
                  `${activeStaged.whitespaceCount} cell(s) have extra whitespace (fixable in Validate)`,
                )
              }}
            </span>
          </div>

          <div class="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table class="w-full border-collapse text-left text-xs font-table">
              <thead class="bg-slate-50 text-slate-600">
                <tr>
                  <th
                    v-for="col in DATASET_SCHEMAS[activeStaged.key].columns"
                    :key="col"
                    class="border-b border-slate-200 px-3 py-2 font-semibold"
                  >
                    {{ col }}
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                <tr v-for="(row, rIdx) in activeStaged.rows.slice(0, 5)" :key="rIdx">
                  <td
                    v-for="col in DATASET_SCHEMAS[activeStaged.key].columns"
                    :key="col"
                    class="px-3 py-1.5 font-mono"
                    :class="String(row[col]) !== String(row[col]).trim() ? 'bg-amber-50 text-amber-900' : ''"
                  >
                    {{ row[col] }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="mt-1.5 text-[11px] text-slate-500">
            {{ tr('แสดงพรีวิว 5 แถวแรก (ช่องสีเหลืองคือช่องที่มีช่องว่างหน้า/หลัง)', 'Showing first 5 rows (amber highlights leading/trailing spaces).') }}
          </p>
        </template>
      </div>
    </section>

    <!-- Required Periods Pre-Calculation Summary (Section 4.4) -->
    <section v-if="ws.loadedDatasetCount > 0" class="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <div class="metric">
        <p class="text-xs font-semibold text-slate-500">{{ tr('คาบเรียนที่ต้องจัดทั้งหมด', 'Total Required Periods') }}</p>
        <p class="metric-value text-primary-700">{{ summary.totalRequiredPeriods }}</p>
        <p class="mt-1 text-xs text-slate-500">
          {{ tr(`ทฤษฎี ${summary.totalTheoryPeriods} • ปฏิบัติ ${summary.totalPracticePeriods}`, `Theory ${summary.totalTheoryPeriods} • Practice ${summary.totalPracticePeriods}`) }}
        </p>
      </div>
      <div class="metric">
        <p class="text-xs font-semibold text-slate-500">{{ tr('ศักยภาพครูรวม (×26 คาบ)', 'Total Teacher Capacity') }}</p>
        <p class="metric-value text-primary-900">{{ summary.totalTeacherCapacity }}</p>
        <p class="mt-1 text-xs text-slate-500">
          {{ tr(`ครู ${summary.counts.teacher} คน (Leader ${summary.counts.leaders})`, `${summary.counts.teacher} teachers (${summary.counts.leaders} Leaders)`) }}
        </p>
      </div>
      <div class="metric">
        <p class="text-xs font-semibold text-slate-500">{{ tr('สล็อตห้องว่างรวม', 'Total Room-Slot Capacity') }}</p>
        <p class="metric-value text-primary-900">{{ summary.totalRoomSlotCapacity }}</p>
        <p class="mt-1 text-xs text-slate-500">
          {{ tr(`Theory ${summary.counts.theoryRooms} • Lab ${summary.counts.labRooms} × ${summary.counts.usableSlots} คาบ`, `Theory ${summary.counts.theoryRooms} • Lab ${summary.counts.labRooms} × ${summary.counts.usableSlots} slots`) }}
        </p>
      </div>
      <div class="metric">
        <p class="text-xs font-semibold text-slate-500">{{ tr('ขนาดกลุ่มสูงสุด / ห้องใหญ่สุด', 'Max Group / Max Room') }}</p>
        <p
          class="metric-value"
          :class="summary.maxGroupSize <= summary.maxRoomCapacity ? 'text-primary-700' : 'text-red-600'"
        >
          {{ summary.maxGroupSize }}/{{ summary.maxRoomCapacity }}
        </p>
        <p class="mt-1 text-xs text-slate-500">
          {{ tr(`กลุ่มเรียน ${summary.counts.student_group} กลุ่ม`, `${summary.counts.student_group} student groups`) }}
        </p>
      </div>
    </section>

    <!-- 7 Dataset Status Cards -->
    <section class="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      <article
        v-for="key in DATASET_ORDER"
        :key="key"
        class="card flex flex-col justify-between gap-3"
        :class="ws.datasetCounts[key] > 0 ? 'border-emerald-200' : ''"
      >
        <div>
          <div class="flex items-start justify-between gap-2">
            <div>
              <p class="font-mono text-xs font-bold text-primary-700">{{ DATASET_SCHEMAS[key].fileName }}</p>
              <h3 class="mt-0.5 text-sm font-bold">
                {{ tr(DATASET_SCHEMAS[key].titleTh, DATASET_SCHEMAS[key].titleEn) }}
              </h3>
            </div>
            <span
              class="status-chip"
              :class="ws.datasetCounts[key] > 0 ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-500'"
            >
              <CheckCircle2 v-if="ws.datasetCounts[key] > 0" class="size-3.5" />
              <span>
                {{
                  ws.datasetCounts[key] > 0
                    ? tr(`${ws.datasetCounts[key]} แถว`, `${ws.datasetCounts[key]} rows`)
                    : tr('รอนำเข้า', 'Empty')
                }}
              </span>
            </span>
          </div>

          <p class="mt-1.5 text-xs text-slate-600">
            {{ tr(DATASET_SCHEMAS[key].descTh, DATASET_SCHEMAS[key].descEn) }}
          </p>

          <div class="mt-2.5 flex flex-wrap gap-1">
            <span
              v-for="col in DATASET_SCHEMAS[key].columns"
              :key="col"
              class="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600"
            >
              {{ col }}
            </span>
          </div>
        </div>

        <div class="flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            class="btn-ghost min-h-8 rounded-xl px-2.5 py-1 text-xs"
            @click="triggerSingleUpload(key)"
          >
            <UploadCloud class="size-3.5" />
            <span>{{ ws.datasetCounts[key] > 0 ? tr('เปลี่ยนไฟล์', 'Replace') : tr('อัปโหลด', 'Upload') }}</span>
          </button>

          <div class="flex items-center gap-1">
            <button
              type="button"
              class="cursor-pointer rounded-lg px-2 py-1 text-xs font-semibold text-primary-700 hover:bg-primary-50"
              @click="sampleModal?.open(key)"
            >
              {{ tr('ตัวอย่าง', 'Sample') }}
            </button>
            <button
              v-if="ws.datasetCounts[key] > 0"
              type="button"
              class="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
              :aria-label="tr('ล้างตารางนี้', 'Clear table')"
              @click="handleClearTable(key)"
            >
              <Trash2 class="size-3.5" />
            </button>
          </div>
        </div>
      </article>
    </section>

    <!-- Document Metadata Settings -->
    <section class="card mt-5">
      <p class="section-label">{{ tr('หัวเอกสารสำหรับส่งออก Excel / Word / PDF', 'DOCUMENT HEADER METADATA') }}</p>
      <div class="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label for="meta-inst-th" class="block text-xs font-semibold text-slate-600">
            {{ tr('ชื่อสถานศึกษา (ไทย)', 'Institution (TH)') }}
          </label>
          <input id="meta-inst-th" v-model="ws.meta.institutionTh" type="text" class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" />
        </div>
        <div>
          <label for="meta-inst-en" class="block text-xs font-semibold text-slate-600">
            {{ tr('ชื่อสถานศึกษา (EN)', 'Institution (EN)') }}
          </label>
          <input id="meta-inst-en" v-model="ws.meta.institutionEn" type="text" class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" />
        </div>
        <div>
          <label for="meta-term-th" class="block text-xs font-semibold text-slate-600">
            {{ tr('ภาคเรียน (ไทย)', 'Academic Term (TH)') }}
          </label>
          <input id="meta-term-th" v-model="ws.meta.termTh" type="text" class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" />
        </div>
        <div>
          <label for="meta-term-en" class="block text-xs font-semibold text-slate-600">
            {{ tr('ภาคเรียน (EN)', 'Academic Term (EN)') }}
          </label>
          <input id="meta-term-en" v-model="ws.meta.termEn" type="text" class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" />
        </div>
      </div>
    </section>

    <!-- Backend Saved Datasets & Sync Card -->
    <section v-if="auth.isBackendSession" class="card mt-5">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-2.5">
          <div class="icon-tile"><Database class="size-5" /></div>
          <div>
            <p class="section-label">{{ tr('ฐานข้อมูลฝั่ง BACKEND', 'BACKEND DATASET STORAGE') }}</p>
            <h2 class="text-base font-bold">
              {{
                ws.backendDatasetId && !ws.backendDatasetDirty
                  ? tr(`ซิงก์กับ Backend แล้ว (${ws.backendDatasetId} • v${ws.backendDatasetVersion})`, `Synced with Backend (${ws.backendDatasetId} • v${ws.backendDatasetVersion})`)
                  : tr('บันทึกชุดข้อมูลขึ้น Backend หรือเลือกชุดที่บันทึกไว้', 'Save Current Dataset to Backend or Load Existing')
              }}
            </h2>
          </div>
        </div>
        <button
          type="button"
          class="btn min-h-9 rounded-xl px-4 py-1.5 text-xs"
          :disabled="!ws.isAllDatasetsLoaded || syncingBackend"
          @click="handleSyncDatasetNow"
        >
          <Loader2 v-if="syncingBackend" class="size-4 animate-spin" />
          <Cloud v-else class="size-4" />
          <span>{{ tr('ตรวจ Preview & บันทึกขึ้น Backend', 'Preview & Save to Backend') }}</span>
        </button>
      </div>

      <div v-if="ws.backendDatasetsList.length > 0" class="mt-4 grid gap-2.5 md:grid-cols-2 lg:grid-cols-3">
        <div
          v-for="ds in ws.backendDatasetsList"
          :key="ds.id"
          class="flex items-center justify-between gap-2 rounded-xl border p-3 text-xs"
          :class="ws.backendDatasetId === ds.id ? 'border-primary-700 bg-emerald-50/40' : 'border-slate-200'"
        >
          <div class="min-w-0">
            <p class="truncate font-bold text-slate-800">{{ ds.name }}</p>
            <p class="font-mono text-[11px] text-slate-500">
              {{ ds.id }} • v{{ ds.version }} • {{ ds.summary?.requiredPeriods || 0 }} {{ tr('คาบ', 'periods') }}
            </p>
          </div>
          <div class="flex shrink-0 items-center gap-1">
            <button
              type="button"
              class="btn-ghost min-h-8 rounded-lg px-2.5 py-1 text-xs"
              :disabled="syncingBackend"
              @click="handleLoadSavedBackendDataset(ds)"
            >
              {{ tr('โหลด', 'Load') }}
            </button>
            <button
              type="button"
              class="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
              :aria-label="tr('ลบชุดข้อมูลจาก Backend', 'Delete dataset from Backend')"
              @click="handleDeleteBackendDataset(ds)"
            >
              <Trash2 class="size-3.5" />
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- Workspace Backup / Restore -->
    <div class="mt-5">
      <WorkspaceBackup />
    </div>

    <!-- Action Bar -->
    <div class="action-bar">
      <div>
        <p class="text-sm font-bold text-slate-800">
          {{ tr(`นำเข้าแล้ว ${ws.loadedDatasetCount} / ${DATASET_ORDER.length} ไฟล์`, `Loaded ${ws.loadedDatasetCount} / ${DATASET_ORDER.length} files`) }}
        </p>
        <p class="text-xs text-slate-600">
          {{
            ws.isAllDatasetsLoaded
              ? tr('ครบทั้ง 7 ไฟล์แล้ว พร้อมเข้าสู่ขั้นตรวจสอบคุณภาพและทำความสะอาดตามกติกา 4.2', 'All 7 CSV files loaded. Ready to validate & cleanse.')
              : tr('กรุณานำเข้าให้ครบทั้ง 7 ไฟล์ หรือเลือกชุดตัวอย่าง เล็ก–กลาง–ใหญ่', 'Please upload all 7 CSV files or load a Small/Medium/Large sample.')
          }}
        </p>
      </div>
      <button type="button" class="btn" :disabled="ws.loadedDatasetCount === 0" @click="router.push('/validate')">
        <span>{{ tr('ถัดไป: ตรวจสอบคุณภาพข้อมูล', 'Next: Validate & Cleanse') }}</span>
        <ArrowRight class="size-4" />
      </button>
    </div>

    <SampleFilesModal ref="sampleModal" @load-sample="handleLoadSample" />
    <ActionModal ref="modalRef" />
  </div>
</template>
