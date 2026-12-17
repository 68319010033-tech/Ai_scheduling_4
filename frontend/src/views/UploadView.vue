<script setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  ArrowRight,
  CheckCircle2,
  FileSpreadsheet,
  FolderOpen,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-vue-next'
import SampleFilesModal from '../components/SampleFilesModal.vue'
import WorkflowHeader from '../components/WorkflowHeader.vue'
import WorkspaceBackup from '../components/WorkspaceBackup.vue'
import { detectDatasetType, mapRowsToSchema, parseCsvText } from '../lib/csv'
import { tr } from '../lib/preferences'
import { DATASET_ORDER, DATASET_SCHEMAS } from '../lib/schemas'
import { useWorkspaceStore } from '../stores/workspace'

const router = useRouter()
const ws = useWorkspaceStore()

const isDragging = ref(false)
const fileInput = ref(null)
const singleFileInput = ref(null)
const pendingSingleKey = ref(null)
const uploadFeedback = ref([])
const sampleModal = ref(null)
const modalRef = ref(null)

async function processFiles(fileList, forcedKey = null) {
  const files = Array.from(fileList || [])
  if (files.length === 0) return

  const results = []
  for (const file of files) {
    try {
      const text = await file.text()
      const { headers, rows } = parseCsvText(text)
      const detected = forcedKey || detectDatasetType(headers, file.name)
      if (!detected) {
        results.push({
          ok: false,
          fileName: file.name,
          message: tr(
            `ไม่รู้จักโครงสร้างหัวตารางของไฟล์ "${file.name}" (หัวตารางที่พบ: ${headers.join(', ') || 'ว่าง'})`,
            `Could not detect dataset type for "${file.name}" (found headers: ${headers.join(', ') || 'none'})`,
          ),
        })
        continue
      }
      const normalized = mapRowsToSchema(detected, rows)
      ws.setTableRows(detected, normalized, file.name)
      const schema = DATASET_SCHEMAS[detected]
      results.push({
        ok: true,
        fileName: file.name,
        message: tr(
          `นำเข้า "${file.name}" → ${schema.titleTh} สำเร็จ (${normalized.length} แถว)`,
          `Imported "${file.name}" → ${schema.titleEn} (${normalized.length} rows)`,
        ),
      })
    } catch {
      results.push({
        ok: false,
        fileName: file.name,
        message: tr(`อ่านไฟล์ "${file.name}" ไม่สำเร็จ`, `Failed to read "${file.name}"`),
      })
    }
  }

  uploadFeedback.value = results
}

function handleDrop(event) {
  isDragging.value = false
  processFiles(event.dataTransfer?.files)
}

function handleMultiPick(event) {
  processFiles(event.target.files)
  event.target.value = ''
}

function triggerSingleUpload(key) {
  pendingSingleKey.value = key
  singleFileInput.value?.click()
}

function handleSinglePick(event) {
  const key = pendingSingleKey.value
  pendingSingleKey.value = null
  if (key) processFiles(event.target.files, key)
  event.target.value = ''
}

async function handleClearTable(key) {
  const schema = DATASET_SCHEMAS[key]
  const ok = await modalRef.value?.ask(
    tr(
      `ต้องการล้างข้อมูลตาราง "${schema.titleTh}" ออกใช่หรือไม่?`,
      `Clear all rows from "${schema.titleEn}"?`,
    ),
    tr('ล้างตาราง', 'Clear Table'),
    { title: tr('ยืนยันการล้างข้อมูลตาราง', 'Confirm Clear Table'), tone: 'danger' },
  )
  if (ok) ws.clearTable(key)
}

async function handleClearAll() {
  const ok = await modalRef.value?.ask(
    tr(
      'ต้องการล้างข้อมูลทั้ง 6 ตารางและผลตารางเรียนปัจจุบันทั้งหมดใช่หรือไม่?',
      'Clear all 6 datasets and active generated schedule?',
    ),
    tr('ล้างข้อมูลทั้งหมด', 'Clear All Data'),
    { title: tr('ยืนยันการล้างข้อมูลทั้งหมด', 'Confirm Clear Workspace'), tone: 'danger' },
  )
  if (ok) {
    ws.clearAllDatasets()
    uploadFeedback.value = []
  }
}

function handleLoadSample(mode) {
  ws.loadSampleData(mode)
  uploadFeedback.value = [
    {
      ok: true,
      fileName: mode === 'dirty' ? 'dirty-sample' : 'clean-sample',
      message:
        mode === 'dirty'
          ? tr('โหลดชุดข้อมูลทดสอบ Auto-Fix ครบทั้ง 6 ตารางแล้ว', 'Loaded dirty demo dataset (all 6 tables) for testing Auto-Fix.')
          : tr('โหลดชุดข้อมูลตัวอย่างสะอาดครบทั้ง 6 ตารางแล้ว', 'Loaded clean sample dataset (all 6 tables).'),
    },
  ]
}
</script>

