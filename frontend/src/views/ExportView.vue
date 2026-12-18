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
  ImagePlus,
  Loader2,
  Sparkles,
  Table2,
  Trash2,
  Upload,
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
const logoInputRef = ref(null)
const busyFormat = ref('')

const outputPreviewRows = computed(() => (ws.scheduleResult?.entries || []).slice(0, 5))

function triggerLogoPicker() {
  logoInputRef.value?.click()
}

function resizeImageFileToPngDataUrl(file, maxDim = 256) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('READ_FAILED'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('INVALID_IMAGE'))
      img.onload = () => {
        const ratio = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1))
        const w = Math.max(1, Math.round(img.width * ratio))
        const h = Math.max(1, Math.round(img.height * ratio))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          reject(new Error('CANVAS_UNAVAILABLE'))
          return
        }
        ctx.clearRect(0, 0, w, h)
        ctx.drawImage(img, 0, 0, w, h)
        resolve(canvas.toDataURL('image/png'))
      }
      img.src = String(reader.result || '')
    }
    reader.readAsDataURL(file)
  })
}

async function handleLogoChange(event) {
  const file = event.target?.files?.[0]
  if (event.target) event.target.value = ''
  if (!file) return
  if (!file.type.startsWith('image/')) {
    await modalRef.value?.notify(
      tr('กรุณาเลือกไฟล์รูปภาพ (PNG, JPG, WebP หรือ SVG)', 'Please select a valid image file (PNG, JPG, WebP, or SVG).'),
      { title: tr('ไฟล์ไม่รองรับ', 'Unsupported File'), tone: 'error' },
    )
    return
  }
  if (file.size > 5 * 1024 * 1024) {
    await modalRef.value?.notify(
      tr('ขนาดไฟล์โลโก้ต้องไม่เกิน 5 MB', 'Logo image file size must not exceed 5 MB.'),
      { title: tr('ไฟล์ใหญ่เกินกำหนด', 'File Too Large'), tone: 'error' },
    )
    return
  }
  try {
    const pngDataUrl = await resizeImageFileToPngDataUrl(file, 256)
    ws.setInstitutionLogo(pngDataUrl)
  } catch {
    await modalRef.value?.notify(
      tr('ไม่สามารถอ่านไฟล์รูปภาพโลโก้นี้ได้ กรุณาลองไฟล์ PNG หรือ JPG', 'Could not read this logo image. Please try a PNG or JPG file.'),
      { title: tr('อัปโหลดโลโก้ไม่สำเร็จ', 'Logo Upload Failed'), tone: 'error' },
    )
  }
}

function handleRemoveLogo() {
  ws.setInstitutionLogo('')
}

function openScopeModal(format) {
  if (!ws.hasSchedule) return
  scopeModal.value?.open(format)
}

