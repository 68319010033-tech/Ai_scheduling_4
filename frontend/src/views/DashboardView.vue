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

const nextStep = computed(() => {
  if (!ws.isAllDatasetsLoaded) {
    return {
      chip: tr('ขั้นตอนที่ 1 • นำเข้าข้อมูล', 'Step 1 • Upload Data'),
      title: tr('เริ่มต้นด้วยการนำเข้าไฟล์ CSV ทั้ง 6 ตาราง', 'Start by uploading all 6 CSV datasets'),
      desc: tr(
        'อัปโหลดไฟล์กลุ่มเรียน อาจารย์ ห้องเรียน รายวิชา การมอบหมายสอน และคาบเรียน หรือโหลดชุดข้อมูลตัวอย่างเพื่อทดลองใช้งานได้ทันที',
        'Upload student groups, teachers, rooms, subjects, assignments, and timeslots — or load a sample dataset immediately.',
      ),
      primaryLabel: tr('ไปหน้านำเข้าข้อมูล', 'Go to Upload'),
      primaryTo: '/upload',
      secondaryAction: 'load-sample',
      secondaryLabel: tr('โหลดข้อมูลตัวอย่างทันที', 'Load Demo Data Now'),
    }
  }
  if (ws.validationReport.totalCount > 0) {
    return {
      chip: tr('ขั้นตอนที่ 2 • ตรวจสอบข้อมูล', 'Step 2 • Validate & Cleanse'),
      title: tr(
        `พบข้อมูลต้องตรวจสอบ ${ws.validationReport.totalCount} รายการ`,
        `Found ${ws.validationReport.totalCount} validation issues to review`,
      ),
      desc: tr(
        `แก้ไขได้อัตโนมัติอย่างปลอดภัย ${ws.validationReport.autoCount} รายการ และต้องตรวจสอบเอง ${ws.validationReport.manualCount} รายการ`,
        `${ws.validationReport.autoCount} safely auto-fixable issues and ${ws.validationReport.manualCount} items requiring manual review.`,
      ),
      primaryLabel: tr('ตรวจสอบและแก้ไขอัตโนมัติ', 'Open Validate & Auto-Fix'),
      primaryTo: '/validate',
      secondaryTo: '/upload',
      secondaryLabel: tr('กลับไปหน้าอัปโหลด', 'Back to Upload'),
    }
  }
  if (!ws.hasSchedule) {
    return {
      chip: tr('ขั้นตอนที่ 3 • ตั้งค่าและจัดตาราง', 'Step 3 • Configure & Generate'),
      title: tr('ข้อมูลพร้อม 100% — สั่งจัดตารางเรียนได้เลย!', 'Data 100% Ready — Generate Timetable!'),
      desc: tr(
        'ปรับแต่งเงื่อนไขเสริม กำหนดข้อจำกัดเฉพาะบุคคล/ห้อง และเลือกค่า Seed เพื่อสร้างตารางเรียนที่ไม่ชนกัน',
        'Customize scheduling rules, add custom constraints, choose a reproducible seed, and run the solver.',
      ),
      primaryLabel: tr('ไปหน้าตั้งค่าและประมวลผล', 'Configure & Generate'),
      primaryTo: '/generate',
      secondaryTo: '/validate',
      secondaryLabel: tr('ดูผลการตรวจสอบข้อมูล', 'Review Validation'),
    }
  }
  return {
    chip: tr('จัดตารางเรียนสำเร็จแล้ว', 'Timetable Ready'),
    title: tr(
      `จัดตารางเรียนครบ ${ws.scheduleResult.entries.length} คาบ (Seed #${ws.scheduleResult.seed})`,
      `Scheduled ${ws.scheduleResult.entries.length} periods (Seed #${ws.scheduleResult.seed})`,
    ),
    desc: tr(
      'เปิดดูตารางแบบ Interactive แยกตามกลุ่มเรียน อาจารย์ หรือห้องเรียน ปรับย้ายคาบพร้อมตรวจชนแบบเรียลไทม์ และส่งออก Excel/Word/PDF',
      'Inspect interactive grids by group, teacher, or room, move slots with live conflict detection, and export Excel/Word/PDF.',
    ),
    primaryLabel: tr('เปิดดูตารางเรียน', 'Open Timetable Viewer'),
    primaryTo: '/timetable',
    secondaryTo: '/export',
    secondaryLabel: tr('ส่งออก Excel / Word / PDF', 'Export Excel / Word / PDF'),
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
      title: tr('นำเข้าชุดข้อมูล CSV', 'Upload CSV Datasets'),
      desc: tr('ลากวางไฟล์ทั้ง 6 ตารางพร้อมตรวจหัวตารางอัตโนมัติ', 'Multi-file dropzone with header auto-detection'),
      status: s1Done ? 'done' : 'current',
    },
    {
      num: 2,
      to: '/validate',
      icon: ShieldCheck,
      title: tr('ตรวจสอบและแก้ไขอัตโนมัติ', 'Validate & Safe Auto-Fix'),
      desc: tr('แก้รูปแบบอัตโนมัติอย่างปลอดภัย พร้อม Undo และ Log', 'Safe auto-correction without guessing + Undo & audit log'),
      status: !s1Done ? 'pending' : s2Done ? 'done' : 'current',
    },
    {
      num: 3,
      to: '/generate',
      icon: SlidersHorizontal,
      title: tr('ตั้งค่าเงื่อนไขและประมวลผล', 'Configure Rules & Generate'),
      desc: tr('เลือกเงื่อนไข เพิ่มข้อจำกัดเฉพาะ และกำหนดค่า Seed', 'Rule cards, custom constraints, and reproducible seed'),
      status: !s2Done ? 'pending' : s3Done ? 'done' : 'current',
    },
    {
      num: 4,
      to: '/timetable',
      icon: CalendarRange,
      title: tr('ตรวจสอบและปรับตารางเรียน', 'Interactive Timetable Viewer'),
      desc: tr('สลับโหมดสี/ขาวดำ ย้ายคาบเรียนพร้อมตรวจชน และโหลด PNG', 'Color/B&W toggle, live move-mode, and PNG snapshot'),
      status: s3Done ? 'available' : 'pending',
    },
    {
      num: 5,
      to: '/export',
      icon: FileDown,
      title: tr('ส่งออกเอกสารทางการ', 'Multi-Format Formal Export'),
      desc: tr('ส่งออก Excel, Word (.docx), PDF โหลดตรง และ CSV', 'Export styled Excel, Word, direct PDF, and CSV'),
      status: s3Done ? 'available' : 'pending',
    },
  ]
})

