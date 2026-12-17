<script setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  ArrowRight,
  Download,
  Eye,
  FileSpreadsheet,
  Server,
  ShieldCheck,
  Sparkles,
} from 'lucide-vue-next'
import SampleFilesModal from '../components/SampleFilesModal.vue'
import WorkflowHeader from '../components/WorkflowHeader.vue'
import { downloadCsvFile, downloadOutputTemplateCsv } from '../lib/csv'
import { tr } from '../lib/preferences'
import {
  createSizedSampleDatasets,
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

function downloadSchemaSample(key) {
  const schema = DATASET_SCHEMAS[key]
  if (!schema) return
  const sampleData = createSizedSampleDatasets('small')
  downloadCsvFile(schema.fileName, schema.columns, sampleData[key] || [])
}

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
          `โหลดชุดตัวอย่าง ${sizeLabel} (จำลองช่องว่างส่วนเกินและแถวข้อมูลซ้ำ) เรียบร้อยแล้ว กำลังพาไปหน้าตรวจสอบ`,
          `Loaded ${sizeLabel} sample with formatting issues. Redirecting to Validate.`,
        )
      : tr(
          `โหลดชุดตัวอย่าง ${sizeLabel} ครบทั้ง 7 ไฟล์เรียบร้อยแล้ว พร้อมจัดตารางเรียนได้ทันที`,
          `Loaded clean ${sizeLabel} sample (all 7 CSVs). Ready to generate!`,
        ),
    { title: tr('โหลดข้อมูลตัวอย่างสำเร็จ', 'Sample Loaded'), tone: 'primary' },
  )
  router.push(withFormattingDefects ? '/validate' : '/generate')
}
</script>

