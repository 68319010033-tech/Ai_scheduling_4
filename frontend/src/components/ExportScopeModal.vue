<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { Download, X } from 'lucide-vue-next'
import { tr } from '../lib/preferences'
import { getEntitiesByMode } from '../lib/timetableFormat'
import { useWorkspaceStore } from '../stores/workspace'

const emit = defineEmits(['confirm'])

const ws = useWorkspaceStore()
const dialogRef = ref(null)

const format = ref('excel') // 'excel' | 'word' | 'pdf'
const entityMode = ref('group') // 'group' | 'teacher' | 'room'
const scope = ref('all') // 'all' | 'filter' | 'specific'
const filterValue = ref('')
const selectedIds = ref([])

const entities = computed(() => getEntitiesByMode(ws.datasets, entityMode.value))

const filterOptions = computed(() => {
  const set = new Set(entities.value.map((e) => e.filterGroup).filter(Boolean))
  return [...set].sort()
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

watch(entityMode, () => {
  filterValue.value = filterOptions.value[0] || ''
  selectedIds.value = entities.value.map((e) => e.id)
})

function open(targetFormat = 'excel') {
  format.value = targetFormat
  filterValue.value = filterOptions.value[0] || ''
  selectedIds.value = entities.value.map((e) => e.id)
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

function submit() {
  if (resolvedEntities.value.length === 0) return
  emit('confirm', {
    format: format.value,
    mode: entityMode.value,
    entities: resolvedEntities.value,
  })
  close()
}

function formatHeading() {
  if (format.value === 'word') return tr('ตั้งค่าขอบเขตการส่งออก Word (.docx)', 'Configure Word (.docx) Export Scope')
  if (format.value === 'pdf') return tr('ตั้งค่าขอบเขตการส่งออก PDF โหลดตรง', 'Configure Direct PDF Export Scope')
  return tr('ตั้งค่าขอบเขตการส่งออก Excel (.xlsx)', 'Configure Excel (.xlsx) Export Scope')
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
    <div class="p-6">
      <div class="flex items-start justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <p class="text-xs font-bold uppercase tracking-wider text-primary-700">
            {{ tr('ตัวเลือกขอบเขตเอกสาร', 'UNIFIED EXPORT SCOPE') }}
          </p>
          <h2 class="mt-0.5 text-lg font-bold">{{ formatHeading() }}</h2>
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

      <div class="mt-4 space-y-4">
        <!-- Entity Type -->
        <div>
          <p class="text-xs font-semibold text-slate-600">
            {{ tr('1. ประเภทตารางที่ต้องการส่งออก', '1. Timetable Perspective') }}
          </p>
          <div class="mt-1.5 grid grid-cols-3 gap-2">
            <button
              v-for="opt in [
                { key: 'group', label: tr('กลุ่มเรียน', 'Groups') },
                { key: 'teacher', label: tr('อาจารย์', 'Teachers') },
                { key: 'room', label: tr('ห้องเรียน', 'Rooms') },
              ]"
              :key="opt.key"
              type="button"
              class="cursor-pointer rounded-xl border py-2 text-xs font-semibold transition-colors"
              :class="
                entityMode === opt.key
                  ? 'border-primary-700 bg-primary-700 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              "
              @click="entityMode = opt.key"
            >
              {{ opt.label }}
            </button>
          </div>
        </div>

        <!-- Scope -->
        <div>
          <p class="text-xs font-semibold text-slate-600">
            {{ tr('2. ขอบเขตรายการ', '2. Scope Selection') }}
          </p>
          <div class="mt-1.5 grid grid-cols-3 gap-2">
            <button
              v-for="opt in [
                { key: 'all', label: tr('ทั้งหมด', 'All') },
                { key: 'filter', label: tr('ตามกลุ่ม/แผนก', 'By Filter') },
                { key: 'specific', label: tr('เลือกเฉพาะรายการ', 'Specific Items') },
              ]"
              :key="opt.key"
              type="button"
              class="cursor-pointer rounded-xl border py-2 text-xs font-semibold transition-colors"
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

        <!-- Secondary Filter Dropdown -->
        <div v-if="scope === 'filter'">
          <label for="exp-filter" class="block text-xs font-semibold text-slate-600">
            {{
              entityMode === 'group'
                ? tr('เลือกครูที่ปรึกษา', 'Select Advisor')
                : entityMode === 'teacher'
                  ? tr('เลือกแผนกวิชา', 'Select Department')
                  : tr('เลือกประเภทห้อง', 'Select Room Type')
            }}
          </label>
          <select
            id="exp-filter"
            v-model="filterValue"
            class="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            <option v-for="val in filterOptions" :key="val" :value="val">{{ val }}</option>
          </select>
        </div>

        <!-- Specific Checkboxes -->
        <div v-if="scope === 'specific'" class="max-h-48 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 p-3">
          <label
            v-for="item in entities"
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
        </div>
      </div>

      <div class="mt-6 flex items-center justify-between gap-3 border-t border-slate-200 pt-4">
        <p class="text-xs font-semibold text-slate-600">
          {{
            tr(
              `จะส่งออกทั้งหมด ${resolvedEntities.length} ตาราง`,
              `Exporting ${resolvedEntities.length} timetable sheet(s)`,
            )
          }}
        </p>

        <div class="flex gap-2">
          <button type="button" class="btn-ghost min-h-10 rounded-xl px-4 text-xs" @click="close">
            {{ tr('ยกเลิก', 'Cancel') }}
          </button>
          <button
            type="button"
            class="btn min-h-10 rounded-xl px-4 text-xs"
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
