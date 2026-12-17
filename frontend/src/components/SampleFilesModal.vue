<script setup>
import { computed, nextTick, ref } from 'vue'
import { Download, FileSpreadsheet, Sparkles, X } from 'lucide-vue-next'
import { downloadCsvFile } from '../lib/csv'
import { tr } from '../lib/preferences'
import {
  createCleanSampleDatasets,
  DATASET_ORDER,
  DATASET_SCHEMAS,
} from '../lib/schemas'

const emit = defineEmits(['load-sample'])

const dialogRef = ref(null)
const activeKey = ref('student_group')
const sampleData = createCleanSampleDatasets()

const activeSchema = computed(() => DATASET_SCHEMAS[activeKey.value])
const previewRows = computed(() => (sampleData[activeKey.value] || []).slice(0, 6))

function open(initialKey = 'student_group') {
  if (DATASET_SCHEMAS[initialKey]) activeKey.value = initialKey
  nextTick(() => {
    if (dialogRef.value && !dialogRef.value.open) {
      dialogRef.value.showModal()
    }
  })
}

function close() {
  if (dialogRef.value?.open) dialogRef.value.close()
}

function onDialogClick(event) {
  if (event.target === dialogRef.value) close()
}

function downloadOne(key) {
  const schema = DATASET_SCHEMAS[key]
  if (!schema) return
  downloadCsvFile(schema.fileName, schema.columns, sampleData[key] || [])
}

function downloadAll() {
  for (const key of DATASET_ORDER) {
    downloadOne(key)
  }
}

function loadIntoWorkspace(mode) {
  emit('load-sample', mode)
  close()
}

defineExpose({ open, close })
</script>

<template>
  <dialog
    ref="dialogRef"
    class="m-auto w-[calc(100%-2rem)] max-w-4xl rounded-2xl border border-slate-200 bg-white p-0 text-slate-800 shadow-2xl backdrop:bg-slate-950/60"
    @cancel.prevent="close"
    @click="onDialogClick"
  >
    <div class="flex max-h-[88dvh] flex-col">
      <!-- Header -->
      <div class="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
        <div>
          <p class="text-xs font-bold uppercase tracking-wider text-primary-700">
            {{ tr('ตัวอย่างโครงสร้างไฟล์ CSV', 'CSV SCHEMA SAMPLES') }}
          </p>
          <h2 class="mt-0.5 text-xl font-bold">
            {{ tr('ไฟล์ตัวอย่างทั้ง 6 ตาราง (UTF-8 BOM)', 'All 6 Sample CSV Tables (UTF-8 BOM)') }}
          </h2>
        </div>
        <button
          type="button"
          class="cursor-pointer rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          :aria-label="tr('ปิดหน้าต่างตัวอย่างไฟล์', 'Close sample files modal')"
          @click="close"
        >
          <X class="size-5" />
        </button>
      </div>

      <!-- Body -->
      <div class="flex-1 overflow-y-auto p-6">
        <!-- Dataset Tabs -->
        <div class="flex flex-wrap gap-2">
          <button
            v-for="key in DATASET_ORDER"
            :key="key"
            type="button"
            class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors"
            :class="
              activeKey === key
                ? 'border-primary-700 bg-primary-700 text-white'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            "
            @click="activeKey = key"
          >
            <FileSpreadsheet class="size-3.5" />
            <span>{{ tr(DATASET_SCHEMAS[key].titleTh, DATASET_SCHEMAS[key].titleEn) }}</span>
          </button>
        </div>

        <!-- Active Schema Details -->
        <div class="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p class="font-bold text-slate-800">
                {{ activeSchema.fileName }} — {{ tr(activeSchema.titleTh, activeSchema.titleEn) }}
              </p>
              <p class="mt-0.5 text-xs text-slate-600">
                {{ tr(activeSchema.descTh, activeSchema.descEn) }}
              </p>
            </div>
            <button
              type="button"
              class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
              @click="downloadOne(activeKey)"
            >
              <Download class="size-4" />
              <span>{{ tr('ดาวน์โหลดไฟล์นี้', 'Download CSV') }}</span>
            </button>
          </div>

          <div class="mt-3 flex flex-wrap gap-1.5">
            <span
              v-for="col in activeSchema.columns"
              :key="col"
              class="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-mono text-xs font-semibold text-emerald-800"
            >
              {{ col }}
              <span class="font-sans font-normal opacity-80">
                ({{ tr(activeSchema.columnLabels[col].th, activeSchema.columnLabels[col].en) }})
              </span>
            </span>
          </div>
        </div>

        <!-- Preview Table -->
        <div class="mt-4 overflow-x-auto rounded-xl border border-slate-200">
          <table class="w-full border-collapse text-left text-xs font-table">
            <thead class="bg-slate-50 text-slate-600">
              <tr>
                <th
                  v-for="col in activeSchema.columns"
                  :key="col"
                  class="border-b border-slate-200 px-3 py-2.5 font-semibold"
                >
                  {{ col }}
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr v-for="(row, rIdx) in previewRows" :key="rIdx" class="hover:bg-slate-50">
                <td v-for="col in activeSchema.columns" :key="col" class="px-3 py-2 text-slate-700">
                  {{ row[col] }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-2 text-xs text-slate-500">
          {{
            tr(
              `แสดงตัวอย่าง ${previewRows.length} จากทั้งหมด ${sampleData[activeKey].length} แถว`,
              `Showing ${previewRows.length} of ${sampleData[activeKey].length} sample rows`,
            )
          }}
        </p>
      </div>

      <!-- Footer -->
      <div class="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-6 py-4">
        <button type="button" class="btn-ghost min-h-10 rounded-xl px-4 text-xs" @click="downloadAll">
          <Download class="size-4" />
          <span>{{ tr('ดาวน์โหลด CSV ตัวอย่างครบทั้ง 6 ไฟล์', 'Download All 6 Sample CSVs') }}</span>
        </button>

        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            class="btn-ghost min-h-10 rounded-xl px-4 text-xs"
            @click="loadIntoWorkspace('dirty')"
          >
            <span>{{ tr('โหลดชุดทดสอบ Auto-Fix (มีจุดผิด)', 'Load Dirty Sample (Test Auto-Fix)') }}</span>
          </button>
          <button
            type="button"
            class="btn min-h-10 rounded-xl px-4 text-xs"
            @click="loadIntoWorkspace('clean')"
          >
            <Sparkles class="size-4" />
            <span>{{ tr('โหลดชุดข้อมูลสะอาดเข้าสู่ระบบ', 'Load Clean Sample Dataset') }}</span>
          </button>
        </div>
      </div>
    </div>
  </dialog>
</template>
