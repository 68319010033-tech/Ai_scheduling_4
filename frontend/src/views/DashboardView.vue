<script setup>
import { computed } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import {
  ArrowRight,
  BookOpen,
  CalendarRange,
  CheckCircle2,
  Circle,
  FileDown,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  UploadCloud,
} from 'lucide-vue-next'
import { tr } from '../lib/preferences'
import { DATASET_ORDER, DATASET_SCHEMAS } from '../lib/schemas'
import { useWorkspaceStore } from '../stores/workspace'

const router = useRouter()
const ws = useWorkspaceStore()

const readinessPercent = computed(() =>
  Math.round((ws.loadedDatasetCount / DATASET_ORDER.length) * 100),
)

const summary = computed(() => ws.validationReport.summary)

const nextStep = computed(() => {
  if (!ws.isAllDatasetsLoaded) {
    return {
      chip: tr('ขั้นตอนที่ 1 • นำเข้าไฟล์ข้อมูล 7 ตาราง', 'Step 1 • Upload All 7 CSV Files'),
      title: tr('เริ่มต้นด้วยการนำเข้าชุดข้อมูล 7 ไฟล์ CSV', 'Start by importing your 7 CSV datasets'),
      desc: tr(
        'รองรับ teacher, room, student_group, teach, timeslot, register และ subject พร้อมพรีวิวก่อนบันทึก หรือโหลดชุดตัวอย่าง เล็ก–กลาง–ใหญ่',
        'Supports teacher, room, student_group, teach, timeslot, register, and subject with pre-save preview or Small/Medium/Large samples.',
      ),
      primaryLabel: tr('ไปหน้านำเข้าข้อมูล', 'Go to Upload'),
      primaryTo: '/upload',
      secondaryAction: 'load-sample',
      secondaryLabel: tr('โหลดชุดตัวอย่างขนาดกลาง', 'Load Medium Sample'),
    }
  }
  if (ws.validationReport.totalCount > 0) {
    return {
      chip: tr('ขั้นตอนที่ 2 • ตรวจสอบและทำความสะอาดข้อมูล', 'Step 2 • Data Quality & Cleaning'),
      title: tr(
        `พบจุดต้องตรวจสอบ ${ws.validationReport.totalCount} รายการ`,
        `Found ${ws.validationReport.totalCount} data quality items`,
      ),
      desc: tr(
        `แก้ไขอัตโนมัติได้ ${ws.validationReport.autoCount} รายการ (ช่องว่างส่วนเกิน/แถวซ้ำ) • ตรวจสอบด้วยตนเอง ${ws.validationReport.manualCount} รายการ`,
        `${ws.validationReport.autoCount} auto-fixable formatting items + ${ws.validationReport.manualCount} manual review items.`,
      ),
      primaryLabel: tr('ไปหน้าตรวจสอบและทำความสะอาด', 'Open Validate & Clean'),
      primaryTo: '/validate',
      secondaryTo: '/upload',
      secondaryLabel: tr('กลับไปหน้าอัปโหลด', 'Back to Upload'),
    }
  }
  if (!ws.hasSchedule) {
    return {
      chip: tr('ขั้นตอนที่ 3 • ตั้งค่าเงื่อนไขและจัดตารางเรียน', 'Step 3 • Configure Rules & Generate'),
      title: tr(
        `ข้อมูลครบ ${summary.value.totalRequiredPeriods} คาบ — พร้อมจัดตารางด้วย AI`,
        `${summary.value.totalRequiredPeriods} required periods ready — Run AI Scheduler`,
      ),
      desc: tr(
        `เงื่อนไขเสริมที่เปิดอยู่: [${ws.specialRules.join(' + ') || 'ยังไม่เลือก'}] • พร้อมระบบตรวจสอบความถูกต้องและกำหนดค่า Seed เพื่อความคงที่ของผลลัพธ์`,
        `Active optional rules: [${ws.specialRules.join(' + ') || 'none'}] • Automatic conflict verification & reproducible Seed.`,
      ),
      primaryLabel: tr('ไปหน้าตั้งค่าและจัดตารางเรียน', 'Configure & Run AI'),
      primaryTo: '/generate',
      secondaryTo: '/validate',
      secondaryLabel: tr('ดูสรุปข้อมูลหลังทำความสะอาด', 'Review Clean Summary'),
    }
  }
  return {
    chip: ws.liveAudit?.passed
      ? tr('ตรวจสอบผ่านครบทุกเงื่อนไข', 'All Rules Verified')
      : tr('มีข้อสังเกตจากการตรวจสอบ', 'Audit Attention Needed'),
    title: tr(
      `จัดครบ ${ws.scheduleResult.entries.length}/${ws.liveAudit?.totalRequired || 0} คาบ • อัตราใช้ห้อง ${ws.liveAudit?.kpi.roomUtilizationPct || 0}%`,
      `Scheduled ${ws.scheduleResult.entries.length}/${ws.liveAudit?.totalRequired || 0} periods • Room Util ${ws.liveAudit?.kpi.roomUtilizationPct || 0}%`,
    ),
    desc: tr(
      `Seed #${ws.scheduleResult.seed} • เงื่อนไขเสริม [${(ws.scheduleResult.specialRules || []).join('+') || '-'}] • พร้อมส่งออกเป็น CSV, Excel, Word และ PDF`,
      `Seed #${ws.scheduleResult.seed} • Optional Rules [${(ws.scheduleResult.specialRules || []).join('+') || '-'}] • Ready to export CSV, Excel, Word & PDF.`,
    ),
    primaryLabel: tr('เปิดดูตารางและสถิติ', 'Open Timetable & KPIs'),
    primaryTo: '/timetable',
    secondaryTo: '/export',
    secondaryLabel: tr('ส่งออก CSV / Excel / PDF', 'Export CSV / Excel / PDF'),
  }
})

