<script setup>
import { nextTick, ref } from 'vue'
import {
  BookmarkPlus,
  Download,
  FolderClock,
  FolderOpen,
  HardDriveUpload,
  Trash2,
} from 'lucide-vue-next'
import { triggerBlobDownload } from '../lib/csv'
import { lang, tr } from '../lib/preferences'
import { useWorkspaceStore } from '../stores/workspace'

const emit = defineEmits(['loaded'])

const ws = useWorkspaceStore()
const rootRef = ref(null)
const nameInputRef = ref(null)
const fileInputRef = ref(null)
const modalRef = ref(null)

const snapshotName = ref('')

function formatSavedTime(iso) {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleString(lang.value === 'en' ? 'en-GB' : 'th-TH', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return String(iso).slice(0, 16)
  }
}

function makeSafeFileSlug(name) {
  return (
    String(name || '')
      .trim()
      .replace(/[\\/:*?"<>|]+/g, '')
      .replace(/\s+/g, '-')
      .slice(0, 40) || 'timetable-set'
  )
}

async function handleSaveCurrent() {
  if (!ws.hasSchedule) return
  const defaultLabel = tr(
    `${ws.meta.termTh || 'ตารางเรียน'} (Seed #${ws.scheduleResult.seed})`,
    `${ws.meta.termEn || 'Timetable'} (Seed #${ws.scheduleResult.seed})`,
  )
  const label = snapshotName.value.trim() || defaultLabel
  ws.saveCurrentSchedule(label)
  snapshotName.value = ''
  await modalRef.value?.notify(
    tr(
      `บันทึกชุดตารางเรียน "${label}" เรียบร้อยแล้ว สามารถกลับมาเปิดใช้งานหรือส่งออกไฟล์ได้ทุกเมื่อ`,
      `Saved timetable set "${label}". You can reload or export it anytime.`,
    ),
    { title: tr('บันทึกชุดตารางสำเร็จ', 'Timetable Set Saved'), tone: 'primary' },
  )
}

function handleExportCurrentJson() {
  if (!ws.hasSchedule) return
  const payload = ws.exportWorkspacePayload()
  const label = snapshotName.value.trim() || `timetable-seed-${ws.scheduleResult.seed}`
  payload.snapshotName = label
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8;',
  })
  const stamp = new Date().toISOString().slice(0, 10)
  triggerBlobDownload(blob, `${makeSafeFileSlug(label)}-${stamp}.json`)
}

function handleExportSavedJson(snap) {
  const payload = ws.exportSavedSchedulePayload(snap.id)
  if (!payload) return
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8;',
  })
  const stamp = String(snap.savedAt || new Date().toISOString()).slice(0, 10)
  triggerBlobDownload(blob, `${makeSafeFileSlug(snap.name)}-${stamp}.json`)
}

function openFilePicker() {
  fileInputRef.value?.click()
}

async function handleImportJson(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return

  try {
    const text = await file.text()
    const parsed = JSON.parse(text)
    if (!parsed || typeof parsed !== 'object' || !parsed.datasets) {
      throw new Error('INVALID_FILE')
    }
    const hasEntries = Boolean(parsed.scheduleResult?.entries?.length)
    const ok = await modalRef.value?.ask(
      hasEntries
        ? tr(
            `ต้องการนำเข้าชุดตารางเรียนจากไฟล์ "${file.name}" (${parsed.scheduleResult.entries.length} คาบ) เพื่อเปิดใช้งานทันทีหรือไม่?`,
            `Import timetable set from "${file.name}" (${parsed.scheduleResult.entries.length} periods) and open it now?`,
          )
        : tr(
            `ไฟล์ "${file.name}" มีข้อมูลทั้ง 7 ตารางแต่ยังไม่มีผลตารางเรียน ต้องการนำเข้าข้อมูลนี้หรือไม่?`,
            `"${file.name}" contains datasets without a generated schedule. Import anyway?`,
          ),
      tr('นำเข้าชุดตาราง', 'Import Timetable'),
      { title: tr('ยืนยันการนำเข้าชุดตารางเรียน (.json)', 'Confirm Timetable Import') },
    )
    if (!ok) return

    ws.importWorkspacePayload(parsed)
    emit('loaded')
    await modalRef.value?.notify(
      tr(`นำเข้าชุดตารางจาก "${file.name}" เรียบร้อยแล้ว`, `Imported timetable set from "${file.name}".`),
      { title: tr('นำเข้าสำเร็จ', 'Import Complete'), tone: 'primary' },
    )
  } catch {
    await modalRef.value?.notify(
      tr(
        'ไม่สามารถอ่านไฟล์ชุดตารางเรียนได้ กรุณาเลือกไฟล์ .json ที่บันทึกจากระบบนี้',
        'Could not read timetable file. Please select a valid .json file saved from this app.',
      ),
      { title: tr('ไฟล์ไม่ถูกต้อง', 'Invalid File'), tone: 'error' },
    )
  }
}

