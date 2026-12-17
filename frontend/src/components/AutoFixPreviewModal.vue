<script setup>
import { computed, nextTick, ref } from 'vue'
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  History,
  Scissors,
  Trash2,
  Undo2,
  Wand2,
  X,
} from 'lucide-vue-next'
import { executeSafeAutoFixAll } from '../lib/autoCorrect'
import { tr } from '../lib/preferences'
import { DATASET_SCHEMAS } from '../lib/schemas'
import { useWorkspaceStore } from '../stores/workspace'

const emit = defineEmits(['confirm-fix-all', 'undo'])

const ws = useWorkspaceStore()
const dialogRef = ref(null)

const mode = ref('preview') // 'preview' | 'history'
const selectedTable = ref('all')
const previewItems = ref([])

function parseRowJsonSummary(rawStr) {
  if (!rawStr) return ''
  try {
    const obj = JSON.parse(rawStr)
    if (obj && typeof obj === 'object') {
      return Object.entries(obj)
        .map(([k, v]) => `${k}: ${String(v ?? '').trim()}`)
        .filter((pair) => !pair.endsWith(': '))
        .join(' • ')
    }
  } catch {
    // Plain value
  }
  return String(rawStr)
}

function visualizeSpaces(str) {
  const s = String(str ?? '')
  const lead = s.match(/^\s+/)?.[0] || ''
  const trail = s.match(/\s+$/)?.[0] || ''
  const middle = s.slice(lead.length, trail.length ? s.length - trail.length : s.length)
  return {
    lead: lead.replace(/ /g, '·').replace(/\t/g, '→'),
    middle,
    trail: trail.replace(/ /g, '·').replace(/\t/g, '→'),
  }
}

function describeFix(reason, source) {
  if (reason === 'TRIM_WHITESPACE') {
    return {
      kind: 'trim',
      badge: tr('ตัดช่องว่างหน้า/หลัง', 'Trim Spaces'),
      how: tr('ลบช่องว่างส่วนเกินที่หัวและท้ายข้อความ โดยคงเนื้อหาเดิมทั้งหมด', 'Removes leading/trailing whitespace while keeping exact text.'),
    }
  }
  if (reason === 'EXACT_DUPLICATE_ROW') {
    return {
      kind: 'duplicate',
      badge: tr('ลบแถวซ้ำทุกช่อง', 'Remove Duplicate'),
      how: tr('ลบแถวที่มีข้อมูลซ้ำกันทุกคอลัมน์ออก โดยคงแถวต้นฉบับไว้', 'Deletes exact duplicate row while keeping the original row.'),
    }
  }
  if (reason === 'BLANK_ROW') {
    return {
      kind: 'blank',
      badge: tr('ลบแถวว่าง', 'Remove Blank Row'),
      how: tr('ลบแถวที่ว่างทุกคอลัมน์ออกจากตาราง', 'Removes completely empty row from the table.'),
    }
  }
  if (reason === 'MANUAL_DELETE_ROW') {
    return {
      kind: 'manual',
      badge: tr('ลบแถวเอง', 'Manual Delete'),
      how: tr('ผู้ใช้งานลบแถวนี้ด้วยตนเอง', 'Row removed manually by user.'),
    }
  }
  if (source === 'manual') {
    return {
      kind: 'manual',
      badge: tr('แก้ไขด้วยตนเอง', 'Manual Edit'),
      how: tr('ผู้ใช้งานแก้ไขค่าในตารางด้วยตนเอง', 'Cell updated manually by user.'),
    }
  }
  return {
    kind: 'trim',
    badge: reason || tr('ทำความสะอาด', 'Cleaned'),
    how: tr('ปรับปรุงรูปแบบข้อมูลให้พร้อมใช้งาน', 'Cleaned formatting.'),
  }
}

function normalizeLogItem(entry, idx) {
  const meta = describeFix(entry.reason, entry.source)
  const isRowDeletion = entry.after === '(deleted)' || entry.field === '(row)'
  return {
    id: `${entry.table}-${entry.row}-${entry.field}-${idx}`,
    table: entry.table,
    fileName: DATASET_SCHEMAS[entry.table]?.fileName || `${entry.table}.csv`,
    row: entry.row,
    field: entry.field,
    reason: entry.reason,
    source: entry.source,
    isRowDeletion,
    beforeRaw: String(entry.before ?? ''),
    beforeDisplay: isRowDeletion ? parseRowJsonSummary(entry.before) : String(entry.before ?? ''),
    afterRaw: String(entry.after ?? ''),
    spaces: !isRowDeletion && entry.reason === 'TRIM_WHITESPACE' ? visualizeSpaces(entry.before) : null,
    ...meta,
  }
}

