<script setup>
import { onBeforeUnmount, ref } from 'vue'
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  FolderUp,
  Loader2,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-vue-next'
import { tr } from '../lib/preferences'

const props = defineProps({
  hasLoadedData: {
    type: Boolean,
    default: false,
  },
  onImportFiles: {
    type: Function,
    required: true,
  },
})

const emit = defineEmits(['clear-all'])

const selectedFiles = ref([])
const isDragging = ref(false)
const uploading = ref(false)
const progress = ref(0)
const toast = ref(null) // { message, type: 'success' | 'error' }
const fileInputRef = ref(null)

let toastTimer = null

function showToast(message, type = 'success') {
  if (toastTimer) clearTimeout(toastTimer)
  toast.value = { message, type }
  toastTimer = setTimeout(() => {
    toast.value = null
  }, 4500)
}

function dismissToast() {
  if (toastTimer) clearTimeout(toastTimer)
  toast.value = null
}

function formatFileSize(bytes) {
  if (!Number.isFinite(bytes)) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function addFiles(fileList) {
  const incoming = Array.from(fileList || [])
  if (incoming.length === 0) return

  const next = [...selectedFiles.value]
  for (const file of incoming) {
    const duplicate = next.some((p) => p.name === file.name && p.size === file.size)
    if (!duplicate) next.push(file)
  }
  selectedFiles.value = next
}

function handleFileChange(event) {
  if (event.target.files && event.target.files.length > 0) {
    addFiles(event.target.files)
  }
  event.target.value = ''
}

function openFilePicker() {
  if (uploading.value) return
  fileInputRef.value?.click()
}

function handleDrop(event) {
  isDragging.value = false
  if (uploading.value) return
  if (event.dataTransfer?.files && event.dataTransfer.files.length > 0) {
    addFiles(event.dataTransfer.files)
  }
}

function handleDragOver() {
  if (!uploading.value) isDragging.value = true
}

function handleDragLeave() {
  isDragging.value = false
}

function removeFile(index) {
  selectedFiles.value = selectedFiles.value.filter((_, idx) => idx !== index)
  if (fileInputRef.value) fileInputRef.value.value = ''
}

function clearQueue() {
  selectedFiles.value = []
  if (fileInputRef.value) fileInputRef.value.value = ''
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function handleUpload() {
  if (selectedFiles.value.length === 0 || uploading.value) return
  uploading.value = true
  progress.value = 12

  try {
    const filesToProcess = [...selectedFiles.value]
    const result = await props.onImportFiles(filesToProcess, (pct) => {
      progress.value = Math.max(progress.value, Math.min(95, Math.round(pct)))
    })

    progress.value = 100
    await sleep(220)

    const okCount = result?.okCount ?? 0
    const failCount = result?.failCount ?? 0

    if (okCount > 0 && failCount === 0) {
      showToast(
        tr(
          `อัปโหลดและนำเข้าไฟล์สำเร็จ ${okCount} ไฟล์แล้ว`,
          `Successfully uploaded and imported ${okCount} file(s)!`,
        ),
        'success',
      )
      selectedFiles.value = []
    } else if (okCount > 0 && failCount > 0) {
      showToast(
        tr(
          `นำเข้าสำเร็จ ${okCount} ไฟล์ แต่มี ${failCount} ไฟล์ที่โครงสร้างไม่ตรง`,
          `Imported ${okCount} file(s), but ${failCount} file(s) had invalid headers.`,
        ),
        'error',
      )
      selectedFiles.value = []
    } else {
      showToast(
        tr(
          'ไม่สามารถนำเข้าไฟล์ได้ กรุณาตรวจสอบหัวคอลัมน์ CSV ให้ตรงตามคู่มือ',
          'Could not import selected file(s). Please verify CSV column headers.',
        ),
        'error',
      )
    }
  } catch {
    showToast(
      tr('เกิดข้อผิดพลาดระหว่างอัปโหลดไฟล์ กรุณาลองใหม่อีกครั้ง', 'An error occurred while uploading files.'),
      'error',
    )
  } finally {
    uploading.value = false
    setTimeout(() => {
      if (!uploading.value) progress.value = 0
    }, 300)
  }
}

onBeforeUnmount(() => {
  if (toastTimer) clearTimeout(toastTimer)
})
</script>

<template>
  <section class="uploader-shell card animate-fade-in">
    <div class="mx-auto w-full max-w-2xl">
      <input
        ref="fileInputRef"
        type="file"
        accept=".csv,text/csv"
        multiple
        class="hidden"
        :aria-label="tr('เลือกไฟล์ CSV', 'Select CSV files')"
        @change="handleFileChange"
      />

      <!-- Clickable Dashed Dropzone -->
      <div
        role="button"
        tabindex="0"
        class="uploader-dropzone group flex min-h-[164px] w-full cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-5 py-7 text-center transition-all duration-200"
        :class="
          isDragging
            ? 'uploader-dropzone-active border-primary-600 bg-emerald-50/90 scale-[1.005]'
            : 'border-emerald-300/90 bg-slate-50/75 hover:border-primary-600 hover:bg-emerald-50/45'
        "
        @click="openFilePicker"
        @keydown.enter.prevent="openFilePicker"
        @keydown.space.prevent="openFilePicker"
        @dragover.prevent="handleDragOver"
        @dragleave.prevent="handleDragLeave"
        @drop.prevent="handleDrop"
      >
        <div
          class="uploader-icon-badge mb-3 inline-flex size-14 items-center justify-center rounded-2xl bg-emerald-100/90 text-primary-700 shadow-xs transition-transform duration-200 group-hover:-translate-y-1"
          :class="isDragging ? 'animate-bounce' : ''"
        >
          <FolderUp class="size-7" />
        </div>

        <p class="text-base font-bold text-slate-800">
          {{ tr('ลากวางไฟล์ CSV ที่นี่ หรือ ', 'Drag & drop CSV files here, or ') }}
          <span class="text-primary-700 underline decoration-2 underline-offset-2">
            {{ tr('เลือกจากเครื่อง', 'browse') }}
          </span>
        </p>

        <p class="mt-1.5 max-w-xl text-xs text-slate-500">
          {{
            tr(
              'รองรับไฟล์ teacher, room, student_group, teach, timeslot, register และ subject (.csv เลือกพร้อมกันได้สูงสุด 7 ไฟล์)',
              'Supports teacher, room, student_group, teach, timeslot, register & subject (.csv, select up to 7 files at once)',
            )
          }}
        </p>
      </div>

      <!-- Single File Preview Row -->
      <div v-if="selectedFiles.length === 1" class="mt-4 animate-fade-in">
        <div class="uploader-file-row flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 shadow-2xs">
          <div class="flex size-12 shrink-0 items-center justify-center rounded-xl bg-white text-primary-700 border border-emerald-200">
            <FileSpreadsheet class="size-6" />
          </div>
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-bold text-slate-800">{{ selectedFiles[0].name }}</p>
            <p class="text-xs text-slate-500">
              {{ formatFileSize(selectedFiles[0].size) }} • {{ tr('พร้อมอัปโหลด', 'Ready to upload') }}
            </p>
          </div>
          <button
            type="button"
            class="uploader-remove-btn inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-600 transition-colors hover:bg-rose-600 hover:text-white"
            :aria-label="tr('นำไฟล์นี้ออก', 'Remove file')"
            @click.stop="removeFile(0)"
          >
            <X class="size-4" />
          </button>
        </div>
      </div>

      <!-- Multiple Files Pills -->
      <div v-else-if="selectedFiles.length > 1" class="mt-4 animate-fade-in">
        <div class="mb-2 flex items-center justify-between text-xs">
          <span class="font-semibold text-slate-600">
            {{ tr(`เลือกไว้แล้ว ${selectedFiles.length} ไฟล์ (กดปุ่มด้านล่างเพื่ออัปโหลด)`, `${selectedFiles.length} files selected (click Upload below)`) }}
          </span>
          <button
            type="button"
            class="cursor-pointer font-semibold text-rose-600 hover:underline"
            @click="clearQueue"
          >
            {{ tr('ล้างรายการที่เลือก', 'Clear selection') }}
          </button>
        </div>
        <div class="max-h-40 overflow-y-auto rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 uploader-pills-box">
          <div class="flex flex-wrap gap-2">
            <span
              v-for="(file, idx) in selectedFiles"
              :key="`${file.name}-${file.size}`"
              class="uploader-pill inline-flex max-w-full items-center gap-1.5 rounded-full border border-emerald-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs"
              :title="file.name"
            >
              <FileSpreadsheet class="size-3.5 shrink-0 text-primary-700" />
              <span class="max-w-[160px] truncate">{{ file.name }}</span>
              <span class="text-[10px] font-normal text-slate-400">({{ formatFileSize(file.size) }})</span>
              <button
                type="button"
                class="ml-0.5 inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-rose-600 transition-colors hover:bg-rose-100"
                :aria-label="tr(`นำไฟล์ ${file.name} ออก`, `Remove ${file.name}`)"
                @click.stop="removeFile(idx)"
              >
                <X class="size-3.5" />
              </button>
            </span>
          </div>
        </div>
      </div>

      <!-- Upload Progress Bar -->
      <div v-if="uploading" class="mt-4 animate-fade-in">
        <div class="mb-1 flex items-center justify-between text-xs font-semibold text-primary-700">
          <span>{{ tr('กำลังนำเข้าไฟล์ข้อมูล...', 'Importing CSV datasets...') }}</span>
          <span class="tabular-nums">{{ progress }}%</span>
        </div>
        <div class="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
          <div
            class="h-full rounded-full bg-primary-600 transition-all duration-200"
            :style="{ width: `${progress}%` }"
          />
        </div>
      </div>

      <!-- Primary Upload & Optional Reset Buttons -->
      <div class="mt-5 flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          class="btn min-h-11 flex-1 rounded-xl text-sm shadow-sm transition-transform active:scale-[0.99]"
          :disabled="selectedFiles.length === 0 || uploading"
          @click="handleUpload"
        >
          <Loader2 v-if="uploading" class="size-4 animate-spin" />
          <UploadCloud v-else class="size-4" />
          <span>
            {{
              uploading
                ? tr('กำลังอัปโหลด...', 'Uploading...')
                : selectedFiles.length > 0
                  ? tr(`อัปโหลด ${selectedFiles.length} ไฟล์เข้าสู่ระบบ`, `Upload ${selectedFiles.length} File(s)`)
                  : tr('เลือกไฟล์ด้านบนเพื่ออัปโหลด', 'Select Files Above to Upload')
            }}
          </span>
        </button>

        <button
          v-if="hasLoadedData"
          type="button"
          class="uploader-reset-btn inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-bold text-rose-600 transition-all hover:border-rose-600 hover:bg-rose-600 hover:text-white"
          :disabled="uploading"
          @click="emit('clear-all')"
        >
          <Trash2 class="size-4" />
          <span>{{ tr('ล้างข้อมูลทั้งหมด', 'Reset All') }}</span>
        </button>
      </div>
    </div>

    <!-- Floating Toast Notification -->
    <Teleport to="body">
      <div
        v-if="toast"
        role="alert"
        class="fixed right-5 top-5 z-50 flex max-w-sm items-center gap-2.5 rounded-xl px-4 py-3 text-sm font-semibold text-white shadow-xl animate-fade-in"
        :class="toast.type === 'success' ? 'bg-primary-700' : 'bg-rose-600'"
      >
        <CheckCircle2 v-if="toast.type === 'success'" class="size-5 shrink-0" />
        <AlertCircle v-else class="size-5 shrink-0" />
        <span class="flex-1">{{ toast.message }}</span>
        <button
          type="button"
          class="ml-1 inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-white/80 hover:bg-white/15 hover:text-white"
          :aria-label="tr('ปิดการแจ้งเตือน', 'Dismiss notification')"
          @click="dismissToast"
        >
          <X class="size-4" />
        </button>
      </div>
    </Teleport>
  </section>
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

.workspace .uploader-shell {
  background: linear-gradient(180deg, #ffffff 0%, #f1faf5 100%);
  border-color: #c8e6d8;
}

:global(:root[data-theme="dark"]) .workspace .uploader-shell {
  background: linear-gradient(180deg, #13211e 0%, #162924 100%);
  border-color: #2b473f;
}

:global(:root[data-theme="dark"]) .uploader-dropzone {
  background-color: rgba(15, 26, 23, 0.72);
  border-color: rgba(52, 211, 153, 0.38);
}

:global(:root[data-theme="dark"]) .uploader-dropzone:hover,
:global(:root[data-theme="dark"]) .uploader-dropzone-active {
  background-color: rgba(16, 185, 129, 0.14);
  border-color: #34d399;
}

:global(:root[data-theme="dark"]) .uploader-icon-badge {
  background-color: rgba(16, 185, 129, 0.2);
  color: #6ee7b7;
}

:global(:root[data-theme="dark"]) .uploader-file-row {
  background-color: rgba(16, 185, 129, 0.12);
  border-color: rgba(52, 211, 153, 0.35);
}

:global(:root[data-theme="dark"]) .uploader-pills-box {
  background-color: rgba(15, 26, 23, 0.7);
  border-color: #2a403a;
}

:global(:root[data-theme="dark"]) .uploader-pill {
  background-color: #162723;
  border-color: rgba(52, 211, 153, 0.32);
  color: #e2e8f0;
}

:global(:root[data-theme="dark"]) .uploader-remove-btn,
:global(:root[data-theme="dark"]) .uploader-reset-btn {
  background-color: rgba(244, 63, 94, 0.16);
  border-color: rgba(251, 113, 133, 0.4);
  color: #fda4af;
}

:global(:root[data-theme="dark"]) .uploader-remove-btn:hover,
:global(:root[data-theme="dark"]) .uploader-reset-btn:hover {
  background-color: #e11d48;
  border-color: #f43f5e;
  color: #ffffff;
}
</style>
