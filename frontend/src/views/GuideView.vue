<script setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  ArrowRight,
  Download,
  FileSpreadsheet,
  Server,
  ShieldCheck,
  Sparkles,
} from 'lucide-vue-next'
import SampleFilesModal from '../components/SampleFilesModal.vue'
import WorkflowHeader from '../components/WorkflowHeader.vue'
import { downloadOutputTemplateCsv } from '../lib/csv'
import { tr } from '../lib/preferences'
import {
  DATASET_ORDER,
  DATASET_SCHEMAS,
  HARD_CONSTRAINTS_META,
  SPECIAL_CONSTRAINTS_META,
} from '../lib/schemas'
import { useWorkspaceStore } from '../stores/workspace'

const router = useRouter()
const ws = useWorkspaceStore()

const sampleModal = ref(null)
const noticeModal = ref(null)

async function handleLoadSample({ size, withFormattingDefects = false }) {
  ws.loadSampleData(size, { withFormattingDefects })
  const sizeLabel =
    size === 'small'
      ? tr('ขนาดเล็ก (3 กลุ่ม)', 'Small (3 groups)')
      : size === 'medium'
        ? tr('ขนาดกลาง (6 กลุ่ม)', 'Medium (6 groups)')
        : tr('ขนาดใหญ่ (12 กลุ่ม)', 'Large (12 groups)')
  await noticeModal.value?.notify(
    withFormattingDefects
      ? tr(
          `โหลดชุดตัวอย่าง ${sizeLabel} (จำลองช่องว่างและแถวซ้ำตามกติกา 4.2) เรียบร้อยแล้ว กำลังพาไปหน้าตรวจสอบ`,
          `Loaded ${sizeLabel} dataset with Rule-4.2 formatting defects. Redirecting to Validate.`,
        )
      : tr(
          `โหลดชุดตัวอย่าง ${sizeLabel} ครบทั้ง 7 ไฟล์เรียบร้อยแล้ว พร้อมจัดตารางเรียนได้ทันที`,
          `Loaded clean ${sizeLabel} dataset (all 7 CSVs). Ready to generate!`,
        ),
    { title: tr('โหลดข้อมูลตัวอย่างสำเร็จ', 'Sample Loaded'), tone: 'primary' },
  )
  router.push(withFormattingDefects ? '/validate' : '/generate')
}
</script>