const sourceList = computed(() => {
  if (mode.value === 'preview') return previewItems.value
  return [...ws.cleansingLog].reverse().map((entry, idx) => normalizeLogItem(entry, idx))
})

const countsByKind = computed(() => {
  let trim = 0
  let duplicate = 0
  let blank = 0
  let manual = 0
  for (const item of sourceList.value) {
    if (item.kind === 'trim') trim += 1
    else if (item.kind === 'duplicate') duplicate += 1
    else if (item.kind === 'blank') blank += 1
    else manual += 1
  }
  return { trim, duplicate, blank, manual }
})

const availableTables = computed(() => {
  const map = new Map()
  for (const item of sourceList.value) {
    map.set(item.table, (map.get(item.table) || 0) + 1)
  }
  return [...map.entries()].map(([table, count]) => ({
    table,
    fileName: DATASET_SCHEMAS[table]?.fileName || `${table}.csv`,
    count,
  }))
})

const filteredList = computed(() => {
  if (selectedTable.value === 'all') return sourceList.value
  return sourceList.value.filter((item) => item.table === selectedTable.value)
})

function openPreview() {
  mode.value = 'preview'
  selectedTable.value = 'all'
  const dryRun = executeSafeAutoFixAll(ws.datasets)
  previewItems.value = dryRun.logs.map((entry, idx) => normalizeLogItem(entry, idx))
  nextTick(() => {
    if (dialogRef.value && !dialogRef.value.open) {
      dialogRef.value.showModal()
    }
  })
}

function openHistory() {
  mode.value = 'history'
  selectedTable.value = 'all'
  nextTick(() => {
    if (dialogRef.value && !dialogRef.value.open) {
      dialogRef.value.showModal()
    }
  })
}

function close() {
  if (dialogRef.value?.open) dialogRef.value.close()
}

function handleConfirm() {
  emit('confirm-fix-all')
  close()
}

function handleUndoClick() {
  emit('undo')
  if (ws.cleansingLog.length === 0) close()
}

defineExpose({ openPreview, openHistory, close })
</script>

