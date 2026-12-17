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
      chip: tr('ขั้นตอนที่ 1 • นำเข้า 7 ไฟล์ CSV (DATA_A / DATA_B)', 'Step 1 • Upload All 7 CSV Files'),
      title: tr('นำเข้าชุดข้อมูล 7 ไฟล์ตามเกณฑ์ AI60-FINAL', 'Import all 7 AI60-FINAL CSV datasets'),
      desc: tr(
        'รองรับ teacher, room, student_group, teach, timeslot, register และ subject พร้อมพรีวิวก่อนบันทึก หรือโหลดชุดตัวอย่าง เล็ก–กลาง–ใหญ่',
        'Supports teacher, room, student_group, teach, timeslot, register, and subject with pre-save preview or Small/Medium/Large samples.',
      ),
      primaryLabel: tr('ไปหน้านำเข้า 7 ไฟล์', 'Go to Upload'),
      primaryTo: '/upload',
      secondaryAction: 'load-sample',
      secondaryLabel: tr('โหลดชุดตัวอย่างขนาดกลาง', 'Load Medium Sample'),
    }
  }
  if (ws.validationReport.totalCount > 0) {
    return {
      chip: tr('ขั้นตอนที่ 2 • ตรวจคุณภาพข้อมูล (กติกา 4.1–4.4)', 'Step 2 • Data Quality & Cleansing'),
      title: tr(
        `พบจุดต้องตรวจสอบ ${ws.validationReport.totalCount} รายการ`,
        `Found ${ws.validationReport.totalCount} data quality items`,
      ),
      desc: tr(
        `ตัดช่องว่าง/ลบแถวซ้ำอัตโนมัติได้ ${ws.validationReport.autoCount} รายการ (บันทึก Log ตามกติกา 4.2) • ตรวจเอง ${ws.validationReport.manualCount} รายการ`,
        `${ws.validationReport.autoCount} Rule-4.2 auto-trimmable/duplicate fixes + ${ws.validationReport.manualCount} manual review items.`,
      ),
      primaryLabel: tr('ไปหน้าตรวจสอบและทำความสะอาด', 'Open Validate & Cleanse'),
      primaryTo: '/validate',
      secondaryTo: '/upload',
      secondaryLabel: tr('กลับไปหน้าอัปโหลด', 'Back to Upload'),
    }
  }
  if (!ws.hasSchedule) {
    return {
      chip: tr('ขั้นตอนที่ 3 • ตั้งค่า H1–H10 & จับสลาก A–E', 'Step 3 • H1–H10 & Drawn Rules A–E'),
      title: tr(
        `ข้อมูลครบ ${summary.value.totalRequiredPeriods} คาบ — พร้อมจัดตารางด้วย AI`,
        `${summary.value.totalRequiredPeriods} required periods ready — Run AI Solver`,
      ),
      desc: tr(
        `เงื่อนไขพิเศษที่เลือกอยู่: [${ws.specialRules.join(' + ') || 'ยังไม่เลือก'}] • เปรียบเทียบ Baseline Greedy vs AI CSP+MRV+Repair พร้อม Seed ทำซ้ำได้`,
        `Selected Special Rules: [${ws.specialRules.join(' + ') || 'none'}] • Includes Baseline vs AI Benchmark & reproducible Seed.`,
      ),
      primaryLabel: tr('ไปหน้าตั้งค่าและประมวลผล AI', 'Configure & Run AI Solver'),
      primaryTo: '/generate',
      secondaryTo: '/validate',
      secondaryLabel: tr('ดูสรุปข้อมูลหลังทำความสะอาด', 'Review Clean Summary'),
    }
  }
  return {
    chip: ws.liveAudit?.passed
      ? tr('ผ่านครบ H1–H10 & เงื่อนไขพิเศษ', 'Passed H1–H10 & Active Special Rules')
      : tr('มีข้อสังเกตจากการตรวจสอบ', 'Audit Attention Needed'),
    title: tr(
      `จัดครบ ${ws.scheduleResult.entries.length}/${ws.liveAudit?.totalRequired || 0} คาบ • อัตราใช้ห้อง ${ws.liveAudit?.kpi.roomUtilizationPct || 0}%`,
      `Scheduled ${ws.scheduleResult.entries.length}/${ws.liveAudit?.totalRequired || 0} periods • Room Util ${ws.liveAudit?.kpi.roomUtilizationPct || 0}%`,
    ),
    desc: tr(
      `Seed #${ws.scheduleResult.seed} • เงื่อนไขพิเศษ [${(ws.scheduleResult.specialRules || []).join('+') || '-'}] • พร้อมส่งออก output.csv (5 คอลัมน์), Excel, Word และ PDF`,
      `Seed #${ws.scheduleResult.seed} • Special Rules [${(ws.scheduleResult.specialRules || []).join('+') || '-'}] • Ready to export 5-column output.csv, Excel, Word & PDF.`,
    ),
    primaryLabel: tr('เปิดดูตารางและ KPI', 'Open Timetable & KPIs'),
    primaryTo: '/timetable',
    secondaryTo: '/export',
    secondaryLabel: tr('ส่งออก output.csv / Excel / PDF', 'Export output.csv / Excel / PDF'),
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
      desc: tr('ตรวจหัวตารางอัตโนมัติ พร้อมชุดตัวอย่างเล็ก–กลาง–ใหญ่', 'Auto-detect headers + Small/Medium/Large sample generator'),
      status: s1Done ? 'done' : 'current',
    },
    {
      num: 2,
      to: '/validate',
      icon: ShieldCheck,
      title: tr('ตรวจคุณภาพและทำความสะอาด (กติกา 4.2)', 'Validate & Safe Cleansing (Rule 4.2)'),
      desc: tr('ตัดช่องว่างและลบแถวซ้ำพร้อมบันทึก CLEANSING_LOG.csv', 'Trim spaces & remove exact duplicates with full audit log'),
      status: !s1Done ? 'pending' : s2Done ? 'done' : 'current',
    },
    {
      num: 3,
      to: '/generate',
      icon: SlidersHorizontal,
      title: tr('AI Solver (H1–H10 + จับสลาก A–E)', 'AI Solver (H1–H10 + Drawn A–E)'),
      desc: tr('เทียบ Baseline vs AI + Agent Trace + Audit แยกตามข้อ', 'Baseline vs AI benchmark + Agent trace + H1–H10/A–E audit'),
      status: !s2Done ? 'pending' : s3Done ? 'done' : 'current',
    },
    {
      num: 4,
      to: '/timetable',
      icon: CalendarRange,
      title: tr('ตาราง 10 คาบ + KPI ใช้ห้อง/ภาระสอนครู', '10-Period Viewer + Room/Teacher KPIs'),
      desc: tr('มุมมองกลุ่ม/ครู/ห้อง โหมดสี/ขาวดำ ย้ายคาบสด และโหลด PNG', 'Group/Teacher/Room views, Color/B&W, live move & PNG'),
      status: s3Done ? 'available' : 'pending',
    },
    {
      num: 5,
      to: '/export',
      icon: FileDown,
      title: tr('ส่งออก output.csv (5 คอลัมน์) + Excel/Word/PDF', 'Export output.csv (5 cols) + Excel/Word/PDF'),
      desc: tr('ไฟล์ส่งตรวจคะแนนเป๊ะตามเกณฑ์พร้อม Cleaned ZIP', 'Exact 5-column grading CSV plus formal docs & evidence bundle'),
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
      <p class="section-label">WORKSPACE / AI60-FINAL · SMART CAMPUS RESOURCE CLASH</p>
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
            {{ tr('คู่มือการแข่งขัน AI60-FINAL และชุดตัวอย่าง เล็ก / กลาง / ใหญ่', 'AI60-FINAL Guide & Small / Medium / Large Sample Datasets') }}
          </p>
          <p class="text-xs text-slate-600">
            {{
              tr(
                'ดูรายละเอียด 7 ไฟล์นำเข้า, กฎ H1–H10, เงื่อนไขจับสลาก A–E และดาวน์โหลดแม่แบบ output_template.csv',
                'Inspect all 7 CSV schemas, H1–H10 rules, drawn A–E constraints, and output_template.csv.',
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
              {{ tr('สถานะชุดข้อมูลตามเกณฑ์ AI60-FINAL', 'Status of All 7 AI60-FINAL CSVs') }}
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
          {{ tr('5 ขั้นตอนจาก DATA_A/B สู่ output.csv', '5 Steps from 7 CSVs to output.csv') }}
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
