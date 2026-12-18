<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  FileType2,
  RectangleHorizontal,
  RectangleVertical,
  Search,
  X,
} from 'lucide-vue-next'
import { lang, tr } from '../lib/preferences'
import { formatFilterOptionLabel, getEntitiesByMode } from '../lib/timetableFormat'
import { useWorkspaceStore } from '../stores/workspace'

const emit = defineEmits(['confirm'])

const ws = useWorkspaceStore()
const dialogRef = ref(null)

const format = ref('excel') // 'excel' | 'word' | 'pdf'
const entityMode = ref('group') // 'group' | 'teacher' | 'room'
const scope = ref('all') // 'all' | 'filter' | 'specific'
const orientation = ref('landscape') // 'landscape' | 'portrait' (PDF only)
const filterValue = ref('')
const selectedIds = ref([])
const specificSearch = ref('')

const modeCounts = computed(() => ({
  group: getEntitiesByMode(ws.datasets, 'group').length,
  teacher: getEntitiesByMode(ws.datasets, 'teacher').length,
  room: getEntitiesByMode(ws.datasets, 'room').length,
}))

const entities = computed(() => getEntitiesByMode(ws.datasets, entityMode.value))

const filterOptions = computed(() => {
  const set = new Set(entities.value.map((e) => e.filterGroup).filter(Boolean))
  return [...set].sort()
})

const filteredSpecificEntities = computed(() => {
  const q = specificSearch.value.trim().toLowerCase()
  if (!q) return entities.value
  return entities.value.filter(
    (item) =>
      item.code.toLowerCase().includes(q) ||
      item.name.toLowerCase().includes(q) ||
      item.sublabel.toLowerCase().includes(q),
  )
})

const resolvedEntities = computed(() => {
  if (scope.value === 'all') return entities.value
  if (scope.value === 'filter') {
    return filterValue.value
      ? entities.value.filter((e) => e.filterGroup === filterValue.value)
      : []
  }
  const idSet = new Set(selectedIds.value)
  return entities.value.filter((e) => idSet.has(e.id))
})

const formatMeta = computed(() => {
  if (format.value === 'word') {
    return {
      icon: FileText,
      badge: '.docx',
      badgeClass: 'bg-sky-50 text-sky-700',
      tileClass: 'bg-sky-50 text-sky-700',
      title: tr('ส่งออกเอกสาร Word (.docx)', 'Export Word Document (.docx)'),
      subtitle: tr(
        'จัดหน้า A4 แนวนอน ฟอนต์ TH Sarabun New แยก 1 ตารางต่อ 1 หน้า',
        'A4 Landscape with TH Sarabun New, one timetable per page.',
      ),
      ext: 'docx',
      unitTh: 'หน้า',
      unitEn: 'page(s)',
    }
  }
  if (format.value === 'pdf') {
    return {
      icon: FileType2,
      badge: '.pdf',
      badgeClass: 'bg-amber-50 text-amber-800',
      tileClass: 'bg-amber-50 text-amber-800',
      title: tr('ส่งออกเอกสาร PDF (.pdf)', 'Export Direct PDF (.pdf)'),
      subtitle: tr(
        'สร้างไฟล์ PDF พร้อมพิมพ์ พื้นขาวคมชัด เลือกแนวกระดาษได้ทั้งแนวนอนและแนวตั้ง',
        'Print-ready crisp white PDF supporting both Landscape and Portrait A4.',
      ),
      ext: 'pdf',
      unitTh: 'หน้า',
      unitEn: 'page(s)',
    }
  }
  return {
    icon: FileSpreadsheet,
    badge: '.xlsx',
    badgeClass: 'bg-emerald-50 text-emerald-800',
    tileClass: 'bg-emerald-50 text-emerald-800',
    title: tr('ส่งออกตาราง Excel (.xlsx)', 'Export Excel Workbook (.xlsx)'),
    subtitle: tr(
      'แยก 1 ตารางต่อ 1 ชีตอัตโนมัติ พร้อมตารางสรุปรายวิชาและยอดรวม ท/ป/น/ช',
      'One formatted worksheet per timetable with 2-column subject summary.',
    ),
    ext: 'xlsx',
    unitTh: 'ชีต',
    unitEn: 'sheet(s)',
  }
})

