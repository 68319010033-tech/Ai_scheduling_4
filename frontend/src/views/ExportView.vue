<script setup>
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  Archive,
  CheckCircle2,
  Cloud,
  Download,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  FileText,
  FileType2,
  Loader2,
  Sparkles,
  Table2,
} from 'lucide-vue-next'
import ExportScopeModal from '../components/ExportScopeModal.vue'
import WorkflowHeader from '../components/WorkflowHeader.vue'
import {
  downloadCompetitionOutputCsv,
  downloadOutputTemplateCsv,
  OUTPUT_CSV_COLUMNS,
  triggerBlobDownload,
} from '../lib/csv'
import { downloadCleanedDataZip } from '../lib/exportCleaned'
import { exportTimetablePdf } from '../lib/exportPdf'
import { exportTimetableWord } from '../lib/exportWord'
import { exportTimetableExcel } from '../lib/exportWorkbook'
import { lang, tr } from '../lib/preferences'
import {
  downloadBackendCleansingLogCsv,
  downloadBackendScheduleExport,
  downloadBackendTemplateCsv,
} from '../services/backendApi'
import { useAuth } from '../stores/auth'
import { useWorkspaceStore } from '../stores/workspace'

const router = useRouter()
const auth = useAuth()
const ws = useWorkspaceStore()

const hasBackendSchedule = computed(
  () => auth.isBackendSession && Boolean(ws.scheduleResult?.backendScheduleId),
)

const scopeModal = ref(null)
const modalRef = ref(null)
const busyFormat = ref('')

const outputPreviewRows = computed(() => (ws.scheduleResult?.entries || []).slice(0, 5))

function openScopeModal(format) {
  if (!ws.hasSchedule) return
  scopeModal.value?.open(format)
}

async function handleScopedExport({ format, mode, entities }) {
  if (!ws.scheduleResult) return
  busyFormat.value = format
  try {
    const payload = {
      entities,
      mode,
      entries: ws.scheduleResult.entries,
      timeslots: ws.datasets.timeslot,
      meta: ws.meta,
      lang: lang.value,
      seed: ws.scheduleResult.seed,
    }
    if (format === 'excel') await exportTimetableExcel(payload)
    else if (format === 'word') await exportTimetableWord(payload)
    else if (format === 'pdf') await exportTimetablePdf(payload)

    await modalRef.value?.notify(
      tr(
        `ส่งออกไฟล์ ${format.toUpperCase()} จำนวน ${entities.length} ตารางเรียบร้อยแล้ว`,
        `Exported ${format.toUpperCase()} (${entities.length} sheet(s)) successfully.`,
      ),
      { title: tr('ดาวน์โหลดเอกสารสำเร็จ', 'Export Complete'), tone: 'primary' },
    )
  } catch (err) {
    await modalRef.value?.notify(
      err?.message || tr('เกิดข้อผิดพลาดระหว่างสร้างไฟล์เอกสาร', 'Failed to generate export document.'),
      { title: tr('ส่งออกเอกสารไม่สำเร็จ', 'Export Failed'), tone: 'error' },
    )
  } finally {
    busyFormat.value = ''
  }
}

async function handleDownloadOutputCsv() {
  if (!ws.scheduleResult?.entries?.length) return
  if (hasBackendSchedule.value) {
    try {
      await downloadBackendScheduleExport(ws.scheduleResult.backendScheduleId, 'csv')
      return
    } catch {
      /* fallback cleanly to client-side 5-column output.csv */
    }
  }
  downloadCompetitionOutputCsv(ws.scheduleResult.entries, 'output.csv')
}

async function handleDownloadTemplate() {
  if (auth.backendOnline) {
    try {
      await downloadBackendTemplateCsv('output_template')
      return
    } catch {
      /* fallback to local template */
    }
  }
  downloadOutputTemplateCsv()
}

async function handleBackendServerExport(format) {
  if (!hasBackendSchedule.value) return
  busyFormat.value = `backend-${format}`
  try {
    await downloadBackendScheduleExport(ws.scheduleResult.backendScheduleId, format)
  } catch (err) {
    await modalRef.value?.notify(
      err?.message || tr('ไม่สามารถดาวน์โหลดไฟล์จาก Backend ได้', 'Failed to download export from Backend.'),
      { title: tr('ดาวน์โหลดไม่สำเร็จ', 'Download Failed'), tone: 'error' },
    )
  } finally {
    busyFormat.value = ''
  }
}