<template>
  <div class="workspace">
    <WorkflowHeader
      :title="tr('คู่มือการใช้งานและชุดข้อมูลตัวอย่าง', 'User Guide & Sample Datasets')"
      :description="
        tr(
          'เตรียมข้อมูล 7 ตารางตามชื่อและคอลัมน์ด้านล่าง เมื่อล็อกอินออนไลน์แล้ว เลือก CSV 7 ไฟล์พร้อมกัน หรือเลือกไฟล์เดียวแบบ Excel 7 ชีต (.xlsx), ZIP ที่รวม CSV หรือ JSON ที่มีข้อมูลทั้ง 7 ตาราง',
          'Use the seven table names and columns below. Sign in online to upload 7 CSV files together, one 7-sheet Excel workbook (.xlsx), a ZIP of CSV files or a JSON bundle with all 7 tables.',
        )
      "
    >
      <button type="button" class="btn-ghost" @click="downloadOutputTemplateCsv">
        <Download class="size-4" />
        <span>{{ tr('โหลดแม่แบบไฟล์ผลลัพธ์', 'Output Template (.csv)') }}</span>
      </button>
      <button type="button" class="btn" @click="sampleModal?.open()">
        <FileSpreadsheet class="size-4" />
        <span>{{ tr('แม่แบบ 7 ไฟล์ / ตัวอย่าง', '7 CSV Templates & Samples') }}</span>
      </button>
    </WorkflowHeader>

    <!-- Small / Medium / Large Sample Cards -->
    <section class="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
      <div class="card flex flex-col justify-between gap-3 border-emerald-200 bg-emerald-50/35">
        <div>
          <span class="status-chip bg-emerald-100 text-emerald-800">{{ tr('ขนาดเล็ก', 'Small') }}</span>
          <h2 class="mt-2 text-base font-bold">{{ tr('ชุดตัวอย่างเล็ก (3 กลุ่ม)', 'Small Sample (3 Groups)') }}</h2>
          <p class="mt-1 text-xs text-slate-600">
            {{ tr('8 ครู, 4 ห้อง, 10 วิชา (รวมโฮมรูม/กิจกรรม), 50 คาบ เหมาะสำหรับเริ่มต้นทดลองใช้งาน', '8 teachers, 4 rooms, 10 subjects (incl. homeroom/activity), 50 slots. Great for getting started.') }}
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
            {{ tr('16 ครู (หัวหน้าแผนก 3 คน), 8 ห้อง (ทฤษฎี/ปฏิบัติ), 16 วิชา เหมาะสำหรับทดลองกระจายภาระสอน', '16 teachers (3 Leaders), 8 rooms (Theory/Lab), 16 subjects for balanced scheduling.') }}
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
            {{ tr('28 ครู (หัวหน้าแผนก 5 คน), 14 ห้อง, 24 วิชา จำลองตารางขนาดใหญ่ที่มีการใช้ห้องเรียนหนาแน่น', '28 teachers (5 Leaders), 14 rooms, 24 subjects simulating high room utilization.') }}
          </p>
        </div>
        <button type="button" class="btn min-h-9 w-full rounded-xl text-xs" @click="handleLoadSample({ size: 'large' })">
          <Sparkles class="size-3.5" />
          <span>{{ tr('โหลดชุดใหญ่', 'Load Large') }}</span>
        </button>
      </div>

      <div class="card flex flex-col justify-between gap-3 border-amber-200 bg-amber-50/35">
        <div>
          <span class="status-chip bg-amber-50 text-amber-800">{{ tr('ทดสอบล้างข้อมูล', 'Data Cleaning Demo') }}</span>
          <h2 class="mt-2 text-base font-bold">{{ tr('ชุดตัวอย่างทดสอบล้างข้อมูล', 'Sample with Formatting Issues') }}</h2>
          <p class="mt-1 text-xs text-slate-600">
            {{ tr('จำลองช่องว่างส่วนเกินและแถวข้อมูลซ้ำ เพื่อทดลองระบบตรวจสอบและทำความสะอาดข้อมูลอัตโนมัติ', 'Simulates extra whitespace and duplicate rows to try automated data validation and cleaning.') }}
          </p>
        </div>
        <button
          type="button"
          class="btn-ghost min-h-9 w-full rounded-xl text-xs"
          @click="handleLoadSample({ size: 'small', withFormattingDefects: true })"
        >
          <ShieldCheck class="size-3.5 text-amber-700" />
          <span>{{ tr('โหลดชุดทดสอบล้างข้อมูล', 'Load Cleaning Demo') }}</span>
        </button>
      </div>
    </section>

    <!-- 7 Required CSV Schemas -->
    <section class="card mt-5">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p class="section-label">{{ tr('โครงสร้างข้อมูลนำเข้า', 'REQUIRED CSV FORMAT') }}</p>
          <h2 class="mt-0.5 text-lg font-bold">{{ tr('คอลัมน์มาตรฐานของทั้ง 7 ไฟล์ CSV', 'Standard Column Headers for All 7 CSVs') }}</h2>
        </div>
        <button type="button" class="btn-ghost" @click="router.push('/upload')">
          <span>{{ tr('ไปหน้านำเข้าข้อมูล', 'Go to Upload Data') }}</span>
          <ArrowRight class="size-4" />
        </button>
      </div>

      <div class="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-4">
        <article
          v-for="key in DATASET_ORDER"
          :key="key"
          class="guide-schema-card flex flex-col justify-between gap-3.5 rounded-2xl border border-emerald-200/80 bg-emerald-50/35 p-4 transition-all hover:border-primary-600/60 hover:shadow-xs"
        >
          <div>
            <p class="font-mono text-xs font-bold text-primary-700">{{ DATASET_SCHEMAS[key].fileName }}</p>
            <h3 class="mt-0.5 text-sm font-bold">{{ tr(DATASET_SCHEMAS[key].titleTh, DATASET_SCHEMAS[key].titleEn) }}</h3>
            <p class="mt-1 text-xs text-slate-600">{{ tr(DATASET_SCHEMAS[key].descTh, DATASET_SCHEMAS[key].descEn) }}</p>
            <div class="mt-2.5 flex flex-wrap gap-1">
              <span
                v-for="col in DATASET_SCHEMAS[key].columns"
                :key="col"
                class="guide-col-chip rounded-md border border-slate-200/80 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-700"
              >
                {{ col }}
              </span>
            </div>
          </div>

          <div class="flex items-center gap-2 border-t border-emerald-200/60 pt-3">
            <button
              type="button"
              class="guide-preview-btn inline-flex min-h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-100/80 px-2.5 py-1.5 text-xs font-bold text-emerald-900 transition-colors hover:border-primary-700 hover:bg-primary-700 hover:text-white"
              @click="sampleModal?.open(key)"
            >
              <Eye class="size-3.5" />
              <span>{{ tr('ดูตัวอย่าง', 'Preview') }}</span>
            </button>
            <button
              type="button"
              class="guide-download-btn inline-flex min-h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-primary-600 hover:bg-emerald-50 hover:text-primary-800"
              @click="downloadSchemaSample(key)"
            >
              <Download class="size-3.5" />
              <span>{{ tr('ดาวน์โหลด', 'Download') }}</span>
            </button>
          </div>
        </article>
      </div>
    </section>

    <!-- Hard H1-H10 & Optional A-E Reference -->
    <section class="mt-5 grid gap-5 xl:grid-cols-2">
      <div class="card">
        <p class="section-label">{{ tr('เงื่อนไขพื้นฐานของระบบ', 'STANDARD SCHEDULING RULES') }}</p>
        <h2 class="mt-0.5 text-lg font-bold">{{ tr('กฎการจัดตารางหลัก (H1 – H10)', 'Core Rules (H1 – H10)') }}</h2>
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
        <p class="section-label">{{ tr('เงื่อนไขเสริม (เลือกเปิด–ปิดได้)', 'OPTIONAL POLICY RULES') }}</p>
        <h2 class="mt-0.5 text-lg font-bold">{{ tr('เงื่อนไขเพิ่มเติม (A – E)', 'Additional Rules (A – E)') }}</h2>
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
          <p class="font-bold text-slate-800">{{ tr('รูปแบบไฟล์ผลลัพธ์มาตรฐาน (output.csv)', 'Standard Output File (output.csv)') }}</p>
          <p class="mt-1 font-mono text-[11px] text-primary-700">
            group_id,timeslot_id,subject_id,teacher_id,room_id
          </p>
          <p class="mt-1 text-slate-600">
            {{ tr('ประกอบด้วย 5 คอลัมน์มาตรฐาน ใช้รหัสอ้างอิงจริงจากไฟล์นำเข้า โดยไม่รวมคาบพักและคาบว่าง', '5 standard columns using original imported IDs, excluding breaks and free periods.') }}
          </p>
        </div>
      </div>
    </section>

    <!-- System Reliability Note -->
    <section class="card mt-5 flex items-start gap-3">
      <div class="icon-tile"><Server class="size-5" /></div>
      <div>
        <h3 class="text-sm font-bold">
          {{ tr('ทำงานได้อย่างต่อเนื่องทั้งออนไลน์และออฟไลน์', 'Reliable Scheduling — Online & Offline Ready') }}
        </h3>
        <p class="mt-0.5 text-xs text-slate-600">
          {{
            tr(
              'ระบบจะประมวลผลจัดตารางเรียนผ่านเซิร์ฟเวอร์ประสิทธิภาพสูงโดยอัตโนมัติ และมีระบบประมวลผลสำรองภายในเบราว์เซอร์เพื่อให้คุณสามารถจัดตารางและส่งออกเอกสารได้อย่างราบรื่นแม้สัญญาณอินเทอร์เน็ตขัดข้อง',
              'Schedules are automatically computed on our high-performance solver, with a built-in browser engine so you can keep organizing timetables and exporting documents even if connectivity drops.',
            )
          }}
        </p>
      </div>
    </section>

    <SampleFilesModal ref="sampleModal" @load-sample="handleLoadSample" />
    <ActionModal ref="noticeModal" />
  </div>
</template>

<style scoped>
:global(:root[data-theme="dark"]) .guide-schema-card {
  background-color: rgba(16, 185, 129, 0.08);
  border-color: rgba(52, 211, 153, 0.28);
}

:global(:root[data-theme="dark"]) .guide-col-chip {
  background-color: #101d1a;
  border-color: #2b423b;
  color: #cbd5e1;
}

:global(:root[data-theme="dark"]) .guide-preview-btn {
  background-color: rgba(16, 185, 129, 0.18);
  border-color: rgba(52, 211, 153, 0.42);
  color: #6ee7b7;
}

:global(:root[data-theme="dark"]) .guide-preview-btn:hover {
  background-color: #059669;
  border-color: #10b981;
  color: #ffffff;
}

:global(:root[data-theme="dark"]) .guide-download-btn {
  background-color: #182925;
  border-color: #334f47;
  color: #e2e8f0;
}

:global(:root[data-theme="dark"]) .guide-download-btn:hover {
  background-color: #213832;
  border-color: #34d399;
  color: #ffffff;
}
</style>