function handleSecondaryHero() {
  if (nextStep.value.secondaryAction === 'load-sample') {
    ws.loadSampleData('clean')
    router.push('/validate')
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
      <p class="section-label">WORKSPACE / AI-SCHEDULING-4</p>
      <h1 class="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">
        {{ tr('ภาพรวมระบบจัดตารางเรียนอัตโนมัติ', 'AI Class Timetable Dashboard') }}
      </h1>
      <p class="mt-1 text-sm text-slate-600">
        {{
          tr(
            `${ws.meta.institutionTh} • ${ws.meta.termTh}`,
            `${ws.meta.institutionEn} • ${ws.meta.termEn}`,
          )
        }}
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
            {{ tr('คู่มือการใช้งานและไฟล์ตัวอย่าง CSV', 'User Guide & Sample CSV Files') }}
          </p>
          <p class="text-xs text-slate-600">
            {{
              tr(
                'ดูรูปแบบคอลัมน์ทั้ง 6 ไฟล์ ดาวน์โหลดตัวอย่าง หรือโหลดข้อมูลทดสอบแบบมีข้อผิดพลาดเพื่อลองฟีเจอร์ Auto-Fix',
                'Inspect all 6 CSV schemas, download sample files, or load clean/dirty demo datasets in one click.',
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
        <p class="text-xs font-semibold text-slate-500">
          {{ tr('ตารางข้อมูลที่นำเข้า', 'Loaded Datasets') }}
        </p>
        <p class="metric-value text-primary-900">
          {{ ws.loadedDatasetCount }}<span class="text-lg font-semibold text-slate-400">/{{ DATASET_ORDER.length }}</span>
        </p>
        <p class="mt-1 text-xs text-slate-500">
          {{ tr(`พร้อมแล้ว ${readinessPercent}%`, `${readinessPercent}% complete`) }}
        </p>
      </div>

      <div class="metric">
        <p class="text-xs font-semibold text-slate-500">
          {{ tr('รายการตรวจสอบ', 'Validation Issues') }}
        </p>
        <p
          class="metric-value"
          :class="ws.validationReport.totalCount === 0 ? 'text-primary-700' : 'text-amber-700'"
        >
          {{ ws.validationReport.totalCount }}
        </p>
        <p class="mt-1 text-xs text-slate-500">
          {{
            tr(
              `แก้ได้อัตโนมัติ ${ws.validationReport.autoCount} • แก้เอง ${ws.validationReport.manualCount}`,
              `Auto ${ws.validationReport.autoCount} • Manual ${ws.validationReport.manualCount}`,
            )
          }}
        </p>
      </div>

      <div class="metric">
        <p class="text-xs font-semibold text-slate-500">
          {{ tr('กลุ่มเรียน / อาจารย์ / ห้อง', 'Groups / Teachers / Rooms') }}
        </p>
        <p class="metric-value text-primary-900">
          {{ ws.datasetCounts.student_group }}/{{ ws.datasetCounts.teacher }}/{{ ws.datasetCounts.room }}
        </p>
        <p class="mt-1 text-xs text-slate-500">
          {{
            tr(
              `รายวิชา ${ws.datasetCounts.subject} • มอบหมาย ${ws.datasetCounts.teach}`,
              `${ws.datasetCounts.subject} subjects • ${ws.datasetCounts.teach} assignments`,
            )
          }}
        </p>
      </div>

      <div class="metric">
        <p class="text-xs font-semibold text-slate-500">
          {{ tr('คาบเรียนที่จัดแล้ว', 'Scheduled Periods') }}
        </p>
        <p class="metric-value text-primary-700">
          {{ ws.scheduleResult?.entries?.length || 0 }}
        </p>
        <p class="mt-1 text-xs text-slate-500">
          {{
            ws.scheduleResult
              ? tr(`Seed #${ws.scheduleResult.seed}`, `Seed #${ws.scheduleResult.seed}`)
              : tr('ยังไม่ได้ประมวลผล', 'Not generated yet')
          }}
        </p>
      </div>
    </section>

    <!-- 2-Column Content Split -->
    <section class="mt-5 grid gap-5 xl:grid-cols-[1.15fr_1fr]">
      <!-- Left: Dataset Readiness Checklist -->
      <div class="card">
        <div class="flex items-center justify-between gap-3">
          <div>
            <p class="section-label">{{ tr('ความพร้อมของข้อมูล', 'DATA READINESS') }}</p>
            <h2 class="mt-0.5 text-lg font-bold">
              {{ tr('สถานะชุดข้อมูลทั้ง 6 ตาราง', 'Status of All 6 CSV Datasets') }}
            </h2>
          </div>
          <span class="status-chip bg-emerald-50 text-emerald-800">
            {{ readinessPercent }}%
          </span>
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
            class="flex items-center justify-between gap-3 py-3"
          >
            <div class="flex items-center gap-3 min-w-0">
              <CheckCircle2
                v-if="ws.datasetCounts[key] > 0"
                class="size-5 shrink-0 text-primary-600"
              />
              <Circle v-else class="size-5 shrink-0 text-slate-300" />
              <div class="min-w-0">
                <p class="truncate text-sm font-semibold text-slate-800">
                  {{ tr(DATASET_SCHEMAS[key].titleTh, DATASET_SCHEMAS[key].titleEn) }}
                </p>
                <p class="truncate text-xs text-slate-500">
                  {{ ws.fileNames[key] || DATASET_SCHEMAS[key].fileName }}
                </p>
              </div>
            </div>

            <div class="flex items-center gap-2 shrink-0">
              <span
                v-if="ws.validationReport.byTable[key]?.length > 0"
                class="status-chip bg-amber-50 text-amber-800"
              >
                {{
                  tr(
                    `พบ ${ws.validationReport.byTable[key].length} จุด`,
                    `${ws.validationReport.byTable[key].length} issues`,
                  )
                }}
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
        <p class="section-label">{{ tr('ขั้นตอนการทำงาน', 'WORKFLOW PIPELINE') }}</p>
        <h2 class="mt-0.5 text-lg font-bold">
          {{ tr('5 ขั้นตอนสู่ตารางเรียนสมบูรณ์', '5 Steps to a Complete Timetable') }}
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