const workflowSteps = computed(() => {
  const s1Done = ws.isAllDatasetsLoaded
  const s2Done = s1Done && ws.validationReport.totalCount === 0
  const s3Done = ws.hasSchedule

  return [
    {
      num: 1,
      to: '/upload',
      icon: UploadCloud,
      title: tr('นำเข้า 7 ไฟล์ CSV + พรีวิวก่อนบันทึก', 'Upload 7 CSVs + Pre-Save Preview'),
      desc: tr('ตรวจหัวตารางอัตโนมัติ พร้อมชุดตัวอย่างเล็ก–กลาง–ใหญ่', 'Auto-detect headers + Small/Medium/Large sample datasets'),
      status: s1Done ? 'done' : 'current',
    },
    {
      num: 2,
      to: '/validate',
      icon: ShieldCheck,
      title: tr('ตรวจสอบและทำความสะอาดข้อมูล', 'Validate & Clean Data'),
      desc: tr('ตัดช่องว่างส่วนเกินและลบแถวซ้ำพร้อมบันทึกประวัติการแก้ไข', 'Trim extra spaces & remove duplicate rows with full edit log'),
      status: !s1Done ? 'pending' : s2Done ? 'done' : 'current',
    },
    {
      num: 3,
      to: '/generate',
      icon: SlidersHorizontal,
      title: tr('ตั้งค่าเงื่อนไขและจัดตารางด้วย AI', 'Configure Rules & Run AI Scheduler'),
      desc: tr('เลือกเงื่อนไขเพิ่มเติม กำหนดข้อจำกัดเฉพาะ และตรวจสอบผลลัพธ์ทุกข้อ', 'Toggle optional policies, custom constraints, and full rule audit'),
      status: !s2Done ? 'pending' : s3Done ? 'done' : 'current',
    },
    {
      num: 4,
      to: '/timetable',
      icon: CalendarRange,
      title: tr('ตารางเรียน 10 คาบ + สถิติใช้ห้อง/ภาระสอนครู', '10-Period Viewer + Room/Teacher KPIs'),
      desc: tr('มุมมองกลุ่ม/ครู/ห้อง โหมดสี/ขาวดำ ย้ายคาบสด และบันทึกภาพ PNG', 'Group/Teacher/Room views, Color/B&W, live move & PNG'),
      status: s3Done ? 'available' : 'pending',
    },
    {
      num: 5,
      to: '/export',
      icon: FileDown,
      title: tr('ส่งออกตารางเรียน (CSV / Excel / Word / PDF)', 'Export Timetable (CSV / Excel / Word / PDF)'),
      desc: tr('ดาวน์โหลดไฟล์ข้อมูลมาตรฐานพร้อมเอกสารทางการสำหรับพิมพ์ใช้งาน', 'Download standard CSV plus formatted documents ready to print'),
      status: s3Done ? 'available' : 'pending',
    },
  ]
})

