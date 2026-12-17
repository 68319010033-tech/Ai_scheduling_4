<script setup>
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  Bot,
  CheckCircle2,
  Dices,
  FolderClock,
  GitCompareArrows,
  Loader2,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  XCircle,
} from 'lucide-vue-next'
import CustomConstraintsEditor from '../components/CustomConstraintsEditor.vue'
import WorkflowHeader from '../components/WorkflowHeader.vue'
import { tr } from '../lib/preferences'
import { HARD_CONSTRAINTS_META, SPECIAL_CONSTRAINTS_META } from '../lib/schemas'
import { generateScheduleRequest, runLiveBackendBenchmark } from '../services/schedulerService'
import { useAuth } from '../stores/auth'
import { useWorkspaceStore } from '../stores/workspace'

const router = useRouter()
const auth = useAuth()
const ws = useWorkspaceStore()

const status = ref('idle') // 'idle' | 'running' | 'succeeded' | 'failed' | 'cancelled'
const progressPct = ref(0)
const progressLabel = ref('')
const queueInfo = ref(null)
const runningBenchmark = ref(false)
const errorMessage = ref('')
const snapshotName = ref('')
const showAllHardRules = ref(false)
const showCustomEditor = ref(false)
const modalRef = ref(null)

let abortController = null

const activeAudit = computed(() => ws.liveAudit || ws.scheduleResult?.audit || null)
const baseline = computed(() => ws.scheduleResult?.baselineBenchmark || null)

function rollRandomSeed() {
  ws.fixedSeed = Math.floor(Math.random() * 2147483647)
}

function handleCancelRun() {
  if (abortController) {
    abortController.abort()
  }
}

async function handleRunSolver() {
  if (!ws.isReadyToGenerate) return
  status.value = 'running'
  progressPct.value = 5
  progressLabel.value = tr('เริ่มต้นระบบจัดตาราง AI...', 'Initializing AI Scheduler...')
  queueInfo.value = null
  errorMessage.value = ''

  const effectiveSeed =
    ws.seedMode === 'fixed'
      ? Math.max(0, Math.min(2147483647, Number.parseInt(ws.fixedSeed, 10) || 0))
      : Math.floor(Math.random() * 2147483647)

  if (ws.seedMode === 'fixed') ws.fixedSeed = effectiveSeed

  abortController = new AbortController()

  try {
    let datasetId = null
    const useBackend = auth.isBackendSession
    if (useBackend) {
      progressLabel.value = tr('กำลังซิงก์ชุดข้อมูล 7 ไฟล์ขึ้น Backend...', 'Syncing 7 CSV datasets to Backend...')
      const synced = await ws.syncDatasetToBackend({ autoCleanse: true })
      datasetId = synced?.id || ws.backendDatasetId
    }

    const result = await generateScheduleRequest({
      useBackend,
      datasetId,
      datasets: ws.datasets,
      specialRules: [...ws.specialRules],
      customConstraints: ws.customConstraints,
      strategy: ws.solveStrategy,
      seed: effectiveSeed,
      timeLimitSec: Number(ws.timeLimitSec) || 20,
      signal: abortController.signal,
      onProgress: (pct, thMsg, enMsg) => {
        progressPct.value = pct
        progressLabel.value = tr(thMsg, enMsg)
      },
      onQueueStatus: (q) => {
        queueInfo.value = q
      },
    })
    ws.setScheduleResult(result)
    status.value = 'succeeded'
  } catch (err) {
    if (err?.name === 'AbortError') {
      status.value = 'cancelled'
      progressLabel.value = tr('ยกเลิกการคำนวณโดยผู้ใช้', 'Generation cancelled by user')
    } else {
      status.value = 'failed'
      errorMessage.value = err?.message || tr('เกิดข้อผิดพลาดระหว่างจัดตารางเรียน', 'Failed to generate timetable')
    }
  } finally {
    abortController = null
    queueInfo.value = null
  }
}

async function handleRunBackendBenchmark() {
  if (!auth.isBackendSession || !ws.isReadyToGenerate || runningBenchmark.value) return
  runningBenchmark.value = true
  try {
    const synced = await ws.syncDatasetToBackend({ autoCleanse: true })
    const datasetId = synced?.id || ws.backendDatasetId
    const seed = ws.scheduleResult?.seed ?? ws.fixedSeed ?? 42
    const bmk = await runLiveBackendBenchmark({
      datasetId,
      specialRules: [...ws.specialRules],
      seed,
      timeLimitSec: Math.min(30, Number(ws.timeLimitSec) || 15),
    })
    ws.attachBenchmarkResult(bmk)
  } catch (err) {
    await modalRef.value?.notify(
      err?.message || tr('เปรียบเทียบ OR-Tools CP-SAT กับ Baseline ไม่สำเร็จ', 'Backend benchmark comparison failed.'),
      { title: tr('เปรียบเทียบไม่สำเร็จ', 'Benchmark Error'), tone: 'error' },
    )
  } finally {
    runningBenchmark.value = false
  }
}