async function handleLoadSaved(snap) {
  const ok = await modalRef.value?.ask(
    tr(
      `ต้องการเปิดใช้งานชุดตารางเรียน "${snap.name}" หรือไม่? (ตารางและข้อมูลปัจจุบันบนหน้าจอจะถูกสลับไปใช้ชุดที่เลือก)`,
      `Load saved timetable set "${snap.name}"? (Current on-screen timetable and datasets will switch to this set.)`,
    ),
    tr('เปิดใช้งาน', 'Load Set'),
    { title: tr('ยืนยันการเปิดชุดตารางที่บันทึกไว้', 'Confirm Load Timetable Set') },
  )
  if (!ok) return
  ws.loadSavedSchedule(snap.id)
  emit('loaded')
}

async function handleDeleteSaved(snap) {
  const ok = await modalRef.value?.ask(
    tr(`ต้องการลบชุดตารางเรียน "${snap.name}" ออกจากรายการที่บันทึกไว้หรือไม่?`, `Delete saved timetable set "${snap.name}"?`),
    tr('ลบชุดตาราง', 'Delete'),
    { title: tr('ยืนยันการลบชุดตารางเรียน', 'Confirm Delete'), tone: 'danger' },
  )
  if (ok) ws.deleteSavedSchedule(snap.id)
}

function focusSaveInput() {
  rootRef.value?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  nextTick(() => {
    setTimeout(() => {
      nameInputRef.value?.focus()
    }, 220)
  })
}

defineExpose({ focusSaveInput })
</script>

