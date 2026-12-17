<script setup>
import { computed, ref, watch } from 'vue'
import {
  Check,
  DoorClosed,
  Gauge,
  Pin,
  Plus,
  Trash2,
  UserX,
} from 'lucide-vue-next'
import { tr } from '../lib/preferences'
import { DAY_LABELS, DAY_ORDER } from '../lib/schemas'
import { getSortedPeriods } from '../lib/mockSolver'
import { useWorkspaceStore } from '../stores/workspace'

const ws = useWorkspaceStore()
const modalRef = ref(null)

const ruleType = ref('teacher_unavailable')
const targetId = ref('')
const subjectId = ref('')
const day = ref('Mon')
const period = ref('')
const maxPeriods = ref(6)
const note = ref('')
const formError = ref('')

const ruleTypeOptions = computed(() => [
  {
    key: 'teacher_unavailable',
    icon: UserX,
    title: tr('ครูไม่ว่าง', 'Teacher Off'),
    hint: tr('ห้ามจัดสอนวัน/คาบนี้', 'Block teacher slot'),
  },
  {
    key: 'room_unavailable',
    icon: DoorClosed,
    title: tr('ห้องงดใช้งาน', 'Room Closed'),
    hint: tr('ปิดซ่อมหรือติดกิจกรรม', 'Block room slot'),
  },
  {
    key: 'group_pin_slot',
    icon: Pin,
    title: tr('ตรึงรายวิชาลงคาบ', 'Pin Subject'),
    hint: tr('ล็อกกลุ่ม+วิชาไว้คาบนี้', 'Lock subject to slot'),
  },
  {
    key: 'max_periods_per_day',
    icon: Gauge,
    title: tr('จำกัดคาบ/วัน', 'Daily Cap'),
    hint: tr('ลดคาบเรียนสูงสุดต่อวัน', 'Cap group periods/day'),
  },
])

const periods = computed(() => getSortedPeriods(ws.datasets.timeslot))

const targetLabel = computed(() => {
  if (ruleType.value === 'teacher_unavailable') return tr('เลือกครูผู้สอน', 'Select Teacher')
  if (ruleType.value === 'room_unavailable') return tr('เลือกห้องเรียน', 'Select Room')
  return tr('เลือกกลุ่มเรียน', 'Select Student Group')
})

const targetOptions = computed(() => {
  if (ruleType.value === 'teacher_unavailable') {
    return [...ws.datasets.teacher]
      .sort((a, b) => String(a.teacher_id).localeCompare(String(b.teacher_id)))
      .map((t) => ({
        id: String(t.teacher_id).trim(),
        label: `${String(t.teacher_id).trim()} — ${String(t.teacher_name).trim()} (${String(t.role).trim()})`,
      }))
  }
  if (ruleType.value === 'room_unavailable') {
    return [...ws.datasets.room]
      .sort((a, b) => String(a.room_id).localeCompare(String(b.room_id)))
      .map((r) => ({
        id: String(r.room_id).trim(),
        label: `${String(r.room_id).trim()} — ${String(r.room_name).trim()} (${r.room_type}, ${tr(`จุ ${r.capacity}`, `cap ${r.capacity}`)})`,
      }))
  }
  return [...ws.datasets.student_group]
    .sort((a, b) => String(a.group_id).localeCompare(String(b.group_id)))
    .map((g) => ({
      id: String(g.group_id).trim(),
      label: `${String(g.group_id).trim()} — ${String(g.group_name).trim()}`,
    }))
})

/**
 * For pinning a subject to a group, narrow subject dropdown to subjects actually
 * registered by that group in register.csv (fallback to all subjects if empty).
 */
const subjectOptions = computed(() => {
  const allSubjects = [...ws.datasets.subject].sort((a, b) =>
    String(a.subject_id).localeCompare(String(b.subject_id)),
  )
  if (!targetId.value || ws.datasets.register.length === 0) return allSubjects
  const regSet = new Set(
    ws.datasets.register
      .filter((r) => String(r.group_id).trim() === targetId.value)
      .map((r) => String(r.subject_id).trim()),
  )
  const filtered = allSubjects.filter((s) => regSet.has(String(s.subject_id).trim()))
  return filtered.length > 0 ? filtered : allSubjects
})

