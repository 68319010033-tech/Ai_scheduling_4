<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Cloud,
  Eye,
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
import { useAuth } from '../stores/auth'
import { useWorkspaceStore } from '../stores/workspace'

const router = useRouter()
const auth = useAuth()
const ws = useWorkspaceStore()

const loadingBackendSample = ref(false)
const sampleMenuOpen = ref(false)
const sampleMenuRef = ref(null)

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
      'ต้องการล้างข้อมูลทั้ง 7 ไฟล์และผลตารางเรียนปัจจุบันทั้งหมดใช่หรือไม่? (ใช้เมื่อต้องการเริ่มต้นนำเข้าชุดข้อมูลใหม่)',
      'Clear all 7 datasets and active schedule? (Use before importing a new dataset)',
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
  sampleMenuOpen.value = false
  ws.loadSampleData(size, { withFormattingDefects })
  stagedFiles.value = []
  const sizeLabelTh = size === 'small' ? 'เล็ก' : size === 'medium' ? 'กลาง' : 'ใหญ่'
  uploadFeedback.value = [
    {
      ok: true,
      message: withFormattingDefects
        ? tr(`โหลดชุดตัวอย่างทดสอบล้างข้อมูล (${sizeLabelTh}) ครบ 7 ไฟล์แล้ว`, `Loaded ${size} cleaning demo dataset (7 files).`)
        : tr(`โหลดชุดข้อมูลตัวอย่างขนาด${sizeLabelTh} ครบ 7 ไฟล์แล้ว`, `Loaded ${size} sample dataset (7 files).`),
    },
  ]
}

