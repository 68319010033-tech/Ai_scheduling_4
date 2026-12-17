<script setup>
import { ref } from 'vue'
import { FolderUp, Loader2 } from 'lucide-vue-next'
import { tr } from '../lib/preferences'

const props = defineProps({ busy: Boolean, online: Boolean })
const emit = defineEmits(['select'])
const dragging = ref(false)
const input = ref(null)

function select(files) {
  dragging.value = false
  if (files?.length && !props.busy) emit('select', Array.from(files))
  input.value.value = ''
}
</script>

<template>
  <input
    ref="input"
    type="file"
    multiple
    accept=".csv,.xlsx,.zip,.json"
    class="hidden"
    :disabled="busy"
    :aria-label="tr('เลือกไฟล์ข้อมูล', 'Choose dataset files')"
    @change="select($event.target.files)"
  />
  <button
    type="button"
    class="flex min-h-44 w-full cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-5 py-7 text-center transition-colors disabled:cursor-wait"
    :class="dragging ? 'border-primary-700 bg-emerald-50' : 'border-emerald-300 bg-white hover:bg-emerald-50'"
    :aria-busy="busy"
    :disabled="busy"
    @click="input.click()"
    @dragover.prevent="dragging = true"
    @dragleave.prevent="dragging = false"
    @drop.prevent="select($event.dataTransfer.files)"
  >
    <Loader2 v-if="busy" class="mb-2 size-8 animate-spin text-primary-700" />
    <FolderUp v-else class="pointer-events-none mb-2 size-8 text-primary-700" />
    <span class="pointer-events-none text-base font-bold text-slate-800 sm:text-lg">
      <template v-if="busy">{{ tr('กำลังนำเข้าข้อมูล…', 'Importing data…') }}</template>
      <template v-else>
        {{ tr('ลากไฟล์มาวางที่นี่ หรือ', 'Drop files here or') }}
        <span class="text-primary-700 underline underline-offset-4">{{ tr('เลือกไฟล์จากเครื่อง', 'browse') }}</span>
      </template>
    </span>
    <span class="pointer-events-none mt-1 text-sm text-slate-600">
      {{ online
        ? tr('CSV 7 ไฟล์ หรือ Excel (.xlsx), ZIP, JSON อย่างใดอย่างหนึ่ง 1 ไฟล์', '7 CSV files or one Excel (.xlsx), ZIP or JSON file')
        : tr('โหมดออฟไลน์นำเข้า CSV ได้โดยตรง เข้าสู่ระบบออนไลน์เพื่อใช้ Excel, ZIP และ JSON', 'Offline mode imports CSV directly. Sign in online for Excel, ZIP and JSON.') }}
    </span>
    <span class="pointer-events-none mt-1 text-xs text-slate-600">
      {{ tr('สูงสุด 15 MB ต่อไฟล์', 'Up to 15 MB per file') }}
    </span>
  </button>
</template>