watch(targetId, () => {
  if (ruleType.value === 'group_pin_slot') {
    const valid = subjectOptions.value.some((s) => String(s.subject_id).trim() === subjectId.value)
    if (!valid) subjectId.value = ''
  }
})

function selectType(nextType) {
  ruleType.value = nextType
  targetId.value = ''
  subjectId.value = ''
  period.value = nextType === 'group_pin_slot' ? '1' : ''
  formError.value = ''
}

function getTargetDisplayName(type, id) {
  if (!id) return ''
  if (type === 'teacher_unavailable') {
    const found = ws.datasets.teacher.find((t) => String(t.teacher_id).trim() === id)
    return found ? `${id} (${String(found.teacher_name).trim()})` : id
  }
  if (type === 'room_unavailable') {
    const found = ws.datasets.room.find((r) => String(r.room_id).trim() === id)
    return found ? `${id} (${String(found.room_name).trim()})` : id
  }
  const found = ws.datasets.student_group.find((g) => String(g.group_id).trim() === id)
  return found ? `${id} (${String(found.group_name).trim()})` : id
}

function describeConstraint(item) {
  const dayText = item.day ? tr(DAY_LABELS[item.day]?.th || item.day, DAY_LABELS[item.day]?.en || item.day) : ''
  const periodText = item.period ? tr(`คาบ ${item.period}`, `Period ${item.period}`) : tr('ทั้งวัน', 'All day')
  const targetName = getTargetDisplayName(item.type, item.targetId)

  if (item.type === 'teacher_unavailable') {
    return tr(`ครู ${targetName} ไม่ว่าง วัน${dayText} (${periodText})`, `Teacher ${targetName} unavailable on ${dayText} (${periodText})`)
  }
  if (item.type === 'room_unavailable') {
    return tr(`ห้อง ${targetName} งดใช้งาน วัน${dayText} (${periodText})`, `Room ${targetName} closed on ${dayText} (${periodText})`)
  }
  if (item.type === 'group_pin_slot') {
    return tr(
      `ตรึงวิชา ${item.subjectId} ของกลุ่ม ${item.targetId} ไว้ที่วัน${dayText} คาบ ${item.period}`,
      `Pin ${item.subjectId} for ${item.targetId} on ${dayText} Period ${item.period}`,
    )
  }
  return tr(
    `กลุ่ม ${targetName} เรียนไม่เกิน ${item.maxPeriods} คาบ/วัน`,
    `Group ${targetName} capped at ${item.maxPeriods} periods/day`,
  )
}

function typeBadgeLabel(type) {
  if (type === 'teacher_unavailable') return tr('ครูไม่ว่าง', 'Teacher Off')
  if (type === 'room_unavailable') return tr('ห้องงดใช้', 'Room Closed')
  if (type === 'group_pin_slot') return tr('ตรึงคาบ', 'Pinned')
  return tr('จำกัดคาบ/วัน', 'Daily Cap')
}

const canSubmit = computed(() => {
  if (!targetId.value) return false
  if (ruleType.value === 'group_pin_slot') return Boolean(subjectId.value && period.value && Number(period.value) !== 5)
  if (ruleType.value === 'max_periods_per_day') return Number(maxPeriods.value) >= 1 && Number(maxPeriods.value) <= 8
  return Boolean(day.value)
})

const livePreviewText = computed(() => {
  if (!targetId.value) {
    return tr('เลือกข้อมูลด้านบนเพื่อดูสรุปเงื่อนไขก่อนกดเพิ่ม', 'Select options above to preview your rule before adding')
  }
  if (ruleType.value === 'group_pin_slot' && (!subjectId.value || !period.value)) {
    return tr('กรุณาเลือกรายวิชาและคาบที่ต้องการตรึง', 'Pick a subject and period to complete this pin rule')
  }
  return describeConstraint({
    type: ruleType.value,
    targetId: targetId.value,
    subjectId: subjectId.value,
    day: day.value,
    period: period.value,
    maxPeriods: maxPeriods.value,
  })
})