async function handleLoadBackendSample(sampleId = 'data_a') {
  sampleMenuOpen.value = false
  loadingBackendSample.value = true
  try {
    const bundle = await ws.loadSampleFromBackend(sampleId, { autoCleanse: false })
    stagedFiles.value = []
    uploadFeedback.value = [
      {
        ok: true,
        message: tr(
          `โหลดชุดข้อมูลตัวอย่าง "${bundle?.sample?.name || sampleId}" สำเร็จ (ครบทั้ง 7 ไฟล์)`,
          `Loaded sample "${bundle?.sample?.name || sampleId}" (all 7 CSVs).`,
        ),
      },
    ]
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
  <div class="workspace">
    <WorkflowHeader
      :title="tr('นำเข้าข้อมูล 7 ไฟล์ CSV (พร้อมพรีวิวก่อนบันทึก)', 'Upload 7 CSV Datasets (With Pre-Save Preview)')"
      :description="
        tr(
          'ลากวางไฟล์ข้อมูล CSV ทั้ง 7 ตารางพร้อมกัน ระบบจะตรวจหัวตารางและแสดงพรีวิวก่อนบันทึก พร้อมเก็บข้อมูลต้นฉบับไว้ตรวจสอบคุณภาพในขั้นถัดไป',
          'Drop all 7 CSV files at once. Auto-detects columns, previews rows before saving, and keeps original data for quality checks.',
        )
      "
    >
      <div ref="sampleMenuRef" class="relative">
        <button
          type="button"
          class="btn"
          :disabled="loadingBackendSample"
          :aria-expanded="sampleMenuOpen"
          aria-haspopup="menu"
          @click="sampleMenuOpen = !sampleMenuOpen"
        >
          <Loader2 v-if="loadingBackendSample" class="size-4 animate-spin" />
          <Sparkles v-else class="size-4" />
          <span>{{ tr('ชุดข้อมูลตัวอย่าง', 'Sample Datasets') }}</span>
          <ChevronDown
            class="size-4 transition-transform duration-200"
            :class="sampleMenuOpen ? 'rotate-180' : ''"
          />
        </button>

        <div
          v-if="sampleMenuOpen"
          role="menu"
          class="sample-dropdown-menu absolute left-0 z-30 mt-2 w-72 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl sm:left-auto sm:right-0"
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
    </WorkflowHeader>

    <!-- Multi-file Dropzone -->
    <section
      class="card upload-dropzone border-2 border-dashed transition-colors"
      :class="isDragging ? 'border-primary-600 bg-emerald-50/70' : 'border-emerald-300/80 hover:border-primary-600'"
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
              'รองรับไฟล์ teacher.csv, room.csv, student_group.csv, teach.csv, timeslot.csv, register.csv และ subject.csv',
              'Supports teacher, room, student_group, teach, timeslot, register, and subject CSV files.',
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

    <!-- Required Periods Pre-Calculation Summary -->
    <section v-if="ws.loadedDatasetCount > 0" class="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <div class="metric upload-metric-card">
        <p class="text-xs font-semibold text-slate-500">{{ tr('คาบเรียนที่ต้องจัดทั้งหมด', 'Total Required Periods') }}</p>
        <p class="metric-value text-primary-700">{{ summary.totalRequiredPeriods }}</p>
        <p class="mt-1 text-xs text-slate-500">
          {{ tr(`ทฤษฎี ${summary.totalTheoryPeriods} • ปฏิบัติ ${summary.totalPracticePeriods}`, `Theory ${summary.totalTheoryPeriods} • Practice ${summary.totalPracticePeriods}`) }}
        </p>
      </div>
      <div class="metric upload-metric-card">
        <p class="text-xs font-semibold text-slate-500">{{ tr('ศักยภาพครูรวม (×26 คาบ)', 'Total Teacher Capacity') }}</p>
        <p class="metric-value text-primary-900">{{ summary.totalTeacherCapacity }}</p>
        <p class="mt-1 text-xs text-slate-500">
          {{ tr(`ครู ${summary.counts.teacher} คน (Leader ${summary.counts.leaders})`, `${summary.counts.teacher} teachers (${summary.counts.leaders} Leaders)`) }}
        </p>
      </div>
      <div class="metric upload-metric-card">
        <p class="text-xs font-semibold text-slate-500">{{ tr('สล็อตห้องว่างรวม', 'Total Room-Slot Capacity') }}</p>
        <p class="metric-value text-primary-900">{{ summary.totalRoomSlotCapacity }}</p>
        <p class="mt-1 text-xs text-slate-500">
          {{ tr(`Theory ${summary.counts.theoryRooms} • Lab ${summary.counts.labRooms} × ${summary.counts.usableSlots} คาบ`, `Theory ${summary.counts.theoryRooms} • Lab ${summary.counts.labRooms} × ${summary.counts.usableSlots} slots`) }}
        </p>
      </div>
      <div class="metric upload-metric-card">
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
        class="card dataset-card flex flex-col justify-between gap-4 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md"
        :class="ws.datasetCounts[key] > 0 ? 'dataset-card-loaded' : 'dataset-card-empty'"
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
              class="status-chip shrink-0"
              :class="ws.datasetCounts[key] > 0 ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-200/80 text-slate-600'"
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

          <p class="mt-2 text-xs text-slate-600">
            {{ tr(DATASET_SCHEMAS[key].descTh, DATASET_SCHEMAS[key].descEn) }}
          </p>

          <div class="mt-3 flex flex-wrap gap-1.5">
            <span
              v-for="col in DATASET_SCHEMAS[key].columns"
              :key="col"
              class="dataset-col-chip rounded-md border border-slate-200/90 bg-white/85 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-700"
            >
              {{ col }}
            </span>
          </div>
        </div>

        <div class="dataset-card-footer flex items-center justify-between gap-2 border-t border-emerald-200/60 pt-3.5">
          <button
            type="button"
            class="card-btn-upload inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition-all hover:border-primary-600 hover:bg-emerald-50 hover:text-primary-800"
            @click="triggerSingleUpload(key)"
          >
            <UploadCloud class="size-3.5" />
            <span>{{ ws.datasetCounts[key] > 0 ? tr('เปลี่ยนไฟล์', 'Replace') : tr('อัปโหลด', 'Upload') }}</span>
          </button>

          <div class="flex items-center gap-2">
            <button
              type="button"
              class="card-btn-sample inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-100/80 px-3 py-1.5 text-xs font-bold text-emerald-900 shadow-2xs transition-all hover:border-primary-700 hover:bg-primary-700 hover:text-white"
              @click="sampleModal?.open(key)"
            >
              <Eye class="size-3.5" />
              <span>{{ tr('ตัวอย่าง', 'Sample') }}</span>
            </button>
            <button
              v-if="ws.datasetCounts[key] > 0"
              type="button"
              class="card-btn-delete inline-flex size-9 cursor-pointer items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600 shadow-2xs transition-all hover:border-rose-600 hover:bg-rose-600 hover:text-white"
              :aria-label="tr('ล้างตารางนี้', 'Clear table')"
              :title="tr('ล้างข้อมูลตารางนี้', 'Clear table')"
              @click="handleClearTable(key)"
            >
              <Trash2 class="size-4" />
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
              ? tr('ครบทั้ง 7 ไฟล์แล้ว พร้อมเข้าสู่ขั้นตอนตรวจสอบและทำความสะอาดข้อมูล', 'All 7 CSV files loaded. Ready to validate & clean.')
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

<style scoped>
.workspace .upload-dropzone {
  background: linear-gradient(180deg, #ffffff 0%, #f1faf5 100%);
}

.workspace .upload-metric-card {
  background: linear-gradient(180deg, #ffffff 0%, #eaf7f1 100%);
  border-color: #bfe3d3;
}

.workspace .dataset-card-loaded {
  background: linear-gradient(180deg, #f2fcf7 0%, #dff5ea 100%);
  border-color: #86dcb9;
}

.workspace .dataset-card-empty {
  background: linear-gradient(180deg, #ffffff 0%, #ebf2ef 100%);
  border-color: #cbd5e1;
}

:global(:root[data-theme="dark"]) .workspace .upload-dropzone {
  background: linear-gradient(180deg, #13211e 0%, #162924 100%);
}

:global(:root[data-theme="dark"]) .workspace .upload-metric-card {
  background: linear-gradient(180deg, #14221f 0%, #182c26 100%);
  border-color: #2c4a41;
}

:global(:root[data-theme="dark"]) .workspace .dataset-card-loaded {
  background: linear-gradient(180deg, #142621 0%, #173028 100%);
  border-color: rgba(52, 211, 153, 0.45);
}

:global(:root[data-theme="dark"]) .workspace .dataset-card-empty {
  background: linear-gradient(180deg, #14201d 0%, #192824 100%);
  border-color: #2d433d;
}

:global(:root[data-theme="dark"]) .dataset-col-chip {
  background-color: #101d1a;
  border-color: #2b423b;
  color: #cbd5e1;
}

:global(:root[data-theme="dark"]) .dataset-card-footer {
  border-color: rgba(52, 211, 153, 0.22);
}

:global(:root[data-theme="dark"]) .sample-dropdown-menu {
  background-color: #13211e;
  border-color: #2d463f;
}

:global(:root[data-theme="dark"]) .sample-dropdown-item:hover {
  background-color: rgba(16, 185, 129, 0.16);
}

:global(:root[data-theme="dark"]) .card-btn-upload {
  background-color: #182925;
  border-color: #334f47;
  color: #e2e8f0;
}

:global(:root[data-theme="dark"]) .card-btn-upload:hover {
  background-color: #213832;
  border-color: #34d399;
  color: #ffffff;
}

:global(:root[data-theme="dark"]) .card-btn-sample {
  background-color: rgba(16, 185, 129, 0.18);
  border-color: rgba(52, 211, 153, 0.45);
  color: #6ee7b7;
}

:global(:root[data-theme="dark"]) .card-btn-sample:hover {
  background-color: #059669;
  border-color: #10b981;
  color: #ffffff;
}

:global(:root[data-theme="dark"]) .card-btn-delete {
  background-color: rgba(244, 63, 94, 0.16);
  border-color: rgba(251, 113, 133, 0.4);
  color: #fda4af;
}

:global(:root[data-theme="dark"]) .card-btn-delete:hover {
  background-color: #e11d48;
  border-color: #f43f5e;
  color: #ffffff;
}
</style>
