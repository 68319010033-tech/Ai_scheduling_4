<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import {
  ArrowRight,
  BookmarkPlus,
  CheckCircle2,
  Cloud,
  Download,
  FolderClock,
  FolderOpen,
  HardDriveUpload,
  Loader2,
  Search,
  Trash2,
  X,
} from 'lucide-vue-next'
import { triggerBlobDownload } from '../lib/csv'
import { lang, tr } from '../lib/preferences'
import { useAuth } from '../stores/auth'
import { useWorkspaceStore } from '../stores/workspace'

const emit = defineEmits(['loaded'])

const auth = useAuth()
const ws = useWorkspaceStore()

const rootRef = ref(null)
const nameInputRef = ref(null)
const fileInputRef = ref(null)
const libraryDialogRef = ref(null)
const searchInputRef = ref(null)
const modalRef = ref(null)

const datasetName = ref('')
const saving = ref(false)
const busyId = ref('')
const savedNotice = ref(null) // { name, cloud } | null
const searchQuery = ref('')
const sourceFilter = ref('all') // 'all' | 'cloud' | 'local'

const savedItems = computed(() => {
  const list = []
  const seen = new Set()

  if (auth.isBackendSession) {
    for (const item of ws.backendDatasetsList || []) {
      const id = String(item.id)
      if (seen.has(id)) continue
      seen.add(id)
      const counts = item.counts || item.summary || {}
      list.push({
        id,
        source: 'cloud',
        name: item.name || id,
        savedAt: item.updatedAt || item.createdAt || '',
        version: item.version || 1,
        groups: counts.studentGroups ?? counts.student_group ?? null,
        teachers: counts.teachers ?? counts.teacher ?? null,
        rooms: counts.rooms ?? counts.room ?? null,
      })
    }
  }

  for (const item of ws.savedDatasetsLocal || []) {
    const id = String(item.id)
    if (seen.has(id)) continue
    seen.add(id)
    list.push({
      id,
      source: 'local',
      name: item.name || id,
      savedAt: item.savedAt || '',
      version: 1,
      groups: item.datasets?.student_group?.length ?? null,
      teachers: item.datasets?.teacher?.length ?? null,
      rooms: item.datasets?.room?.length ?? null,
    })
  }

  return list.sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)))
})

const hasBothSources = computed(() => {
  const hasCloud = savedItems.value.some((i) => i.source === 'cloud')
  const hasLocal = savedItems.value.some((i) => i.source === 'local')
  return hasCloud && hasLocal
})

const recentItems = computed(() => savedItems.value.slice(0, 2))

const filteredItems = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  return savedItems.value.filter((item) => {
    if (sourceFilter.value !== 'all' && item.source !== sourceFilter.value) return false
    if (!q) return true
    return item.name.toLowerCase().includes(q)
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
      .slice(0, 40) || 'dataset-set'
  )
}