<template>
  <dialog
    ref="dialogRef"
    class="m-auto w-[calc(100%-2rem)] max-w-4xl rounded-2xl border border-slate-200 bg-white p-0 text-slate-800 shadow-2xl backdrop:bg-slate-950/60"
    @cancel.prevent="close"
    @click="(e) => e.target === dialogRef && close()"
  >
    <div class="flex max-h-[88dvh] flex-col">
      <!-- Header -->
      <div class="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
        <div class="flex items-start gap-3">
          <div class="icon-tile mt-0.5">
            <Eye v-if="mode === 'preview'" class="size-5" />
            <History v-else class="size-5" />
          </div>
          <div>
            <p class="text-xs font-bold uppercase tracking-wider text-primary-700">
              {{
                mode === 'preview'
                  ? tr('พรีวิวก่อนดำเนินการแก้ไขอัตโนมัติ', 'AUTO-FIX BEFORE / AFTER PREVIEW')
                  : tr('สรุปรายการที่แก้ไขไปแล้วทั้งหมด', 'APPLIED CHANGES SUMMARY')
              }}
            </p>
            <h2 class="mt-0.5 text-lg font-bold sm:text-xl">
              {{
                mode === 'preview'
                  ? tr(`ตรวจสอบรายการที่จะแก้ไขทั้งหมด (${sourceList.length} รายการ)`, `Preview All ${sourceList.length} Automatic Fixes`)
                  : tr(`รายละเอียดสิ่งที่แก้ไขไปแล้ว (${sourceList.length} รายการ)`, `Review ${sourceList.length} Applied Edit(s)`)
              }}
            </h2>
            <p class="mt-0.5 text-xs text-slate-500">
              {{
                mode === 'preview'
                  ? tr('แสดงตำแหน่งไฟล์ แถว คอลัมน์ วิธีการแก้ และค่าก่อน→หลังแก้ไข (ยังไม่แก้ไขข้อมูลจริงจนกว่าคุณจะกดยืนยัน)', 'Inspect exact file, row, column, fix method, and Before → After diff. Nothing changes until you confirm.')
                  : tr('แสดงประวัติทุกจุดที่ถูกปรับแก้ในชุดข้อมูลนี้ พร้อมกดย้อนกลับได้ทุกเมื่อ', 'Complete Before → After record of every modification applied to your tables.')
              }}
            </p>
          </div>
        </div>

        <button
          type="button"
          class="cursor-pointer rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          :aria-label="tr('ปิดหน้าต่างพรีวิว', 'Close preview modal')"
          @click="close"
        >
          <X class="size-5" />
        </button>
      </div>

      <!-- Summary Chips & File Filter -->
      <div class="border-b border-slate-100 bg-slate-50/80 px-6 py-3.5">
        <div class="grid gap-2.5 sm:grid-cols-3">
          <div class="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-white px-3.5 py-2.5">
            <div class="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
              <Scissors class="size-4" />
            </div>
            <div>
              <p class="text-[11px] font-semibold text-slate-500">{{ tr('ตัดช่องว่างหน้า/หลัง', 'Trim Whitespace') }}</p>
              <p class="text-base font-bold tabular-nums text-primary-700">{{ countsByKind.trim }} {{ tr('ช่อง', 'cells') }}</p>
            </div>
          </div>

          <div class="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-white px-3.5 py-2.5">
            <div class="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
              <Trash2 class="size-4" />
            </div>
            <div>
              <p class="text-[11px] font-semibold text-slate-500">{{ tr('ลบแถวซ้ำทุกช่อง', 'Exact Duplicates') }}</p>
              <p class="text-base font-bold tabular-nums text-amber-700">{{ countsByKind.duplicate }} {{ tr('แถว', 'rows') }}</p>
            </div>
          </div>

          <div class="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
            <div class="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
              <CheckCircle2 class="size-4" />
            </div>
            <div>
              <p class="text-[11px] font-semibold text-slate-500">
                {{ mode === 'preview' ? tr('ลบแถวว่าง', 'Blank Rows') : tr('แถวว่าง / แก้ไขเอง', 'Blank / Manual') }}
              </p>
              <p class="text-base font-bold tabular-nums text-slate-700">
                {{ mode === 'preview' ? countsByKind.blank : countsByKind.blank + countsByKind.manual }} {{ tr('รายการ', 'items') }}
              </p>
            </div>
          </div>
        </div>

        <!-- File Filter Pills -->
        <div v-if="availableTables.length > 1" class="mt-3 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            class="cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition-colors"
            :class="
              selectedTable === 'all'
                ? 'border-primary-700 bg-primary-700 text-white'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
            "
            @click="selectedTable = 'all'"
          >
            {{ tr(`ทั้งหมด (${sourceList.length})`, `All (${sourceList.length})`) }}
          </button>
          <button
            v-for="tab in availableTables"
            :key="tab.table"
            type="button"
            class="cursor-pointer rounded-full border px-3 py-1 font-mono text-xs font-semibold transition-colors"
            :class="
              selectedTable === tab.table
                ? 'border-primary-700 bg-primary-700 text-white'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
            "
            @click="selectedTable = tab.table"
          >
            {{ tab.fileName }} ({{ tab.count }})
          </button>
        </div>
      </div>

      <!-- Diff Table Body -->
      <div class="flex-1 overflow-y-auto px-6 py-4">
        <div v-if="filteredList.length === 0" class="rounded-xl border border-dashed border-slate-200 py-10 text-center text-sm text-slate-500">
          {{ tr('ไม่พบรายการเปลี่ยนแปลง', 'No changes to display.') }}
        </div>

        <div v-else class="overflow-x-auto rounded-xl border border-slate-200">
          <table class="w-full border-collapse text-left text-xs font-table">
            <thead class="sticky top-0 bg-slate-50 text-slate-600">
              <tr>
                <th class="border-b border-slate-200 px-3 py-2.5 font-bold">{{ tr('ไฟล์ & ตำแหน่ง', 'File & Location') }}</th>
                <th class="border-b border-slate-200 px-3 py-2.5 font-bold">{{ tr('วิธีแก้ไข', 'Fix Method') }}</th>
                <th class="border-b border-slate-200 px-3 py-2.5 font-bold">{{ tr('ก่อนแก้ไข (Before)', 'Before') }}</th>
                <th class="w-7 border-b border-slate-200 px-1 py-2.5 text-center" />
                <th class="border-b border-slate-200 px-3 py-2.5 font-bold">{{ tr('หลังแก้ไข (After)', 'After') }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr v-for="item in filteredList" :key="item.id" class="align-top hover:bg-slate-50/70">
                <!-- Location -->
                <td class="whitespace-nowrap px-3 py-2.5">
                  <p class="font-mono font-bold text-primary-700">{{ item.fileName }}</p>
                  <p class="mt-0.5 text-[11px] text-slate-500">
                    {{ tr(`แถวที่ ${item.row}`, `Row ${item.row}`) }}
                    <span v-if="!item.isRowDeletion" class="font-mono text-slate-700"> • {{ item.field }}</span>
                    <span v-else> • {{ tr('ทั้งแถว', 'Entire row') }}</span>
                  </p>
                </td>

                <!-- How -->
                <td class="px-3 py-2.5">
                  <span
                    class="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                    :class="
                      item.kind === 'trim'
                        ? 'bg-emerald-50 text-emerald-800'
                        : item.kind === 'duplicate'
                          ? 'bg-amber-50 text-amber-800'
                          : item.kind === 'blank'
                            ? 'bg-slate-100 text-slate-700'
                            : 'bg-sky-50 text-sky-700'
                    "
                  >
                    {{ item.badge }}
                  </span>
                  <p class="mt-1 max-w-[210px] text-[11px] leading-snug text-slate-500">{{ item.how }}</p>
                </td>

                <!-- Before -->
                <td class="px-3 py-2.5 font-mono">
                  <div
                    v-if="item.spaces"
                    class="inline-flex items-center rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] text-rose-800"
                  >
                    <span v-if="item.spaces.lead" class="rounded bg-rose-200/80 px-0.5 font-bold text-rose-900">{{ item.spaces.lead }}</span>
                    <span>{{ item.spaces.middle }}</span>
                    <span v-if="item.spaces.trail" class="rounded bg-rose-200/80 px-0.5 font-bold text-rose-900">{{ item.spaces.trail }}</span>
                  </div>
                  <div
                    v-else-if="item.isRowDeletion"
                    class="max-w-[230px] rounded-lg border border-rose-200 bg-rose-50/80 px-2 py-1 text-[11px] text-rose-800 line-through"
                  >
                    {{ item.beforeDisplay || tr('(แถวว่าง)', '(empty row)') }}
                  </div>
                  <div
                    v-else
                    class="max-w-[200px] truncate rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] text-rose-800"
                  >
                    {{ item.beforeDisplay || '""' }}
                  </div>
                </td>

                <td class="px-1 py-3 text-center text-slate-400">
                  <ArrowRight class="mx-auto size-3.5" />
                </td>

                <!-- After -->
                <td class="px-3 py-2.5 font-mono">
                  <span
                    v-if="item.isRowDeletion"
                    class="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 font-sans text-[11px] font-bold text-amber-800"
                  >
                    <Trash2 class="size-3" />
                    <span>{{ tr('ลบแถวนี้ออก', 'Row removed') }}</span>
                  </span>
                  <span
                    v-else
                    class="inline-flex items-center rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-800"
                  >
                    {{ item.afterRaw }}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <p v-if="countsByKind.trim > 0" class="mt-2.5 text-[11px] text-slate-500">
          {{ tr('หมายเหตุ: สัญลักษณ์จุดสีแดง (·) แสดงตำแหน่งช่องว่างส่วนเกินที่อยู่หน้า/หลังข้อความที่จะถูกตัดออก', 'Note: Red dot markers (·) highlight leading/trailing spaces that will be trimmed.') }}
        </p>
      </div>

      <!-- Footer -->
      <div class="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-6 py-4">
        <p class="text-xs text-slate-500">
          {{
            mode === 'preview'
              ? tr('ระบบจะไม่แก้ไขเนื้อหาข้อเท็จจริง และสามารถกด Undo ย้อนกลับได้ทุกเมื่อ', 'Factual values are never altered, and you can undo anytime.')
              : tr('คุณสามารถย้อนกลับการแก้ไขล่าสุดได้ด้วยปุ่ม Undo', 'You can revert the latest edit with Undo.')
          }}
        </p>

        <div class="flex flex-wrap items-center gap-2">
          <button
            v-if="mode === 'history' && ws.undoStack.length > 0"
            type="button"
            class="btn-ghost min-h-10 rounded-xl px-4 text-xs"
            @click="handleUndoClick"
          >
            <Undo2 class="size-4" />
            <span>{{ tr('ย้อนกลับล่าสุด (Undo)', 'Undo Latest') }}</span>
          </button>

          <button type="button" class="btn-ghost min-h-10 rounded-xl px-4 text-xs" @click="close">
            {{ mode === 'preview' ? tr('ยกเลิก', 'Cancel') : tr('ปิดหน้าต่าง', 'Close') }}
          </button>

          <button
            v-if="mode === 'preview' && sourceList.length > 0"
            type="button"
            class="btn min-h-10 rounded-xl px-5 text-xs"
            @click="handleConfirm"
          >
            <Wand2 class="size-4" />
            <span>{{ tr(`ยืนยันแก้ไขทั้งหมด (${sourceList.length} รายการ)`, `Apply All ${sourceList.length} Fixes`) }}</span>
          </button>
        </div>
      </div>
    </div>
  </dialog>
</template>