function handleSecondaryHero() {
  if (nextStep.value.secondaryAction === 'load-sample') {
    ws.loadSampleData('medium')
    router.push('/generate')
  } else if (nextStep.value.secondaryTo) {
    router.push(nextStep.value.secondaryTo)
  }
}

function statusBadgeLabel(status) {
  if (status === 'done') return tr('เสร็จแล้ว', 'Done')
  if (status === 'current') return tr('ขั้นถัดไป', 'Current')
  if (status === 'available') return tr('พร้อมใช้งาน', 'Ready')
  return tr('รอดำเนินการ', 'Pending')
}
</script>

<template>
  <div class="workspace">
    <!-- Page Header -->
    <div class="mb-5">
      <p class="section-label">{{ tr('พื้นที่ทำงาน · ระบบจัดตารางสอนอัตโนมัติ', 'WORKSPACE · SMART TIMETABLE SCHEDULER') }}</p>
      <h1 class="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">
        {{ tr('ภาพรวมระบบจัดตารางสอนอัตโนมัติ', 'AI Class Timetable Dashboard') }}
      </h1>
      <p class="mt-1 text-sm text-slate-600">
        {{ tr(`${ws.meta.institutionTh} • ${ws.meta.termTh}`, `${ws.meta.institutionEn} • ${ws.meta.termEn}`) }}
      </p>
    </div>

    <!-- Next-Step Hero Banner -->
    <section class="relative overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-950 via-emerald-900 to-teal-700 p-6 text-white shadow-lg sm:p-9">
      <CalendarRange
        class="pointer-events-none absolute -bottom-8 -right-6 size-48 text-white/10 sm:size-64"
        aria-hidden="true"
      />
      <div class="relative z-10 max-w-3xl">
        <span class="status-chip border border-emerald-300/30 bg-white/15 text-emerald-100">
          <Sparkles class="size-3.5" />
          <span>{{ nextStep.chip }}</span>
        </span>
        <h2 class="mt-3 text-2xl font-bold !text-white sm:text-3xl">
          {{ nextStep.title }}
        </h2>
        <p class="mt-2 text-sm text-emerald-100/90 sm:text-base">
          {{ nextStep.desc }}
        </p>

        <div class="mt-6 flex flex-wrap items-center gap-3">
          <RouterLink
            :to="nextStep.primaryTo"
            class="hero-primary-btn inline-flex min-h-11 items-center gap-2 rounded-xl border border-white bg-white px-5 py-2.5 text-sm font-bold text-emerald-950 shadow-sm transition-colors hover:bg-emerald-50"
          >
            <span>{{ nextStep.primaryLabel }}</span>
            <ArrowRight class="size-4" />
          </RouterLink>

          <button
            type="button"
            class="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-white/20"
            @click="handleSecondaryHero"
          >
            <span>{{ nextStep.secondaryLabel }}</span>
          </button>
        </div>
      </div>
    </section>

    <!-- Quick Guide Card -->
    <RouterLink
      to="/guide"
      class="card mt-5 flex items-center justify-between gap-4 transition-colors hover:border-emerald-300 hover:bg-emerald-50/40"
    >
      <div class="flex items-center gap-3.5">
        <div class="icon-tile">
          <BookOpen class="size-5" />
        </div>
        <div>
          <p class="font-bold text-slate-800">
            {{ tr('คู่มือการใช้งานและชุดข้อมูลตัวอย่าง (เล็ก / กลาง / ใหญ่)', 'User Guide & Sample Datasets (Small / Medium / Large)') }}
          </p>
          <p class="text-xs text-slate-600">
            {{
              tr(
                'ดูรายละเอียดโครงสร้างไฟล์ทั้ง 7 ตาราง เงื่อนไขการจัดตาราง และดาวน์โหลดไฟล์ตัวอย่าง',
                'Inspect all 7 CSV schemas, scheduling rules, and download sample templates.',
              )
            }}
          </p>
        </div>
      </div>
      <ArrowRight class="size-5 shrink-0 text-primary-700" />
    </RouterLink>

    <!-- 4-Column KPI Grid -->
    <section class="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <div class="metric">
        <p class="text-xs font-semibold text-slate-500">{{ tr('ไฟล์ที่นำเข้าแล้ว', 'Loaded CSV Files') }}</p>
        <p class="metric-value text-primary-900">
          {{ ws.loadedDatasetCount }}<span class="text-lg font-semibold text-slate-400">/{{ DATASET_ORDER.length }}</span>
        </p>
        <p class="mt-1 text-xs text-slate-500">
          {{ tr(`พร้อม ${readinessPercent}% • คาบที่ต้องจัด ${summary.totalRequiredPeriods}`, `${readinessPercent}% • ${summary.totalRequiredPeriods} req. periods`) }}
        </p>
      </div>

      <div class="metric">
        <p class="text-xs font-semibold text-slate-500">{{ tr('ตรวจคุณภาพข้อมูล', 'Pre-Clean Issues') }}</p>
        <p
          class="metric-value"
          :class="ws.validationReport.totalCount === 0 ? 'text-primary-700' : 'text-amber-700'"
        >
          {{ ws.validationReport.totalCount }}
        </p>
        <p class="mt-1 text-xs text-slate-500">
          {{
            tr(
              `ตัดช่องว่าง/ซ้ำ ${ws.validationReport.autoCount} • รายงาน ${ws.validationReport.manualCount}`,
              `Auto ${ws.validationReport.autoCount} • Manual ${ws.validationReport.manualCount}`,
            )
          }}
        </p>
      </div>

      <div class="metric">
        <p class="text-xs font-semibold text-slate-500">{{ tr('กลุ่ม / ครู / ห้อง', 'Groups / Teachers / Rooms') }}</p>
        <p class="metric-value text-primary-900">
          {{ summary.counts.student_group }}/{{ summary.counts.teacher }}/{{ summary.counts.room }}
        </p>
        <p class="mt-1 text-xs text-slate-500">
          {{
            tr(
              `ลงทะเบียน ${summary.counts.register} คู่ • วิชา ${summary.counts.subject}`,
              `${summary.counts.register} registrations • ${summary.counts.subject} subjects`,
            )
          }}
        </p>
      </div>

      <div class="metric">
        <p class="text-xs font-semibold text-slate-500">{{ tr('ผลจัดตาราง / อัตราใช้ห้อง', 'Scheduled / Room Util') }}</p>
        <p class="metric-value text-primary-700">
          {{ ws.scheduleResult?.entries?.length || 0 }}
        </p>
        <p class="mt-1 text-xs text-slate-500">
          {{
            ws.liveAudit
              ? tr(`ใช้ห้อง ${ws.liveAudit.kpi.roomUtilizationPct}% • ขัดแย้ง ${ws.liveAudit.totalViolations}`, `Room ${ws.liveAudit.kpi.roomUtilizationPct}% • Conflicts ${ws.liveAudit.totalViolations}`)
              : tr('ยังไม่ได้ประมวลผล', 'Not generated yet')
          }}
        </p>
      </div>
    </section>

    <!-- 2-Column Content Split -->
    <section class="mt-5 grid gap-5 xl:grid-cols-[1.15fr_1fr]">
      <!-- Left: 7-File Readiness Checklist -->
      <div class="card">
        <div class="flex items-center justify-between gap-3">
          <div>
            <p class="section-label">{{ tr('ความพร้อมข้อมูล 7 ไฟล์', '7-FILE DATA READINESS') }}</p>
            <h2 class="mt-0.5 text-lg font-bold">
              {{ tr('สถานะไฟล์ข้อมูลทั้ง 7 ตาราง', 'Status of All 7 Data Files') }}
            </h2>
          </div>
          <span class="status-chip bg-emerald-50 text-emerald-800">{{ readinessPercent }}%</span>
        </div>

        <div class="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            class="h-full rounded-full bg-primary-600 transition-all duration-300"
            :style="{ width: `${readinessPercent}%` }"
          />
        </div>

        <ul class="mt-4 divide-y divide-slate-100">
          <li
            v-for="key in DATASET_ORDER"
            :key="key"
            class="flex items-center justify-between gap-3 py-2.5"
          >
            <div class="flex min-w-0 items-center gap-3">
              <CheckCircle2 v-if="ws.datasetCounts[key] > 0" class="size-5 shrink-0 text-primary-600" />
              <Circle v-else class="size-5 shrink-0 text-slate-300" />
              <div class="min-w-0">
                <p class="truncate text-sm font-semibold text-slate-800">
                  {{ DATASET_SCHEMAS[key].fileName }} — {{ tr(DATASET_SCHEMAS[key].titleTh, DATASET_SCHEMAS[key].titleEn) }}
                </p>
                <p class="truncate text-xs text-slate-500">
                  {{ ws.fileNames[key] || DATASET_SCHEMAS[key].columns.join(', ') }}
                </p>
              </div>
            </div>

            <div class="flex shrink-0 items-center gap-2">
              <span
                v-if="ws.validationReport.byTable[key]?.length > 0"
                class="status-chip bg-amber-50 text-amber-800"
              >
                {{ tr(`พบ ${ws.validationReport.byTable[key].length}`, `${ws.validationReport.byTable[key].length} issues`) }}
              </span>
              <span
                class="status-chip"
                :class="
                  ws.datasetCounts[key] > 0
                    ? 'bg-emerald-50 text-emerald-800'
                    : 'bg-slate-100 text-slate-500'
                "
              >
                {{
                  ws.datasetCounts[key] > 0
                    ? tr(`${ws.datasetCounts[key]} แถว`, `${ws.datasetCounts[key]} rows`)
                    : tr('ยังไม่นำเข้า', 'Missing')
                }}
              </span>
            </div>
          </li>
        </ul>
      </div>

      <!-- Right: Numbered Workflow Steps -->
      <div class="card">
        <p class="section-label">{{ tr('ขั้นตอนครบวงจร', 'WORKFLOW PIPELINE') }}</p>
        <h2 class="mt-0.5 text-lg font-bold">
          {{ tr('5 ขั้นตอนสู่ตารางเรียนที่สมบูรณ์', '5 Steps to a Complete Timetable') }}
        </h2>

        <ol class="mt-4 space-y-2.5">
          <li v-for="step in workflowSteps" :key="step.num">
            <RouterLink
              :to="step.to"
              class="flex items-start justify-between gap-3 rounded-xl border p-3.5 transition-colors"
              :class="{
                'border-emerald-300 bg-emerald-50': step.status === 'current',
                'border-slate-200 bg-white hover:bg-slate-50': step.status !== 'current',
              }"
            >
              <div class="flex items-start gap-3">
                <div
                  class="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold"
                  :class="{
                    'bg-primary-700 text-white': step.status === 'current' || step.status === 'done',
                    'bg-emerald-100 text-emerald-800': step.status === 'available',
                    'bg-slate-100 text-slate-500': step.status === 'pending',
                  }"
                >
                  {{ step.num }}
                </div>
                <div>
                  <p class="text-sm font-bold text-slate-800">{{ step.title }}</p>
                  <p class="mt-0.5 text-xs text-slate-600">{{ step.desc }}</p>
                </div>
              </div>

              <span
                class="status-chip shrink-0"
                :class="{
                  'bg-emerald-100 text-emerald-800': step.status === 'done' || step.status === 'current',
                  'bg-sky-50 text-sky-700': step.status === 'available',
                  'bg-slate-100 text-slate-500': step.status === 'pending',
                }"
              >
                {{ statusBadgeLabel(step.status) }}
              </span>
            </RouterLink>
          </li>
        </ol>
      </div>
    </section>
  </div>
</template>