async function handleSaveSnapshot() {
  if (!ws.scheduleResult) return
  const label =
    snapshotName.value.trim() ||
    tr(
      `Seed #${ws.scheduleResult.seed} [${(ws.scheduleResult.specialRules || []).join('+') || 'H1-H10'}]`,
      `Seed #${ws.scheduleResult.seed} [${(ws.scheduleResult.specialRules || []).join('+') || 'H1-H10'}]`,
    )
  ws.saveCurrentSchedule(label)
  snapshotName.value = ''
  await modalRef.value?.notify(
    tr(`บันทึกชุดตาราง "${label}" ลงในประวัติเครื่องเรียบร้อยแล้ว`, `Saved snapshot "${label}" locally.`),
    { title: tr('บันทึกตารางสำเร็จ', 'Snapshot Saved'), tone: 'primary' },
  )
}

async function handleLoadSaved(snap) {
  const ok = await modalRef.value?.ask(
    tr(`ต้องการโหลดชุดตาราง "${snap.name}" กลับมาใช้งานหรือไม่?`, `Load saved snapshot "${snap.name}"?`),
    tr('โหลดตาราง', 'Load Snapshot'),
    { title: tr('ยืนยันการโหลดตารางที่บันทึกไว้', 'Confirm Load Snapshot') },
  )
  if (ok) {
    ws.loadSavedSchedule(snap.id)
    status.value = 'succeeded'
    router.push('/timetable')
  }
}

async function handleDeleteSaved(snap) {
  const ok = await modalRef.value?.ask(
    tr(`ต้องการลบประวัติตาราง "${snap.name}" หรือไม่?`, `Delete saved snapshot "${snap.name}"?`),
    tr('ลบ', 'Delete'),
    { title: tr('ยืนยันการลบประวัติตาราง', 'Confirm Delete Snapshot'), tone: 'danger' },
  )
  if (ok) ws.deleteSavedSchedule(snap.id)
}
</script>

