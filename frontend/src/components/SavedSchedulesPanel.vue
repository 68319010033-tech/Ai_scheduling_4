<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import {
  ArrowRight,
  BookmarkPlus,
  CheckCircle2,
  Download,
  FolderClock,
  FolderOpen,
  HardDriveUpload,
  Search,
  Trash2,
  X,
} from 'lucide-vue-next'
import { triggerBlobDownload } from '../lib/csv'
import { lang, tr } from '../lib/preferences'
import { useWorkspaceStore } from '../stores/workspace'

const emit = defineEmits(['loaded'])

const ws = useWorkspaceStore()

const rootRef = ref(null)
const nameInputRef = ref(null)
const fileInputRef = ref(null)
const libraryDialogRef = ref(null)
const searchInputRef = ref(null)
const modalRef = ref(null)

const snapshotName = ref('')
const savedNotice = ref('')
const searchQuery = ref('')

const recentItems = computed(() => (ws.savedSchedules || []).slice(0, 2))

const filteredSchedules = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  const list = ws.savedSchedules || []
  if (!q) return list
  return list.filter((snap) => {
    const seedText = snap.result?.seed !== undefined ? `seed ${snap.result.seed}` : ''
    return (
      String(snap.name || '').toLowerCase().includes(q) ||
      seedText.includes(q)
    )
  })
})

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

function openLibraryModal() {
  searchQuery.value = ''
  nextTick(() => {
    if (libraryDialogRef.value && !libraryDialogRef.value.open) {
      libraryDialogRef.value.showModal()
    }
    if ((ws.savedSchedules || []).length > 3) {
      searchInputRef.value?.focus()
    }
  })
}

function closeLibraryModal() {
  if (libraryDialogRef.value?.open) {
    libraryDialogRef.value.close()
  }
}

function onLibraryBackdropClick(event) {
  if (event.target === libraryDialogRef.value) {
    closeLibraryModal()
  }
}

function handleSaveCurrent() {
  if (!ws.hasSchedule) return
  const defaultLabel = tr(
    `${ws.meta.termTh || 'ตารางเรียน'} (Seed #${ws.scheduleResult.seed})`,
    `${ws.meta.termEn || 'Timetable'} (Seed #${ws.scheduleResult.seed})`,
  )
  const label = snapshotName.value.trim() || defaultLabel
  ws.saveCurrentSchedule(label)
  snapshotName.value = ''
  savedNotice.value = label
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
    savedNotice.value = ''
    closeLibraryModal()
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
    tr('เปิดใช้งาน', 'Open Set'),
    { title: tr('ยืนยันการเปิดชุดตารางที่บันทึกไว้', 'Confirm Load Timetable Set') },
  )
  if (!ok) return
  ws.loadSavedSchedule(snap.id)
  savedNotice.value = ''
  closeLibraryModal()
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

watch(
  () => ws.scheduleResult,
  () => {
    savedNotice.value = ''
  },
)

defineExpose({ focusSaveInput, openLibraryModal })
</script>

