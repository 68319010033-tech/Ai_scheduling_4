<script setup>
import { computed } from 'vue'
import { formatLabel } from '../lib/datasetUpload'
import { tr } from '../lib/preferences'

const props = defineProps({
  report: { type: Object, required: true },
  files: { type: Array, required: true },
  replacesData: Boolean,
})
const counts = computed(() => props.report.summary?.counts)
const warnings = computed(() => [...(props.report.warnings || []), ...(props.report.diagnostics?.bottlenecks || [])])
</script>

<template>
  <div class="mb-4 space-y-3 text-sm text-slate-700 [overflow-wrap:anywhere]">
    <div class="flex flex-wrap items-center gap-2">
      <span class="status-chip bg-emerald-50 text-emerald-800" :title="report.detectedFormat">
        {{ formatLabel(report.detectedFormat) }}
      </span>
      <span class="font-semibold">{{ files.map((file) => file.name).join(', ') }}</span>
    </div>
    <p v-if="counts">
      {{ tr(`ครู ${counts.teachers} คน · ห้อง ${counts.rooms} ห้อง · กลุ่มเรียน ${counts.studentGroups} กลุ่ม · วิชา ${counts.subjects} วิชา · รวม ${report.summary.totalRequiredPeriods} คาบ`,
        `${counts.teachers} teachers · ${counts.rooms} rooms · ${counts.studentGroups} groups · ${counts.subjects} subjects · ${report.summary.totalRequiredPeriods} periods`) }}
    </p>
    <div v-if="!report.ok" role="alert" class="rounded-lg bg-red-50 p-3 text-red-800">
      <p class="font-semibold">{{ tr('ยังนำเข้าไม่ได้ กรุณาแก้ข้อมูลแล้วเลือกไฟล์ใหม่', 'Import blocked. Correct the data and select the files again.') }}</p>
      <ul class="mt-1 list-disc space-y-1 pl-5">
        <li v-for="(issue, index) in report.errors" :key="index">
          <strong>
            {{ issue.file }}
            <template v-if="issue.rowNumber">{{ tr(`บรรทัด ${issue.rowNumber}`, `Line ${issue.rowNumber}`) }}</template>
            {{ issue.field }}
          </strong>
          {{ issue.code === 'MISSING_FILE' ? tr('ไม่พบตารางนี้หรือไม่มีข้อมูล', 'Table missing or empty') : issue.message }}
        </li>
      </ul>
    </div>
    <template v-else>
      <p v-if="replacesData" class="font-medium text-amber-800">
        {{ tr('เมื่อยืนยัน ชุดข้อมูลใหม่จะแทนที่ข้อมูลและตารางเรียนที่เปิดอยู่', 'Confirming replaces the open workspace data and its current schedule.') }}
      </p>
      <p v-if="!report.cleansingLog?.length" class="text-primary-700">
        {{ tr('ผ่านการตรวจสอบ ไม่มีข้อมูลที่ต้องแก้อัตโนมัติ', 'Validation passed. No automatic changes needed.') }}
      </p>
    </template>
    <details v-if="warnings.length" class="text-amber-800">
      <summary class="cursor-pointer font-semibold">
        {{ tr(`ข้อสังเกตก่อนจัดตาราง (${warnings.length})`, `Scheduling warnings (${warnings.length})`) }}
      </summary>
      <ul class="mt-1 list-disc space-y-1 pl-5">
        <li v-for="(warning, index) in warnings" :key="index">{{ warning.message }}</li>
      </ul>
    </details>
  </div>
</template>