<template>
  <div class="workspace">
    <WorkflowHeader
      :title="tr('คู่มือการแข่งขัน AI60-FINAL และชุดตัวอย่าง 3 ขนาด', 'AI60-FINAL Guide & Small/Medium/Large Samples')"
      :description="
        tr(
          'รายละเอียดไฟล์นำเข้า 7 ตาราง, กฎบังคับ H1–H10, เงื่อนไขพิเศษจับสลาก A–E, รูปแบบ output.csv 5 คอลัมน์ และชุดทดสอบเล็ก–กลาง–ใหญ่',
          'Complete reference for all 7 CSV schemas, H1–H10 hard rules, A–E special rules, 5-column output.csv, and Small/Medium/Large sample datasets.',
        )
      "
    >
      <button type="button" class="btn-ghost" @click="downloadOutputTemplateCsv">
        <Download class="size-4" />
        <span>{{ tr('โหลด output_template.csv', 'output_template.csv') }}</span>
      </button>
      <button type="button" class="btn" @click="sampleModal?.open()">
        <FileSpreadsheet class="size-4" />
        <span>{{ tr('ดู/ดาวน์โหลด 7 ไฟล์ตัวอย่าง', 'Preview & Download 7 Samples') }}</span>
      </button>
    </WorkflowHeader>

    <!-- Small / Medium / Large Sample Cards (Rubric Input: 2 pts) -->
    <section class="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
      <div class="card flex flex-col justify-between gap-3 border-emerald-200 bg-emerald-50/35">
        <div>
          <span class="status-chip bg-emerald-100 text-emerald-800">{{ tr('ขนาดเล็ก', 'Small') }}</span>
          <h2 class="mt-2 text-base font-bold">{{ tr('ชุดตัวอย่างเล็ก (3 กลุ่ม)', 'Small Sample (3 Groups)') }}</h2>
          <p class="mt-1 text-xs text-slate-600">
            {{ tr('8 ครู, 4 ห้อง, 10 วิชา (รวม HR01/ACT01), 50 คาบ เหมาะสำหรับทดสอบความถูกต้องเบื้องต้น', '8 teachers, 4 rooms, 10 subjects (incl. HR01/ACT01), 50 timeslots.') }}
          </p>
        </div>
        <button type="button" class="btn min-h-9 w-full rounded-xl text-xs" @click="handleLoadSample({ size: 'small' })">
          <Sparkles class="size-3.5" />
          <span>{{ tr('โหลดชุดเล็ก', 'Load Small') }}</span>
        </button>
      </div>

      <div class="card flex flex-col justify-between gap-3 border-emerald-200 bg-emerald-50/35">
        <div>
          <span class="status-chip bg-emerald-100 text-emerald-800">{{ tr('ขนาดกลาง', 'Medium') }}</span>
          <h2 class="mt-2 text-base font-bold">{{ tr('ชุดตัวอย่างกลาง (6 กลุ่ม)', 'Medium Sample (6 Groups)') }}</h2>
          <p class="mt-1 text-xs text-slate-600">
            {{ tr('16 ครู (3 Leader), 8 ห้อง (Theory/Lab), 16 วิชา เหมาะสำหรับทดสอบการกระจายภาระสอน', '16 teachers (3 Leaders), 8 rooms, 16 subjects for load-balancing tests.') }}
          </p>
        </div>
        <button type="button" class="btn min-h-9 w-full rounded-xl text-xs" @click="handleLoadSample({ size: 'medium' })">
          <Sparkles class="size-3.5" />
          <span>{{ tr('โหลดชุดกลาง', 'Load Medium') }}</span>
        </button>
      </div>

      <div class="card flex flex-col justify-between gap-3 border-emerald-200 bg-emerald-50/35">
        <div>
          <span class="status-chip bg-emerald-100 text-emerald-800">{{ tr('ขนาดใหญ่', 'Large') }}</span>
          <h2 class="mt-2 text-base font-bold">{{ tr('ชุดตัวอย่างใหญ่ (12 กลุ่ม)', 'Large Sample (12 Groups)') }}</h2>
          <p class="mt-1 text-xs text-slate-600">
            {{ tr('28 ครู (5 Leader), 14 ห้อง, 24 วิชา จำลองสภาพคอขวดห้องใหญ่เพื่อเทียบ Baseline vs AI', '28 teachers (5 Leaders), 14 rooms, 24 subjects simulating tight room bottlenecks.') }}
          </p>
        </div>
        <button type="button" class="btn min-h-9 w-full rounded-xl text-xs" @click="handleLoadSample({ size: 'large' })">
          <Sparkles class="size-3.5" />
          <span>{{ tr('โหลดชุดใหญ่', 'Load Large') }}</span>
        </button>
      </div>

      <div class="card flex flex-col justify-between gap-3 border-amber-200 bg-amber-50/35">
        <div>
          <span class="status-chip bg-amber-50 text-amber-800">{{ tr('ทดสอบกติกา 4.2', 'Rule 4.2 Test') }}</span>
          <h2 class="mt-2 text-base font-bold">{{ tr('ชุดทดสอบ Clean (มีช่องว่าง/แถวซ้ำ)', 'Dirty Formatting Test') }}</h2>
          <p class="mt-1 text-xs text-slate-600">
            {{ tr('จำลองช่องว่างหน้า/หลังและแถวซ้ำเหมือน DATA_A เพื่อสาธิต Auto-Fix + CLEANSING_LOG', 'Simulates leading/trailing spaces & duplicate rows like DATA_A to demo Auto-Fix + Audit Log.') }}
          </p>
        </div>
        <button
          type="button"
          class="btn-ghost min-h-9 w-full rounded-xl text-xs"
          @click="handleLoadSample({ size: 'small', withFormattingDefects: true })"
        >
          <ShieldCheck class="size-3.5 text-amber-700" />
          <span>{{ tr('โหลดชุดทดสอบ Clean', 'Load Dirty Test') }}</span>
        </button>
      </div>
    </section>

    <!-- 7 Required CSV Schemas -->
    <section class="card mt-5">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p class="section-label">{{ tr('โครงสร้างข้อมูลนำเข้า (DATA_A / DATA_B)', '7 REQUIRED CSV SCHEMAS') }}</p>
          <h2 class="mt-0.5 text-lg font-bold">{{ tr('คอลัมน์มาตรฐานของทั้ง 7 ไฟล์ CSV', 'Exact Column Headers for All 7 CSVs') }}</h2>
        </div>
        <button type="button" class="btn-ghost" @click="router.push('/upload')">
          <span>{{ tr('ไปหน้านำเข้าไฟล์จริง', 'Upload Real CSVs') }}</span>
          <ArrowRight class="size-4" />
        </button>
      </div>

      <div class="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-4">
        <div v-for="key in DATASET_ORDER" :key="key" class="rounded-xl border border-slate-200 p-3.5">
          <p class="font-mono text-xs font-bold text-primary-700">{{ DATASET_SCHEMAS[key].fileName }}</p>
          <h3 class="mt-0.5 text-sm font-bold">{{ tr(DATASET_SCHEMAS[key].titleTh, DATASET_SCHEMAS[key].titleEn) }}</h3>
          <p class="mt-1 text-xs text-slate-600">{{ tr(DATASET_SCHEMAS[key].descTh, DATASET_SCHEMAS[key].descEn) }}</p>
          <div class="mt-2.5 flex flex-wrap gap-1">
            <span
              v-for="col in DATASET_SCHEMAS[key].columns"
              :key="col"
              class="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-700"
            >
              {{ col }}
            </span>
          </div>
        </div>
      </div>
    </section>

    <!-- Hard H1-H10 & Special A-E Reference -->
    <section class="mt-5 grid gap-5 xl:grid-cols-2">
      <div class="card">
        <p class="section-label">{{ tr('เงื่อนไขบังคับทุกทีม', 'MANDATORY HARD CONSTRAINTS') }}</p>
        <h2 class="mt-0.5 text-lg font-bold">H1 – H10</h2>
        <ul class="mt-3 space-y-2 text-xs">
          <li v-for="rule in HARD_CONSTRAINTS_META" :key="rule.code" class="flex items-start gap-3 rounded-xl border border-slate-200 p-3">
            <span class="inline-flex h-7 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-50 font-mono text-xs font-bold text-primary-700">
              {{ rule.code }}
            </span>
            <div class="min-w-0">
              <p class="font-bold text-slate-800">{{ tr(rule.titleTh, rule.titleEn) }}</p>
              <p class="mt-0.5 text-slate-600">{{ tr(rule.descTh, rule.descEn) }}</p>
            </div>
          </li>
        </ul>
      </div>

      <div class="card">
        <p class="section-label">{{ tr('เงื่อนไขพิเศษ จับสลาก 2 จาก 5 ข้อ', 'SPECIAL CONSTRAINTS (DRAW 2 OF 5)') }}</p>
        <h2 class="mt-0.5 text-lg font-bold">A – E</h2>
        <ul class="mt-3 space-y-2 text-xs">
          <li v-for="rule in SPECIAL_CONSTRAINTS_META" :key="rule.code" class="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50/35 p-3.5">
            <span class="inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary-700 font-mono text-sm font-bold text-white">
              {{ rule.code }}
            </span>
            <div class="min-w-0">
              <p class="font-bold text-slate-800">{{ tr(rule.titleTh, rule.titleEn) }}</p>
              <p class="mt-0.5 text-slate-600">{{ tr(rule.descTh, rule.descEn) }}</p>
            </div>
          </li>
        </ul>

        <div class="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
          <p class="font-bold text-slate-800">{{ tr('รูปแบบไฟล์ผลลัพธ์ส่งคะแนน (output.csv)', 'Official Grading File (output.csv)') }}</p>
          <p class="mt-1 font-mono text-[11px] text-primary-700">
            group_id,timeslot_id,subject_id,teacher_id,room_id
          </p>
          <p class="mt-1 text-slate-600">
            {{ tr('5 คอลัมน์ตามลำดับเป๊ะ ห้ามเพิ่มคอลัมน์ ใช้รหัสจริง ไม่รวมคาบพัก/คาบว่าง', 'Exact 5 columns in order, authentic IDs only, excluding breaks/free periods.') }}
          </p>
        </div>
      </div>
    </section>

    <!-- Backend & Offline Fallback Callout (Rubric Deploy 2 pts) -->
    <section class="card mt-5 flex items-start gap-3">
      <div class="icon-tile"><Server class="size-5" /></div>
      <div>
        <h3 class="text-sm font-bold">
          {{ tr('รองรับทั้งการเชื่อมต่อ Backend API และโหมดรันสำรองแบบ Offline ในเครื่อง', 'Supports Both Backend API & Built-In Offline Fallback') }}
        </h3>
        <p class="mt-0.5 text-xs text-slate-600">
          {{
            tr(
              'AI Solver (CSP + MRV + Best-Fit + Repair) ทำงานได้ในเบราว์เซอร์ 100% เป็นระบบสำรองแม้อินเทอร์เน็ตหรือ Backend ล่ม และสามารถเปิดเชื่อมต่อ Backend API ของเพื่อนได้ทันทีผ่าน VITE_USE_BACKEND_API=true ตาม docs/api-contract.md',
              'The AI CSP+MRV+Repair solver runs 100% locally as an offline fallback, and seamlessly switches to the team Backend API via VITE_USE_BACKEND_API=true per docs/api-contract.md.',
            )
          }}
        </p>
      </div>
    </section>

    <SampleFilesModal ref="sampleModal" @load-sample="handleLoadSample" />
    <ActionModal ref="noticeModal" />
  </div>
</template>