async function handleBackendCleansingLogCsv() {
  if (!ws.backendDatasetId) return
  try {
    await downloadBackendCleansingLogCsv(ws.backendDatasetId)
  } catch (err) {
    await modalRef.value?.notify(err?.message || tr('ดาวน์โหลด Cleansing Log ไม่สำเร็จ', 'Download failed'), {
      title: tr('เกิดข้อผิดพลาด', 'Error'),
      tone: 'error',
    })
  }
}

async function handleDownloadCleanedZip() {
  await downloadCleanedDataZip(ws.datasets, ws.cleansingLog)
}

function handleDownloadAuditReport() {
  if (!ws.scheduleResult) return
  const report = {
    schema: 'AI60-FINAL-AUDIT-REPORT',
    exportedAt: new Date().toISOString(),
    seed: ws.scheduleResult.seed,
    specialRules: ws.scheduleResult.specialRules,
    algorithm: ws.scheduleResult.algorithmEn,
    durationMs: ws.scheduleResult.durationMs,
    baselineBenchmark: ws.scheduleResult.baselineBenchmark,
    agentTrace: ws.scheduleResult.agentTrace,
    audit: ws.liveAudit,
    cleansingLogCount: ws.cleansingLog.length,
  }
  const blob = new Blob([JSON.stringify(report, null, 2)], {
    type: 'application/json;charset=utf-8;',
  })
  triggerBlobDownload(blob, `audit-benchmark-seed-${ws.scheduleResult.seed}.json`)
}
</script>