const filterScopeLabel = computed(() => {
  if (entityMode.value === 'teacher') return tr('ตามตำแหน่งครู', 'By Role')
  if (entityMode.value === 'room') return tr('ตามประเภทห้อง', 'By Room Type')
  return tr('ตามครูที่ปรึกษา', 'By Advisor')
})

const outputFileName = computed(() =>
  format.value === 'pdf'
    ? `timetable-${entityMode.value}-${orientation.value}.pdf`
    : `timetable-${entityMode.value}.${formatMeta.value.ext}`,
)

const institutionDisplay = computed(() =>
  lang.value === 'en'
    ? ws.meta.institutionEn || ws.meta.institutionTh
    : ws.meta.institutionTh || ws.meta.institutionEn,
)

watch(entityMode, () => {
  filterValue.value = filterOptions.value[0] || ''
  selectedIds.value = entities.value.map((e) => e.id)
  specificSearch.value = ''
})

function open(targetFormat = 'excel') {
  format.value = targetFormat
  filterValue.value = filterOptions.value[0] || ''
  selectedIds.value = entities.value.map((e) => e.id)
  specificSearch.value = ''
  nextTick(() => {
    if (dialogRef.value && !dialogRef.value.open) {
      dialogRef.value.showModal()
    }
  })
}

function close() {
  if (dialogRef.value?.open) dialogRef.value.close()
}

function toggleId(id) {
  if (selectedIds.value.includes(id)) {
    selectedIds.value = selectedIds.value.filter((x) => x !== id)
  } else {
    selectedIds.value = [...selectedIds.value, id]
  }
}

function selectAllSpecific() {
  const merged = new Set(selectedIds.value)
  for (const item of filteredSpecificEntities.value) merged.add(item.id)
  selectedIds.value = [...merged]
}

function clearAllSpecific() {
  if (!specificSearch.value.trim()) {
    selectedIds.value = []
    return
  }
  const removeSet = new Set(filteredSpecificEntities.value.map((i) => i.id))
  selectedIds.value = selectedIds.value.filter((id) => !removeSet.has(id))
}

function submit() {
  if (resolvedEntities.value.length === 0) return
  emit('confirm', {
    format: format.value,
    mode: entityMode.value,
    entities: resolvedEntities.value,
    orientation: format.value === 'pdf' ? orientation.value : 'landscape',
  })
  close()
}

defineExpose({ open, close })
</script>