function handleAdd() {
  formError.value = ''
  if (!canSubmit.value) {
    formError.value = tr('กรุณาเลือกข้อมูลเงื่อนไขให้ครบก่อนกดเพิ่ม', 'Please complete all required fields before adding')
    return
  }

  ws.addCustomConstraint({
    type: ruleType.value,
    targetId: targetId.value,
    subjectId: ruleType.value === 'group_pin_slot' ? subjectId.value : '',
    day: ruleType.value === 'max_periods_per_day' ? '' : day.value,
    period: ruleType.value === 'max_periods_per_day' ? '' : period.value,
    maxPeriods: ruleType.value === 'max_periods_per_day' ? Number(maxPeriods.value) : null,
    note: note.value.trim(),
  })

  note.value = ''
  if (ruleType.value === 'group_pin_slot') {
    subjectId.value = ''
  }
}

async function handleDelete(item) {
  const ok = await modalRef.value?.ask(
    tr(`ต้องการลบเงื่อนไข "${describeConstraint(item)}" ใช่หรือไม่?`, `Delete constraint "${describeConstraint(item)}"?`),
    tr('ลบเงื่อนไข', 'Delete'),
    { title: tr('ยืนยันการลบเงื่อนไข', 'Confirm Delete Constraint'), tone: 'danger' },
  )
  if (ok) ws.removeCustomConstraint(item.id)
}
</script>

