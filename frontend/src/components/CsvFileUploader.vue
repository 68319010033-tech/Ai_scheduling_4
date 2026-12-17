<script setup>
import { onBeforeUnmount, ref } from 'vue'
import {
  AlertCircle,
  CheckCircle2,
  FolderUp,
  Loader2,
  X,
} from 'lucide-vue-next'
import { tr } from '../lib/preferences'

const props = defineProps({
  embedded: {
    type: Boolean,
    default: false,
  },
  onImportFiles: {
    type: Function,
    required: true,
  },
})

const isDragging = ref(false)
const uploading = ref(false)
const progress = ref(0)
const currentCount = ref(0)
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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function processIncomingFiles(fileList) {
  const files = Array.from(fileList || [])
  if (files.length === 0 || uploading.value) return

  uploading.value = true
  currentCount.value = files.length
  progress.value = 18

  try {
    const result = await props.onImportFiles(files, (pct) => {
      progress.value = Math.max(progress.value, Math.min(95, Math.round(pct)))
    })

    progress.value = 100
    await sleep(220)

    const okCount = result?.okCount ?? 0
    const failCount = result?.failCount ?? 0

    if (okCount > 0 && failCount === 0) {
      showToast(
        tr(
          `นำเข้าไฟล์สำเร็จ ${okCount} ไฟล์เรียบร้อยแล้ว`,
          `Successfully imported ${okCount} file(s)!`,
        ),
        'success',
      )
    } else if (okCount > 0 && failCount > 0) {
      showToast(
        tr(
          `นำเข้าสำเร็จ ${okCount} ไฟล์ แต่มี ${failCount} ไฟล์ที่โครงสร้างไม่ตรง`,
          `Imported ${okCount} file(s), but ${failCount} file(s) had invalid headers.`,
        ),
        'error',
      )
    } else {
      showToast(
        tr(
          'ไม่สามารถนำเข้าไฟล์ได้ กรุณาตรวจสอบหัวคอลัมน์ CSV ให้ตรงตามคู่มือ',
          'Could not import file(s). Please check CSV column headers in the Guide.',
        ),
        'error',
      )
    }
  } catch {
    showToast(
      tr('เกิดข้อผิดพลาดระหว่างนำเข้าไฟล์ กรุณาลองใหม่อีกครั้ง', 'An error occurred while importing files.'),
      'error',
    )
  } finally {
    uploading.value = false
    currentCount.value = 0
    setTimeout(() => {
      if (!uploading.value) progress.value = 0
    }, 300)
  }
}

function handleFileChange(event) {
  if (event.target.files && event.target.files.length > 0) {
    void processIncomingFiles(event.target.files)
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
    void processIncomingFiles(event.dataTransfer.files)
  }
}

function handleDragOver() {
  if (!uploading.value) isDragging.value = true
}

function handleDragLeave() {
  isDragging.value = false
}

onBeforeUnmount(() => {
  if (toastTimer) clearTimeout(toastTimer)
})
</script>

<template>
  <div :class="embedded ? 'w-full' : 'uploader-shell card animate-fade-in'">
    <div :class="embedded ? 'w-full' : 'mx-auto w-full max-w-2xl'">
      <input
        ref="fileInputRef"
        type="file"
        accept=".csv,text/csv"
        multiple
        class="hidden"
        :aria-label="tr('เลือกไฟล์ CSV', 'Select CSV files')"
        @change="handleFileChange"
      />

      <!-- Clickable Dashed Dropzone (Auto-Uploads Immediately) -->
      <div
        role="button"
        tabindex="0"
        class="uploader-dropzone group flex min-h-[168px] w-full cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-5 py-8 text-center transition-all duration-200"
        :class="
          isDragging
            ? 'uploader-dropzone-active border-primary-600 bg-emerald-50/90 scale-[1.003]'
            : 'border-emerald-300/90 bg-white/85 hover:border-primary-600 hover:bg-emerald-50/45'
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
          <Loader2 v-if="uploading" class="size-7 animate-spin" />
          <FolderUp v-else class="size-7" />
        </div>

        <p class="text-base font-bold text-slate-800 sm:text-lg">
          <template v-if="uploading">
            {{ tr(`กำลังนำเข้าไฟล์ข้อมูล (${currentCount} ไฟล์)...`, `Importing ${currentCount} file(s)...`) }}
          </template>
          <template v-else>
            {{ tr('ลากวางไฟล์ CSV ที่นี่ หรือ ', 'Drag & drop CSV files here, or ') }}
            <span class="text-primary-700 underline decoration-2 underline-offset-2">
              {{ tr('เลือกไฟล์จากเครื่อง', 'browse') }}
            </span>
          </template>
        </p>

        <p class="mt-1.5 max-w-xl text-xs text-slate-500">
          {{
            tr(
              'รองรับไฟล์ .csv ทั้ง 7 ตาราง — เลือกพร้อมกันได้สูงสุด 7 ไฟล์ ระบบจะนำเข้าให้อัตโนมัติทันทีโดยไม่ต้องกดยืนยันซ้ำ',
              'Supports all 7 .csv tables — select up to 7 files at once; files import immediately without extra confirmation.',
            )
          }}
        </p>

        <!-- Inline Progress Bar while importing -->
        <div v-if="uploading" class="mt-4 w-full max-w-md">
          <div class="h-2.5 w-full overflow-hidden rounded-full bg-emerald-100">
            <div
              class="h-full rounded-full bg-primary-600 transition-all duration-200"
              :style="{ width: `${progress}%` }"
            />
          </div>
        </div>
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

.workspace .uploader-shell {
  background: linear-gradient(180deg, #ffffff 0%, #f1faf5 100%);
  border-color: #c8e6d8;
}

:global(:root[data-theme="dark"]) .workspace .uploader-shell {
  background: linear-gradient(180deg, #13211e 0%, #162924 100%);
  border-color: #2b473f;
}

:global(:root[data-theme="dark"]) .uploader-dropzone {
  background-color: rgba(19, 33, 30, 0.85);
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
</style>
