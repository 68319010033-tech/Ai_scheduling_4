<script setup>
import { computed, nextTick, ref } from 'vue'
import {
  ArrowUpRight,
  BookOpen,
  Building2,
  Clock,
  Columns2,
  GraduationCap,
  Lock,
  Move,
  Scissors,
  User,
  X,
} from 'lucide-vue-next'
import { tr } from '../lib/preferences'
import { DAY_LABELS } from '../lib/schemas'
import { useWorkspaceStore } from '../stores/workspace'

const emit = defineEmits(['jump-entity', 'split-block', 'merge-block'])

const ws = useWorkspaceStore()
const dialogRef = ref(null)
const cellPayload = ref(null) // { entry, coveredPeriods, entriesInSpan, day, canSplit, canMerge }

const entry = computed(() => cellPayload.value?.entry || null)
const coveredPeriods = computed(() => cellPayload.value?.coveredPeriods || [])
const spanEntries = computed(() => cellPayload.value?.entriesInSpan || (entry.value ? [entry.value] : []))
const canSplit = computed(() => Boolean(cellPayload.value?.canSplit && spanEntries.value.length > 1))
const canMerge = computed(() => Boolean(cellPayload.value?.canMerge && entry.value))

const splitOptions = computed(() => {
  const nums = coveredPeriods.value
  if (!canSplit.value || nums.length < 2) return []
  if (nums.length === 2) {
    return [
      {
        cutAfter: nums[0],
        labelTh: `ตัดแบ่งคาบนี้ (${nums[0]} | ${nums[1]})`,
        labelEn: `Split (${nums[0]} | ${nums[1]})`,
      },
    ]
  }
  const opts = []
  for (let i = 1; i < nums.length; i += 1) {
    const leftText = i === 1 ? `${nums[0]}` : `${nums[0]}–${nums[i - 1]}`
    const rightText = i === nums.length - 1 ? `${nums[i]}` : `${nums[i]}–${nums[nums.length - 1]}`
    opts.push({
      cutAfter: nums[i - 1],
      labelTh: `ตัด ${leftText} | ${rightText}`,
      labelEn: `Split ${leftText} | ${rightText}`,
    })
  }
  return opts
})

const subjectInfo = computed(() => {
  if (!entry.value) return null
  return (
    ws.datasets.subject.find((s) => String(s.subject_id).trim() === entry.value.subject_id) || null
  )
})

const groupInfo = computed(() => {
  if (!entry.value) return null
  return (
    ws.datasets.student_group.find((g) => String(g.group_id).trim() === entry.value.group_id) || null
  )
})

const teacherInfo = computed(() => {
  if (!entry.value) return null
  return (
    ws.datasets.teacher.find((t) => String(t.teacher_id).trim() === entry.value.teacher_id) || null
  )
})

const roomInfo = computed(() => {
  if (!entry.value) return null
  return ws.datasets.room.find((r) => String(r.room_id).trim() === entry.value.room_id) || null
})

const advisorName = computed(() => {
  const advId = String(groupInfo.value?.advisor ?? '').trim()
  if (!advId) return '-'
  const found = ws.datasets.teacher.find((t) => String(t.teacher_id).trim() === advId)
  return found ? `${advId} (${String(found.teacher_name).trim()})` : advId
})

const teacherWorkload = computed(() => {
  if (!entry.value || !ws.liveAudit?.kpi?.teacherWorkloads) return null
  return (
    ws.liveAudit.kpi.teacherWorkloads.find((t) => t.teacher_id === entry.value.teacher_id) || null
  )
})

const timeRangeText = computed(() => {
  const list = [...spanEntries.value].sort((a, b) => Number(a.period) - Number(b.period))
  if (list.length === 0) return ''
  const first = list[0]
  const last = list[list.length - 1]
  return `${first.start || ''}–${last.end || ''}`
})