<template>
  <section class="card">
    <!-- Header -->
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div>
        <p class="section-label">{{ tr('เงื่อนไขกำหนดเองเพิ่มเติม', 'CUSTOM CONSTRAINTS') }}</p>
        <h2 class="mt-0.5 text-lg font-bold">
          {{ tr('กำหนดข้อจำกัดเฉพาะบุคคล ห้องเรียน หรือคาบตรึง', 'Resource Unavailability, Pinned Slots & Daily Caps') }}
        </h2>
      </div>
      <span class="status-chip bg-emerald-50 text-emerald-800">
        {{
          tr(
            `เปิดใช้งาน ${ws.enabledCustomConstraintsCount} / ${ws.customConstraints.length}`,
            `Active ${ws.enabledCustomConstraintsCount} / ${ws.customConstraints.length}`,
          )
        }}
      </span>
    </div>

    <!-- Step 1: 4 Visual Type Cards -->
    <div class="mt-4 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      <button
        v-for="opt in ruleTypeOptions"
        :key="opt.key"
        type="button"
        class="flex cursor-pointer items-center gap-3 rounded-xl border p-3 text-left transition-all"
        :class="
          ruleType === opt.key
            ? 'border-primary-700 bg-emerald-50 ring-1 ring-primary-700'
            : 'border-slate-200 bg-white hover:bg-slate-50'
        "
        :aria-pressed="ruleType === opt.key"
        @click="selectType(opt.key)"
      >
        <div
          class="inline-flex size-9 shrink-0 items-center justify-center rounded-xl transition-colors"
          :class="ruleType === opt.key ? 'bg-primary-700 text-white' : 'bg-slate-100 text-slate-600'"
        >
          <component :is="opt.icon" class="size-4" />
        </div>
        <div class="min-w-0">
          <p class="truncate text-xs font-bold text-slate-800">{{ opt.title }}</p>
          <p class="truncate text-[11px] text-slate-500">{{ opt.hint }}</p>
        </div>
      </button>
    </div>

    <!-- Step 2: Clean Config Panel -->
    <div class="mt-3 space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
      <!-- Row A: Target (+ Subject or Daily Cap) -->
      <div class="grid gap-3 md:grid-cols-2">
        <div>
          <label for="cc-target" class="block text-xs font-bold text-slate-700">
            {{ targetLabel }}
          </label>
          <select
            id="cc-target"
            v-model="targetId"
            class="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-medium"
          >
            <option value="">{{ tr('-- เลือกรายการ --', '-- Choose --') }}</option>
            <option v-for="opt in targetOptions" :key="opt.id" :value="opt.id">
              {{ opt.label }}
            </option>
          </select>
        </div>

        <!-- Subject selector (only for Pin Subject) -->
        <div v-if="ruleType === 'group_pin_slot'">
          <label for="cc-subj" class="block text-xs font-bold text-slate-700">
            {{ tr('เลือกรายวิชาที่กลุ่มนี้ลงทะเบียน', 'Registered Subject') }}
          </label>
          <select
            id="cc-subj"
            v-model="subjectId"
            class="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-medium"
          >
            <option value="">{{ tr('-- เลือกรายวิชา --', '-- Choose Subject --') }}</option>
            <option v-for="s in subjectOptions" :key="s.subject_id" :value="String(s.subject_id).trim()">
              {{ String(s.subject_id).trim() }} — {{ String(s.subject_name).trim() }}
            </option>
          </select>
        </div>

        <!-- Max periods quick picker (only for Daily Cap) -->
        <div v-else-if="ruleType === 'max_periods_per_day'">
          <p class="text-xs font-bold text-slate-700">
            {{ tr('จำนวนคาบสูงสุดต่อวัน (ไม่เกินเพดาน H3 = 8 คาบ)', 'Max Periods per Day (H3 Limit = 8)') }}
          </p>
          <div class="mt-1.5 flex flex-wrap gap-1.5">
            <button
              v-for="cap in [4, 5, 6, 7, 8]"
              :key="cap"
              type="button"
              class="min-w-12 cursor-pointer rounded-xl border px-3 py-2 text-xs font-bold transition-colors"
              :class="
                maxPeriods === cap
                  ? 'border-primary-700 bg-primary-700 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              "
              @click="maxPeriods = cap"
            >
              {{ tr(`${cap} คาบ`, `${cap}`) }}
            </button>
          </div>
        </div>

        <!-- Optional Note (aligned cleanly on right for 2-field types) -->
        <div v-else>
          <label for="cc-note-inline" class="block text-xs font-bold text-slate-700">
            {{ tr('หมายเหตุ (ไม่บังคับ)', 'Note (optional)') }}
          </label>
          <input
            id="cc-note-inline"
            v-model="note"
            type="text"
            class="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs"
            :placeholder="tr('เช่น ประชุมแผนก, ซ่อมเครื่องคอมพิวเตอร์', 'e.g. Dept meeting, lab maintenance')"
          />
        </div>
      </div>

      <!-- Row B: 1-Click Day & Period Chips -->
      <div v-if="ruleType !== 'max_periods_per_day'" class="grid gap-4 lg:grid-cols-[auto_1fr]">
        <!-- Day Chips -->
        <div>
          <p class="text-xs font-bold text-slate-700">{{ tr('เลือกวัน', 'Day') }}</p>
          <div class="mt-1.5 flex flex-wrap gap-1.5">
            <button
              v-for="d in DAY_ORDER"
              :key="d"
              type="button"
              class="cursor-pointer rounded-xl border px-3 py-2 text-xs font-semibold transition-colors"
              :class="
                day === d
                  ? 'border-primary-700 bg-primary-700 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              "
              :aria-pressed="day === d"
              @click="day = d"
            >
              {{ tr(DAY_LABELS[d].th, DAY_LABELS[d].shortEn) }}
            </button>
          </div>
        </div>

        <!-- Period Chips -->
        <div>
          <p class="text-xs font-bold text-slate-700">
            {{
              ruleType === 'group_pin_slot'
                ? tr('เลือกคาบที่ต้องการตรึง', 'Select Period to Pin')
                : tr('เลือกช่วงคาบ (กด "ทั้งวัน" หรือเลือกคาบเฉพาะ)', 'Select Period ("All day" or specific period)')
            }}
          </p>
          <div class="mt-1.5 flex flex-wrap gap-1.5">
            <button
              v-if="ruleType !== 'group_pin_slot'"
              type="button"
              class="cursor-pointer rounded-xl border px-3 py-2 text-xs font-semibold transition-colors"
              :class="
                period === ''
                  ? 'border-primary-700 bg-primary-700 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              "
              @click="period = ''"
            >
              {{ tr('ทั้งวัน', 'All day') }}
            </button>

            <button
              v-for="p in periods"
              :key="p.period"
              type="button"
              :disabled="p.period === 5"
              :title="p.period === 5 ? tr('คาบพักกลางวัน (H2)', 'Lunch break (H2)') : `${p.start}–${p.end}`"
              class="rounded-xl border px-2.5 py-2 text-xs font-semibold transition-colors"
              :class="[
                p.period === 5
                  ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 line-through'
                  : period === String(p.period)
                    ? 'cursor-pointer border-primary-700 bg-primary-700 text-white'
                    : 'cursor-pointer border-slate-200 bg-white text-slate-700 hover:bg-slate-100',
              ]"
              @click="p.period !== 5 && (period = String(p.period))"
            >
              {{ tr(`คาบ ${p.period}`, `P${p.period}`) }}
            </button>
          </div>
        </div>
      </div>

      <!-- Optional note row for Pin / Daily Cap -->
      <div v-if="ruleType === 'group_pin_slot' || ruleType === 'max_periods_per_day'">
        <label for="cc-note-extra" class="block text-xs font-bold text-slate-700">
          {{ tr('หมายเหตุ (ไม่บังคับ)', 'Note (optional)') }}
        </label>
        <input
          id="cc-note-extra"
          v-model="note"
          type="text"
          class="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
          :placeholder="tr('เช่น ขอจัดเช้าตามตารางผู้เชี่ยวชาญภายนอก', 'e.g. Guest lecturer morning request')"
        />
      </div>

      <!-- Live Summary Preview + Add Button Footer -->
      <div class="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3">
        <div class="flex min-w-0 items-center gap-2 text-xs">
          <span
            class="inline-flex size-6 shrink-0 items-center justify-center rounded-full"
            :class="canSubmit ? 'bg-emerald-100 text-primary-700' : 'bg-slate-200 text-slate-500'"
          >
            <Check class="size-3.5" />
          </span>
          <p class="truncate font-medium" :class="canSubmit ? 'text-slate-800' : 'text-slate-500'">
            {{ livePreviewText }}
          </p>
        </div>

        <button
          type="button"
          class="btn min-h-10 shrink-0 rounded-xl px-5 text-xs"
          :disabled="!canSubmit"
          @click="handleAdd"
        >
          <Plus class="size-4" />
          <span>{{ tr('เพิ่มเงื่อนไขนี้', 'Add Constraint') }}</span>
        </button>
      </div>
    </div>

    <p v-if="formError" role="alert" class="mt-2 text-xs font-medium text-red-600">
      {{ formError }}
    </p>

    <!-- Active Constraints List -->
    <div v-if="ws.customConstraints.length > 0" class="mt-4 space-y-2">
      <div
        v-for="item in ws.customConstraints"
        :key="item.id"
        class="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 transition-opacity"
        :class="item.enabled ? 'border-emerald-200 bg-emerald-50/35' : 'border-slate-200 opacity-55'"
      >
        <label class="flex min-w-0 flex-1 cursor-pointer items-start gap-3 text-xs">
          <input
            type="checkbox"
            :checked="item.enabled"
            class="mt-0.5 size-4 shrink-0 accent-emerald-700"
            @change="ws.toggleCustomConstraint(item.id)"
          />
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <span class="rounded-md bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-900">
                {{ typeBadgeLabel(item.type) }}
              </span>
              <p class="font-semibold text-slate-800">{{ describeConstraint(item) }}</p>
            </div>
            <p v-if="item.note" class="mt-0.5 text-[11px] text-slate-500">{{ item.note }}</p>
          </div>
        </label>

        <button
          type="button"
          class="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
          :aria-label="tr('ลบเงื่อนไขนี้', 'Delete constraint')"
          @click="handleDelete(item)"
        >
          <Trash2 class="size-4" />
        </button>
      </div>
    </div>

    <p v-else class="mt-3 text-xs text-slate-500">
      {{ tr('ยังไม่มีเงื่อนไขกำหนดเอง (ส่วนนี้ไม่บังคับ สามารถจัดตารางด้วย H1–H10 และ A–E ได้ทันที)', 'No custom constraints added yet (optional — you can run with H1–H10 and A–E immediately).') }}
    </p>

    <ActionModal ref="modalRef" />
  </section>
</template>
