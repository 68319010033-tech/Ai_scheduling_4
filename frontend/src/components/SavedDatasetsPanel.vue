<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import {
  BookmarkPlus,
  CheckCircle2,
  Cloud,
  Download,
  FolderClock,
  FolderOpen,
  HardDriveUpload,
  Loader2,
  Trash2,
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
const modalRef = ref(null)

const datasetName = ref('')
const saving = ref(false)
const busyId = ref('')
const savedNotice = ref(null) // { name, cloud } | null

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
          <p class="section-label">{{ tr('บันทึกชุดข้อมูล 7 ตาราง', 'SAVED DATASETS') }}</p>
          <h2 class="mt-0.5 text-base font-bold">
            {{ tr('ต้องการบันทึกชุดข้อมูลนี้ไว้หรือไม่?', 'Save & Reuse Cleaned Datasets') }}
          </h2>
          <p class="mt-0.5 text-xs text-slate-600">
            {{
              tr(
                'บันทึกเพื่อนำกลับมาใช้งานโดยไม่ต้องอัปโหลดใหม่ เก็บครบทั้ง 7 ตารางที่ทำความสะอาดแล้ว (สามารถข้ามขั้นตอนนี้ได้)',
                'Save all 7 cleaned tables for instant reuse without re-uploading (you can skip this step).',
              )
            }}
          </p>
        </div>
      </div>

      <!-- Portable JSON Export / Import (mirrors SavedSchedulesPanel) -->
      <div class="flex flex-wrap items-center gap-2">
        <button
          v-if="ws.loadedDatasetCount > 0"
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

    <!-- Save Current Cleaned Dataset Form -->
    <form
      v-if="ws.isReadyToGenerate"
      class="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/45 p-3"
      @submit.prevent="handleSaveCurrent"
    >
      <input
        ref="nameInputRef"
        v-model="datasetName"
        type="text"
        class="min-w-[220px] flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
        :placeholder="
          tr(
            'ตั้งชื่อชุดข้อมูล (เช่น ภาคเรียนที่ 1 ปีการศึกษา 2569)',
            'Name this dataset (e.g. Semester 1 / 2026)',
          )
        "
      />
      <button type="submit" class="btn min-h-9 rounded-xl px-4 py-2 text-xs" :disabled="saving">
        <Loader2 v-if="saving" class="size-4 animate-spin" />
        <BookmarkPlus v-else class="size-4" />
        <span>{{ tr('บันทึกชุดข้อมูลนี้', 'Save Dataset') }}</span>
      </button>
    </form>

    <div
      v-if="savedNotice"
      role="status"
      class="mt-2.5 flex items-center gap-1.5 text-xs font-semibold text-primary-700"
    >
      <CheckCircle2 class="size-4 shrink-0" />
      <span>
        {{
          savedNotice.cloud
            ? tr(`บันทึกชุดข้อมูล "${savedNotice.name}" ขึ้นคลาวด์เรียบร้อยแล้ว`, `Saved "${savedNotice.name}" to cloud.`)
            : tr(`บันทึกชุดข้อมูล "${savedNotice.name}" ลงในเครื่องเรียบร้อยแล้ว`, `Saved "${savedNotice.name}" locally.`)
        }}
      </span>
    </div>

    <!-- Saved Datasets List -->
    <div class="mt-4">
      <div class="flex items-center justify-between gap-2">
        <p class="text-xs font-bold text-slate-700">
          {{
            tr(
              `ชุดข้อมูลที่บันทึกไว้ (${savedItems.length})`,
              `Saved Datasets (${savedItems.length})`,
            )
          }}
        </p>
      </div>

      <div
        v-if="savedItems.length === 0"
        class="mt-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-5 text-center text-xs text-slate-500"
      >
        {{
          tr(
            'ยังไม่มีชุดข้อมูลที่บันทึกไว้ — ตั้งชื่อด้านบนแล้วกด "บันทึกชุดข้อมูลนี้" หรือเปิดจากไฟล์ .json ที่เคยบันทึกไว้',
            'No saved datasets yet — name your dataset above and click "Save Dataset", or open a saved .json file.',
          )
        }}
      </div>

      <div v-else class="mt-2.5 grid gap-2.5 md:grid-cols-2 lg:grid-cols-3">
        <div
          v-for="item in savedItems"
          :key="`${item.source}-${item.id}`"
          class="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 transition-colors hover:border-emerald-300"
        >
          <div class="min-w-0">
            <p class="truncate text-sm font-bold text-slate-800" :title="item.name">
              {{ item.name }}
            </p>
            <p class="mt-0.5 text-[11px] text-slate-500">
              {{ formatSavedTime(item.savedAt) }}
            </p>
            <div class="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
              <span
                class="inline-flex items-center gap-1 rounded-full px-2 py-0.5"
                :class="item.source === 'cloud' ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-700'"
              >
                <Cloud v-if="item.source === 'cloud'" class="size-3" />
                <span>{{ item.source === 'cloud' ? tr('คลาวด์', 'Cloud') : tr('ในเครื่อง', 'Local') }}</span>
              </span>
              <span v-if="item.groups !== null" class="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">
                {{ tr(`${item.groups} กลุ่ม`, `${item.groups} groups`) }}
              </span>
              <span v-if="item.teachers !== null" class="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">
                {{ tr(`${item.teachers} ครู`, `${item.teachers} teachers`) }}
              </span>
              <span v-if="item.rooms !== null" class="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">
                {{ tr(`${item.rooms} ห้อง`, `${item.rooms} rooms`) }}
              </span>
            </div>
          </div>

          <div class="flex items-center justify-between gap-1.5 border-t border-slate-100 pt-2.5">
            <button
              type="button"
              class="btn-ghost min-h-8 flex-1 rounded-lg px-2.5 py-1 text-xs"
              :disabled="Boolean(busyId)"
              @click="handleLoadSaved(item)"
            >
              <Loader2 v-if="busyId === `load-${item.id}`" class="size-3.5 animate-spin text-primary-700" />
              <FolderOpen v-else class="size-3.5 text-primary-700" />
              <span>{{ tr('เปิดใช้งาน', 'Open') }}</span>
            </button>
            <button
              type="button"
              class="btn-ghost min-h-8 rounded-lg px-2.5 py-1 text-xs"
              :disabled="Boolean(busyId)"
              :title="tr('ดาวน์โหลดชุดข้อมูลนี้เป็นไฟล์ .json', 'Download this dataset as .json')"
              :aria-label="tr('ดาวน์โหลดชุดข้อมูลเป็นไฟล์ JSON', 'Download dataset JSON')"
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
        </div>
      </div>
    </div>

    <ActionModal ref="modalRef" />
  </section>
</template>
