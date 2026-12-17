<script setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  Download,
  FileSpreadsheet,
  FileText,
  FileType2,
  Loader2,
  Sparkles,
  Table2,
} from 'lucide-vue-next'
import ExportScopeModal from '../components/ExportScopeModal.vue'
import WorkflowHeader from '../components/WorkflowHeader.vue'
import { downloadCsvFile } from '../lib/csv'
import { exportTimetablePdf } from '../lib/exportPdf'
import { exportTimetableWord } from '../lib/exportWord'
import { exportTimetableExcel } from '../lib/exportWorkbook'
import { lang, tr } from '../lib/preferences'
import { useWorkspaceStore } from '../stores/workspace'

const router = useRouter()
const ws = useWorkspaceStore()

const scopeModal = ref(null)
const modalRef = ref(null)
const busyFormat = ref('')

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
    if (format === 'excel') {
      await exportTimetableExcel(payload)
    } else if (format === 'word') {
      await exportTimetableWord(payload)
    } else if (format === 'pdf') {
      await exportTimetablePdf(payload)
    }
    await modalRef.value?.notify(
      tr(
        `ส่งออกไฟล์ ${format.toUpperCase()} จำนวน ${entities.length} ตารางเรียบร้อยแล้ว`,
        `Exported ${format.toUpperCase()} file (${entities.length} timetable sheet(s)) successfully.`,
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

function handleExportCsv() {
  if (!ws.scheduleResult?.entries?.length) return
  const columns = [
    'day',
    'period',
    'start',
    'end',
    'group_id',
    'group_name',
    'subject_id',
    'subject_name',
    'teacher_id',
    'teacher_name',
    'room_id',
    'room_name',
    'sessionType',
  ]
  downloadCsvFile(
    `schedule-seed-${ws.scheduleResult.seed}.csv`,
    columns,
    ws.scheduleResult.entries,
  )
}
</script>

<template>
  <div class="workspace">
    <WorkflowHeader
      :title="tr('ส่งออกเอกสารตารางเรียน (Multi-Format Export)', 'Export Official Timetable Documents')"
      :description="
        tr(
          'เลือกรูปแบบเอกสารที่ต้องการ แล้วกำหนดขอบเขต (ทั้งหมด / ตามครูที่ปรึกษาหรือแผนก / เลือกรายการ) จากหน้าต่างเดียว เอกสารทุกชนิดคงพื้นหลังขาวคมชัดแม้ใช้งานในโหมดมืด',
          'Pick an export format and choose your scope from a single unified modal. All formal outputs keep crisp white paper styling even in Dark Mode.',
        )
      "
    />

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
          <span>{{ tr('ไปหน้าตั้งค่าและจัดตาราง', 'Go to Generate') }}</span>
        </button>
      </div>
    </div>

    <template v-else>
      <!-- Export Summary Banner -->
      <section class="card flex flex-wrap items-center justify-between gap-4 border-emerald-200 bg-emerald-50/40">
        <div>
          <p class="section-label">{{ tr('ชุดข้อมูลพร้อมส่งออก', 'ACTIVE SCHEDULE READY') }}</p>
          <h2 class="mt-0.5 text-lg font-bold">
            {{ tr(ws.meta.institutionTh, ws.meta.institutionEn) }} • {{ tr(ws.meta.termTh, ws.meta.termEn) }}
          </h2>
          <p class="mt-0.5 text-xs text-slate-600">
            {{
              tr(
                `Seed #${ws.scheduleResult.seed} • ${ws.scheduleResult.entries.length} คาบเรียน • ${ws.datasetCounts.student_group} กลุ่มเรียน • ${ws.datasetCounts.teacher} อาจารย์ • ${ws.datasetCounts.room} ห้อง`,
                `Seed #${ws.scheduleResult.seed} • ${ws.scheduleResult.entries.length} periods • ${ws.datasetCounts.student_group} groups • ${ws.datasetCounts.teacher} teachers • ${ws.datasetCounts.room} rooms`,
              )
            }}
          </p>
        </div>
        <button type="button" class="btn-ghost" @click="router.push('/timetable')">
          {{ tr('กลับไปตรวจตารางเรียน', 'Review in Timetable Viewer') }}
        </button>
      </section>

      <!-- 4 Format Export Cards -->
      <section class="mt-5 grid gap-4 md:grid-cols-2">
        <!-- Excel -->
        <article class="card flex flex-col justify-between gap-4">
          <div class="flex items-start gap-3.5">
            <div class="icon-tile">
              <FileSpreadsheet class="size-5" />
            </div>
            <div>
              <span class="status-chip bg-emerald-50 text-emerald-800">.xlsx</span>
              <h3 class="mt-1.5 text-base font-bold">
                {{ tr('ส่งออก Microsoft Excel (ExcelJS)', 'Export Styled Excel (.xlsx)') }}
              </h3>
              <p class="mt-1 text-xs text-slate-600">
                {{
                  tr(
                    'สร้างแยกชีตต่อกลุ่มเรียน/อาจารย์/ห้อง พร้อมหัวเอกสาร ตารางสรุปรายวิชา เส้นขอบนอกคมชัด (mergeCellsWithoutStyle) และความสูงแถวอัตโนมัติไม่ตัดสระไทย',
                    'One styled worksheet per group/teacher/room with header metadata, subject summary, clean outer borders, and dynamic Thai row heights.',
                  )
                }}
              </p>
            </div>
          </div>

          <button
            type="button"
            class="btn w-full"
            :disabled="Boolean(busyFormat)"
            @click="openScopeModal('excel')"
          >
            <Loader2 v-if="busyFormat === 'excel'" class="size-4 animate-spin" />
            <Download v-else class="size-4" />
            <span>{{ tr('เลือกขอบเขตและส่งออก Excel', 'Configure & Export Excel') }}</span>
          </button>
        </article>

        <!-- Word -->
        <article class="card flex flex-col justify-between gap-4">
          <div class="flex items-start gap-3.5">
            <div class="icon-tile">
              <FileText class="size-5" />
            </div>
            <div>
              <span class="status-chip bg-sky-50 text-sky-700">.docx</span>
              <h3 class="mt-1.5 text-base font-bold">
                {{ tr('ส่งออก Microsoft Word (.docx)', 'Export Formal Word (.docx)') }}
              </h3>
              <p class="mt-1 text-xs text-slate-600">
                {{
                  tr(
                    'จัดหน้าแนวนอน A4 พร้อมฟอนต์ TH Sarabun New โครงสร้างตารางสรุปและตารางเรียนเหมือนฉบับทางการ แก้ไขเพิ่มเติมใน Word ได้ทันที',
                    'A4 Landscape document using TH Sarabun New mirroring the exact formal header, summary table, and merged schedule grid.',
                  )
                }}
              </p>
            </div>
          </div>

          <button
            type="button"
            class="btn w-full"
            :disabled="Boolean(busyFormat)"
            @click="openScopeModal('word')"
          >
            <Loader2 v-if="busyFormat === 'word'" class="size-4 animate-spin" />
            <Download v-else class="size-4" />
            <span>{{ tr('เลือกขอบเขตและส่งออก Word', 'Configure & Export Word') }}</span>
          </button>
        </article>

        <!-- Direct PDF -->
        <article class="card flex flex-col justify-between gap-4">
          <div class="flex items-start gap-3.5">
            <div class="icon-tile">
              <FileType2 class="size-5" />
            </div>
            <div>
              <span class="status-chip bg-amber-50 text-amber-800">.pdf</span>
              <h3 class="mt-1.5 text-base font-bold">
                {{ tr('ดาวน์โหลด PDF โหลดตรง (Direct Download)', 'Direct PDF Download (.pdf)') }}
              </h3>
              <p class="mt-1 text-xs text-slate-600">
                {{
                  tr(
                    'สร้างไฟล์ .pdf A4 แนวนอนและดาวน์โหลดลงเครื่องทันทีโดยไม่เปิดหน้าต่างพิมพ์เบราว์เซอร์ พื้นหลังขาวคมชัดแม้เปิดโหมดมืด',
                    'Generates a multi-page A4 Landscape .pdf Blob download directly without triggering window.print(), isolated to crisp white paper.',
                  )
                }}
              </p>
            </div>
          </div>

          <button
            type="button"
            class="btn w-full"
            :disabled="Boolean(busyFormat)"
            @click="openScopeModal('pdf')"
          >
            <Loader2 v-if="busyFormat === 'pdf'" class="size-4 animate-spin" />
            <Download v-else class="size-4" />
            <span>{{ tr('เลือกขอบเขตและดาวน์โหลด PDF', 'Configure & Download PDF') }}</span>
          </button>
        </article>

        <!-- Raw Schedule CSV -->
        <article class="card flex flex-col justify-between gap-4">
          <div class="flex items-start gap-3.5">
            <div class="icon-tile">
              <Table2 class="size-5" />
            </div>
            <div>
              <span class="status-chip bg-slate-100 text-slate-700">.csv (UTF-8 BOM)</span>
              <h3 class="mt-1.5 text-base font-bold">
                {{ tr('ส่งออกข้อมูลตารางเรียน CSV', 'Export Schedule Data (.csv)') }}
              </h3>
              <p class="mt-1 text-xs text-slate-600">
                {{
                  tr(
                    'ไฟล์ตารางรายการคาบเรียนทั้งหมดแบบ UTF-8 BOM เปิดใน Excel ภาษาไทยไม่เพี้ยน เหมาะสำหรับนำเข้าฐานข้อมูลหรือส่งต่อระบบอื่น',
                    'Flat schedule table exported as UTF-8 BOM CRLF CSV for Excel compatibility or downstream Backend database import.',
                  )
                }}
              </p>
            </div>
          </div>

          <button
            type="button"
            class="btn-ghost w-full"
            :disabled="Boolean(busyFormat)"
            @click="handleExportCsv"
          >
            <Download class="size-4" />
            <span>{{ tr('ดาวน์โหลด CSV ทันที', 'Download CSV Now') }}</span>
          </button>
        </article>
      </section>
    </template>

    <ExportScopeModal ref="scopeModal" @confirm="handleScopedExport" />
    <ActionModal ref="modalRef" />
  </div>
</template>