function openLibraryModal() {
  searchQuery.value = ''
  sourceFilter.value = 'all'
  nextTick(() => {
    if (libraryDialogRef.value && !libraryDialogRef.value.open) {
      libraryDialogRef.value.showModal()
    }
    if (savedItems.value.length > 3) {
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

async function handleSaveCurrent() {
  if (!ws.isReadyToGenerate || saving.value) return
  const defaultLabel = tr(
    ws.meta.termTh || 'ชุดข้อมูลตารางเรียน',
    ws.meta.termEn || 'Cleaned Dataset',
  )
  const label = datasetName.value.trim() || defaultLabel
  saving.value = true
  try {
    if (auth.isBackendSession) {
      const saved = await ws.syncDatasetToBackend({
        name: label,
        autoCleanse: true,
        forceCreate: true,
      })
      savedNotice.value = { name: saved?.name || label, cloud: true }
    } else {
      const saved = ws.saveDatasetLocal(label)
      savedNotice.value = { name: saved.name, cloud: false }
    }
    datasetName.value = ''
  } catch (err) {
    await modalRef.value?.notify(
      err?.message || tr('ไม่สามารถบันทึกชุดข้อมูลได้ในขณะนี้', 'Could not save dataset right now.'),
      { title: tr('บันทึกไม่สำเร็จ', 'Save Failed'), tone: 'error' },
    )
  } finally {
    saving.value = false
  }
}

function handleExportCurrentJson() {
  if (ws.loadedDatasetCount === 0) return
  const payload = ws.exportWorkspacePayload()
  const label = datasetName.value.trim() || ws.backendDatasetName || 'cleaned-dataset'
  payload.snapshotName = label
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8;',
  })
  const stamp = new Date().toISOString().slice(0, 10)
  triggerBlobDownload(blob, `${makeSafeFileSlug(label)}-${stamp}.json`)
}

async function handleExportSavedJson(item) {
  busyId.value = `export-${item.id}`
  try {
    const payload =
      item.source === 'cloud'
        ? await ws.exportBackendDatasetPayload(item.id)
        : ws.exportSavedDatasetLocalPayload(item.id)
    if (!payload) return
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8;',
    })
    const stamp = String(item.savedAt || new Date().toISOString()).slice(0, 10)
    triggerBlobDownload(blob, `${makeSafeFileSlug(item.name)}-${stamp}.json`)
  } catch (err) {
    await modalRef.value?.notify(
      err?.message || tr('ไม่สามารถดาวน์โหลดชุดข้อมูลนี้ได้ในขณะนี้', 'Could not export this dataset right now.'),
      { title: tr('ดาวน์โหลดไม่สำเร็จ', 'Export Failed'), tone: 'error' },
    )
  } finally {
    busyId.value = ''
  }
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
    const ok = await modalRef.value?.ask(
      tr(
        `ต้องการเปิดชุดข้อมูลจากไฟล์ "${file.name}" เพื่อใช้งานทันทีหรือไม่? (ข้อมูลปัจจุบันบนหน้าจอจะถูกแทนที่)`,
        `Open dataset from "${file.name}" now? (Current on-screen data will be replaced.)`,
      ),
      tr('เปิดชุดข้อมูล', 'Open Dataset'),
      { title: tr('ยืนยันการเปิดชุดข้อมูล (.json)', 'Confirm Dataset Import') },
    )
    if (!ok) return

    ws.importWorkspacePayload(parsed)
    savedNotice.value = null
    closeLibraryModal()
    emit('loaded')
    await modalRef.value?.notify(
      tr(`เปิดชุดข้อมูลจาก "${file.name}" เรียบร้อยแล้ว`, `Opened dataset from "${file.name}".`),
      { title: tr('เปิดชุดข้อมูลสำเร็จ', 'Dataset Loaded'), tone: 'primary' },
    )
  } catch {
    await modalRef.value?.notify(
      tr(
        'ไม่สามารถอ่านไฟล์ชุดข้อมูลได้ กรุณาเลือกไฟล์ .json ที่บันทึกจากระบบนี้',
        'Could not read dataset file. Please choose a valid .json file saved from this app.',
      ),
      { title: tr('ไฟล์ไม่ถูกต้อง', 'Invalid File'), tone: 'error' },
    )
  }
}

async function handleLoadSaved(item) {
  const ok = await modalRef.value?.ask(
    tr(
      `ต้องการเปิดใช้งานชุดข้อมูล "${item.name}" หรือไม่? (ข้อมูลปัจจุบันบนหน้าจอจะถูกสลับไปใช้ชุดที่เลือก)`,
      `Load saved dataset "${item.name}"? (Current on-screen datasets will switch to this set.)`,
    ),
    tr('เปิดใช้งาน', 'Open Set'),
    { title: tr('ยืนยันการเปิดชุดข้อมูลที่บันทึกไว้', 'Confirm Load Saved Dataset') },
  )
  if (!ok) return

  busyId.value = `load-${item.id}`
  try {
    if (item.source === 'cloud') {
      await ws.loadBackendDatasetById(item.id)
    } else {
      ws.loadSavedDatasetLocal(item.id)
    }
    savedNotice.value = null
    closeLibraryModal()
    emit('loaded')
  } catch (err) {
    await modalRef.value?.notify(
      err?.message || tr('ไม่สามารถเปิดชุดข้อมูลนี้ได้ในขณะนี้', 'Could not load this dataset right now.'),
      { title: tr('เปิดชุดข้อมูลไม่สำเร็จ', 'Load Failed'), tone: 'error' },
    )
  } finally {
    busyId.value = ''
  }
}

