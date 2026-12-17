<script setup>
import { computed, ref, watch } from 'vue'
import { ArrowRight, Trash2 } from 'lucide-vue-next'
import { describeChange } from '../lib/cleaningPreview'
import { tr } from '../lib/preferences'

const props = defineProps({ entries: { type: Array, required: true }, confirmAll: Boolean })
const file = ref('')
const limit = ref(100)
const changes = computed(() => props.entries.map(describeChange))
const files = computed(() => [...new Set(changes.value.map((item) => item.file))])
const visible = computed(() => file.value
  ? changes.value.filter((item) => item.file === file.value)
  : changes.value)
const deletionCount = computed(() => visible.value.filter((item) => item.isRow).length)
const hasServerLines = computed(() => props.entries.some((entry) => entry.source === 'backend-cleanse'))

watch(files, (names) => {
  if (!names.includes(file.value)) file.value = ''
})
watch(file, () => { limit.value = 100 })
</script>

<template>
  <div class="text-sm">
    <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
      <p class="font-semibold tabular-nums text-slate-700" aria-live="polite">
        {{ tr(`แก้ไข ${visible.length - deletionCount} ช่อง · ลบ ${deletionCount} แถว`,
          `Cell edits ${visible.length - deletionCount} · Rows removed ${deletionCount}`) }}
      </p>
      <select
        v-if="files.length > 1"
        v-model="file"
        :aria-label="tr('กรองรายการตามไฟล์', 'Filter changes by file')"
        class="max-w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
      >
        <option value="">{{ tr(`ทุกไฟล์ (${files.length})`, `All files (${files.length})`) }}</option>
        <option v-for="name in files" :key="name" :value="name">{{ name }}</option>
      </select>
    </div>
    <p v-if="file && confirmAll" class="mb-2 text-sm font-medium text-amber-800" role="status">
      {{ tr('ตัวกรองใช้ดูรายการเท่านั้น เมื่อยืนยันจะแก้ไขทุกไฟล์', 'This filter only changes the view. Confirming applies changes to all files.') }}
    </p>
    <p class="mb-3 flex flex-wrap gap-x-3 text-xs leading-relaxed text-slate-600">
      <span>{{ tr('· แทนช่องว่างส่วนเกิน  ⇥ แทนแท็บ  ↵ แทนการขึ้นบรรทัดใหม่', '· marks outer spaces, ⇥ tabs and ↵ line breaks.') }}</span>
      <span v-if="hasServerLines">{{ tr('เลขบรรทัดนับรวมหัวตาราง', 'Line numbers include the header.') }}</span>
    </p>
    <table class="block w-full text-left md:table md:table-fixed">
      <thead class="sticky top-0 z-10 hidden bg-slate-50 text-xs font-semibold text-slate-600 md:table-header-group">
        <tr>
          <th scope="col" class="w-[26%] px-3 py-2.5">{{ tr('ไฟล์และตำแหน่ง', 'File and location') }}</th>
          <th scope="col" class="w-[24%] px-3 py-2.5">{{ tr('วิธีแก้ไข', 'Action') }}</th>
          <th scope="col" class="w-[27%] px-3 py-2.5">{{ tr('ก่อนแก้ไข', 'Before') }}</th>
          <th scope="col" class="px-3 py-2.5">{{ tr('หลังแก้ไข', 'After') }}</th>
        </tr>
      </thead>
      <tbody class="block md:table-row-group">
        <tr
          v-for="(item, index) in visible.slice(0, limit)" :key="index"
          class="grid grid-cols-2 gap-3 border-b border-slate-200 py-4 align-top [overflow-wrap:anywhere] md:table-row"
        >
          <th scope="row" class="col-span-2 font-normal md:px-3 md:py-3">
            <span class="font-semibold text-primary-700">{{ item.file }}</span>
            <span class="ml-2 text-xs text-slate-600 md:ml-0 md:block">{{ item.location }} · {{ item.field }}</span>
          </th>
          <td class="col-span-2 text-slate-700 md:px-3 md:py-3">
            {{ item.method }}
          </td>
          <td class="md:px-3 md:py-3">
            <span class="mb-1 block text-xs text-slate-600 md:hidden">{{ tr('ก่อนแก้ไข', 'Before') }}</span>
            <span class="inline-block max-w-full rounded-md bg-red-50 px-2 py-1 font-mono text-xs leading-relaxed whitespace-pre-wrap text-red-800">{{ item.before }}</span>
          </td>
          <td class="relative md:px-3 md:py-3">
            <ArrowRight aria-hidden="true" class="absolute top-4 -left-3 hidden size-4 text-slate-500 md:block" />
            <span class="mb-1 block text-xs text-slate-600 md:hidden">{{ tr('หลังแก้ไข', 'After') }}</span>
            <span v-if="item.isRow" class="inline-flex items-center gap-1 text-sm font-semibold text-amber-800">
              <Trash2 class="size-3.5" />{{ item.after }}
            </span>
            <span v-else class="inline-block max-w-full rounded-md bg-emerald-50 px-2 py-1 font-mono text-xs leading-relaxed font-semibold whitespace-pre-wrap text-emerald-800">{{ item.after }}</span>
            <span v-if="item.retained" class="block text-xs font-medium text-primary-700">{{ item.retained }}</span>
          </td>
        </tr>
      </tbody>
    </table>
    <button v-if="visible.length > limit" type="button" class="btn-ghost mt-3" @click="limit += 100">
      {{ tr(`ดูเพิ่ม (เหลือ ${visible.length - limit} รายการ)`, `Show more (${visible.length - limit} remaining)`) }}
    </button>
  </div>
</template>