<template>
  <div class="workspace">
    <WorkflowHeader
      :title="tr('ส่งออกไฟล์ผลลัพธ์ (output.csv) และเอกสารทางการ', 'Export Official output.csv & Formal Documents')"
      :description="
        tr(
          'ดาวน์โหลด output.csv 5 คอลัมน์เป๊ะตามเกณฑ์ตรวจคะแนน AI60-FINAL พร้อม Excel (.xlsx), Word (.docx), PDF โหลดตรง และหลักฐานการตรวจสอบ/เปรียบเทียบ',
          'Download exact 5-column AI60-FINAL grading output.csv plus styled Excel, Word, direct PDF, Cleaned ZIP, and audit/benchmark evidence.',
        )
      "
    >
      <button type="button" class="btn-ghost" @click="handleDownloadTemplate">
        <Download class="size-4" />
        <span>{{ tr('โหลดแม่แบบ output_template.csv', 'output_template.csv') }}</span>
      </button>
    </WorkflowHeader>

    <!-- Empty State -->
    <div v-if="!ws.hasSchedule" class="empty-state">
      <p class="text-base font-bold text-slate-800">
        {{ tr('ยังไม่มีตารางเรียนสำหรับส่งออก', 'No generated timetable to export yet') }}
      </p>
      <p class="mt-1 text-sm text-slate-600">
        {{ tr('กรุณาประมวลผลตารางเรียนก่อนเริ่มส่งออกเอกสาร', 'Please generate a timetable before exporting.') }}
      </p>
      <div class="mt-4 flex justify-center">
        <button type="button" class="btn" @click="router.push('/generate')">
          <Sparkles class="size-4" />
          <span>{{ tr('ไปหน้าตั้งค่าและจัดตาราง AI', 'Go to Generate') }}</span>
        </button>
      </div>
    </div>

    <template v-else>
      <!-- Official Grading File Hero Card: output.csv (5 Exact Columns!) -->
      <section class="card border-2 border-primary-700 bg-emerald-50/35">
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div class="flex items-start gap-3.5">
            <div class="icon-tile !bg-primary-700 !text-white">
              <Table2 class="size-5" />
            </div>
            <div>
              <div class="flex flex-wrap items-center gap-2">
                <span class="status-chip bg-primary-700 text-white">
                  {{ tr('ไฟล์หลักสำหรับส่งตรวจคะแนน (ข้อ 9)', 'OFFICIAL GRADING FILE (SECTION 9)') }}
                </span>
                <span
                  v-if="ws.liveAudit"
                  class="status-chip"
                  :class="ws.liveAudit.passed ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-50 text-amber-800'"
                >
                  <CheckCircle2 v-if="ws.liveAudit.passed" class="size-3.5" />
                  <span>
                    {{
                      ws.liveAudit.passed
                        ? tr(`ผ่านครบ H1–H10 • ${ws.scheduleResult.entries.length} แถว`, `H1–H10 Passed • ${ws.scheduleResult.entries.length} rows`)
                        : tr(`พบ ${ws.liveAudit.totalViolations} ข้อขัดแย้ง`, `${ws.liveAudit.totalViolations} violations`)
                    }}
                  </span>
                </span>
              </div>
              <h2 class="mt-2 text-lg font-bold">output.csv (UTF-8 • 5 คอลัมน์ตามลำดับเป๊ะ ห้ามเพิ่มคอลัมน์)</h2>
              <p class="mt-0.5 font-mono text-xs text-primary-700">
                {{ OUTPUT_CSV_COLUMNS.join(',') }}
              </p>
            </div>
          </div>

          <button type="button" class="btn" @click="handleDownloadOutputCsv">
            <Download class="size-4" />
            <span>{{ tr('ดาวน์โหลด output.csv ทันที', 'Download output.csv') }}</span>
          </button>
        </div>

        <!-- Live 5-Row Format Verification Preview -->
        <div class="mt-4 overflow-x-auto rounded-xl border border-emerald-200 bg-white">
          <table class="w-full border-collapse text-left text-xs font-table">
            <thead class="bg-slate-50 text-slate-600">
              <tr>
                <th v-for="col in OUTPUT_CSV_COLUMNS" :key="col" class="border-b border-slate-200 px-3 py-2 font-mono font-bold">
                  {{ col }}
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr v-for="row in outputPreviewRows" :key="row.id">
                <td v-for="col in OUTPUT_CSV_COLUMNS" :key="col" class="px-3 py-1.5 font-mono">
                  {{ row[col] }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-1.5 text-[11px] text-slate-600">
          {{
            tr(
              `พรีวิว 5 แถวแรกจากทั้งหมด ${ws.scheduleResult.entries.length} แถว — อ้างอิงรหัสจริงทั้งหมด (H8) ไม่มีคาบพัก/คาบว่าง`,
              `Previewing 5 of ${ws.scheduleResult.entries.length} rows — authentic imported IDs only (H8), no break/empty rows.`,
            )
          }}
        </p>
      </section>

      <!-- Formal Document & Evidence Exports -->
      <section class="mt-5 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <!-- Excel -->
        <article class="card flex flex-col justify-between gap-4">
          <div class="flex items-start gap-3">
            <div class="icon-tile"><FileSpreadsheet class="size-5" /></div>
            <div>
              <span class="status-chip bg-emerald-50 text-emerald-800">.xlsx</span>
              <h3 class="mt-1.5 text-base font-bold">{{ tr('ส่งออก Excel (ExcelJS)', 'Styled Excel (.xlsx)') }}</h3>
              <p class="mt-1 text-xs text-slate-600">
                {{ tr('แยกชีตต่อกลุ่ม/ครู/ห้อง พร้อมสรุปรายวิชา เส้นขอบนอกคมชัด (mergeCellsWithoutStyle) และความสูงแถวอัตโนมัติ', 'One styled sheet per entity with summary table, clean outer borders, and dynamic Thai row heights.') }}
              </p>
            </div>
          </div>
          <button type="button" class="btn w-full" :disabled="Boolean(busyFormat)" @click="openScopeModal('excel')">
            <Loader2 v-if="busyFormat === 'excel'" class="size-4 animate-spin" />
            <Download v-else class="size-4" />
            <span>{{ tr('เลือกขอบเขตและส่งออก Excel', 'Configure & Export Excel') }}</span>
          </button>
        </article>

        <!-- Word -->
        <article class="card flex flex-col justify-between gap-4">
          <div class="flex items-start gap-3">
            <div class="icon-tile"><FileText class="size-5" /></div>
            <div>
              <span class="status-chip bg-sky-50 text-sky-700">.docx</span>
              <h3 class="mt-1.5 text-base font-bold">{{ tr('ส่งออก Word (.docx)', 'Formal Word (.docx)') }}</h3>
              <p class="mt-1 text-xs text-slate-600">
                {{ tr('จัดหน้าแนวนอน A4 ฟอนต์ TH Sarabun New โครงสร้างหัวเอกสาร ตารางสรุป และตารางเรียน 10 คาบครบถ้วน', 'A4 Landscape Word doc using TH Sarabun New mirroring formal header, summary, and 10-period grid.') }}
              </p>
            </div>
          </div>
          <button type="button" class="btn w-full" :disabled="Boolean(busyFormat)" @click="openScopeModal('word')">
            <Loader2 v-if="busyFormat === 'word'" class="size-4 animate-spin" />
            <Download v-else class="size-4" />
            <span>{{ tr('เลือกขอบเขตและส่งออก Word', 'Configure & Export Word') }}</span>
          </button>
        </article>

        <!-- Direct PDF -->
        <article class="card flex flex-col justify-between gap-4">
          <div class="flex items-start gap-3">
            <div class="icon-tile"><FileType2 class="size-5" /></div>
            <div>
              <span class="status-chip bg-amber-50 text-amber-800">.pdf</span>
              <h3 class="mt-1.5 text-base font-bold">{{ tr('PDF โหลดตรง (Direct Download)', 'Direct PDF (.pdf)') }}</h3>
              <p class="mt-1 text-xs text-slate-600">
                {{ tr('สร้างไฟล์ .pdf A4 แนวนอนและดาวน์โหลดตรงทันทีโดยไม่เปิดหน้าต่างพิมพ์ คงพื้นหลังขาวคมชัดแม้ในโหมดมืด', 'Generates a multi-page A4 Landscape .pdf Blob download directly without browser print dialog; always crisp white paper.') }}
              </p>
            </div>
          </div>
          <button type="button" class="btn w-full" :disabled="Boolean(busyFormat)" @click="openScopeModal('pdf')">
            <Loader2 v-if="busyFormat === 'pdf'" class="size-4 animate-spin" />
            <Download v-else class="size-4" />
            <span>{{ tr('เลือกขอบเขตและดาวน์โหลด PDF', 'Configure & Download PDF') }}</span>
          </button>
        </article>
      </section>

      <!-- Backend Direct Server Exports (when schedule generated via Backend :4000) -->
      <section v-if="hasBackendSchedule" class="card mt-5 border-emerald-200 bg-emerald-50/35">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-2.5">
            <div class="icon-tile !bg-white"><Cloud class="size-5" /></div>
            <div>
              <p class="section-label">{{ tr('ส่งออกตรงจากเซิร์ฟเวอร์ BACKEND', 'DIRECT BACKEND SERVER EXPORTS') }}</p>
              <h2 class="text-base font-bold">
                {{ tr(`Schedule ID: ${ws.scheduleResult.backendScheduleId} (v${ws.scheduleResult.backendScheduleVersion || 1})`, `Schedule ID: ${ws.scheduleResult.backendScheduleId} (v${ws.scheduleResult.backendScheduleVersion || 1})`) }}
              </h2>
            </div>
          </div>
          <div class="flex flex-wrap gap-2">
            <button
              type="button"
              class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
              :disabled="Boolean(busyFormat)"
              @click="handleBackendServerExport('xlsx')"
            >
              <FileSpreadsheet class="size-3.5" />
              <span>{{ tr('Backend Excel (5 ชีต)', 'Backend Excel (5 Sheets)') }}</span>
            </button>
            <button
              type="button"
              class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
              :disabled="Boolean(busyFormat)"
              @click="handleBackendServerExport('html')"
            >
              <FileCode2 class="size-3.5" />
              <span>{{ tr('A4 Printable HTML', 'A4 Printable HTML') }}</span>
            </button>
            <button
              type="button"
              class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
              :disabled="Boolean(busyFormat)"
              @click="handleBackendServerExport('json')"
            >
              <FileJson class="size-3.5" />
              <span>{{ tr('Backend JSON Report', 'Backend JSON Report') }}</span>
            </button>
            <button
              v-if="ws.backendDatasetId"
              type="button"
              class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
              @click="handleBackendCleansingLogCsv"
            >
              <Download class="size-3.5" />
              <span>{{ tr('Backend CLEANSING_LOG.csv', 'Backend CLEANSING_LOG.csv') }}</span>
            </button>
          </div>
        </div>
      </section>

      <!-- Competition Evidence Exports (Section 10 Deliverables) -->
      <section class="card mt-5">
        <p class="section-label">{{ tr('หลักฐานประกอบการส่งผลงาน (ข้อ 10)', 'COMPETITION EVIDENCE DELIVERABLES (SECTION 10)') }}</p>
        <div class="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p class="text-xs text-slate-600">
            {{ tr('ส่งออกข้อมูลหลังทำความสะอาดทั้ง 7 ไฟล์ + CLEANSING_LOG.csv และรายงานผลการตรวจสอบ H1–H10 / เปรียบเทียบ Baseline vs AI', 'Export all 7 cleaned CSVs + CLEANSING_LOG.csv and the complete H1–H10 audit & Baseline vs AI benchmark JSON.') }}
          </p>
          <div class="flex flex-wrap gap-2">
            <button type="button" class="btn-ghost" @click="handleDownloadCleanedZip">
              <Archive class="size-4" />
              <span>{{ tr('โหลด Cleaned ZIP + CLEANSING_LOG', 'Cleaned ZIP + Log') }}</span>
            </button>
            <button type="button" class="btn-ghost" @click="handleDownloadAuditReport">
              <FileJson class="size-4" />
              <span>{{ tr('โหลดรายงาน Audit & Benchmark (.json)', 'Audit & Benchmark Report (.json)') }}</span>
            </button>
          </div>
        </div>
      </section>
    </template>

    <ExportScopeModal ref="scopeModal" @confirm="handleScopedExport" />
    <ActionModal ref="modalRef" />
  </div>
</template>