async function handleDeleteSaved(item) {
  const ok = await modalRef.value?.ask(
    tr(`ต้องการลบชุดข้อมูล "${item.name}" ออกจากรายการที่บันทึกไว้หรือไม่?`, `Delete saved dataset "${item.name}"?`),
    tr('ลบชุดข้อมูล', 'Delete'),
    { title: tr('ยืนยันการลบชุดข้อมูล', 'Confirm Delete'), tone: 'danger' },
  )
  if (!ok) return

  busyId.value = `del-${item.id}`
  try {
    if (item.source === 'cloud') {
      await ws.removeBackendDataset(item.id)
    } else {
      ws.deleteSavedDatasetLocal(item.id)
    }
  } catch (err) {
    await modalRef.value?.notify(
      err?.message || tr('ไม่สามารถลบชุดข้อมูลนี้ได้ในขณะนี้', 'Could not delete this dataset right now.'),
      { title: tr('ลบไม่สำเร็จ', 'Delete Failed'), tone: 'error' },
    )
  } finally {
    busyId.value = ''
  }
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
  () => ws.datasets,
  () => {
    savedNotice.value = null
  },
)

watch(
  () => auth.isBackendSession,
  (isOnline) => {
    if (isOnline) ws.refreshBackendDatasetsList()
  },
)