<template>
  <div class="workspace">
    <WorkflowHeader
      :title="tr('นำเข้าข้อมูล (CSV Upload)', 'Upload CSV Datasets')"
      :description="
        tr(
          'ลากวางไฟล์ CSV หลายไฟล์พร้อมกัน ระบบจะตรวจจับประเภทตารางจากหัวคอลัมน์ให้อัตโนมัติ (รองรับ UTF-8 BOM และภาษาไทย)',
          'Drop multiple CSV files at once. Dataset types are auto-detected from normalized column headers (UTF-8 BOM supported).',
        )
      "
    >
      <button type="button" class="btn-ghost" @click="sampleModal?.open()">
        <FileSpreadsheet class="size-4" />
        <span>{{ tr('ดู / ดาวน์โหลดไฟล์ตัวอย่าง', 'Sample Files') }}</span>
      </button>
      <button type="button" class="btn-ghost" @click="handleLoadSample('dirty')">
        <span>{{ tr('โหลดชุดทดสอบ Auto-Fix', 'Load Dirty Demo') }}</span>
      </button>
      <button type="button" class="btn" @click="handleLoadSample('clean')">
        <Sparkles class="size-4" />
        <span>{{ tr('โหลดชุดข้อมูลสะอาด', 'Load Clean Demo') }}</span>
      </button>
    </WorkflowHeader>

    <!-- Multi-file Dropzone -->
    <section
      class="card border-2 border-dashed transition-colors"
      :class="
        isDragging
          ? 'border-primary-600 bg-emerald-50/70'
          : 'border-slate-300 hover:border-primary-600'
      "
      @dragover.prevent="isDragging = true"
      @dragleave.prevent="isDragging = false"
      @drop.prevent="handleDrop"
    >
      <div class="flex flex-col items-center py-6 text-center">
        <div class="icon-tile size-14 rounded-2xl">
          <UploadCloud class="size-7" />
        </div>
        <h2 class="mt-3 text-lg font-bold">
          {{ tr('ลากไฟล์ CSV มาวางที่นี่ หรือกดปุ่มเพื่อเลือกหลายไฟล์พร้อมกัน', 'Drag & drop CSV files here, or browse multiple files') }}
        </h2>
        <p class="mt-1 max-w-xl text-xs text-slate-600">
          {{
            tr(
              'รองรับ student_group.csv, teacher.csv, room.csv, subject.csv, teach.csv และ timeslot.csv ไม่จำเป็นต้องตั้งชื่อไฟล์ตรงเป๊ะเพราะระบบตรวจจากหัวคอลัมน์',
              'Supports student_group, teacher, room, subject, teach, and timeslot CSV files. Auto-detected by header columns.',
            )
          }}
        </p>
        <div class="mt-4 flex flex-wrap justify-center gap-2">
          <button type="button" class="btn" @click="fileInput?.click()">
            <FolderOpen class="size-4" />
            <span>{{ tr('เลือกไฟล์ CSV จากเครื่อง', 'Browse CSV Files') }}</span>
          </button>
          <button
            v-if="ws.loadedDatasetCount > 0"
            type="button"
            class="btn-ghost text-red-600"
            @click="handleClearAll"
          >
            <Trash2 class="size-4" />
            <span>{{ tr('ล้างข้อมูลทั้งหมด', 'Clear All') }}</span>
          </button>
        </div>
        <input
          ref="fileInput"
          type="file"
          accept=".csv,text/csv"
          multiple
          class="hidden"
          @change="handleMultiPick"
        />
        <input
          ref="singleFileInput"
          type="file"
          accept=".csv,text/csv"
          class="hidden"
          @change="handleSinglePick"
        />
      </div>

      <!-- Import Feedback Messages -->
      <div v-if="uploadFeedback.length > 0" class="mt-4 space-y-2 border-t border-slate-200 pt-4">
        <div
          v-for="(item, idx) in uploadFeedback"
          :key="idx"
          class="rounded-xl border px-3.5 py-2 text-xs font-medium"
          :class="
            item.ok
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-700'
          "
        >
          {{ item.message }}
        </div>
      </div>
    </section>

    <!-- 6 Dataset Status Cards -->
    <section class="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      <article
        v-for="key in DATASET_ORDER"
        :key="key"
        class="card flex flex-col justify-between gap-4"
        :class="ws.datasetCounts[key] > 0 ? 'border-emerald-200' : ''"
      >
        <div>
          <div class="flex items-start justify-between gap-2">
            <div>
              <p class="font-mono text-xs font-bold text-primary-700">
                {{ DATASET_SCHEMAS[key].fileName }}
              </p>
              <h3 class="mt-0.5 text-base font-bold">
                {{ tr(DATASET_SCHEMAS[key].titleTh, DATASET_SCHEMAS[key].titleEn) }}
              </h3>
            </div>
            <span
              class="status-chip"
              :class="
                ws.datasetCounts[key] > 0
                  ? 'bg-emerald-50 text-emerald-800'
                  : 'bg-slate-100 text-slate-500'
              "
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

          <div class="mt-3 flex flex-wrap gap-1">
            <span
              v-for="col in DATASET_SCHEMAS[key].columns"
              :key="col"
              class="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600"
            >
              {{ col }}
            </span>
          </div>
        </div>

        <div class="flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
            @click="triggerSingleUpload(key)"
          >
            <UploadCloud class="size-3.5" />
            <span>{{ ws.datasetCounts[key] > 0 ? tr('เปลี่ยนไฟล์', 'Replace') : tr('อัปโหลดไฟล์นี้', 'Upload') }}</span>
          </button>

          <div class="flex items-center gap-1.5">
            <button
              type="button"
              class="cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-semibold text-primary-700 hover:bg-primary-50"
              @click="sampleModal?.open(key)"
            >
              {{ tr('ตัวอย่าง', 'Sample') }}
            </button>
            <button
              v-if="ws.datasetCounts[key] > 0"
              type="button"
              class="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
              :aria-label="tr('ล้างตารางนี้', 'Clear this table')"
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
      <p class="section-label">{{ tr('ข้อมูลหัวเอกสารตารางเรียน', 'DOCUMENT HEADER METADATA') }}</p>
      <h2 class="mt-0.5 text-base font-bold">
        {{ tr('ชื่อสถานศึกษาและภาคเรียน (ใช้แสดงบนตารางและไฟล์ส่งออก Excel/Word/PDF)', 'Institution & Academic Term (Used on Timetable & Exports)') }}
      </h2>
      <div class="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label for="meta-inst-th" class="block text-xs font-semibold text-slate-600">
            {{ tr('ชื่อสถานศึกษา (ไทย)', 'Institution (TH)') }}
          </label>
          <input
            id="meta-inst-th"
            v-model="ws.meta.institutionTh"
            type="text"
            class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label for="meta-inst-en" class="block text-xs font-semibold text-slate-600">
            {{ tr('ชื่อสถานศึกษา (EN)', 'Institution (EN)') }}
          </label>
          <input
            id="meta-inst-en"
            v-model="ws.meta.institutionEn"
            type="text"
            class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label for="meta-term-th" class="block text-xs font-semibold text-slate-600">
            {{ tr('ภาคเรียน (ไทย)', 'Academic Term (TH)') }}
          </label>
          <input
            id="meta-term-th"
            v-model="ws.meta.termTh"
            type="text"
            class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label for="meta-term-en" class="block text-xs font-semibold text-slate-600">
            {{ tr('ภาคเรียน (EN)', 'Academic Term (EN)') }}
          </label>
          <input
            id="meta-term-en"
            v-model="ws.meta.termEn"
            type="text"
            class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
          />
        </div>
      </div>
    </section>

    <!-- Workspace JSON Backup / Restore -->
    <div class="mt-5">
      <WorkspaceBackup />
    </div>

    <!-- Action Bar -->
    <div class="action-bar">
      <div>
        <p class="text-sm font-bold text-slate-800">
          {{
            tr(
              `นำเข้าแล้ว ${ws.loadedDatasetCount} / ${DATASET_ORDER.length} ตาราง`,
              `Loaded ${ws.loadedDatasetCount} / ${DATASET_ORDER.length} datasets`,
            )
          }}
        </p>
        <p class="text-xs text-slate-600">
          {{
            ws.isAllDatasetsLoaded
              ? tr('ครบทั้ง 6 ตารางแล้ว พร้อมเข้าสู่ขั้นตรวจสอบความถูกต้องของข้อมูล', 'All 6 datasets loaded. Ready to validate data.')
              : tr('กรุณานำเข้าให้ครบทั้ง 6 ตาราง หรือกดโหลดข้อมูลตัวอย่าง', 'Please upload all 6 tables or load a sample dataset.')
          }}
        </p>
      </div>
      <button
        type="button"
        class="btn"
        :disabled="ws.loadedDatasetCount === 0"
        @click="router.push('/validate')"
      >
        <span>{{ tr('ถัดไป: ตรวจสอบและแก้ข้อมูล', 'Next: Validate & Fix') }}</span>
        <ArrowRight class="size-4" />
      </button>
    </div>

    <SampleFilesModal ref="sampleModal" @load-sample="handleLoadSample" />
    <ActionModal ref="modalRef" />
  </div>
</template>