const periodRangeText = computed(() => {
  const nums = coveredPeriods.value
  if (nums.length <= 1) {
    const p = nums[0] ?? entry.value?.period
    return tr(`คาบ ${p}`, `Period ${p}`)
  }
  return tr(
    `คาบ ${nums[0]}–${nums[nums.length - 1]} (${nums.length} คาบติดกัน)`,
    `Periods ${nums[0]}–${nums[nums.length - 1]} (${nums.length} consecutive)`,
  )
})

const dayText = computed(() => {
  const d = entry.value?.day
  if (!d) return ''
  return tr(`วัน${DAY_LABELS[d]?.th || d}`, DAY_LABELS[d]?.en || d)
})

const capacityOk = computed(() => {
  const stu = Number(groupInfo.value?.student_count) || 0
  const cap = Number(roomInfo.value?.capacity) || 0
  return cap >= stu
})

function open(payload) {
  cellPayload.value = payload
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

function jumpTo(targetMode, id) {
  emit('jump-entity', { mode: targetMode, id })
  close()
}

function handleSplit(cutAfterPeriod = null) {
  if (!canSplit.value) return
  emit('split-block', { entriesInSpan: spanEntries.value, cutAfterPeriod })
  close()
}

function handleMerge() {
  if (!canMerge.value) return
  emit('merge-block', { entry: entry.value, mergeAfterPeriod: null })
  close()
}

defineExpose({ open, close })
</script>

<template>
  <dialog
    ref="dialogRef"
    class="m-auto w-[calc(100%-2rem)] max-w-2xl rounded-2xl border border-slate-200 bg-white p-0 text-slate-800 shadow-2xl backdrop:bg-slate-950/60"
    @cancel.prevent="close"
    @click="onDialogClick"
  >
    <div v-if="entry" class="flex max-h-[90dvh] flex-col">
      <!-- Header -->
      <div class="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="rounded-lg bg-primary-700 px-2.5 py-0.5 font-mono text-xs font-bold text-white">
              {{ entry.subject_id }}
            </span>
            <span
              class="status-chip"
              :class="
                entry.sessionType === 'Practice'
                  ? 'bg-emerald-100 text-emerald-900'
                  : 'bg-sky-50 text-sky-700'
              "
            >
              {{ entry.sessionType === 'Practice' ? tr('วิชาปฏิบัติ / Lab', 'Practice / Lab') : tr('วิชาทฤษฎี', 'Theory') }}
            </span>
            <span
              v-if="entry.isPinned"
              class="status-chip bg-amber-50 text-amber-800"
            >
              <Lock class="size-3" />
              <span>{{ tr('คาบตรึง', 'Pinned') }}</span>
            </span>
            <span
              v-if="entry.manuallyMoved"
              class="status-chip bg-slate-100 text-slate-700"
            >
              <Move class="size-3" />
              <span>{{ tr('ย้ายคาบด้วยตนเอง', 'Manually Moved') }}</span>
            </span>
          </div>
          <h2 class="mt-2 text-lg font-bold sm:text-xl">{{ entry.subject_name }}</h2>
          <p v-if="subjectInfo" class="mt-0.5 text-xs text-slate-500">
            {{
              tr(
                `ทฤษฎี ${subjectInfo.theory} คาบ • ปฏิบัติ ${subjectInfo.practice} คาบ • รวม ${Number(subjectInfo.theory) + Number(subjectInfo.practice)} คาบ/สัปดาห์ (${subjectInfo.credit} หน่วยกิต)`,
                `Theory ${subjectInfo.theory} • Practice ${subjectInfo.practice} • Total ${Number(subjectInfo.theory) + Number(subjectInfo.practice)} periods/wk (${subjectInfo.credit} credit)`,
              )
            }}
          </p>
        </div>
        <button
          type="button"
          class="cursor-pointer rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          :aria-label="tr('ปิดหน้าต่างรายละเอียดคาบเรียน', 'Close lesson detail modal')"
          @click="close"
        >
          <X class="size-5" />
        </button>
      </div>

      <!-- Body -->
      <div class="flex-1 space-y-4 overflow-y-auto p-6">
        <!-- Time & Timeslot Info -->
        <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/45 px-4 py-3">
          <div class="flex items-center gap-3">
            <div class="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-white text-primary-700 border border-emerald-200">
              <Clock class="size-5" />
            </div>
            <div>
              <p class="text-sm font-bold text-slate-800">
                {{ dayText }} • {{ periodRangeText }}
              </p>
              <p class="text-xs text-slate-600">
                {{ tr('เวลา', 'Time') }}: <strong class="font-mono">{{ timeRangeText }}</strong>
              </p>
            </div>
          </div>
          <div class="text-right text-xs">
            <p class="text-[11px] text-slate-500">timeslot_id</p>
            <p class="font-mono font-bold text-primary-700">
              {{ spanEntries.map((e) => e.timeslot_id).join(', ') }}
            </p>
          </div>
        </div>

        <!-- 3 Resource Detail Cards (Group / Teacher / Room) -->
        <div class="grid gap-3 sm:grid-cols-3">
          <!-- Student Group -->
          <div class="flex flex-col justify-between rounded-xl border border-slate-200 p-3.5">
            <div>
              <div class="flex items-center gap-2 text-xs font-bold text-primary-700">
                <GraduationCap class="size-4" />
                <span>{{ tr('กลุ่มเรียน', 'Student Group') }}</span>
              </div>
              <p class="mt-2 font-mono text-sm font-bold text-slate-800">{{ entry.group_id }}</p>
              <p class="mt-0.5 text-xs text-slate-600">{{ entry.group_name }}</p>
              <p v-if="groupInfo" class="mt-2 text-[11px] text-slate-500">
                {{ tr(`นักศึกษา: ${groupInfo.student_count} คน`, `Students: ${groupInfo.student_count}`) }}<br />
                {{ tr(`ที่ปรึกษา: ${advisorName}`, `Advisor: ${advisorName}`) }}
              </p>
            </div>
            <button
              type="button"
              class="mt-3 inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-primary-700 hover:underline"
              @click="jumpTo('group', entry.group_id)"
            >
              <span>{{ tr('ดูตารางกลุ่มนี้', 'View group timetable') }}</span>
              <ArrowUpRight class="size-3.5" />
            </button>
          </div>

          <!-- Teacher -->
          <div class="flex flex-col justify-between rounded-xl border border-slate-200 p-3.5">
            <div>
              <div class="flex items-center gap-2 text-xs font-bold text-primary-700">
                <User class="size-4" />
                <span>{{ tr('ครูผู้สอน', 'Teacher') }}</span>
              </div>
              <p class="mt-2 font-mono text-sm font-bold text-slate-800">{{ entry.teacher_id }}</p>
              <p class="mt-0.5 text-xs text-slate-600">{{ entry.teacher_name }}</p>
              <p class="mt-2 text-[11px] text-slate-500">
                {{ tr(`ตำแหน่ง: ${teacherInfo?.role || entry.teacher_role || 'Teacher'}`, `Role: ${teacherInfo?.role || entry.teacher_role || 'Teacher'}`) }}
                <template v-if="teacherWorkload">
                  <br />
                  {{
                    tr(
                      `ภาระสอน: ${teacherWorkload.weeklyPeriods}/26 คาบ (สูงสุด ${teacherWorkload.maxDailyPeriods}/6 ต่อวัน)`,
                      `Load: ${teacherWorkload.weeklyPeriods}/26 wk (peak ${teacherWorkload.maxDailyPeriods}/6 day)`,
                    )
                  }}
                </template>
              </p>
            </div>
            <button
              type="button"
              class="mt-3 inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-primary-700 hover:underline"
              @click="jumpTo('teacher', entry.teacher_id)"
            >
              <span>{{ tr('ดูตารางครูท่านนี้', 'View teacher timetable') }}</span>
              <ArrowUpRight class="size-3.5" />
            </button>
          </div>

          <!-- Room -->
          <div class="flex flex-col justify-between rounded-xl border border-slate-200 p-3.5">
            <div>
              <div class="flex items-center gap-2 text-xs font-bold text-primary-700">
                <Building2 class="size-4" />
                <span>{{ tr('ห้องเรียน', 'Room') }}</span>
              </div>
              <p class="mt-2 font-mono text-sm font-bold text-slate-800">{{ entry.room_id }}</p>
              <p class="mt-0.5 text-xs text-slate-600">{{ entry.room_name }}</p>
              <p v-if="roomInfo" class="mt-2 text-[11px] text-slate-500">
                {{ tr(`ประเภท: ${roomInfo.room_type}`, `Type: ${roomInfo.room_type}`) }}<br />
                <span :class="capacityOk ? 'text-primary-700 font-semibold' : 'text-red-600 font-semibold'">
                  {{
                    tr(
                      `ความจุ: ${groupInfo?.student_count || '-'}/${roomInfo.capacity} ที่นั่ง ${capacityOk ? '✓' : '✗'}`,
                      `Capacity: ${groupInfo?.student_count || '-'}/${roomInfo.capacity} seats ${capacityOk ? '✓' : '✗'}`,
                    )
                  }}
                </span>
              </p>
            </div>
            <button
              type="button"
              class="mt-3 inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-primary-700 hover:underline"
              @click="jumpTo('room', entry.room_id)"
            >
              <span>{{ tr('ดูตารางห้องนี้', 'View room timetable') }}</span>
              <ArrowUpRight class="size-3.5" />
            </button>
          </div>
        </div>

        <!-- Output CSV Exact Rows Preview (H8 Verification) -->
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          <div class="flex items-center gap-2 text-xs font-bold text-slate-700">
            <BookOpen class="size-4 text-primary-700" />
            <span>{{ tr('ข้อมูลแถวสำหรับส่งออก (output.csv)', 'Export Row Preview (output.csv)') }}</span>
          </div>
          <div class="mt-2 overflow-x-auto rounded-lg border border-slate-200 bg-white p-2.5 font-mono text-[11px] text-slate-700">
            <div class="text-slate-400">group_id,timeslot_id,subject_id,teacher_id,room_id</div>
            <div v-for="row in spanEntries" :key="row.id">
              {{ row.group_id }},{{ row.timeslot_id }},{{ row.subject_id }},{{ row.teacher_id }},{{ row.room_id }}
            </div>
          </div>
        </div>
      </div>

      <!-- Footer -->
      <div class="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-6 py-3.5">
        <div class="flex flex-wrap items-center gap-2">
          <template v-if="canSplit">
            <button
              v-for="opt in splitOptions"
              :key="opt.cutAfter"
              type="button"
              class="btn-ghost min-h-9 rounded-xl border-amber-300 bg-amber-50/70 px-3 text-xs text-amber-900 hover:bg-amber-100"
              @click="handleSplit(opt.cutAfter)"
            >
              <Scissors class="size-3.5" />
              <span>{{ tr(opt.labelTh, opt.labelEn) }}</span>
            </button>
            <button
              v-if="spanEntries.length >= 3"
              type="button"
              class="btn-ghost min-h-9 rounded-xl px-3 text-xs"
              @click="handleSplit(null)"
            >
              <span>{{ tr('แยกทุกคาบ', 'Split All') }}</span>
            </button>
          </template>
          <button
            v-if="canMerge"
            type="button"
            class="btn-ghost min-h-9 rounded-xl border-sky-300 bg-sky-50/70 px-3.5 text-xs text-sky-900 hover:bg-sky-100"
            @click="handleMerge"
          >
            <Columns2 class="size-3.5" />
            <span>{{ tr('รวมคาบติดกัน', 'Merge Adjacent Periods') }}</span>
          </button>
        </div>
        <button type="button" class="btn min-h-10 rounded-xl px-5 text-xs" @click="close">
          {{ tr('ปิดหน้าต่าง', 'Close') }}
        </button>
      </div>
    </div>
  </dialog>
</template>