<template>
  <section ref="rootRef" class="card">
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div class="flex items-start gap-3">
        <div class="icon-tile">
          <FolderClock class="size-5" />
        </div>
        <div>
          <p class="section-label">{{ tr('บันทึกชุดข้อมูลตารางเรียน', 'SAVED TIMETABLE SETS') }}</p>
          <h2 class="mt-0.5 text-base font-bold">
            {{ tr('บันทึกและเรียกใช้ชุดตารางเรียนสำหรับนำไปใช้งานต่อ', 'Save, Reuse & Export Timetable Sets') }}
          </h2>
          <p class="mt-0.5 text-xs text-slate-600">
            {{
              tr(
                'เก็บครบทั้งตารางเรียนปัจจุบัน การย้ายคาบ การตัดแบ่ง/รวมคาบ โลโก้ และข้อมูลทั้ง 7 ตาราง เพื่อกลับมาเปิดแก้ไขหรือส่งออกใหม่ได้ทันที',
                'Saves the full schedule, manual moves, split/merge layout, institution logo, and all 7 datasets for instant reuse or sharing.',
              )
            }}
          </p>
        </div>
      </div>

      <!-- Portable JSON Export / Import (mirrors WorkspaceBackup) -->
      <div class="flex flex-wrap items-center gap-2">
        <button
          v-if="ws.hasSchedule"
          type="button"
          class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
          @click="handleExportCurrentJson"
        >
          <Download class="size-3.5" />
          <span>{{ tr('บันทึกเป็นไฟล์ (.json)', 'Save File (.json)') }}</span>
        </button>
        <button
          type="button"
          class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
          @click="openFilePicker"
        >
          <HardDriveUpload class="size-3.5" />
          <span>{{ tr('เปิดจากไฟล์ (.json)', 'Open File (.json)') }}</span>
        </button>
        <input
          ref="fileInputRef"
          type="file"
          accept=".json,application/json"
          class="hidden"
          @change="handleImportJson"
        />
      </div>
    </div>

    <!-- Save Current Timetable Form -->
    <form
      v-if="ws.hasSchedule"
      class="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/45 p-3"
      @submit.prevent="handleSaveCurrent"
    >
      <input
        ref="nameInputRef"
        v-model="snapshotName"
        type="text"
        class="min-w-[220px] flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
        :placeholder="
          tr(
            'ตั้งชื่อชุดตารางเรียน (เช่น ภาคเรียนที่ 1/2569 ฉบับปรับย้ายแล้ว)',
            'Name this timetable set (e.g. Semester 1/2026 Final)',
          )
        "
      />
      <button type="submit" class="btn min-h-9 rounded-xl px-4 py-2 text-xs">
        <BookmarkPlus class="size-4" />
        <span>{{ tr('บันทึกชุดตารางนี้', 'Save Current Set') }}</span>
      </button>
    </form>

    <!-- Saved Timetable Sets List -->
    <div class="mt-4">
      <div class="flex items-center justify-between gap-2">
        <p class="text-xs font-bold text-slate-700">
          {{
            tr(
              `ชุดตารางเรียนที่บันทึกไว้ในเครื่อง (${ws.savedSchedules.length})`,
              `Saved Timetable Sets (${ws.savedSchedules.length})`,
            )
          }}
        </p>
      </div>

      <div
        v-if="ws.savedSchedules.length === 0"
        class="mt-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-5 text-center text-xs text-slate-500"
      >
        {{
          tr(
            'ยังไม่มีชุดตารางเรียนที่บันทึกไว้ — ตั้งชื่อด้านบนแล้วกด "บันทึกชุดตารางนี้" หรือเปิดจากไฟล์ .json ที่เคยบันทึกไว้',
            'No saved timetable sets yet — name your current timetable above and click "Save Current Set", or open a previously exported .json file.',
          )
        }}
      </div>

      <div v-else class="mt-2.5 grid gap-2.5 md:grid-cols-2 lg:grid-cols-3">
        <div
          v-for="snap in ws.savedSchedules"
          :key="snap.id"
          class="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 transition-colors hover:border-emerald-300"
        >
          <div class="min-w-0">
            <p class="truncate text-sm font-bold text-slate-800" :title="snap.name">
              {{ snap.name }}
            </p>
            <p class="mt-0.5 text-[11px] text-slate-500">
              {{ formatSavedTime(snap.savedAt) }}
            </p>
            <div class="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
              <span class="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-800">
                {{ tr(`${snap.result?.entries?.length || 0} คาบ`, `${snap.result?.entries?.length || 0} periods`) }}
              </span>
              <span class="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">
                {{ tr(`${snap.datasets?.student_group?.length || 0} กลุ่ม`, `${snap.datasets?.student_group?.length || 0} groups`) }}
              </span>
              <span class="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-slate-600">
                Seed #{{ snap.result?.seed ?? '-' }}
              </span>
            </div>
          </div>

          <div class="flex items-center justify-between gap-1.5 border-t border-slate-100 pt-2.5">
            <button
              type="button"
              class="btn-ghost min-h-8 flex-1 rounded-lg px-2.5 py-1 text-xs"
              @click="handleLoadSaved(snap)"
            >
              <FolderOpen class="size-3.5 text-primary-700" />
              <span>{{ tr('เปิดใช้งาน', 'Open') }}</span>
            </button>
            <button
              type="button"
              class="btn-ghost min-h-8 rounded-lg px-2.5 py-1 text-xs"
              :title="tr('ดาวน์โหลดชุดตารางนี้เป็นไฟล์ .json', 'Download this set as .json')"
              :aria-label="tr('ดาวน์โหลดชุดตารางเป็นไฟล์ JSON', 'Download timetable JSON')"
              @click="handleExportSavedJson(snap)"
            >
              <Download class="size-3.5" />
            </button>
            <button
              type="button"
              class="inline-flex min-h-8 cursor-pointer items-center justify-center rounded-lg border border-transparent px-2 py-1 text-slate-400 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-600"
              :title="tr('ลบชุดที่บันทึก', 'Delete saved set')"
              :aria-label="tr('ลบชุดที่บันทึก', 'Delete saved set')"
              @click="handleDeleteSaved(snap)"
            >
              <Trash2 class="size-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>

    <ActionModal ref="modalRef" />
  </section>
</template>