<template>
  <dialog
    ref="dialogRef"
    class="m-auto w-[calc(100%-2rem)] max-w-xl rounded-2xl border border-slate-200 bg-white p-0 text-slate-800 shadow-2xl backdrop:bg-slate-950/60"
    @cancel.prevent="close"
    @click="(e) => e.target === dialogRef && close()"
  >
    <div class="flex max-h-[90dvh] flex-col">
      <!-- Header -->
      <div class="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-4">
        <div class="flex items-start gap-3">
          <div
            class="inline-flex size-10 shrink-0 items-center justify-center rounded-xl"
            :class="formatMeta.tileClass"
          >
            <component :is="formatMeta.icon" class="size-5" />
          </div>
          <div>
            <div class="flex items-center gap-2">
              <h2 class="text-base font-bold sm:text-lg">{{ formatMeta.title }}</h2>
              <span class="rounded-full px-2 py-0.5 font-mono text-[11px] font-bold" :class="formatMeta.badgeClass">
                {{ formatMeta.badge }}
              </span>
            </div>
            <p class="mt-0.5 text-xs text-slate-500">{{ formatMeta.subtitle }}</p>
          </div>
        </div>
        <button
          type="button"
          class="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          :aria-label="tr('ปิดหน้าต่างส่งออก', 'Close export modal')"
          @click="close"
        >
          <X class="size-5" />
        </button>
      </div>

      <!-- Body -->
      <div class="flex-1 space-y-4 overflow-y-auto px-6 py-4">
        <!-- Step 1: Perspective -->
        <div>
          <p class="text-xs font-bold text-slate-700">
            {{ tr('1. เลือกรูปแบบตารางที่ต้องการออกเอกสาร', '1. Timetable Perspective') }}
          </p>
          <div class="mt-2 grid grid-cols-3 gap-2">
            <button
              v-for="opt in [
                { key: 'group', label: tr('กลุ่มเรียน', 'Groups'), count: modeCounts.group },
                { key: 'teacher', label: tr('ครูผู้สอน', 'Teachers'), count: modeCounts.teacher },
                { key: 'room', label: tr('ห้องเรียน', 'Rooms'), count: modeCounts.room },
              ]"
              :key="opt.key"
              type="button"
              class="cursor-pointer rounded-xl border px-2 py-2.5 text-xs font-semibold transition-colors"
              :class="
                entityMode === opt.key
                  ? 'border-primary-700 bg-primary-700 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              "
              @click="entityMode = opt.key"
            >
              <span>{{ opt.label }}</span>
              <span
                class="ml-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums"
                :class="entityMode === opt.key ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-600'"
              >
                {{ opt.count }}
              </span>
            </button>
          </div>
        </div>

        <!-- Step 2: Scope Selection -->
        <div>
          <p class="text-xs font-bold text-slate-700">
            {{ tr('2. เลือกขอบเขตรายการที่จะส่งออก', '2. Select Which Items to Export') }}
          </p>
          <div class="mt-2 grid grid-cols-3 gap-2">
            <button
              v-for="opt in [
                { key: 'all', label: tr(`ทั้งหมด (${entities.length})`, `All (${entities.length})`) },
                { key: 'filter', label: filterScopeLabel },
                { key: 'specific', label: tr('เลือกเองทีละรายการ', 'Pick Specific') },
              ]"
              :key="opt.key"
              type="button"
              class="cursor-pointer rounded-xl border px-2 py-2.5 text-xs font-semibold transition-colors"
              :class="
                scope === opt.key
                  ? 'border-primary-700 bg-primary-700 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              "
              @click="scope = opt.key"
            >
              {{ opt.label }}
            </button>
          </div>
        </div>

        <!-- Filter Dropdown -->
        <div v-if="scope === 'filter'">
          <label for="exp-filter" class="block text-xs font-semibold text-slate-600">
            {{
              entityMode === 'group'
                ? tr('เลือกครูที่ปรึกษาที่ต้องการส่งออก', 'Select Advisor')
                : entityMode === 'teacher'
                  ? tr('เลือกตำแหน่งครูที่ต้องการส่งออก', 'Select Teacher Role')
                  : tr('เลือกประเภทห้องเรียนที่ต้องการส่งออก', 'Select Room Type')
            }}
          </label>
          <select
            id="exp-filter"
            v-model="filterValue"
            class="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            <option v-for="val in filterOptions" :key="val" :value="val">
              {{ formatFilterOptionLabel(entityMode, val, lang === 'en') }}
            </option>
          </select>
        </div>

        <!-- Specific Picker with Search & Select All / Clear -->
        <div v-if="scope === 'specific'" class="space-y-2 rounded-xl border border-slate-200 p-3">
          <div class="flex flex-wrap items-center gap-2">
            <div class="relative min-w-[160px] flex-1">
              <Search class="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
              <input
                v-model="specificSearch"
                type="text"
                class="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-2.5 text-xs"
                :placeholder="tr('ค้นหารหัสหรือชื่อ...', 'Search code or name...')"
              />
            </div>
            <button
              type="button"
              class="cursor-pointer rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
              @click="selectAllSpecific"
            >
              {{ tr('เลือกทั้งหมด', 'Select All') }}
            </button>
            <button
              type="button"
              class="cursor-pointer rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
              @click="clearAllSpecific"
            >
              {{ tr('ล้างที่เลือก', 'Clear') }}
            </button>
          </div>

          <div class="max-h-44 space-y-1 overflow-y-auto pr-1">
            <label
              v-for="item in filteredSpecificEntities"
              :key="item.id"
              class="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-xs hover:bg-slate-50"
            >
              <input
                type="checkbox"
                :checked="selectedIds.includes(item.id)"
                class="size-4 accent-emerald-700"
                @change="toggleId(item.id)"
              />
              <span class="font-mono font-bold">{{ item.code }}</span>
              <span class="truncate text-slate-600">{{ item.name }}</span>
            </label>
            <p v-if="filteredSpecificEntities.length === 0" class="py-3 text-center text-xs text-slate-400">
              {{ tr('ไม่พบรายการที่ค้นหา', 'No matching items') }}
            </p>
          </div>
        </div>

        <!-- Step 3 (PDF Only): Paper Orientation Selector -->
        <div v-if="format === 'pdf'">
          <p class="text-xs font-bold text-slate-700">
            {{ tr('3. แนวกระดาษ A4 (เฉพาะ PDF)', '3. A4 Paper Orientation (PDF Only)') }}
          </p>
          <div class="mt-2 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              class="flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors"
              :class="
                orientation === 'landscape'
                  ? 'border-primary-700 bg-emerald-50 text-primary-900'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              "
              @click="orientation = 'landscape'"
            >
              <RectangleHorizontal
                class="size-5 shrink-0"
                :class="orientation === 'landscape' ? 'text-primary-700' : 'text-slate-400'"
              />
              <div class="min-w-0">
                <p class="text-xs font-bold">{{ tr('แนวนอน (Landscape)', 'Landscape') }}</p>
                <p class="text-[10px] opacity-80">{{ tr('แนะนำ • กว้าง อ่านง่ายครบ 10 คาบ', 'Recommended • Wide 10-period view') }}</p>
              </div>
            </button>

            <button
              type="button"
              class="flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors"
              :class="
                orientation === 'portrait'
                  ? 'border-primary-700 bg-emerald-50 text-primary-900'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              "
              @click="orientation = 'portrait'"
            >
              <RectangleVertical
                class="size-5 shrink-0"
                :class="orientation === 'portrait' ? 'text-primary-700' : 'text-slate-400'"
              />
              <div class="min-w-0">
                <p class="text-xs font-bold">{{ tr('แนวตั้ง (Portrait)', 'Portrait') }}</p>
                <p class="text-[10px] opacity-80">{{ tr('กระดาษ A4 แนวตั้ง • หมุนตารางแนวนอน 90° เต็มหน้า', 'Portrait A4 sheet • Landscape table rotated 90°') }}</p>
              </div>
            </button>
          </div>
        </div>

        <!-- Live Output File Summary Strip -->
        <div class="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-mono font-bold text-slate-800">{{ outputFileName }}</span>
            <span class="font-semibold tabular-nums text-primary-700">
              {{
                tr(
                  `${resolvedEntities.length} ${formatMeta.unitTh}`,
                  `${resolvedEntities.length} ${formatMeta.unitEn}`,
                )
              }}
              <template v-if="format === 'pdf'">
                • {{ orientation === 'portrait' ? tr('A4 แนวตั้ง', 'A4 Portrait') : tr('A4 แนวนอน', 'A4 Landscape') }}
              </template>
            </span>
          </div>
          <div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
            <span class="truncate">{{ institutionDisplay }}</span>
            <span v-if="ws.meta.logoDataUrl" class="inline-flex items-center gap-1 font-semibold text-primary-700">
              <CheckCircle2 class="size-3" />
              <span>{{ tr('แนบโลโก้สถานศึกษาแล้ว', 'Logo attached') }}</span>
            </span>
          </div>
        </div>
      </div>

      <!-- Footer -->
      <div class="flex items-center justify-between gap-3 border-t border-slate-200 px-6 py-3.5">
        <p class="text-xs font-semibold tabular-nums text-slate-600">
          {{
            tr(
              `พร้อมส่งออก ${resolvedEntities.length} ตาราง`,
              `Ready: ${resolvedEntities.length} timetable(s)`,
            )
          }}
        </p>

        <div class="flex gap-2">
          <button type="button" class="btn-ghost min-h-10 rounded-xl px-4 text-xs" @click="close">
            {{ tr('ยกเลิก', 'Cancel') }}
          </button>
          <button
            type="button"
            class="btn min-h-10 rounded-xl px-5 text-xs"
            :disabled="resolvedEntities.length === 0"
            @click="submit"
          >
            <Download class="size-4" />
            <span>{{ tr('ดาวน์โหลดเอกสาร', 'Download Now') }}</span>
          </button>
        </div>
      </div>
    </div>
  </dialog>
</template>