async function handleScopedExport({ format, mode, entities, orientation = 'landscape' }) {
  if (!ws.scheduleResult) return
  busyFormat.value = format
  try {
    const payload = {
      entities,
      mode,
      entries: ws.scheduleResult.entries,
      datasets: ws.datasets,
      timeslots: ws.datasets.timeslot,
      meta: ws.meta,
      lang: lang.value,
      seed: ws.scheduleResult.seed,
      splitBreaks: ws.splitBreaks,
      orientation,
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
      err?.message || tr('ไม่สามารถดาวน์โหลดไฟล์จากเซิร์ฟเวอร์ได้ในขณะนี้', 'Failed to download export from server.'),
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
      :title="tr('ส่งออกตารางเรียนและเอกสารทางการ', 'Export Timetables & Formal Documents')"
      :description="
        tr(
          'ดาวน์โหลดไฟล์ข้อมูลตารางเรียนมาตรฐาน (output.csv) พร้อมเอกสาร Excel (.xlsx), Word (.docx), PDF พร้อมพิมพ์ และรายงานสรุปผลการตรวจสอบ',
          'Download standard timetable CSV (output.csv) plus styled Excel, Word, direct PDF documents, and verification reports.',
        )
      "
    >
      <button type="button" class="btn-ghost" @click="handleDownloadTemplate">
        <Download class="size-4" />
        <span>{{ tr('โหลดแม่แบบไฟล์ผลลัพธ์', 'Output Template (.csv)') }}</span>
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
      <!-- Standard CSV Export Hero Card -->
      <section class="card border-2 border-primary-700 bg-emerald-50/35">
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div class="flex items-start gap-3.5">
            <div class="icon-tile !bg-primary-700 !text-white">
              <Table2 class="size-5" />
            </div>
            <div>
              <div class="flex flex-wrap items-center gap-2">
                <span class="status-chip bg-primary-700 text-white">
                  {{ tr('ไฟล์ข้อมูลตารางเรียนมาตรฐาน', 'STANDARD TIMETABLE CSV') }}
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
                        ? tr(`ผ่านครบทุกเงื่อนไข • ${ws.scheduleResult.entries.length} แถว`, `All Rules Passed • ${ws.scheduleResult.entries.length} rows`)
                        : tr(`พบ ${ws.liveAudit.totalViolations} ข้อขัดแย้ง`, `${ws.liveAudit.totalViolations} violations`)
                    }}
                  </span>
                </span>
              </div>
              <h2 class="mt-2 text-lg font-bold">{{ tr('output.csv (UTF-8 • 5 คอลัมน์มาตรฐาน)', 'output.csv (UTF-8 • 5 Standard Columns)') }}</h2>
              <p class="mt-0.5 font-mono text-xs text-primary-700">
                {{ OUTPUT_CSV_COLUMNS.join(',') }}
              </p>
            </div>
          </div>

          <button type="button" class="btn" @click="handleDownloadOutputCsv">
            <Download class="size-4" />
            <span>{{ tr('ดาวน์โหลด output.csv', 'Download output.csv') }}</span>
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
              `พรีวิว 5 แถวแรกจากทั้งหมด ${ws.scheduleResult.entries.length} แถว — ใช้รหัสอ้างอิงจริงทั้งหมด ไม่มีคาบพักหรือคาบว่าง`,
              `Previewing 5 of ${ws.scheduleResult.entries.length} rows — authentic imported IDs only, excluding breaks/empty slots.`,
            )
          }}
        </p>
      </section>

      <!-- Document Metadata & Institution Logo Settings -->
      <section class="card mt-5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p class="section-label">{{ tr('หัวเอกสารและโลโก้สถานศึกษา (Excel / Word / PDF)', 'DOCUMENT HEADER & INSTITUTION LOGO') }}</p>
            <p class="mt-0.5 text-xs text-slate-500">
              {{
                tr(
                  'จัดรูปแบบตารางเรียนทางการแบบมีโลโก้สถานศึกษา ตารางสรุปรายวิชา 2 คอลัมน์ (ท/ป/น/ช + รวม) และตารางคาบเรียนทรงเหลี่ยม',
                  'Exports follow the formal institution sheet layout with logo, 2-column subject summary (T/P/C/H + Total), and square timetable grid.',
                )
              }}
            </p>
          </div>
        </div>

        <div class="mt-4 flex flex-col gap-4 lg:flex-row lg:items-start">
          <!-- University / College Logo Upload -->
          <div class="flex shrink-0 items-center gap-3.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <input
              ref="logoInputRef"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              class="hidden"
              @change="handleLogoChange"
            />
            <button
              type="button"
              class="flex size-20 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-dashed border-slate-300 bg-white p-1.5 transition-colors hover:border-primary-600"
              :title="tr('คลิกเพื่ออัปโหลดโลโก้สถานศึกษา', 'Click to upload institution logo')"
              @click="triggerLogoPicker"
            >
              <img
                v-if="ws.meta.logoDataUrl"
                :src="ws.meta.logoDataUrl"
                alt="Institution Logo"
                class="h-full w-full object-contain"
              />
              <div v-else class="flex flex-col items-center gap-1 text-slate-400">
                <ImagePlus class="size-6" />
                <span class="text-[10px] font-semibold">{{ tr('โลโก้', 'Logo') }}</span>
              </div>
            </button>

            <div class="min-w-0 space-y-1.5">
              <p class="text-xs font-bold text-slate-800">
                {{ tr('โลโก้มหาวิทยาลัย / สถานศึกษา', 'University / College Logo') }}
              </p>
              <p class="text-[11px] text-slate-500">
                {{ tr('รองรับ PNG, JPG, WebP (แสดงที่มุมซ้ายบนของเอกสาร)', 'Supports PNG, JPG, WebP (placed at top-left of exported sheets)') }}
              </p>
              <div class="flex flex-wrap items-center gap-1.5 pt-0.5">
                <button
                  type="button"
                  class="btn-ghost min-h-8 rounded-lg px-2.5 py-1 text-xs"
                  @click="triggerLogoPicker"
                >
                  <Upload class="size-3.5" />
                  <span>{{ ws.meta.logoDataUrl ? tr('เปลี่ยนโลโก้', 'Change Logo') : tr('อัปโหลดโลโก้', 'Upload Logo') }}</span>
                </button>
                <button
                  v-if="ws.meta.logoDataUrl"
                  type="button"
                  class="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-100"
                  @click="handleRemoveLogo"
                >
                  <Trash2 class="size-3.5" />
                  <span>{{ tr('ลบโลโก้', 'Remove') }}</span>
                </button>
              </div>
            </div>
          </div>

          <!-- Metadata Text Inputs -->
          <div class="grid flex-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label for="meta-inst-th" class="block text-xs font-semibold text-slate-600">
                {{ tr('ชื่อสถานศึกษา (ไทย)', 'Institution (TH)') }}
              </label>
              <input id="meta-inst-th" v-model="ws.meta.institutionTh" type="text" class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" />
            </div>
            <div>
              <label for="meta-inst-en" class="block text-xs font-semibold text-slate-600">
                {{ tr('ชื่อสถานศึกษา (EN)', 'Institution (EN)') }}
              </label>
              <input id="meta-inst-en" v-model="ws.meta.institutionEn" type="text" class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" />
            </div>
            <div>
              <label for="meta-term-th" class="block text-xs font-semibold text-slate-600">
                {{ tr('ภาคเรียน (ไทย)', 'Academic Term (TH)') }}
              </label>
              <input id="meta-term-th" v-model="ws.meta.termTh" type="text" class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" />
            </div>
            <div>
              <label for="meta-term-en" class="block text-xs font-semibold text-slate-600">
                {{ tr('ภาคเรียน (EN)', 'Academic Term (EN)') }}
              </label>
              <input id="meta-term-en" v-model="ws.meta.termEn" type="text" class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" />
            </div>
            <div>
              <label for="meta-eff-th" class="block text-xs font-semibold text-slate-600">
                {{ tr('ช่วงวันที่ใช้ตาราง (ไทย • ไม่บังคับ)', 'Effective Date (TH • Optional)') }}
              </label>
              <input
                id="meta-eff-th"
                v-model="ws.meta.effectiveDateTh"
                type="text"
                :placeholder="tr('เช่น ตารางที่ 1 วันที่ 20/10/2568 - 27/02/2569', 'e.g. Schedule 1 (20/10/2025 - 27/02/2026)')"
                class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label for="meta-eff-en" class="block text-xs font-semibold text-slate-600">
                {{ tr('ช่วงวันที่ใช้ตาราง (EN • ไม่บังคับ)', 'Effective Date (EN • Optional)') }}
              </label>
              <input
                id="meta-eff-en"
                v-model="ws.meta.effectiveDateEn"
                type="text"
                :placeholder="tr('เช่น Schedule 1 • Oct 2025 - Feb 2026', 'e.g. Schedule 1 • Oct 2025 - Feb 2026')"
                class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </div>
          </div>
        </div>
      </section>

      <!-- Formal Document & Evidence Exports -->
      <section class="mt-5 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <!-- Excel -->
        <article class="card flex flex-col justify-between gap-4">
          <div class="flex items-start gap-3">
            <div class="icon-tile"><FileSpreadsheet class="size-5" /></div>
            <div>
              <span class="status-chip bg-emerald-50 text-emerald-800">.xlsx</span>
              <h3 class="mt-1.5 text-base font-bold">{{ tr('ส่งออก Excel (.xlsx)', 'Styled Excel (.xlsx)') }}</h3>
              <p class="mt-1 text-xs text-slate-600">
                {{ tr('แยกชีตต่อกลุ่ม/ครู/ห้อง พร้อมตารางสรุปรายวิชา เส้นขอบตารางคมชัด และปรับความสูงแถวอัตโนมัติ', 'One styled sheet per entity with summary table, crisp borders, and dynamic Thai row heights.') }}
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

      <!-- Additional Server Exports -->
      <section v-if="hasBackendSchedule" class="card mt-5 border-emerald-200 bg-emerald-50/35">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-2.5">
            <div class="icon-tile !bg-white"><Cloud class="size-5" /></div>
            <div>
              <p class="section-label">{{ tr('รูปแบบส่งออกเพิ่มเติม', 'ADDITIONAL SERVER EXPORTS') }}</p>
              <h2 class="text-base font-bold">
                {{ tr(`ชุดตารางเวอร์ชัน ${ws.scheduleResult.backendScheduleVersion || 1}`, `Schedule Version ${ws.scheduleResult.backendScheduleVersion || 1}`) }}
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
              <span>{{ tr('Excel รวมทุกมุมมอง (5 ชีต)', 'Summary Excel (5 Sheets)') }}</span>
            </button>
            <button
              type="button"
              class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
              :disabled="Boolean(busyFormat)"
              @click="handleBackendServerExport('html')"
            >
              <FileCode2 class="size-3.5" />
              <span>{{ tr('หน้าเว็บพร้อมพิมพ์ (A4 HTML)', 'Printable A4 HTML') }}</span>
            </button>
            <button
              type="button"
              class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
              :disabled="Boolean(busyFormat)"
              @click="handleBackendServerExport('json')"
            >
              <FileJson class="size-3.5" />
              <span>{{ tr('รายงานข้อมูล (.json)', 'Schedule Report (.json)') }}</span>
            </button>
            <button
              v-if="ws.backendDatasetId"
              type="button"
              class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
              @click="handleBackendCleansingLogCsv"
            >
              <Download class="size-3.5" />
              <span>{{ tr('ประวัติการล้างข้อมูล (.csv)', 'Cleaning Log (.csv)') }}</span>
            </button>
          </div>
        </div>
      </section>

      <!-- Data Bundle & Reports -->
      <section class="card mt-5">
        <p class="section-label">{{ tr('ชุดข้อมูลและรายงานสรุปเพิ่มเติม', 'DATA BUNDLE & AUDIT REPORTS') }}</p>
        <div class="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p class="text-xs text-slate-600">
            {{ tr('ดาวน์โหลดไฟล์ข้อมูลทั้ง 7 ตารางหลังทำความสะอาดพร้อมประวัติการแก้ไข และรายงานสรุปผลการตรวจสอบตารางเรียน', 'Download all 7 cleaned CSV files with edit history and the complete verification & comparison report.') }}
          </p>
          <div class="flex flex-wrap gap-2">
            <button type="button" class="btn-ghost" @click="handleDownloadCleanedZip">
              <Archive class="size-4" />
              <span>{{ tr('ชุดไฟล์ที่ทำความสะอาดแล้ว (.zip)', 'Cleaned Data Bundle (.zip)') }}</span>
            </button>
            <button type="button" class="btn-ghost" @click="handleDownloadAuditReport">
              <FileJson class="size-4" />
              <span>{{ tr('รายงานตรวจสอบตารางเรียน (.json)', 'Verification Report (.json)') }}</span>
            </button>
          </div>
        </div>
      </section>
    </template>

    <ExportScopeModal ref="scopeModal" @confirm="handleScopedExport" />
    <ActionModal ref="modalRef" />
  </div>
</template>