onMounted(() => {
  if (auth.isBackendSession) {
    ws.refreshBackendDatasetsList()
  }
})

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
            {{ tr('บันทึกชุดข้อมูลนี้ไว้ใช้งานต่อหรือไม่?', 'Save this dataset for later?') }}
          </h2>
          <p class="text-xs text-slate-500">
            {{
              tr(
                'เก็บครบทั้ง 7 ตารางเพื่อนำกลับมาใช้โดยไม่ต้องอัปโหลดใหม่ (ข้ามขั้นตอนนี้ได้)',
                'Keep all 7 cleaned tables for instant reuse without re-uploading (optional).',
              )
            }}
          </p>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
          :class="savedItems.length > 0 ? 'border-emerald-300 bg-emerald-50 text-primary-900' : ''"
          @click="openLibraryModal"
        >
          <FolderOpen class="size-3.5 text-primary-700" />
          <span>{{ tr('ชุดที่บันทึกไว้', 'Saved Library') }}</span>
          <span class="rounded-full bg-primary-700 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white">
            {{ savedItems.length }}
          </span>
        </button>

        <button
          v-if="ws.loadedDatasetCount > 0"
          type="button"
          class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
          :title="tr('บันทึกชุดข้อมูลปัจจุบันเป็นไฟล์ .json', 'Download current dataset as .json')"
          @click="handleExportCurrentJson"
        >
          <Download class="size-3.5" />
          <span>{{ tr('บันทึก .json', 'Save .json') }}</span>
        </button>

        <button
          type="button"
          class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
          :title="tr('เปิดชุดข้อมูลจากไฟล์ .json', 'Open dataset from .json file')"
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
      v-if="ws.isReadyToGenerate"
      class="flex flex-wrap items-center gap-2"
      @submit.prevent="handleSaveCurrent"
    >
      <input
        ref="nameInputRef"
        v-model="datasetName"
        type="text"
        class="min-w-[220px] flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm"
        :placeholder="
          tr(
            'ตั้งชื่อชุดข้อมูล เช่น ภาคเรียนที่ 1 ปีการศึกษา 2569',
            'Name this dataset (e.g. Semester 1 / 2026)',
          )
        "
      />
      <button type="submit" class="btn min-h-10 rounded-xl px-5 text-xs" :disabled="saving">
        <Loader2 v-if="saving" class="size-4 animate-spin" />
        <BookmarkPlus v-else class="size-4" />
        <span>{{ tr('บันทึกชุดข้อมูล', 'Save Dataset') }}</span>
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
          savedNotice.cloud
            ? tr(`บันทึก "${savedNotice.name}" ขึ้นคลาวด์เรียบร้อยแล้ว`, `Saved "${savedNotice.name}" to cloud.`)
            : tr(`บันทึก "${savedNotice.name}" ลงในเครื่องเรียบร้อยแล้ว`, `Saved "${savedNotice.name}" locally.`)
        }}
      </span>
    </div>

    <!-- Compact 1-Line Recent Strip (Constant height even with 100+ saves) -->
    <div
      v-if="savedItems.length > 0"
      class="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs"
    >
      <div class="flex min-w-0 flex-wrap items-center gap-1.5">
        <span class="font-semibold text-slate-500">{{ tr('บันทึกล่าสุด:', 'Recent:') }}</span>
        <button
          v-for="item in recentItems"
          :key="`${item.source}-${item.id}`"
          type="button"
          class="inline-flex max-w-[220px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-900"
          :disabled="Boolean(busyId)"
          :title="tr(`คลิกเพื่อเปิดใช้ ${item.name}`, `Click to load ${item.name}`)"
          @click="handleLoadSaved(item)"
        >
          <Cloud v-if="item.source === 'cloud'" class="size-3 shrink-0 text-primary-700" />
          <FolderOpen v-else class="size-3 shrink-0 text-slate-500" />
          <span class="truncate">{{ item.name }}</span>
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
              `เปิดดูและจัดการทั้งหมด (${savedItems.length})`,
              `Browse & manage all (${savedItems.length})`,
            )
          }}
        </span>
        <ArrowRight class="size-3.5" />
      </button>
    </div>

    <!-- Searchable Saved Datasets Library Modal (Scales smoothly to 100+ saves) -->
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
                {{ tr('ชุดข้อมูลที่บันทึกไว้ทั้งหมด', 'Saved Datasets Library') }}
                <span class="ml-1 font-normal tabular-nums text-slate-500">({{ savedItems.length }})</span>
              </h2>
              <p class="text-xs text-slate-500">
                {{ tr('ค้นหา เปิดใช้งาน ดาวน์โหลด หรือลบชุดข้อมูลที่บันทึกไว้', 'Search, load, export, or remove any saved dataset.') }}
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

        <!-- Sticky Search & Filter Bar -->
        <div v-if="savedItems.length > 0" class="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3">
          <div class="relative min-w-[200px] flex-1">
            <Search class="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              ref="searchInputRef"
              v-model="searchQuery"
              type="text"
              class="w-full rounded-xl border border-slate-300 bg-white py-1.5 pl-9 pr-8 text-xs"
              :placeholder="tr('ค้นหาชื่อชุดข้อมูล...', 'Search saved datasets...')"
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

          <div v-if="hasBothSources" class="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 text-[11px] font-semibold">
            <button
              type="button"
              class="cursor-pointer rounded-lg px-2.5 py-1 transition-colors"
              :class="sourceFilter === 'all' ? 'bg-primary-700 text-white' : 'text-slate-600 hover:text-slate-900'"
              @click="sourceFilter = 'all'"
            >
              {{ tr('ทั้งหมด', 'All') }}
            </button>
            <button
              type="button"
              class="cursor-pointer rounded-lg px-2.5 py-1 transition-colors"
              :class="sourceFilter === 'cloud' ? 'bg-primary-700 text-white' : 'text-slate-600 hover:text-slate-900'"
              @click="sourceFilter = 'cloud'"
            >
              {{ tr('คลาวด์', 'Cloud') }}
            </button>
            <button
              type="button"
              class="cursor-pointer rounded-lg px-2.5 py-1 transition-colors"
              :class="sourceFilter === 'local' ? 'bg-primary-700 text-white' : 'text-slate-600 hover:text-slate-900'"
              @click="sourceFilter = 'local'"
            >
              {{ tr('ในเครื่อง', 'Local') }}
            </button>
          </div>

          <span class="text-[11px] font-medium tabular-nums text-slate-500">
            {{ tr(`แสดง ${filteredItems.length}/${savedItems.length}`, `${filteredItems.length}/${savedItems.length}`) }}
          </span>
        </div>

        <!-- Scrollable Compact Row List -->
        <div class="flex-1 overflow-y-auto">
          <div v-if="savedItems.length === 0" class="px-6 py-12 text-center">
            <p class="text-sm font-semibold text-slate-700">
              {{ tr('ยังไม่มีชุดข้อมูลที่บันทึกไว้', 'No saved datasets yet') }}
            </p>
            <p class="mt-1 text-xs text-slate-500">
              {{ tr('ตั้งชื่อชุดข้อมูลในหน้าตรวจสอบแล้วกดบันทึก หรือเปิดจากไฟล์ .json ได้เลย', 'Name and save your dataset on the Validate screen, or open a .json file.') }}
            </p>
          </div>

          <div v-else-if="filteredItems.length === 0" class="px-6 py-10 text-center">
            <p class="text-sm font-semibold text-slate-700">
              {{ tr(`ไม่พบชุดข้อมูลที่ตรงกับ "${searchQuery}"`, `No datasets match "${searchQuery}"`) }}
            </p>
            <button
              type="button"
              class="mt-2 cursor-pointer text-xs font-semibold text-primary-700 hover:underline"
              @click="searchQuery = ''; sourceFilter = 'all'"
            >
              {{ tr('ล้างตัวกรองทั้งหมด', 'Clear filters') }}
            </button>
          </div>

          <ul v-else class="divide-y divide-slate-100">
            <li
              v-for="item in filteredItems"
              :key="`${item.source}-${item.id}`"
              class="flex flex-wrap items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-slate-50"
            >
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2">
                  <p class="truncate text-sm font-semibold text-slate-800" :title="item.name">
                    {{ item.name }}
                  </p>
                  <span
                    class="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                    :class="item.source === 'cloud' ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'"
                  >
                    <Cloud v-if="item.source === 'cloud'" class="size-2.5" />
                    <span>{{ item.source === 'cloud' ? tr('คลาวด์', 'Cloud') : tr('ในเครื่อง', 'Local') }}</span>
                  </span>
                </div>
                <p class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] tabular-nums text-slate-500">
                  <span>{{ formatSavedTime(item.savedAt) }}</span>
                  <span v-if="item.groups !== null">• {{ tr(`${item.groups} กลุ่ม`, `${item.groups} groups`) }}</span>
                  <span v-if="item.teachers !== null">• {{ tr(`${item.teachers} ครู`, `${item.teachers} teachers`) }}</span>
                  <span v-if="item.rooms !== null">• {{ tr(`${item.rooms} ห้อง`, `${item.rooms} rooms`) }}</span>
                </p>
              </div>

              <div class="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  class="btn-ghost min-h-8 rounded-lg px-3 py-1 text-xs"
                  :disabled="Boolean(busyId)"
                  @click="handleLoadSaved(item)"
                >
                  <Loader2 v-if="busyId === `load-${item.id}`" class="size-3.5 animate-spin text-primary-700" />
                  <FolderOpen v-else class="size-3.5 text-primary-700" />
                  <span>{{ tr('เปิดใช้งาน', 'Open') }}</span>
                </button>
                <button
                  type="button"
                  class="btn-ghost min-h-8 rounded-lg px-2 py-1 text-xs"
                  :disabled="Boolean(busyId)"
                  :title="tr('ดาวน์โหลดเป็นไฟล์ .json', 'Export as .json')"
                  :aria-label="tr('ดาวน์โหลดชุดข้อมูลเป็นไฟล์ JSON', 'Export dataset JSON')"
                  @click="handleExportSavedJson(item)"
                >
                  <Loader2 v-if="busyId === `export-${item.id}`" class="size-3.5 animate-spin" />
                  <Download v-else class="size-3.5" />
                </button>
                <button
                  type="button"
                  class="inline-flex min-h-8 cursor-pointer items-center justify-center rounded-lg border border-transparent px-2 py-1 text-slate-400 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                  :disabled="Boolean(busyId)"
                  :title="tr('ลบชุดข้อมูลนี้', 'Delete saved dataset')"
                  :aria-label="tr('ลบชุดข้อมูลนี้', 'Delete saved dataset')"
                  @click="handleDeleteSaved(item)"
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
