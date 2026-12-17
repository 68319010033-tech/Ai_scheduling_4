<script setup>
import { ref } from 'vue'
import { Download, HardDriveUpload } from 'lucide-vue-next'
import { triggerBlobDownload } from '../lib/csv'
import { tr } from '../lib/preferences'
import { useWorkspaceStore } from '../stores/workspace'

const ws = useWorkspaceStore()
const fileInput = ref(null)
const modalRef = ref(null)

function handleExportJson() {
  const payload = ws.exportWorkspacePayload()
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8;',
  })
  const stamp = new Date().toISOString().slice(0, 10)
  triggerBlobDownload(blob, `ai-scheduling-backup-${stamp}.json`)
}

function openFilePicker() {
  fileInput.value?.click()
}

async function handleFileSelected(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return

  try {
    const text = await file.text()
    const parsed = JSON.parse(text)
    const ok = await modalRef.value?.ask(
      tr(
        `ต้องการกู้คืนข้อมูลทั้งหมดจากไฟล์ "${file.name}" หรือไม่? ข้อมูลปัจจุบันในพื้นที่ทำงานจะถูกแทนที่`,
        `Restore entire workspace from "${file.name}"? Current workspace datasets and settings will be replaced.`,
      ),
      tr('กู้คืนข้อมูล', 'Restore Backup'),
      { title: tr('ยืนยันการกู้คืน Workspace JSON', 'Confirm Workspace Restore') },
    )
    if (!ok) return
    ws.importWorkspacePayload(parsed)
    await modalRef.value?.notify(
      tr('กู้คืนข้อมูล Workspace สำเร็จเรียบร้อยแล้ว', 'Workspace backup restored successfully.'),
      { title: tr('กู้คืนสำเร็จ', 'Restore Complete'), tone: 'primary' },
    )
  } catch {
    await modalRef.value?.notify(
      tr(
        'ไม่สามารถอ่านไฟล์สำรองข้อมูลได้ กรุณาตรวจสอบว่าเป็นไฟล์ JSON ที่ส่งออกจากระบบนี้',
        'Could not read backup file. Please choose a valid workspace JSON exported from this app.',
      ),
      { title: tr('ไฟล์ไม่ถูกต้อง', 'Invalid Backup File'), tone: 'error' },
    )
  }
}
</script>

<template>
  <section class="card">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <p class="section-label">{{ tr('สำรองและกู้คืนข้อมูล', 'WORKSPACE BACKUP') }}</p>
        <h2 class="mt-0.5 text-base font-bold">
          {{ tr('บันทึกหรือกู้คืนพื้นที่ทำงานทั้งหมดเป็นไฟล์ JSON', 'Export or Restore Full Workspace JSON') }}
        </h2>
        <p class="mt-0.5 text-xs text-slate-600">
          {{
            tr(
              'เก็บครบทั้ง 7 ตาราง CSV, กฎที่ตั้งค่า, ข้อจำกัดกำหนดเอง, ค่า Seed และตารางเรียนล่าสุดไว้ในไฟล์เดียว',
              'Bundles all 7 CSV tables, rule settings, custom constraints, seed, and latest schedule into one portable JSON file.',
            )
          }}
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <button type="button" class="btn-ghost" @click="handleExportJson">
          <Download class="size-4" />
          <span>{{ tr('สำรองข้อมูล (.json)', 'Export Backup (.json)') }}</span>
        </button>
        <button type="button" class="btn-ghost" @click="openFilePicker">
          <HardDriveUpload class="size-4" />
          <span>{{ tr('กู้คืนจากไฟล์ (.json)', 'Restore (.json)') }}</span>
        </button>
        <input
          ref="fileInput"
          type="file"
          accept=".json,application/json"
          class="hidden"
          @change="handleFileSelected"
        />
      </div>
    </div>

    <ActionModal ref="modalRef" />
  </section>
</template>
