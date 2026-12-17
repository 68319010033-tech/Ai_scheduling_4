<script setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  ArrowRight,
  CalendarRange,
  FileDown,
  FileSpreadsheet,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  UploadCloud,
} from 'lucide-vue-next'
import SampleFilesModal from '../components/SampleFilesModal.vue'
import WorkflowHeader from '../components/WorkflowHeader.vue'
import { tr } from '../lib/preferences'
import { DATASET_ORDER, DATASET_SCHEMAS } from '../lib/schemas'
import { useWorkspaceStore } from '../stores/workspace'

const router = useRouter()
const ws = useWorkspaceStore()

const sampleModal = ref(null)
const noticeModal = ref(null)

async function handleLoadSample(mode) {
  ws.loadSampleData(mode)
  await noticeModal.value?.notify(
    mode === 'dirty'
      ? tr(
          'โหลดชุดข้อมูลทดสอบ (มีจุดผิดพลาดตัวอย่างสำหรับลอง Auto-Fix) เรียบร้อยแล้ว กำลังพาไปหน้าตรวจสอบข้อมูล',
          'Loaded sample dataset with intentional formatting issues for testing Auto-Fix. Redirecting to Validate view.',
        )
      : tr(
          'โหลดชุดข้อมูลตัวอย่างที่สะอาดครบทั้ง 6 ตารางเรียบร้อยแล้ว สามารถไปหน้าตั้งค่าเพื่อจัดตารางได้ทันที',
          'Loaded all 6 clean sample CSV datasets. You can proceed directly to Configure & Generate.',
        ),
    { title: tr('โหลดข้อมูลตัวอย่างสำเร็จ', 'Sample Dataset Loaded'), tone: 'primary' },
  )
  router.push(mode === 'dirty' ? '/validate' : '/generate')
}
</script>

