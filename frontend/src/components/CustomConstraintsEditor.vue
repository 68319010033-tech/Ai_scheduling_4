<script setup>
import { computed, ref } from 'vue'
import { Plus, Trash2 } from 'lucide-vue-next'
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

const periods = computed(() => getSortedPeriods(ws.datasets.timeslot))

const targetOptions = computed(() => {
  if (ruleType.value === 'teacher_unavailable') {
    return ws.datasets.teacher.map((t) => ({ id: t.teacher_id, label: `${t.teacher_id} — ${t.teacher_name}` }))
  }
  if (ruleType.value === 'room_unavailable') {
    return ws.datasets.room.map((r) => ({ id: r.room_id, label: `${r.room_id} — ${r.room_name}` }))
  }
  return ws.datasets.student_group.map((g) => ({ id: g.group_id, label: `${g.group_id} — ${g.group_name}` }))
})

function onTypeChange() {
  targetId.value = ''
  subjectId.value = ''
  formError.value = ''
}

function handleAdd() {
  formError.value = ''
  if (!targetId.value) {
    formError.value = tr('กรุณาเลือกเป้าหมายของเงื่อนไข', 'Please select a target resource')
    return
  }
  if (ruleType.value === 'group_pin_slot' && (!subjectId.value || !period.value)) {
    formError.value = tr('กรุณาเลือกรายวิชาและคาบเรียนที่ต้องการตรึง', 'Please select both subject and period to pin')
    return
  }
  if (ruleType.value === 'max_periods_per_day' && (!maxPeriods.value || Number(maxPeriods.value) < 1)) {
    formError.value = tr('กรุณากำหนดจำนวนคาบสูงสุดต่อวันตั้งแต่ 1 ขึ้นไป', 'Max periods per day must be at least 1')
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
  period.value = ''
  subjectId.value = ''
}

async function handleDelete(item) {
  const ok = await modalRef.value?.ask(
    tr('ต้องการลบเงื่อนไขกำหนดเองรายการนี้ใช่หรือไม่?', 'Delete this custom constraint?'),
    tr('ลบเงื่อนไข', 'Delete'),
    { title: tr('ยืนยันการลบเงื่อนไข', 'Confirm Delete Constraint'), tone: 'danger' },
  )
  if (ok) ws.removeCustomConstraint(item.id)
}

function describeConstraint(item) {
  const dayText = item.day ? tr(DAY_LABELS[item.day]?.th || item.day, DAY_LABELS[item.day]?.en || item.day) : ''
  const periodText = item.period ? tr(`คาบ ${item.period}`, `Period ${item.period}`) : tr('ทั้งวัน', 'All day')
  if (item.type === 'teacher_unavailable') {
    return tr(`อาจารย์ ${item.targetId} ไม่ว่าง: วัน${dayText} (${periodText})`, `Teacher ${item.targetId} unavailable: ${dayText} (${periodText})`)
  }
  if (item.type === 'room_unavailable') {
    return tr(`ห้อง ${item.targetId} งดใช้งาน: วัน${dayText} (${periodText})`, `Room ${item.targetId} unavailable: ${dayText} (${periodText})`)
  }
  if (item.type === 'group_pin_slot') {
    return tr(
      `ตรึงวิชา ${item.subjectId} ของกลุ่ม ${item.targetId} ไว้ที่วัน${dayText} คาบ ${item.period}`,
      `Pin subject ${item.subjectId} for group ${item.targetId} on ${dayText} Period ${item.period}`,
    )
  }
  return tr(
    `กลุ่ม ${item.targetId} เรียนไม่เกิน ${item.maxPeriods} คาบ/วัน`,
    `Group ${item.targetId} max ${item.maxPeriods} periods/day`,
  )
}
</script>

<template>
  <section class="card">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div>
        <p class="section-label">{{ tr('เงื่อนไขกำหนดเอง', 'CUSTOM CONSTRAINTS') }}</p>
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

    <!-- Builder Form -->
    <div class="mt-4 grid gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 md:grid-cols-2 lg:grid-cols-4">
      <div>
        <label for="cc-type" class="block text-xs font-semibold text-slate-600">
          {{ tr('ประเภทเงื่อนไข', 'Constraint Type') }}
        </label>
        <select
          id="cc-type"
          v-model="ruleType"
          class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
          @change="onTypeChange"
        >
          <option value="teacher_unavailable">{{ tr('อาจารย์ไม่ว่าง', 'Teacher Unavailable') }}</option>
          <option value="room_unavailable">{{ tr('ห้องเรียนงดใช้งาน', 'Room Unavailable') }}</option>
          <option value="group_pin_slot">{{ tr('ตรึงรายวิชาลงคาบเฉพาะ', 'Pin Subject to Slot') }}</option>
          <option value="max_periods_per_day">{{ tr('จำกัดคาบสูงสุดต่อวัน', 'Max Periods / Day') }}</option>
        </select>
      </div>

      <div>
        <label for="cc-target" class="block text-xs font-semibold text-slate-600">
          {{ tr('เป้าหมาย', 'Target Resource') }}
        </label>
        <select
          id="cc-target"
          v-model="targetId"
          class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
        >
          <option value="">{{ tr('-- เลือก --', '-- Select --') }}</option>
          <option v-for="opt in targetOptions" :key="opt.id" :value="opt.id">
            {{ opt.label }}
          </option>
        </select>
      </div>

      <div v-if="ruleType === 'group_pin_slot'">
        <label for="cc-subj" class="block text-xs font-semibold text-slate-600">
          {{ tr('รายวิชา', 'Subject') }}
        </label>
        <select
          id="cc-subj"
          v-model="subjectId"
          class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
        >
          <option value="">{{ tr('-- เลือกรายวิชา --', '-- Select Subject --') }}</option>
          <option v-for="s in ws.datasets.subject" :key="s.subject_id" :value="s.subject_id">
            {{ s.subject_id }} — {{ s.subject_name }}
          </option>
        </select>
      </div>

      <div v-if="ruleType !== 'max_periods_per_day'">
        <label for="cc-day" class="block text-xs font-semibold text-slate-600">
          {{ tr('วัน', 'Day') }}
        </label>
        <select
          id="cc-day"
          v-model="day"
          class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
        >
          <option v-for="d in DAY_ORDER" :key="d" :value="d">
            {{ tr(DAY_LABELS[d].th, DAY_LABELS[d].en) }}
          </option>
        </select>
      </div>

      <div v-if="ruleType !== 'max_periods_per_day'">
        <label for="cc-period" class="block text-xs font-semibold text-slate-600">
          {{ tr('คาบเรียน', 'Period') }}
        </label>
        <select
          id="cc-period"
          v-model="period"
          class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
        >
          <option v-if="ruleType !== 'group_pin_slot'" value="">{{ tr('ทั้งวัน', 'All day') }}</option>
          <option v-else value="">{{ tr('-- เลือกคาบ --', '-- Select Period --') }}</option>
          <option v-for="p in periods" :key="p.period" :value="String(p.period)">
            {{ tr(`คาบ ${p.period} (${p.start}-${p.end})`, `Period ${p.period} (${p.start}-${p.end})`) }}
          </option>
        </select>
      </div>

      <div v-if="ruleType === 'max_periods_per_day'">
        <label for="cc-max" class="block text-xs font-semibold text-slate-600">
          {{ tr('จำนวนคาบสูงสุด/วัน', 'Max Periods / Day') }}
        </label>
        <input
          id="cc-max"
          v-model.number="maxPeriods"
          type="number"
          min="1"
          max="12"
          class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
        />
      </div>

      <div>
        <label for="cc-note" class="block text-xs font-semibold text-slate-600">
          {{ tr('หมายเหตุ (ไม่บังคับ)', 'Note (optional)') }}
        </label>
        <input
          id="cc-note"
          v-model="note"
          type="text"
          class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
          :placeholder="tr('เช่น ประชุมแผนก', 'e.g. Dept meeting')"
        />
      </div>

      <div class="flex items-end">
        <button type="button" class="btn min-h-9 w-full rounded-xl text-xs" @click="handleAdd">
          <Plus class="size-4" />
          <span>{{ tr('เพิ่มเงื่อนไข', 'Add Constraint') }}</span>
        </button>
      </div>
    </div>

    <p v-if="formError" role="alert" class="mt-2 text-xs font-medium text-red-600">
      {{ formError }}
    </p>

    <!-- List -->
    <div v-if="ws.customConstraints.length > 0" class="mt-4 space-y-2">
      <div
        v-for="item in ws.customConstraints"
        :key="item.id"
        class="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3"
        :class="item.enabled ? 'border-emerald-200 bg-emerald-50/35' : 'border-slate-200 opacity-60'"
      >
        <label class="flex cursor-pointer items-center gap-3 text-xs">
          <input
            type="checkbox"
            :checked="item.enabled"
            class="size-4 accent-emerald-700"
            @change="ws.toggleCustomConstraint(item.id)"
          />
          <div>
            <p class="font-semibold text-slate-800">{{ describeConstraint(item) }}</p>
            <p v-if="item.note" class="text-[11px] text-slate-500">{{ item.note }}</p>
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

    <p v-else class="mt-4 text-xs text-slate-500">
      {{ tr('ยังไม่มีเงื่อนไขกำหนดเอง (สามารถจัดตารางด้วยกฎหลักได้ทันที)', 'No custom constraints added yet.') }}
    </p>

    <ActionModal ref="modalRef" />
  </section>
</template>
