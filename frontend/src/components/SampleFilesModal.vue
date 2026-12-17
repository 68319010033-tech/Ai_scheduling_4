<script setup>
import { computed, nextTick, ref } from 'vue'
import { Download, FileSpreadsheet, Sparkles, X } from 'lucide-vue-next'
import { downloadCsvFile, downloadOutputTemplateCsv } from '../lib/csv'
import { tr } from '../lib/preferences'
import {
  createSizedSampleDatasets,
  DATASET_ORDER,
  DATASET_SCHEMAS,
} from '../lib/schemas'

const emit = defineEmits(['load-sample'])

const dialogRef = ref(null)
const activeKey = ref('teacher')
const sampleSize = ref('small') // 'small' | 'medium' | 'large'

const sampleData = computed(() => createSizedSampleDatasets(sampleSize.value))
const activeSchema = computed(() => DATASET_SCHEMAS[activeKey.value])
const previewRows = computed(() => (sampleData.value[activeKey.value] || []).slice(0, 6))

function open(initialKey = 'teacher') {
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
  downloadCsvFile(schema.fileName, schema.columns, sampleData.value[key] || [])
}

function downloadAll() {
  for (const key of DATASET_ORDER) {
    downloadOne(key)
  }
}

function loadIntoWorkspace(size, withFormattingDefects = false) {
  emit('load-sample', { size, withFormattingDefects })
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
    <div class="flex max-h-[90dvh] flex-col">
      <!-- Header -->
      <div class="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
        <div>
          <p class="text-xs font-bold uppercase tracking-wider text-primary-700">
            {{ tr('แม่แบบและชุดตัวอย่าง AI60-FINAL (7 ไฟล์)', 'AI60-FINAL CSV TEMPLATES & SAMPLES (7 FILES)') }}
          </p>
          <h2 class="mt-0.5 text-xl font-bold">
            {{ tr('ตัวอย่างโครงสร้าง 7 ตาราง + ชุดเล็ก/กลาง/ใหญ่', 'All 7 Schemas + Small / Medium / Large Datasets') }}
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
        <!-- Sample Size Selector -->
        <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-xs font-bold text-slate-700">{{ tr('ขนาดชุดตัวอย่าง:', 'Sample Size:') }}</span>
            <button
              v-for="opt in [
                { key: 'small', label: tr('เล็ก (3 กลุ่ม)', 'Small (3 groups)') },
                { key: 'medium', label: tr('กลาง (6 กลุ่ม)', 'Medium (6 groups)') },
                { key: 'large', label: tr('ใหญ่ (12 กลุ่ม)', 'Large (12 groups)') },
              ]"
              :key="opt.key"
              type="button"
              class="cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors"
              :class="
                sampleSize === opt.key
                  ? 'border-primary-700 bg-primary-700 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              "
              @click="sampleSize = opt.key"
            >
              {{ opt.label }}
            </button>
          </div>
          <button
            type="button"
            class="btn-ghost min-h-8 rounded-lg px-3 py-1 text-xs"
            @click="downloadOutputTemplateCsv"
          >
            <Download class="size-3.5" />
            <span>{{ tr('โหลดแม่แบบ output_template.csv', 'Download output_template.csv') }}</span>
          </button>
        </div>

        <!-- 7 Dataset Tabs -->
        <div class="mt-4 flex flex-wrap gap-1.5">
          <button
            v-for="key in DATASET_ORDER"
            :key="key"
            type="button"
            class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors"
            :class="
              activeKey === key
                ? 'border-primary-700 bg-primary-700 text-white'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            "
            @click="activeKey = key"
          >
            <FileSpreadsheet class="size-3.5" />
            <span>{{ DATASET_SCHEMAS[key].fileName }}</span>
          </button>
        </div>

        <!-- Active Schema Details -->
        <div class="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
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
              `Showing ${previewRows.length} of ${sampleData[activeKey].length} rows`,
            )
          }}
        </p>
      </div>

      <!-- Footer -->
      <div class="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-6 py-4">
        <button type="button" class="btn-ghost min-h-10 rounded-xl px-4 text-xs" @click="downloadAll">
          <Download class="size-4" />
          <span>{{ tr('โหลดครบทั้ง 7 ไฟล์ CSV', 'Download All 7 CSVs') }}</span>
        </button>

        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            class="btn-ghost min-h-10 rounded-xl px-4 text-xs"
            @click="loadIntoWorkspace(sampleSize, true)"
          >
            <span>{{ tr('โหลดชุดทดสอบ Clean (มีช่องว่าง/แถวซ้ำ)', 'Load Dirty Formatting Test') }}</span>
          </button>
          <button
            type="button"
            class="btn min-h-10 rounded-xl px-4 text-xs"
            @click="loadIntoWorkspace(sampleSize, false)"
          >
            <Sparkles class="size-4" />
            <span>
              {{
                tr(
                  `โหลดชุดตัวอย่าง (${sampleSize === 'small' ? 'เล็ก' : sampleSize === 'medium' ? 'กลาง' : 'ใหญ่'})`,
                  `Load ${sampleSize.toUpperCase()} Sample`,
                )
              }}
            </span>
          </button>
        </div>
      </div>
    </div>
  </dialog>
</template>