<template>
  <div class="workspace">
    <WorkflowHeader
      :title="tr('คู่มือการใช้งานและไฟล์ตัวอย่าง', 'User Guide & Sample CSV Files')"
      :description="
        tr(
          'เรียนรู้ขั้นตอนการเตรียมไฟล์ทั้ง 6 ตาราง การตรวจสอบและแก้ไขอัตโนมัติอย่างปลอดภัย ไปจนถึงการส่งออกเอกสารทางการ',
          'Learn how to prepare all 6 CSV tables, run safe auto-correction, configure AI rules, and export formal schedules.',
        )
      "
    >
      <button type="button" class="btn-ghost" @click="sampleModal?.open()">
        <FileSpreadsheet class="size-4" />
        <span>{{ tr('ดูและดาวน์โหลดไฟล์ตัวอย่าง', 'Preview & Download Samples') }}</span>
      </button>
      <button type="button" class="btn" @click="handleLoadSample('clean')">
        <Sparkles class="size-4" />
        <span>{{ tr('โหลดข้อมูลตัวอย่างทันที', 'Load Clean Demo') }}</span>
      </button>
    </WorkflowHeader>

    <!-- Quick Demo Action Cards -->
    <section class="grid gap-4 md:grid-cols-2">
      <div class="card flex flex-col justify-between gap-4 border-emerald-200 bg-emerald-50/40">
        <div>
          <span class="status-chip bg-emerald-100 text-emerald-800">
            {{ tr('ทดสอบจัดตารางเร็วที่สุด', 'Fastest End-to-End Demo') }}
          </span>
          <h2 class="mt-2 text-lg font-bold">
            {{ tr('ชุดข้อมูลสะอาด (พร้อมจัดตารางทันที)', 'Clean Sample Dataset (Ready to Generate)') }}
          </h2>
          <p class="mt-1 text-sm text-slate-600">
            {{
              tr(
                'มี 3 กลุ่มเรียน, 5 อาจารย์, 5 ห้อง (ทฤษฎี/ปฏิบัติ), 8 รายวิชา, 17 การมอบหมาย และ 40 คาบเรียน (จันทร์–ศุกร์ คาบ 1–8)',
                'Includes 3 student groups, 5 teachers, 5 rooms (Theory/Lab), 8 subjects, 17 assignments, and 40 timeslots (Mon–Fri, Periods 1–8).',
              )
            }}
          </p>
        </div>
        <div class="flex flex-wrap gap-2">
          <button type="button" class="btn" @click="handleLoadSample('clean')">
            <Sparkles class="size-4" />
            <span>{{ tr('โหลดชุดสะอาดและไปจัดตาราง', 'Load Clean & Generate') }}</span>
          </button>
        </div>
      </div>

      <div class="card flex flex-col justify-between gap-4 border-amber-200 bg-amber-50/35">
        <div>
          <span class="status-chip bg-amber-50 text-amber-800">
            {{ tr('ทดสอบระบบทำความสะอาดข้อมูล', 'Test Data Cleansing Engine') }}
          </span>
          <h2 class="mt-2 text-lg font-bold">
            {{ tr('ชุดข้อมูลทดสอบ Auto-Fix (จำลองข้อมูลผิดรูปแบบ)', 'Dirty Sample Dataset (Test Safe Auto-Fix)') }}
          </h2>
          <p class="mt-1 text-sm text-slate-600">
            {{
              tr(
                'จำลองเลขไทย ("๓๒ คน"), ชื่อวันภาษาไทย, รูปแบบเวลา "8.00 น.", รหัสพิมพ์ผิดตัวเล็ก/ขีดล่าง, แถวซ้ำ และแถวว่าง เพื่อลองกด "ให้ระบบแก้ทั้งหมด" + Undo',
                'Includes Thai digits, trailing units, day/role aliases, time formatting typos, PK casing/separator mismatches, duplicate & blank rows to test Auto-Fix All + Undo.',
              )
            }}
          </p>
        </div>
        <div class="flex flex-wrap gap-2">
          <button type="button" class="btn-ghost" @click="handleLoadSample('dirty')">
            <ShieldCheck class="size-4 text-amber-700" />
            <span>{{ tr('โหลดชุดทดสอบ Auto-Fix', 'Load Dirty Sample & Validate') }}</span>
          </button>
        </div>
      </div>
    </section>

    <!-- 5-Step Process Cards -->
    <section class="card mt-5">
      <p class="section-label">{{ tr('ลำดับการใช้งาน', 'STEP-BY-STEP WORKFLOW') }}</p>
      <h2 class="mt-1 text-xl font-bold">{{ tr('ภาพรวม 5 ขั้นตอนการทำงาน', 'Overview of the 5 Workflow Modules') }}</h2>

      <div class="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-5">
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div class="icon-tile !bg-white"><UploadCloud class="size-5" /></div>
          <h3 class="mt-3 text-sm font-bold">{{ tr('1. นำเข้าข้อมูล', '1. Upload Data') }}</h3>
          <p class="mt-1 text-xs text-slate-600">
            {{ tr('ลากวาง CSV หลายไฟล์พร้อมกัน ระบบตรวจหัวตารางให้เอง พร้อม Backup/Restore JSON', 'Drag multiple CSV files with automatic header detection plus JSON backup/restore.') }}
          </p>
        </div>
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div class="icon-tile !bg-white"><ShieldCheck class="size-5" /></div>
          <h3 class="mt-3 text-sm font-bold">{{ tr('2. ตรวจและแก้ข้อมูล', '2. Validate & Fix') }}</h3>
          <p class="mt-1 text-xs text-slate-600">
            {{ tr('แยกจุดแก้ได้อัตโนมัติ (ไม่เดารหัส) ออกจากจุดที่ต้องแก้เอง พร้อม Undo และโหลด Cleaned ZIP', 'Strictly separates safe auto-fixes from manual issues with Undo stack and Cleaned ZIP.') }}
          </p>
        </div>
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div class="icon-tile !bg-white"><SlidersHorizontal class="size-5" /></div>
          <h3 class="mt-3 text-sm font-bold">{{ tr('3. ตั้งกฎและจัดตาราง', '3. Rules & Generate') }}</h3>
          <p class="mt-1 text-xs text-slate-600">
            {{ tr('เลือกกฎเสริม เพิ่มเงื่อนไขเฉพาะบุคคล/ห้อง และกำหนด Seed เพื่อสร้างผลซ้ำได้แม่นยำ', 'Toggle rule cards, create custom constraints, and configure fixed or random Seed.') }}
          </p>
        </div>
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div class="icon-tile !bg-white"><CalendarRange class="size-5" /></div>
          <h3 class="mt-3 text-sm font-bold">{{ tr('4. ดูและย้ายคาบ', '4. Interactive Viewer') }}</h3>
          <p class="mt-1 text-xs text-slate-600">
            {{ tr('ดูตารางกลุ่ม/อาจารย์/ห้อง สลับสีหรือขาวดำ โหมดย้ายคาบพร้อมไฮไลต์ช่องว่าง/ชน และโหลด PNG', 'Switch Group/Teacher/Room, Color vs Formal B&W, interactive move mode, and PNG snapshot.') }}
          </p>
        </div>
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div class="icon-tile !bg-white"><FileDown class="size-5" /></div>
          <h3 class="mt-3 text-sm font-bold">{{ tr('5. ส่งออกเอกสาร', '5. Formal Export') }}</h3>
          <p class="mt-1 text-xs text-slate-600">
            {{ tr('เลือกขอบเขตได้จากหน้าต่างเดียว ส่งออก Excel (.xlsx), Word (.docx), PDF โหลดตรง และ CSV', 'Unified scope modal exporting styled Excel, Word, direct PDF download, and BOM CSV.') }}
          </p>
        </div>
      </div>
    </section>

    <!-- Required CSV Schemas Reference -->
    <section class="card mt-5">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p class="section-label">{{ tr('โครงสร้างไฟล์นำเข้า', 'REQUIRED CSV SCHEMAS') }}</p>
          <h2 class="mt-0.5 text-lg font-bold">{{ tr('คอลัมน์มาตรฐานของไฟล์ทั้ง 6 ตาราง', 'Standard Columns for All 6 CSV Files') }}</h2>
        </div>
        <button type="button" class="btn-ghost" @click="sampleModal?.open()">
          <span>{{ tr('เปิดตัวอย่างตารางและดาวน์โหลด', 'Open Sample Preview') }}</span>
          <ArrowRight class="size-4" />
        </button>
      </div>

      <div class="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        <div
          v-for="key in DATASET_ORDER"
          :key="key"
          class="rounded-xl border border-slate-200 p-4"
        >
          <p class="font-mono text-xs font-bold text-primary-700">{{ DATASET_SCHEMAS[key].fileName }}</p>
          <h3 class="mt-0.5 text-sm font-bold">
            {{ tr(DATASET_SCHEMAS[key].titleTh, DATASET_SCHEMAS[key].titleEn) }}
          </h3>
          <p class="mt-1 text-xs text-slate-600">
            {{ tr(DATASET_SCHEMAS[key].descTh, DATASET_SCHEMAS[key].descEn) }}
          </p>
          <div class="mt-3 flex flex-wrap gap-1">
            <span
              v-for="col in DATASET_SCHEMAS[key].columns"
              :key="col"
              class="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700"
            >
              {{ col }}
            </span>
          </div>
        </div>
      </div>
    </section>

    <!-- Backend Readiness Callout -->
    <section class="card mt-5 flex flex-wrap items-center justify-between gap-4">
      <div class="flex items-start gap-3">
        <div class="icon-tile"><Server class="size-5" /></div>
        <div>
          <h3 class="text-sm font-bold">
            {{ tr('พร้อมเชื่อมต่อ Backend API ของเพื่อนในอนาคต', 'Ready for Backend API Integration') }}
          </h3>
          <p class="mt-0.5 text-xs text-slate-600">
            {{
              tr(
                'ปัจจุบันทำงานด้วย Local Mock Solver ใน src/services/schedulerService.js เพื่อทดสอบได้ครบทุกหน้าทันที เมื่อ Backend พร้อมสามารถเปิดเชื่อมต่อ /api ผ่าน vite.config.js ได้ทันทีโดยไม่ต้องแก้ UI',
                'Currently runs with a deterministic local Mock Solver in src/services/schedulerService.js so every screen works immediately. When Backend is ready, connect /api via vite.config.js without touching UI components.',
              )
            }}
          </p>
        </div>
      </div>
    </section>

    <SampleFilesModal ref="sampleModal" @load-sample="handleLoadSample" />
    <ActionModal ref="noticeModal" />
  </div>
</template>