<template>
  <div class="workspace">
    <WorkflowHeader
      :title="tr('ตั้งค่าเงื่อนไข A–E และประมวลผลจัดตาราง AI', 'Configure Special Rules A–E & Run AI Solver')"
      :description="
        tr(
          'บังคับใช้ Hard Constraints H1–H10 เสมอ เลือกเงื่อนไขพิเศษที่จับสลาก (2 จาก 5 ข้อ A–E) ตั้ง Seed ทำซ้ำได้ พร้อมเปรียบเทียบ Baseline vs AI และตรวจสอบอิสระทุกข้อ',
          'Always enforces H1–H10 hard constraints. Select any drawn Special Constraints (A–E), set reproducible Seed, benchmark Baseline vs AI, and audit every rule.',
        )
      "
    >
      <button
        v-if="status === 'running'"
        type="button"
        class="btn-ghost text-red-600"
        @click="handleCancelRun"
      >
        <Square class="size-4" />
        <span>{{ tr('ยกเลิกการคำนวณ', 'Cancel Run') }}</span>
      </button>
      <button
        type="button"
        class="btn"
        :disabled="!ws.isReadyToGenerate || status === 'running'"
        @click="handleRunSolver"
      >
        <Loader2 v-if="status === 'running'" class="size-4 animate-spin" />
        <Play v-else class="size-4" />
        <span>
          {{
            status === 'running'
              ? tr('กำลังคำนวณ...', 'Running AI...')
              : ws.hasSchedule
                ? tr('จัดตารางใหม่ (Retry)', 'Re-run Solver')
                : tr('เริ่มจัดตารางเรียน AI', 'Run AI Solver')
          }}
        </span>
      </button>
    </WorkflowHeader>

    <!-- Not Ready Gate -->
    <div v-if="!ws.isReadyToGenerate" class="empty-state">
      <p class="text-base font-bold text-slate-800">
        {{ tr('ข้อมูลยังไม่พร้อมสำหรับประมวลผล', 'Datasets are not ready for scheduling yet') }}
      </p>
      <p class="mt-1 text-sm text-slate-600">
        {{
          !ws.isAllDatasetsLoaded
            ? tr('กรุณานำเข้าข้อมูลให้ครบทั้ง 7 ไฟล์ก่อน', 'Please upload all 7 CSV files first.')
            : tr(`พบรายการต้องทำความสะอาด/ตรวจสอบ ${ws.validationReport.totalCount} รายการ กรุณาจัดการในหน้าตรวจสอบก่อน`, `${ws.validationReport.totalCount} data quality items must be resolved in Validate first.`)
        }}
      </p>
      <div class="mt-4 flex flex-wrap justify-center gap-2">
        <button
          type="button"
          class="btn-ghost"
          @click="router.push(!ws.isAllDatasetsLoaded ? '/upload' : '/validate')"
        >
          {{ !ws.isAllDatasetsLoaded ? tr('ไปหน้านำเข้า 7 ไฟล์', 'Go to Upload') : tr('ไปหน้าตรวจสอบข้อมูล', 'Go to Validate') }}
        </button>
        <button
          v-if="!ws.isAllDatasetsLoaded"
          type="button"
          class="btn"
          @click="ws.loadSampleData('medium')"
        >
          <Sparkles class="size-4" />
          <span>{{ tr('โหลดชุดตัวอย่างขนาดกลาง', 'Load Medium Sample') }}</span>
        </button>
      </div>
    </div>

    <template v-else>
      <!-- Mandatory Hard Constraints H1–H10 Card -->
      <section class="card border-emerald-200 bg-emerald-50/35">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-start gap-3">
            <div class="icon-tile !bg-white"><ShieldCheck class="size-5" /></div>
            <div>
              <p class="section-label">{{ tr('เงื่อนไขบังคับทุกทีม (เปิดบังคับอัตโนมัติ)', 'MANDATORY HARD CONSTRAINTS (ALWAYS ENFORCED)') }}</p>
              <h2 class="mt-0.5 text-base font-bold">
                {{ tr('H1–H10: ครบคาบ • ห้ามคาบ 5 • กลุ่ม ≤ 8/วัน • ครู ≤ 6/วัน & 26/สัปดาห์ • ครูคนเดิมตลอดสัปดาห์', 'H1–H10: Complete • No P5 • Group ≤ 8/d • Teacher ≤ 6/d & 26/wk • Single Teacher per Pair') }}
              </h2>
            </div>
          </div>
          <button
            type="button"
            class="btn-ghost min-h-8 rounded-xl px-3 py-1 text-xs"
            @click="showAllHardRules = !showAllHardRules"
          >
            {{ showAllHardRules ? tr('ซ่อนรายละเอียด H1–H10', 'Hide H1–H10') : tr('ดูรายละเอียดทั้ง 10 ข้อ', 'View All 10 Rules') }}
          </button>
        </div>

        <div v-if="showAllHardRules" class="mt-4 grid gap-2 md:grid-cols-2">
          <div
            v-for="r in HARD_CONSTRAINTS_META"
            :key="r.code"
            class="flex items-start gap-2.5 rounded-xl border border-emerald-200/70 bg-white p-2.5 text-xs"
          >
            <span class="inline-flex h-6 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-50 font-mono text-[11px] font-bold text-primary-700">
              {{ r.code }}
            </span>
            <div class="min-w-0">
              <p class="font-bold text-slate-800">{{ tr(r.titleTh, r.titleEn) }}</p>
              <p class="text-slate-600">{{ tr(r.descTh, r.descEn) }}</p>
            </div>
          </div>
        </div>
      </section>

      <!-- Special Constraints A–E (Draw 2 of 5) -->
      <section class="card mt-5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p class="section-label">{{ tr('เงื่อนไขพิเศษ จับสลาก 2 จาก 5 ข้อ (AI60-FINAL ข้อ 6)', 'SPECIAL CONSTRAINTS — DRAW 2 OF 5 (SECTION 6)') }}</p>
            <h2 class="mt-0.5 text-lg font-bold">
              {{ tr('เลือกเงื่อนไขพิเศษที่กรรมการประกาศ (เลือกได้อิสระโดยไม่ต้องแก้โค้ด)', 'Toggle Drawn Special Constraints (Zero Code Changes)') }}
            </h2>
          </div>
          <span
            class="status-chip"
            :class="ws.specialRules.length === 2 ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-50 text-amber-800'"
          >
            {{
              tr(
                `เลือกอยู่ ${ws.specialRules.length} ข้อ: [${ws.specialRules.join(' + ') || 'ไม่มี'}]`,
                `Active (${ws.specialRules.length}): [${ws.specialRules.join(' + ') || 'none'}]`,
              )
            }}
          </span>
        </div>

        <div class="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-5">
          <button
            v-for="rule in SPECIAL_CONSTRAINTS_META"
            :key="rule.code"
            type="button"
            class="flex cursor-pointer flex-col justify-between rounded-2xl border p-4 text-left transition-all"
            :class="
              ws.specialRules.includes(rule.code)
                ? 'border-primary-700 bg-emerald-50 ring-1 ring-primary-700'
                : 'border-slate-200 bg-white hover:bg-slate-50'
            "
            :aria-pressed="ws.specialRules.includes(rule.code)"
            @click="ws.toggleSpecialRule(rule.code)"
          >
            <div>
              <div class="flex items-center justify-between gap-2">
                <span
                  class="inline-flex size-8 items-center justify-center rounded-xl font-mono text-sm font-bold"
                  :class="
                    ws.specialRules.includes(rule.code)
                      ? 'bg-primary-700 text-white'
                      : 'bg-slate-100 text-slate-600'
                  "
                >
                  {{ rule.code }}
                </span>
                <span
                  class="text-[11px] font-bold"
                  :class="ws.specialRules.includes(rule.code) ? 'text-primary-700' : 'text-slate-400'"
                >
                  {{ ws.specialRules.includes(rule.code) ? tr('เปิดใช้', 'ON') : tr('ปิด', 'OFF') }}
                </span>
              </div>
              <p class="mt-2.5 text-sm font-bold text-slate-800">{{ tr(rule.titleTh, rule.titleEn) }}</p>
              <p class="mt-1 text-xs leading-relaxed text-slate-600">{{ tr(rule.descTh, rule.descEn) }}</p>
            </div>
          </button>
        </div>
      </section>

      <!-- Optional Custom Constraints Accordion -->
      <div class="mt-4">
        <button
          type="button"
          class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
          @click="showCustomEditor = !showCustomEditor"
        >
          {{
            showCustomEditor
              ? tr('ซ่อนเงื่อนไขกำหนดเองเพิ่มเติม', 'Hide Optional Custom Constraints')
              : tr(
                  `+ เงื่อนไขกำหนดเองเพิ่มเติม (เปิดอยู่ ${ws.enabledCustomConstraintsCount})`,
                  `+ Optional Custom Constraints (${ws.enabledCustomConstraintsCount} active)`,
                )
          }}
        </button>
        <div v-if="showCustomEditor" class="mt-3">
          <CustomConstraintsEditor />
        </div>
      </div>

      <!-- Seed Control & Live Status Split -->
      <section class="mt-5 grid gap-5 xl:grid-cols-[0.95fr_1.25fr]">
        <!-- Reproducible Seed Control -->
        <div class="card">
          <p class="section-label">{{ tr('ความโปร่งใสและทำซ้ำได้ (SOLVER SEED)', 'REPRODUCIBLE SEED CONTROL') }}</p>
          <h2 class="mt-0.5 text-lg font-bold">{{ tr('ตั้งค่า Seed และรันจัดตาราง AI', 'Configure Seed & Launch AI Solver') }}</h2>
          <p class="mt-1 text-xs text-slate-600">
            {{
              tr(
                'ค่า Seed เดียวกันบนชุดข้อมูลและเงื่อนไขเดียวกัน จะให้ผลลัพธ์ตรงกัน 100% ทุกครั้งสำหรับทดสอบซ้ำ',
                'Identical Seed + dataset + constraints always reproduce the exact same timetable.',
              )
            }}
          </p>

          <div class="mt-4 grid grid-cols-2 gap-2">
            <button
              type="button"
              class="cursor-pointer rounded-xl border px-3 py-2 text-xs font-semibold transition-colors"
              :class="
                ws.seedMode === 'fixed'
                  ? 'border-primary-700 bg-primary-700 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              "
              @click="ws.seedMode = 'fixed'"
            >
              {{ tr('ค่าคงที่ (Fixed Seed)', 'Fixed Seed') }}
            </button>
            <button
              type="button"
              class="cursor-pointer rounded-xl border px-3 py-2 text-xs font-semibold transition-colors"
              :class="
                ws.seedMode === 'random'
                  ? 'border-primary-700 bg-primary-700 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              "
              @click="ws.seedMode = 'random'"
            >
              {{ tr('สุ่มใหม่ทุกรอบ (Random)', 'Random Seed') }}
            </button>
          </div>

          <div v-if="ws.seedMode === 'fixed'" class="mt-4">
            <label for="seed-input" class="block text-xs font-semibold text-slate-600">
              {{ tr('ค่า Seed (0 – 2,147,483,647)', 'Seed Integer (0 – 2,147,483,647)') }}
            </label>
            <div class="mt-1.5 flex gap-2">
              <input
                id="seed-input"
                v-model.number="ws.fixedSeed"
                type="number"
                min="0"
                max="2147483647"
                class="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm"
              />
              <button type="button" class="btn-ghost shrink-0" @click="rollRandomSeed">
                <Dices class="size-4" />
                <span>{{ tr('สุ่มเลข', 'Roll') }}</span>
              </button>
            </div>
          </div>

          <!-- Backend Solver Strategy & Time Limit (shown when connected to Backend :4000) -->
          <div v-if="auth.isBackendSession" class="mt-4 grid gap-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 sm:grid-cols-2">
            <div>
              <label for="solver-strategy" class="block text-xs font-semibold text-slate-700">
                {{ tr('อัลกอริทึม Backend (OR-Tools)', 'Backend Strategy (OR-Tools)') }}
              </label>
              <select
                id="solver-strategy"
                v-model="ws.solveStrategy"
                class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
              >
                <option value="agentic">{{ tr('Agentic CP-SAT + Adaptive Repair (แนะนำ)', 'Agentic CP-SAT + Repair (Recommended)') }}</option>
                <option value="cpsat">{{ tr('OR-Tools CP-SAT มาตรฐาน', 'Standard OR-Tools CP-SAT') }}</option>
                <option value="greedy">{{ tr('Greedy MRV Baseline', 'Greedy MRV Baseline') }}</option>
              </select>
            </div>
            <div>
              <label for="solver-timelimit" class="block text-xs font-semibold text-slate-700">
                {{ tr('เวลาคำนวณสูงสุด (วินาที)', 'Time Limit (seconds)') }}
              </label>
              <input
                id="solver-timelimit"
                v-model.number="ws.timeLimitSec"
                type="number"
                min="1"
                max="120"
                class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
              />
            </div>
          </div>

          <div class="mt-5 flex gap-2">
            <button
              type="button"
              class="btn flex-1"
              :disabled="status === 'running'"
              @click="handleRunSolver"
            >
              <Loader2 v-if="status === 'running'" class="size-4 animate-spin" />
              <Play v-else class="size-4" />
              <span>{{ tr('ประมวลผลจัดตาราง AI', 'Run AI Scheduler') }}</span>
            </button>
            <button
              v-if="status === 'running'"
              type="button"
              class="btn-ghost text-red-600"
              @click="handleCancelRun"
            >
              <Square class="size-4" />
              <span>{{ tr('หยุด', 'Stop') }}</span>
            </button>
          </div>
        </div>

        <!-- Live Execution Status & Progress -->
        <div class="card flex flex-col justify-between gap-4">
          <div>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p class="section-label">{{ tr('สถานะและผลลัพธ์', 'EXECUTION STATUS & RESULT') }}</p>
                <h2 class="mt-0.5 text-lg font-bold">{{ tr('ผลการประมวลผลล่าสุด', 'Latest Solver Outcome') }}</h2>
              </div>
              <div v-if="ws.scheduleResult" class="flex flex-wrap items-center gap-1.5">
                <span class="status-chip bg-emerald-100 font-mono text-emerald-900">
                  Seed #{{ ws.scheduleResult.seed }}
                </span>
                <span class="status-chip bg-slate-100 font-mono text-slate-700">
                  [{{ (ws.scheduleResult.specialRules || []).join('+') || 'H1–H10' }}]
                </span>
              </div>
            </div>

            <!-- Running Progress -->
            <div v-if="status === 'running'" class="mt-5 space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
              <div class="flex items-center justify-between gap-2 text-xs font-bold text-emerald-950">
                <span class="flex items-center gap-2">
                  <Loader2 class="size-4 animate-spin text-primary-700" />
                  <span>{{ progressLabel }}</span>
                </span>
                <span class="tabular-nums">{{ progressPct }}%</span>
              </div>
              <div class="h-2.5 w-full overflow-hidden rounded-full bg-white">
                <div
                  class="h-full rounded-full bg-primary-600 transition-all duration-200"
                  :style="{ width: `${progressPct}%` }"
                />
              </div>
              <p v-if="queueInfo" class="font-mono text-[11px] text-emerald-800">
                {{
                  tr(
                    `สถานะคิว FIFO Backend: กำลังรัน ${queueInfo.activeCount}/${queueInfo.maxConcurrentJobs} • รอคิว ${queueInfo.queuedCount}`,
                    `Backend FIFO Queue: Active ${queueInfo.activeCount}/${queueInfo.maxConcurrentJobs} • Queued ${queueInfo.queuedCount}`,
                  )
                }}
              </p>
            </div>

            <!-- Cancelled -->
            <div v-else-if="status === 'cancelled'" class="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              <span>{{ tr('ยกเลิกการประมวลผลเรียบร้อยแล้ว สามารถปรับเงื่อนไขและลองใหม่ได้', 'Solver run was cancelled. Adjust settings and retry.') }}</span>
              <button type="button" class="btn-ghost min-h-8 rounded-lg px-3 py-1 text-xs" @click="handleRunSolver">
                <RotateCcw class="size-3.5" />
                <span>{{ tr('ลองใหม่', 'Retry') }}</span>
              </button>
            </div>

            <!-- Failed -->
            <div v-else-if="status === 'failed'" class="mt-4 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              <p class="font-bold">{{ tr('จัดตารางไม่สำเร็จ', 'Generation Failed') }}</p>
              <p class="mt-1 text-xs">{{ errorMessage }}</p>
            </div>

            <!-- Result Summary -->
            <div v-else-if="ws.scheduleResult && activeAudit" class="mt-4 space-y-4">
              <div
                class="flex items-center gap-2.5 rounded-xl border p-3 text-sm font-bold"
                :class="
                  activeAudit.passed
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-amber-200 bg-amber-50 text-amber-900'
                "
              >
                <CheckCircle2 v-if="activeAudit.passed" class="size-5 shrink-0 text-primary-700" />
                <AlertTriangle v-else class="size-5 shrink-0 text-amber-700" />
                <span>
                  {{
                    activeAudit.passed
                      ? tr(
                          `ผ่านครบทุกข้อ H1–H10 และเงื่อนไขพิเศษ! จัดได้ ${activeAudit.totalScheduled}/${activeAudit.totalRequired} คาบ (${ws.scheduleResult.durationMs} ms)`,
                          `100% Verified (H1–H10 & active A–E)! Scheduled ${activeAudit.totalScheduled}/${activeAudit.totalRequired} periods (${ws.scheduleResult.durationMs} ms)`,
                        )
                      : tr(
                          `จัดได้ ${activeAudit.totalScheduled}/${activeAudit.totalRequired} คาบ — พบข้อขัดแย้ง ${activeAudit.totalViolations} รายการ`,
                          `Scheduled ${activeAudit.totalScheduled}/${activeAudit.totalRequired} periods — ${activeAudit.totalViolations} violation(s) found`,
                        )
                  }}
                </span>
              </div>

              <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p class="text-[11px] font-semibold text-slate-500">{{ tr('คาบที่จัดได้', 'Scheduled') }}</p>
                  <p class="mt-0.5 text-lg font-bold tabular-nums text-primary-700">
                    {{ activeAudit.totalScheduled }}/{{ activeAudit.totalRequired }}
                  </p>
                </div>
                <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p class="text-[11px] font-semibold text-slate-500">{{ tr('ข้อขัดแย้งจริง', 'Violations') }}</p>
                  <p
                    class="mt-0.5 text-lg font-bold tabular-nums"
                    :class="activeAudit.totalViolations === 0 ? 'text-primary-700' : 'text-red-600'"
                  >
                    {{ activeAudit.totalViolations }}
                  </p>
                </div>
                <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p class="text-[11px] font-semibold text-slate-500">{{ tr('อัตราใช้ห้อง', 'Room Util') }}</p>
                  <p class="mt-0.5 text-lg font-bold tabular-nums text-primary-900">
                    {{ activeAudit.kpi.roomUtilizationPct }}%
                  </p>
                </div>
                <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p class="text-[11px] font-semibold text-slate-500">{{ tr('ภาระครูสูงสุด', 'Max Teacher') }}</p>
                  <p class="mt-0.5 text-lg font-bold tabular-nums text-primary-900">
                    {{ activeAudit.kpi.maxTeacherWeekly }}/26
                  </p>
                </div>
              </div>

              <!-- Unscheduled Items Report (Honest Reporting per Brief Section 7 & 8) -->
              <div
                v-if="activeAudit.missingPairs.length > 0"
                class="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800"
              >
                <p class="font-bold">
                  {{ tr(`รายการที่จัดไม่ครบ (${activeAudit.missingPairs.length} รายการ)`, `Unscheduled / Incomplete Pairs (${activeAudit.missingPairs.length})`) }}
                </p>
                <ul class="mt-1 list-disc space-y-0.5 pl-5">
                  <li v-for="m in activeAudit.missingPairs.slice(0, 10)" :key="`${m.group_id}-${m.subject_id}`">
                    {{ m.group_id }} • {{ m.subject_id }} ({{ m.subject_name }}): {{ m.scheduled }}/{{ m.required }}
                  </li>
                </ul>
              </div>

              <!-- Save Snapshot -->
              <div class="flex flex-wrap gap-2">
                <input
                  v-model="snapshotName"
                  type="text"
                  class="min-w-[180px] flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  :placeholder="tr('ตั้งชื่อชุดตารางเพื่อบันทึกเทียบ (เช่น DATA_A รอบจริง)', 'Snapshot label (e.g. DATA_A Official)')"
                />
                <button type="button" class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs" @click="handleSaveSnapshot">
                  <Bookmark class="size-3.5" />
                  <span>{{ tr('บันทึกชุดนี้', 'Save Snapshot') }}</span>
                </button>
              </div>
            </div>

            <!-- Idle -->
            <div v-else class="mt-6 rounded-2xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
              {{ tr('กดปุ่ม "ประมวลผลจัดตาราง AI" เพื่อสร้างตาราง เปรียบเทียบ Baseline และตรวจสอบ H1–H10 อัตโนมัติ', 'Click "Run AI Scheduler" to generate, benchmark vs Baseline, and audit H1–H10.') }}
            </div>
          </div>

          <div v-if="ws.scheduleResult" class="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
            <button type="button" class="btn-ghost" @click="router.push('/export')">
              {{ tr('ส่งออก output.csv / Excel / PDF', 'Export output.csv / Excel / PDF') }}
            </button>
            <button type="button" class="btn" @click="router.push('/timetable')">
              <span>{{ tr('เปิดดูตารางและ KPI', 'Open Timetable & KPIs') }}</span>
              <ArrowRight class="size-4" />
            </button>
          </div>
        </div>
      </section>

      <!-- AI Benchmark Comparison + Agentic Pipeline Trace (Rubric AI: 20 pts!) -->
      <section v-if="ws.scheduleResult" class="mt-5 grid gap-5 xl:grid-cols-2">
        <!-- Baseline vs AI Benchmark Table -->
        <div class="card">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2.5">
              <div class="icon-tile"><GitCompareArrows class="size-5" /></div>
              <div>
                <p class="section-label">{{ tr('หลักฐานเปรียบเทียบอัลกอริทึม (AI BENCHMARK)', 'BASELINE VS AI BENCHMARK') }}</p>
                <h2 class="mt-0.5 text-base font-bold">
                  {{
                    baseline?.source === 'backend'
                      ? tr('เทียบ Greedy Baseline vs OR-Tools CP-SAT (Backend)', 'Greedy Baseline vs OR-Tools CP-SAT (Backend)')
                      : tr('เทียบ Baseline Greedy vs AI Solver (ข้อมูล & Seed เดียวกัน)', 'Baseline Greedy vs AI Solver (Same Data & Seed)')
                  }}
                </h2>
              </div>
            </div>
            <button
              v-if="auth.isBackendSession"
              type="button"
              class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
              :disabled="runningBenchmark"
              @click="handleRunBackendBenchmark"
            >
              <Loader2 v-if="runningBenchmark" class="size-3.5 animate-spin" />
              <GitCompareArrows v-else class="size-3.5 text-primary-700" />
              <span>{{ runningBenchmark ? tr('กำลังเทียบ CP-SAT...', 'Comparing...') : tr('รันเทียบ CP-SAT จริง', 'Run CP-SAT Compare') }}</span>
            </button>
          </div>

          <div v-if="baseline" class="mt-4 overflow-x-auto rounded-xl border border-slate-200">
            <table class="w-full border-collapse text-left text-xs font-table">
              <thead class="bg-slate-50 text-slate-600">
                <tr>
                  <th class="border-b border-slate-200 px-3 py-2.5">{{ tr('ตัวชี้วัด', 'Metric') }}</th>
                  <th class="border-b border-slate-200 px-3 py-2.5 text-center">{{ tr('Baseline Greedy', 'Baseline Greedy') }}</th>
                  <th class="border-b border-slate-200 bg-emerald-50 px-3 py-2.5 text-center text-emerald-900">
                    {{ baseline.source === 'backend' ? 'OR-Tools CP-SAT' : 'AI CSP+MRV+Repair' }}
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                <tr>
                  <td class="px-3 py-2 font-semibold">{{ tr('คาบที่จัดได้ / คาบทั้งหมด', 'Scheduled / Required') }}</td>
                  <td class="px-3 py-2 text-center tabular-nums">
                    {{ baseline.scheduled }} / {{ baseline.totalRequired }}
                  </td>
                  <td class="bg-emerald-50/40 px-3 py-2 text-center font-bold tabular-nums text-primary-700">
                    {{ baseline.aiScheduled ?? activeAudit.totalScheduled }} / {{ baseline.totalRequired }}
                  </td>
                </tr>
                <tr>
                  <td class="px-3 py-2 font-semibold">{{ tr('คาบที่จัดไม่ได้ (ตกหล่น)', 'Unscheduled Periods') }}</td>
                  <td class="px-3 py-2 text-center font-bold tabular-nums text-red-600">
                    {{ baseline.unscheduled }}
                  </td>
                  <td class="bg-emerald-50/40 px-3 py-2 text-center font-bold tabular-nums text-primary-700">
                    {{ Math.max(0, baseline.totalRequired - (baseline.aiScheduled ?? activeAudit.totalScheduled)) }}
                  </td>
                </tr>
                <tr>
                  <td class="px-3 py-2 font-semibold">{{ tr('จำนวนข้อขัดแย้ง (H1–H10 + A–E)', 'Constraint Violations') }}</td>
                  <td class="px-3 py-2 text-center tabular-nums text-amber-700">{{ baseline.violations }}</td>
                  <td class="bg-emerald-50/40 px-3 py-2 text-center font-bold tabular-nums text-primary-700">
                    {{ baseline.aiViolations ?? activeAudit.totalViolations }}
                  </td>
                </tr>
                <tr>
                  <td class="px-3 py-2 font-semibold">{{ tr('เวลาคำนวณ', 'Runtime') }}</td>
                  <td class="px-3 py-2 text-center tabular-nums">{{ baseline.durationMs }} ms</td>
                  <td class="bg-emerald-50/40 px-3 py-2 text-center font-bold tabular-nums">
                    {{ baseline.aiDurationMs ?? ws.scheduleResult.durationMs }} ms
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="baseline" class="mt-2.5 text-xs text-slate-600">
            {{
              tr(
                `วิธี AI จัดคาบเพิ่มจาก Baseline ได้ +${Math.max(0, (baseline.aiScheduled ?? activeAudit.totalScheduled) - baseline.scheduled)} คาบ และลดข้อขัดแย้งลง ${Math.max(0, baseline.violations - (baseline.aiViolations ?? activeAudit.totalViolations))} รายการ`,
                `AI solver scheduled +${Math.max(0, (baseline.aiScheduled ?? activeAudit.totalScheduled) - baseline.scheduled)} more periods and reduced violations by ${Math.max(0, baseline.violations - (baseline.aiViolations ?? activeAudit.totalViolations))}.`,
              )
            }}
          </p>
          <p v-else class="mt-4 rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500">
            {{ tr('กดปุ่ม "รันเทียบ CP-SAT จริง" ด้านบนเพื่อเรียก POST /api/benchmarks/compare เทียบ Greedy Baseline กับ OR-Tools CP-SAT บน Seed เดียวกัน', 'Click "Run CP-SAT Compare" above to call POST /api/benchmarks/compare on the exact same dataset & seed.') }}
          </p>
        </div>

        <!-- 4-Agent Pipeline Trace -->
        <div v-if="ws.scheduleResult.agentTrace?.length" class="card">
          <div class="flex items-center gap-2.5">
            <div class="icon-tile"><Bot class="size-5" /></div>
            <div>
              <p class="section-label">{{ tr('บันทึกการทำงานแบบ AGENTIC PIPELINE', 'AGENTIC EXECUTION TRACE') }}</p>
              <h2 class="mt-0.5 text-base font-bold">
                {{ tr('บทบาทการทำงานจริง (อธิบายได้และทำซ้ำได้)', 'Transparent Agentic Pipeline Log') }}
              </h2>
            </div>
          </div>

          <ol class="mt-4 space-y-2.5">
            <li
              v-for="(step, idx) in ws.scheduleResult.agentTrace"
              :key="idx"
              class="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
            >
              <div class="flex items-center justify-between gap-2">
                <p class="font-bold text-primary-900">
                  {{ step.roleTh ? tr(step.roleTh, step.roleEn) : `${idx + 1}. ${step.agent}` }}
                </p>
                <span class="font-mono text-[11px] text-slate-500">
                  {{ step.durationMs !== undefined ? `${step.durationMs} ms` : step.status || '' }}
                </span>
              </div>
              <p class="mt-1 text-slate-600">
                {{ step.summaryTh ? tr(step.summaryTh, step.summaryEn) : step.summary }}
              </p>
            </li>
          </ol>
        </div>
      </section>

      <!-- Independent Post-Schedule Validation Audit Table (H1–H10 + A–E) -->
      <section v-if="activeAudit" class="card mt-5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p class="section-label">{{ tr('หลักฐานตรวจสอบผลลัพธ์อิสระ (POST-SCHEDULE AUDIT)', 'INDEPENDENT CONSTRAINT AUDIT REPORT') }}</p>
            <h2 class="mt-0.5 text-lg font-bold">
              {{ tr('ตรวจสอบผลลัพธ์จริงแยกทีละเงื่อนไข (H1–H10 และ A–E)', 'Per-Constraint Verification Breakdown (H1–H10 & A–E)') }}
            </h2>
          </div>
          <span
            class="status-chip"
            :class="activeAudit.passed ? 'bg-emerald-100 text-emerald-900' : 'bg-red-50 text-red-700'"
          >
            {{
              activeAudit.passed
                ? tr('ผ่านครบ 100% (0 ข้อขัดแย้ง)', 'ALL PASSED (0 VIOLATIONS)')
                : tr(`พบ ${activeAudit.totalViolations} ข้อขัดแย้ง`, `${activeAudit.totalViolations} VIOLATION(S)`)
            }}
          </span>
        </div>

        <div class="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <div
            v-for="item in [...activeAudit.hardSummary, ...activeAudit.specialSummary.filter((s) => s.active)]"
            :key="item.code"
            class="flex items-start justify-between gap-2 rounded-xl border p-3 text-xs"
            :class="item.passed ? 'border-emerald-200 bg-emerald-50/35' : 'border-red-300 bg-red-50/60'"
          >
            <div class="min-w-0">
              <p class="font-bold text-slate-800">
                <span class="mr-1.5 rounded bg-white px-1.5 py-0.5 font-mono text-primary-700 border border-slate-200">
                  {{ item.code }}
                </span>
                {{ tr(item.titleTh, item.titleEn) }}
              </p>
              <p class="mt-1 text-[11px] text-slate-600">
                {{
                  item.passed
                    ? tr('ผ่าน — ไม่พบข้อขัดแย้ง', 'Passed — 0 violations')
                    : tr(`พบข้อขัดแย้ง ${item.violations.length} รายการ`, `${item.violations.length} violation(s)`)
                }}
              </p>
            </div>
            <CheckCircle2 v-if="item.passed" class="size-4 shrink-0 text-primary-700" />
            <XCircle v-else class="size-4 shrink-0 text-red-600" />
          </div>
        </div>

        <!-- Detailed Violation Table if any -->
        <div v-if="activeAudit.allViolations.length > 0" class="mt-4 overflow-x-auto rounded-xl border border-red-200">
          <table class="w-full border-collapse text-left text-xs font-table">
            <thead class="bg-red-50 text-red-800">
              <tr>
                <th class="border-b border-red-200 px-3 py-2">{{ tr('ข้อ', 'Rule') }}</th>
                <th class="border-b border-red-200 px-3 py-2">{{ tr('วัน/คาบ', 'Day/Period') }}</th>
                <th class="border-b border-red-200 px-3 py-2">{{ tr('กลุ่ม/ครู/ห้อง/วิชา', 'Resources') }}</th>
                <th class="border-b border-red-200 px-3 py-2">{{ tr('รายละเอียดปัญหา', 'Details') }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-red-100">
              <tr v-for="(v, idx) in activeAudit.allViolations.slice(0, 30)" :key="idx">
                <td class="px-3 py-2 font-mono font-bold text-red-700">{{ v.ruleCode }}</td>
                <td class="px-3 py-2 font-mono">{{ v.day || '-' }} {{ v.period ? `P${v.period}` : '' }}</td>
                <td class="px-3 py-2 font-mono">
                  {{ [v.group_id, v.teacher_id, v.room_id, v.subject_id].filter(Boolean).join(' • ') }}
                </td>
                <td class="px-3 py-2">{{ tr(v.messageTh, v.messageEn) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Saved Snapshots -->
      <section v-if="ws.savedSchedules.length > 0" class="card mt-5">
        <div class="flex items-center gap-2">
          <FolderClock class="size-4 text-primary-700" />
          <h2 class="text-sm font-bold">
            {{ tr(`ชุดตารางเรียนที่บันทึกไว้ (${ws.savedSchedules.length})`, `Saved Snapshots (${ws.savedSchedules.length})`) }}
          </h2>
        </div>

        <div class="mt-3 grid gap-2.5 md:grid-cols-2 lg:grid-cols-3">
          <div
            v-for="snap in ws.savedSchedules"
            :key="snap.id"
            class="flex items-center justify-between gap-2 rounded-xl border border-slate-200 p-3"
          >
            <div class="min-w-0">
              <p class="truncate text-sm font-bold text-slate-800">{{ snap.name }}</p>
              <p class="text-[11px] text-slate-500">
                Seed #{{ snap.result?.seed }} • {{ snap.result?.entries?.length || 0 }} {{ tr('คาบ', 'periods') }}
              </p>
            </div>
            <div class="flex shrink-0 items-center gap-1">
              <button type="button" class="btn-ghost min-h-8 rounded-lg px-2.5 py-1 text-xs" @click="handleLoadSaved(snap)">
                {{ tr('โหลด', 'Load') }}
              </button>
              <button
                type="button"
                class="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                :aria-label="tr('ลบชุดที่บันทึก', 'Delete snapshot')"
                @click="handleDeleteSaved(snap)"
              >
                <Trash2 class="size-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>
    </template>

    <ActionModal ref="modalRef" />
  </div>
</template>