<template>
  <section ref="rootRef" class="card space-y-3.5">
    <!-- Compact Header + Library & File Controls -->
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-3">
        <div class="icon-tile">
          <FolderClock class="size-5" />
        </div>
        <div>
          <h2 class="text-base font-bold text-slate-800">
            {{ tr('บันทึกชุดตารางเรียนนี้ไว้ใช้งานต่อหรือไม่?', 'Save this timetable set for later?') }}
          </h2>
          <p class="text-xs text-slate-500">
            {{
              tr(
                'เก็บครบทั้งตาราง การย้ายคาบ การตัดแบ่ง/รวมคาบ โลโก้ และข้อมูลทั้ง 7 ตาราง',
                'Saves the schedule, manual moves, split/merge layout, logo, and all 7 datasets.',
              )
            }}
          </p>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
          :class="ws.savedSchedules.length > 0 ? 'border-emerald-300 bg-emerald-50 text-primary-900' : ''"
          @click="openLibraryModal"
        >
          <FolderOpen class="size-3.5 text-primary-700" />
          <span>{{ tr('ชุดที่บันทึกไว้', 'Saved Library') }}</span>
          <span class="rounded-full bg-primary-700 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white">
            {{ ws.savedSchedules.length }}
          </span>
        </button>

        <button
          v-if="ws.hasSchedule"
          type="button"
          class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
          :title="tr('บันทึกชุดตารางปัจจุบันเป็นไฟล์ .json', 'Download current timetable as .json')"
          @click="handleExportCurrentJson"
        >
          <Download class="size-3.5" />
          <span>{{ tr('บันทึก .json', 'Save .json') }}</span>
        </button>

        <button
          type="button"
          class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
          :title="tr('เปิดชุดตารางเรียนจากไฟล์ .json', 'Open timetable from .json file')"
          @click="openFilePicker"
        >
          <HardDriveUpload class="size-3.5" />
          <span>{{ tr('เปิด .json', 'Open .json') }}</span>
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

    <!-- Single-Row Save Form (Fixed height, zero nesting) -->
    <form
      v-if="ws.hasSchedule"
      class="flex flex-wrap items-center gap-2"
      @submit.prevent="handleSaveCurrent"
    >
      <input
        ref="nameInputRef"
        v-model="snapshotName"
        type="text"
        class="min-w-[220px] flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm"
        :placeholder="
          tr(
            'ตั้งชื่อชุดตารางเรียน เช่น ภาคเรียนที่ 1/2569 ฉบับปรับย้ายแล้ว',
            'Name this timetable set (e.g. Semester 1/2026 Final)',
          )
        "
      />
      <button type="submit" class="btn min-h-10 rounded-xl px-5 text-xs">
        <BookmarkPlus class="size-4" />
        <span>{{ tr('บันทึกชุดตาราง', 'Save Set') }}</span>
      </button>
    </form>

    <!-- Instant Save Confirmation -->
    <div
      v-if="savedNotice"
      role="status"
      class="flex items-center gap-1.5 text-xs font-semibold text-primary-700"
    >
      <CheckCircle2 class="size-4 shrink-0" />
      <span>
        {{
          tr(
            `บันทึกชุดตาราง "${savedNotice}" เรียบร้อยแล้ว`,
            `Saved timetable set "${savedNotice}".`,
          )
        }}
      </span>
    </div>

    <!-- Compact 1-Line Recent Strip (Constant height even with 100+ saves) -->
    <div
      v-if="ws.savedSchedules.length > 0"
      class="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs"
    >
      <div class="flex min-w-0 flex-wrap items-center gap-1.5">
        <span class="font-semibold text-slate-500">{{ tr('บันทึกล่าสุด:', 'Recent:') }}</span>
        <button
          v-for="snap in recentItems"
          :key="snap.id"
          type="button"
          class="inline-flex max-w-[240px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-900"
          :title="tr(`คลิกเพื่อเปิดใช้ ${snap.name}`, `Click to load ${snap.name}`)"
          @click="handleLoadSaved(snap)"
        >
          <FolderOpen class="size-3 shrink-0 text-primary-700" />
          <span class="truncate">{{ snap.name }}</span>
        </button>
      </div>

      <button
        type="button"
        class="inline-flex shrink-0 cursor-pointer items-center gap-1 font-semibold text-primary-700 hover:underline"
        @click="openLibraryModal"
      >
        <span>
          {{
            tr(
              `เปิดดูและจัดการทั้งหมด (${ws.savedSchedules.length})`,
              `Browse & manage all (${ws.savedSchedules.length})`,
            )
          }}
        </span>
        <ArrowRight class="size-3.5" />
      </button>
    </div>

    <!-- Searchable Saved Timetables Library Modal (Scales smoothly to 100+ saves) -->
    <dialog
      ref="libraryDialogRef"
      class="m-auto w-[calc(100%-2rem)] max-w-2xl rounded-2xl border border-slate-200 bg-white p-0 text-slate-800 shadow-2xl backdrop:bg-slate-950/60"
      @cancel.prevent="closeLibraryModal"
      @click="onLibraryBackdropClick"
    >
      <div class="flex max-h-[85dvh] flex-col">
        <!-- Sticky Header -->
        <div class="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div class="flex items-center gap-2.5">
            <div class="icon-tile !size-9">
              <FolderClock class="size-4.5" />
            </div>
            <div>
              <h2 class="text-base font-bold text-slate-800">
                {{ tr('ชุดตารางเรียนที่บันทึกไว้ทั้งหมด', 'Saved Timetables Library') }}
                <span class="ml-1 font-normal tabular-nums text-slate-500">({{ ws.savedSchedules.length }})</span>
              </h2>
              <p class="text-xs text-slate-500">
                {{ tr('ค้นหา เปิดใช้งาน ดาวน์โหลด หรือลบชุดตารางเรียนที่บันทึกไว้', 'Search, load, export, or remove any saved timetable set.') }}
              </p>
            </div>
          </div>
          <button
            type="button"
            class="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            :aria-label="tr('ปิดหน้าต่าง', 'Close dialog')"
            @click="closeLibraryModal"
          >
            <X class="size-5" />
          </button>
        </div>

        <!-- Sticky Search Bar -->
        <div v-if="ws.savedSchedules.length > 0" class="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3">
          <div class="relative min-w-[200px] flex-1">
            <Search class="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              ref="searchInputRef"
              v-model="searchQuery"
              type="text"
              class="w-full rounded-xl border border-slate-300 bg-white py-1.5 pl-9 pr-8 text-xs"
              :placeholder="tr('ค้นหาชื่อชุดตาราง หรือเลข Seed...', 'Search timetable name or seed...')"
            />
            <button
              v-if="searchQuery"
              type="button"
              class="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer rounded p-0.5 text-slate-400 hover:text-slate-600"
              :aria-label="tr('ล้างคำค้นหา', 'Clear search')"
              @click="searchQuery = ''"
            >
              <X class="size-3.5" />
            </button>
          </div>

          <span class="text-[11px] font-medium tabular-nums text-slate-500">
            {{ tr(`แสดง ${filteredSchedules.length}/${ws.savedSchedules.length}`, `${filteredSchedules.length}/${ws.savedSchedules.length}`) }}
          </span>
        </div>

        <!-- Scrollable Compact Row List -->
        <div class="flex-1 overflow-y-auto">
          <div v-if="ws.savedSchedules.length === 0" class="px-6 py-12 text-center">
            <p class="text-sm font-semibold text-slate-700">
              {{ tr('ยังไม่มีชุดตารางเรียนที่บันทึกไว้', 'No saved timetable sets yet') }}
            </p>
            <p class="mt-1 text-xs text-slate-500">
              {{ tr('ตั้งชื่อชุดตารางในหน้าแสดงผลตารางเรียนแล้วกดบันทึก หรือเปิดจากไฟล์ .json ได้เลย', 'Name and save your timetable on the Timetable screen, or open a .json file.') }}
            </p>
          </div>

          <div v-else-if="filteredSchedules.length === 0" class="px-6 py-10 text-center">
            <p class="text-sm font-semibold text-slate-700">
              {{ tr(`ไม่พบชุดตารางที่ตรงกับ "${searchQuery}"`, `No timetables match "${searchQuery}"`) }}
            </p>
            <button
              type="button"
              class="mt-2 cursor-pointer text-xs font-semibold text-primary-700 hover:underline"
              @click="searchQuery = ''"
            >
              {{ tr('ล้างคำค้นหา', 'Clear search') }}
            </button>
          </div>

          <ul v-else class="divide-y divide-slate-100">
            <li
              v-for="snap in filteredSchedules"
              :key="snap.id"
              class="flex flex-wrap items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-slate-50"
            >
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-semibold text-slate-800" :title="snap.name">
                  {{ snap.name }}
                </p>
                <p class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] tabular-nums text-slate-500">
                  <span>{{ formatSavedTime(snap.savedAt) }}</span>
                  <span>• {{ tr(`${snap.result?.entries?.length || 0} คาบ`, `${snap.result?.entries?.length || 0} periods`) }}</span>
                  <span>• {{ tr(`${snap.datasets?.student_group?.length || 0} กลุ่ม`, `${snap.datasets?.student_group?.length || 0} groups`) }}</span>
                  <span class="font-mono">• Seed #{{ snap.result?.seed ?? '-' }}</span>
                </p>
              </div>

              <div class="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  class="btn-ghost min-h-8 rounded-lg px-3 py-1 text-xs"
                  @click="handleLoadSaved(snap)"
                >
                  <FolderOpen class="size-3.5 text-primary-700" />
                  <span>{{ tr('เปิดใช้งาน', 'Open') }}</span>
                </button>
                <button
                  type="button"
                  class="btn-ghost min-h-8 rounded-lg px-2 py-1 text-xs"
                  :title="tr('ดาวน์โหลดเป็นไฟล์ .json', 'Export as .json')"
                  :aria-label="tr('ดาวน์โหลดชุดตารางเป็นไฟล์ JSON', 'Export timetable JSON')"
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
            </li>
          </ul>
        </div>

        <!-- Sticky Footer -->
        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-5 py-3">
          <button
            type="button"
            class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
            @click="openFilePicker"
          >
            <HardDriveUpload class="size-3.5" />
            <span>{{ tr('เปิดจากไฟล์ (.json)', 'Open from File (.json)') }}</span>
          </button>
          <button type="button" class="btn min-h-9 rounded-xl px-5 text-xs" @click="closeLibraryModal">
            {{ tr('ปิดหน้าต่าง', 'Close') }}
          </button>
        </div>
      </div>
    </dialog>

    <ActionModal ref="modalRef" />
  </section>
</template>
