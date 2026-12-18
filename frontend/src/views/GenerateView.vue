<script setup>
import { computed, nextTick, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Cpu,
  Database,
  Dices,
  Download,
  FileSpreadsheet,
  GitCompareArrows,
  Loader2,
  Play,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  XCircle,
} from 'lucide-vue-next'
import CustomConstraintsEditor from '../components/CustomConstraintsEditor.vue'
import WorkflowHeader from '../components/WorkflowHeader.vue'
import { lang, tr } from '../lib/preferences'
import { HARD_CONSTRAINTS_META, SPECIAL_CONSTRAINTS_META } from '../lib/schemas'
import {
  AI_PIPELINE_STAGES,
  computeDatasetMetrics,
  describeProgressEvent,
  formatDurationLabel,
  formatElapsedClock,
  getSolverStatusMeta,
  localizeAgentTraceStep,
} from '../lib/solverProgress'
import {
  analyzeScheduleFeasibility,
  buildSchedulingErrorReport,
  getRuleDisplayName,
  previewRuleCompatibility,
} from '../lib/scheduleDiagnostics'
import { generateScheduleRequest, runLiveBackendBenchmark } from '../services/schedulerService'
import { useAuth } from '../stores/auth'
import { useWorkspaceStore } from '../stores/workspace'

const router = useRouter()
const auth = useAuth()
const ws = useWorkspaceStore()

const status = ref('idle') // 'idle' | 'running' | 'succeeded' | 'failed' | 'cancelled'
const progressPct = ref(0)
const currentPhase = ref('sync')
const currentProgress = ref(null)
const activityLog = ref([])
const activeRunSeed = ref(null)
const activeRunRules = ref([])
const elapsedMs = ref(0)
const queueInfo = ref(null)
const runningBenchmark = ref(false)
const errorMessage = ref('')
const lastFailedResult = ref(null)
const lastStageBeforeCancel = ref(null)
const activeRunMode = ref('backend') // 'backend' | 'local'

const showAllHardRules = ref(false)
const showCustomEditor = ref(false)
const showSeedSettings = ref(false)
const executionPanelRef = ref(null)
const modalRef = ref(null)

let abortController = null
let elapsedTimer = null
let runStartedAt = 0

const activeAudit = computed(() => ws.liveAudit || ws.scheduleResult?.audit || null)
const baseline = computed(() => ws.scheduleResult?.baselineBenchmark || null)

/**
 * Only show completed result KPIs, Export/Timetable CTAs, and audit panels
 * when the current run is NOT running, cancelled, or failed.
 */
const showCompletedResult = computed(
  () =>
    ws.hasSchedule &&
    Boolean(activeAudit.value) &&
    (status.value === 'succeeded' || status.value === 'idle'),
)

const datasetMetrics = computed(() =>
  computeDatasetMetrics(ws.datasets, ws.validationReport?.summary?.totalRequiredPeriods || 0),
)

const activeStageIndex = computed(() => currentProgress.value?.stageIndex ?? 0)

const localizedAgentTrace = computed(() =>
  (ws.scheduleResult?.agentTrace || []).map((step, idx) => localizeAgentTraceStep(step, idx)),
)

const completedSolverStatus = computed(() =>
  getSolverStatusMeta(ws.scheduleResult?.solverStatus, { audit: activeAudit.value }),
)

const failedSolverStatus = computed(() =>
  getSolverStatusMeta(lastFailedResult.value?.solverStatus, {
    audit: lastFailedResult.value?.audit || null,
    errorMessage: errorMessage.value,
  }),
)

const livePrecheckIssues = computed(() => {
  if (!ws.isReadyToGenerate) return []
  return analyzeScheduleFeasibility({
    datasets: ws.datasets,
    specialRules: ws.specialRules,
    customConstraints: ws.customConstraints,
  })
})

const precheckErrors = computed(() => livePrecheckIssues.value.filter((i) => i.severity === 'error'))
const precheckWarnings = computed(() => livePrecheckIssues.value.filter((i) => i.severity !== 'error'))

const ruleCompat = computed(() => {
  if (!ws.isReadyToGenerate) return {}
  return previewRuleCompatibility({
    datasets: ws.datasets,
    specialRules: ws.specialRules,
    customConstraints: ws.customConstraints,
  })
})

const failedDiagnostics = computed(() => {
  if (status.value !== 'failed') return []
  return buildSchedulingErrorReport({
    result: lastFailedResult.value,
    audit: lastFailedResult.value?.audit || null,
    errorMessage: errorMessage.value,
    datasets: ws.datasets,
    specialRules: lastFailedResult.value?.specialRules || ws.specialRules,
    customConstraints: ws.customConstraints,
  })
})

const postRunDiagnostics = computed(() => {
  if (!showCompletedResult.value || !activeAudit.value) return []
  const needsReport =
    !activeAudit.value.passed ||
    activeAudit.value.totalScheduled < activeAudit.value.totalRequired ||
    ws.scheduleResult?.solverStatus === 'INFEASIBLE'
  if (!needsReport) return []
  return buildSchedulingErrorReport({
    result: ws.scheduleResult,
    audit: activeAudit.value,
    datasets: ws.datasets,
    specialRules: ws.scheduleResult?.specialRules || ws.specialRules,
    customConstraints: ws.customConstraints,
  })
})

function disableRule(ruleCode) {
  if (ws.specialRules.includes(ruleCode)) {
    ws.toggleSpecialRule(ruleCode)
  }
}

async function disableRuleAndRetry(ruleCode) {
  disableRule(ruleCode)
  await nextTick()
  await handleRunSolver()
}

const seedBadgeLabel = computed(() => {
  if (ws.seedMode === 'random') return tr('สุ่มทุกรอบ', 'Random')
  return `#${ws.fixedSeed ?? 42}`
})

function startElapsedTimer() {
  stopElapsedTimer()
  runStartedAt = performance.now()
  elapsedMs.value = 0
  elapsedTimer = window.setInterval(() => {
    elapsedMs.value = Math.max(0, performance.now() - runStartedAt)
  }, 100)
}

function stopElapsedTimer() {
  if (elapsedTimer !== null) {
    window.clearInterval(elapsedTimer)
    elapsedTimer = null
  }
}

onUnmounted(() => {
  stopElapsedTimer()
})

function recordProgress(percent, phase, rawMessage = '') {
  const info = describeProgressEvent({
    phase,
    percent,
    rawMessage,
    datasets: ws.datasets,
    totalRequired: datasetMetrics.value.requiredPeriods,
    specialRules: activeRunRules.value,
  })
  progressPct.value = info.percent
  currentPhase.value = info.phase
  currentProgress.value = info

  const last = activityLog.value[activityLog.value.length - 1]
  if (!last || last.phase !== info.phase || last.headlineTh !== info.headlineTh) {
    activityLog.value.push({
      id: `${Date.now()}-${activityLog.value.length}`,
      at: formatElapsedClock(performance.now() - runStartedAt),
      phase: info.phase,
      stageIndex: info.stageIndex,
      headlineTh: info.headlineTh,
      headlineEn: info.headlineEn,
      detailTh: info.detailTh,
      detailEn: info.detailEn,
      isRepairing: info.isRepairing,
    })
  }
}

function rollRandomSeed() {
  ws.fixedSeed = Math.floor(Math.random() * 2147483647)
}

function handleCancelRun() {
  if (abortController) {
    abortController.abort()
  }
}

async function handleRunSolver(options = {}) {
  if (!ws.isReadyToGenerate || status.value === 'running') return
  const forceLocal = Boolean(options && typeof options === 'object' && options.forceLocal === true)

  const effectiveSeed =
    ws.seedMode === 'fixed'
      ? Math.max(0, Math.min(2147483647, Number.parseInt(ws.fixedSeed, 10) || 0))
      : Math.floor(Math.random() * 2147483647)

  if (ws.seedMode === 'fixed') ws.fixedSeed = effectiveSeed

  const useBackend = !forceLocal && auth.isBackendSession
  activeRunMode.value = useBackend ? 'backend' : 'local'
  status.value = 'running'
  showSeedSettings.value = false
  activeRunSeed.value = effectiveSeed
  activeRunRules.value = [...ws.specialRules]
  activityLog.value = []
  lastFailedResult.value = null
  lastStageBeforeCancel.value = null
  queueInfo.value = null
  errorMessage.value = ''

  startElapsedTimer()
  recordProgress(4, 'sync', 'Preparing 7 datasets')

  await nextTick()
  executionPanelRef.value?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })

  abortController = new AbortController()

  try {
    let datasetId = null
    if (useBackend) {
      recordProgress(6, 'sync', 'Syncing 7 tables to backend')
      const synced = await ws.syncDatasetToBackend({ autoCleanse: true })
      datasetId = synced?.id || ws.backendDatasetId
    }

    const result = await generateScheduleRequest({
      useBackend,
      datasetId,
      datasets: ws.datasets,
      specialRules: [...ws.specialRules],
      customConstraints: ws.customConstraints,
      strategy: 'agentic',
      seed: effectiveSeed,
      timeLimitSec: Number(ws.timeLimitSec) || 20,
      signal: abortController.signal,
      onProgress: (pct, thMsg, enMsg, meta) => {
        recordProgress(pct, meta?.phase || '', meta?.rawMessage || enMsg || thMsg)
      },
      onQueueStatus: (q) => {
        queueInfo.value = q
      },
    })
    if (!result?.entries?.length || result.solverStatus === 'INFEASIBLE') {
      lastFailedResult.value = result
      errorMessage.value = ''
      status.value = 'failed'
    } else {
      ws.setScheduleResult(result)
      recordProgress(100, 'completed', 'Schedule completed')
      status.value = 'succeeded'
    }
  } catch (err) {
    if (err?.name === 'AbortError') {
      lastStageBeforeCancel.value = currentProgress.value
      status.value = 'cancelled'
    } else {
      status.value = 'failed'
      errorMessage.value =
        err?.message || tr('เกิดข้อผิดพลาดระหว่างจัดตารางเรียน', 'Failed to generate timetable')
    }
  } finally {
    stopElapsedTimer()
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
      err?.message ||
        tr('ไม่สามารถเปรียบเทียบประสิทธิภาพการจัดตารางได้ในขณะนี้', 'Performance comparison failed right now.'),
      { title: tr('เปรียบเทียบไม่สำเร็จ', 'Comparison Error'), tone: 'error' },
    )
  } finally {
    runningBenchmark.value = false
  }
}
</script>

<template>
  <div class="workspace">
    <WorkflowHeader
      :title="tr('ตั้งค่าเงื่อนไขและจัดตารางเรียนอัตโนมัติ', 'Configure Rules & Generate Timetable')"
      :description="
        tr(
          'ระบบบังคับใช้กฎพื้นฐานไม่ให้ตารางชนกันโดยอัตโนมัติ เลือกเงื่อนไขเสริมที่ต้องการ แล้วกดจัดตารางเรียนพร้อมติดตามการทำงานของ AI แบบเรียลไทม์',
          'Core clash-free rules are enforced automatically. Choose optional school policies and watch the AI scheduler step-by-step.',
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
        <span>{{ tr('หยุดการประมวลผล', 'Stop AI Run') }}</span>
      </button>
      <button
        v-else
        type="button"
        class="btn"
        :disabled="!ws.isReadyToGenerate"
        @click="handleRunSolver"
      >
        <RotateCcw v-if="ws.hasSchedule" class="size-4" />
        <Play v-else class="size-4" />
        <span>
          {{ ws.hasSchedule ? tr('จัดตารางเรียนใหม่', 'Re-run AI Solver') : tr('เริ่มจัดตารางเรียน AI', 'Start AI Scheduler') }}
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
            ? tr('กรุณานำเข้าข้อมูลให้ครบทั้ง 7 ตารางก่อน', 'Please import all 7 tables first.')
            : tr(
                `พบรายการต้องทำความสะอาด/ตรวจสอบ ${ws.validationReport.totalCount} รายการ กรุณาจัดการในหน้าตรวจสอบก่อน`,
                `${ws.validationReport.totalCount} data quality items must be resolved in Validate first.`,
              )
        }}
      </p>
      <div class="mt-4 flex flex-wrap justify-center gap-2">
        <button
          type="button"
          class="btn"
          @click="router.push(!ws.isAllDatasetsLoaded ? '/upload' : '/validate')"
        >
          <span>
            {{ !ws.isAllDatasetsLoaded ? tr('ไปหน้านำเข้าข้อมูล', 'Go to Upload') : tr('ไปหน้าตรวจสอบข้อมูล', 'Go to Validate') }}
          </span>
          <ArrowRight class="size-4" />
        </button>
      </div>
    </div>

    <template v-else>
      <!-- Mandatory Hard Constraints H1–H10 Card -->
      <section class="card border-emerald-200 bg-emerald-50">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-start gap-3">
            <div class="icon-tile !bg-white"><ShieldCheck class="size-5" /></div>
            <div>
              <p class="section-label">{{ tr('เงื่อนไขพื้นฐานของระบบ (เปิดใช้อัตโนมัติ)', 'CORE SCHEDULING RULES (ALWAYS ACTIVE)') }}</p>
              <h2 class="mt-0.5 text-base font-bold">
                {{
                  tr(
                    'H1–H10: ครบคาบ • เว้นพักเที่ยง • กลุ่ม ≤ 8/วัน • ครู ≤ 6/วัน & 26/สัปดาห์ • ครูคนเดิมตลอดสัปดาห์',
                    'H1–H10: Complete • Lunch Break • Group ≤ 8/d • Teacher ≤ 6/d & 26/wk • Single Teacher per Pair',
                  )
                }}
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
            class="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-white p-2.5 text-xs"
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

      <!-- Optional Policy Constraints A–E -->
      <section class="card mt-5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p class="section-label">{{ tr('เงื่อนไขเสริมตามนโยบายสถานศึกษา (A–E)', 'OPTIONAL SCHOOL POLICIES (A–E)') }}</p>
            <h2 class="mt-0.5 text-lg font-bold">
              {{ tr('เลือกเปิด–ปิดเงื่อนไขเพิ่มเติมที่ต้องการใช้งาน', 'Toggle Optional Scheduling Rules') }}
            </h2>
          </div>
          <span
            class="status-chip"
            :class="ws.specialRules.length > 0 ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-700'"
          >
            {{
              tr(
                `เปิดใช้อยู่ ${ws.specialRules.length} ข้อ: [${ws.specialRules.join(' + ') || 'เฉพาะ H1–H10'}]`,
                `Active (${ws.specialRules.length}): [${ws.specialRules.join(' + ') || 'H1–H10 only'}]`,
              )
            }}
          </span>
        </div>

        <div class="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-5">
          <button
            v-for="rule in SPECIAL_CONSTRAINTS_META"
            :key="rule.code"
            type="button"
            :disabled="status === 'running'"
            class="flex cursor-pointer flex-col justify-between rounded-2xl border p-4 text-left transition-all disabled:cursor-not-allowed disabled:opacity-60"
            :class="
              ws.specialRules.includes(rule.code)
                ? ruleCompat[rule.code]?.status === 'impossible'
                  ? 'border-red-300 bg-red-50 ring-1 ring-red-400'
                  : ruleCompat[rule.code]?.status === 'warning'
                    ? 'border-amber-300 bg-amber-50 ring-1 ring-amber-400'
                    : 'border-primary-700 bg-emerald-50 ring-1 ring-primary-700'
                : ruleCompat[rule.code]?.status === 'impossible'
                  ? 'border-red-200 bg-white hover:bg-red-50'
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
                      ? ruleCompat[rule.code]?.status === 'impossible'
                        ? 'bg-red-600 text-white'
                        : ruleCompat[rule.code]?.status === 'warning'
                          ? 'bg-amber-600 text-white'
                          : 'bg-primary-700 text-white'
                      : 'bg-slate-100 text-slate-600'
                  "
                >
                  {{ rule.code }}
                </span>
                <span
                  class="text-[11px] font-bold"
                  :class="
                    ws.specialRules.includes(rule.code)
                      ? ruleCompat[rule.code]?.status === 'impossible'
                        ? 'text-red-700'
                        : ruleCompat[rule.code]?.status === 'warning'
                          ? 'text-amber-800'
                          : 'text-primary-700'
                      : 'text-slate-400'
                  "
                >
                  {{ ws.specialRules.includes(rule.code) ? tr('เปิดใช้', 'ON') : tr('ปิด', 'OFF') }}
                </span>
              </div>
              <p class="mt-2.5 text-sm font-bold text-slate-800">{{ tr(rule.titleTh, rule.titleEn) }}</p>
              <p class="mt-1 text-xs leading-relaxed text-slate-600">{{ tr(rule.descTh, rule.descEn) }}</p>
            </div>

            <!-- Live Pre-Check Compatibility Badge right on the card -->
            <div
              v-if="ruleCompat[rule.code] && ruleCompat[rule.code].status !== 'ok'"
              class="mt-3 flex items-start gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] leading-snug font-semibold"
              :class="
                ruleCompat[rule.code].status === 'impossible'
                  ? 'border-red-200 bg-red-50 text-red-700'
                  : 'border-amber-200 bg-amber-50 text-amber-800'
              "
              :title="tr(ruleCompat[rule.code].shortTh, ruleCompat[rule.code].shortEn)"
            >
              <AlertTriangle class="mt-0.5 size-3.5 shrink-0" />
              <div class="min-w-0">
                <p class="font-bold">
                  {{
                    ws.specialRules.includes(rule.code)
                      ? tr(ruleCompat[rule.code].badgeTh, ruleCompat[rule.code].badgeEn)
                      : ruleCompat[rule.code].status === 'impossible'
                        ? tr('ถ้าเปิดจะจัดไม่ได้', 'Will Conflict')
                        : tr('ถ้าเปิดจะแน่นมาก', 'Will Be Tight')
                  }}
                </p>
                <p class="line-clamp-2 font-normal opacity-90">
                  {{ tr(ruleCompat[rule.code].shortTh, ruleCompat[rule.code].shortEn) }}
                </p>
              </div>
            </div>
          </button>
        </div>
      </section>

      <!-- Optional Custom Constraints Accordion -->
      <div class="mt-4">
        <button
          type="button"
          class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs"
          :disabled="status === 'running'"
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

      <!-- Live Feasibility Pre-Check Alert (Immediate warning before clicking Run) -->
      <section
        v-if="livePrecheckIssues.length > 0 && status !== 'running'"
        role="alert"
        class="card mt-5"
        :class="
          precheckErrors.length > 0
            ? 'border-red-200 bg-red-50'
            : 'border-amber-200 bg-amber-50'
        "
      >
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="flex items-start gap-3">
            <div
              class="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border bg-white"
              :class="
                precheckErrors.length > 0
                  ? 'border-red-200 text-red-600'
                  : 'border-amber-200 text-amber-700'
              "
            >
              <AlertTriangle class="size-5" />
            </div>
            <div>
              <h2
                class="text-base font-bold"
                :class="precheckErrors.length > 0 ? 'text-red-800' : 'text-amber-900'"
              >
                {{
                  precheckErrors.length > 0
                    ? tr(
                        `เตือนก่อนจัดตาราง: พบ ${precheckErrors.length} เงื่อนไขที่จัดตารางไม่ได้แน่นอน`,
                        `Pre-Check Alert: ${precheckErrors.length} blocking conflict(s) detected`,
                      )
                    : tr(
                        `คำเตือนก่อนจัดตาราง: เงื่อนไขที่เลือกแน่นมาก (เสี่ยงจัดไม่ได้หรือเกินเวลาเซิร์ฟเวอร์)`,
                        `Pre-Check Warning: Very tight constraints (risk of infeasibility or server timeout)`,
                      )
                }}
              </h2>
              <p
                class="mt-0.5 text-xs"
                :class="precheckErrors.length > 0 ? 'text-red-700' : 'text-amber-800'"
              >
                {{
                  precheckErrors.length > 0
                    ? tr(
                        'หากกดจัดตารางตอนนี้ระบบจะจัดไม่ครบหรือจัดไม่ได้ กรุณาปรับเงื่อนไขตามรายการด้านล่างก่อน',
                        'Running with these settings will fail. Adjust the conflicting rule(s) below first.',
                      )
                    : tr(
                        'ข้อมูลและเงื่อนไขที่เปิดพร้อมกันหลายข้อมีพื้นที่ว่างเหลือน้อยมาก สามารถลดเงื่อนไขบางข้อหรือใช้โหมดเร็วในเบราว์เซอร์ได้ทันที',
                        'Very little slack remains under these combined rules. You can disable one rule or use the fast browser solver.',
                      )
                }}
              </p>
            </div>
          </div>

          <button
            v-if="precheckErrors.length === 0 && auth.isBackendSession"
            type="button"
            class="btn-ghost min-h-9 shrink-0 rounded-xl px-3 py-1.5 text-xs"
            @click="handleRunSolver({ forceLocal: true })"
          >
            <Play class="size-3.5 text-primary-700" />
            <span>{{ tr('จัดด้วยโหมดเร็วในเบราว์เซอร์', 'Run Fast Browser Mode') }}</span>
          </button>
        </div>

        <ul class="mt-3.5 space-y-2.5">
          <li
            v-for="item in livePrecheckIssues"
            :key="item.id"
            class="flex flex-wrap items-start justify-between gap-3 rounded-xl border bg-white p-3 text-xs"
            :class="item.severity === 'error' ? 'border-red-200' : 'border-amber-200'"
          >
            <div class="min-w-0 flex-1 space-y-1">
              <div class="flex flex-wrap items-center gap-1.5">
                <span
                  class="rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold"
                  :class="
                    item.severity === 'error'
                      ? 'border-red-200 bg-red-50 text-red-700'
                      : 'border-amber-200 bg-amber-50 text-amber-800'
                  "
                >
                  {{ tr(getRuleDisplayName(item.rule).th, getRuleDisplayName(item.rule).en) }}
                </span>
                <p class="font-bold text-slate-900">{{ tr(item.titleTh, item.titleEn) }}</p>
              </div>
              <p class="text-slate-700">{{ tr(item.reasonTh, item.reasonEn) }}</p>
              <p class="text-[11px] font-semibold text-primary-700">
                {{ tr('วิธีแก้:', 'How to fix:') }} {{ tr(item.fixTh, item.fixEn) }}
              </p>
            </div>
            <button
              v-if="item.disableSpecialRule && ws.specialRules.includes(item.disableSpecialRule)"
              type="button"
              class="btn-ghost min-h-8 shrink-0 rounded-xl px-3 py-1 text-xs"
              @click="disableRule(item.disableSpecialRule)"
            >
              {{ tr(`ปิดกฎ ${item.disableSpecialRule}`, `Disable Rule ${item.disableSpecialRule}`) }}
            </button>
          </li>
        </ul>
      </section>

      <!-- Unified AI Execution Command & Live Monitor -->
      <section ref="executionPanelRef" class="ai-console card mt-5 overflow-hidden !p-0">
        <!-- Top Command Bar -->
        <div class="ai-console-header flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-6">
          <div class="flex min-w-0 items-center gap-3">
            <div
              class="icon-tile"
              :class="status === 'running' ? 'ai-icon-pulse' : ''"
            >
              <Cpu v-if="status === 'running'" class="size-5" />
              <Bot v-else class="size-5" />
            </div>
            <div class="min-w-0">
              <h2 class="text-base font-bold sm:text-lg">
                {{
                  status === 'running'
                    ? tr('AI กำลังประมวลผลจัดตารางเรียน', 'AI Scheduler Is Running')
                    : tr('แผงสั่งงานและติดตามผลจัดตาราง AI', 'AI Scheduling Command & Status')
                }}
              </h2>
              <div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
                <span class="inline-flex items-center gap-1 font-medium">
                  <Database class="size-3.5 text-primary-700" />
                  <span class="tabular-nums">
                    {{
                      tr(
                        `${datasetMetrics.groups} กลุ่ม • ${datasetMetrics.teachers} ครู • ${datasetMetrics.rooms} ห้อง • ${datasetMetrics.subjects} วิชา • ${datasetMetrics.requiredPeriods} คาบ`,
                        `${datasetMetrics.groups} groups • ${datasetMetrics.teachers} teachers • ${datasetMetrics.rooms} rooms • ${datasetMetrics.subjects} subjects • ${datasetMetrics.requiredPeriods} periods`,
                      )
                    }}
                  </span>
                </span>
                <span class="text-slate-300">•</span>
                <span class="font-semibold text-primary-700">
                  {{
                    ws.specialRules.length
                      ? tr(`กฎ H1–H10 + [${ws.specialRules.join('+')}]`, `H1–H10 + [${ws.specialRules.join('+')}]`)
                      : tr('กฎพื้นฐาน H1–H10', 'Core H1–H10')
                  }}
                </span>
              </div>
            </div>
          </div>

          <!-- Controls: Compact Seed Toggle + Primary Launch/Stop -->
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              class="btn-ghost min-h-10 rounded-xl px-3 py-2 text-xs"
              :disabled="status === 'running'"
              :aria-expanded="showSeedSettings"
              @click="showSeedSettings = !showSeedSettings"
            >
              <SlidersHorizontal class="size-3.5 text-slate-500" />
              <span>{{ tr('ตั้งค่า Seed', 'Seed') }}:</span>
              <span class="font-mono font-bold text-primary-700">{{ seedBadgeLabel }}</span>
              <ChevronDown
                class="size-3.5 text-slate-400 transition-transform duration-200"
                :class="showSeedSettings ? 'rotate-180' : ''"
              />
            </button>

            <button
              v-if="status === 'running'"
              type="button"
              class="btn-ghost min-h-10 rounded-xl border-red-200 px-4 py-2 text-xs text-red-600 hover:bg-red-50"
              @click="handleCancelRun"
            >
              <Square class="size-3.5" />
              <span>{{ tr('หยุดการประมวลผล', 'Stop Run') }}</span>
            </button>

            <button
              v-else
              type="button"
              class="btn min-h-10 rounded-xl px-4 py-2 text-sm"
              @click="handleRunSolver"
            >
              <RotateCcw v-if="ws.hasSchedule || status === 'cancelled' || status === 'failed'" class="size-4" />
              <Play v-else class="size-4" />
              <span>
                {{
                  status === 'cancelled' || status === 'failed'
                    ? tr('เริ่มจัดตารางใหม่', 'Run Again')
                    : ws.hasSchedule
                      ? tr('จัดตารางเรียนใหม่', 'Re-run AI')
                      : tr('เริ่มจัดตารางเรียน AI', 'Start AI Scheduler')
                }}
              </span>
            </button>
          </div>
        </div>

        <!-- Collapsible Seed Settings Drawer -->
        <div
          v-if="showSeedSettings && status !== 'running'"
          class="ai-seed-drawer border-b border-slate-200 bg-slate-50 px-5 py-3.5 sm:px-6"
        >
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-xs font-bold text-slate-700">
                {{ tr('รูปแบบค่า Seed:', 'Seed Mode:') }}
              </span>
              <div class="inline-flex rounded-xl border border-slate-200 bg-white p-0.5">
                <button
                  type="button"
                  class="cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors"
                  :class="
                    ws.seedMode === 'fixed'
                      ? 'bg-primary-700 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  "
                  @click="ws.seedMode = 'fixed'"
                >
                  {{ tr('ค่าคงที่ (ผลซ้ำเดิม 100%)', 'Fixed (Reproducible)') }}
                </button>
                <button
                  type="button"
                  class="cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors"
                  :class="
                    ws.seedMode === 'random'
                      ? 'bg-primary-700 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  "
                  @click="ws.seedMode = 'random'"
                >
                  {{ tr('สุ่มใหม่ทุกรอบ', 'Random Each Run') }}
                </button>
              </div>
            </div>

            <div v-if="ws.seedMode === 'fixed'" class="flex items-center gap-2">
              <label for="seed-input" class="text-xs font-semibold text-slate-600">
                {{ tr('เลข Seed', 'Seed #') }}
              </label>
              <input
                id="seed-input"
                v-model.number="ws.fixedSeed"
                type="number"
                min="0"
                max="2147483647"
                class="w-32 rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs"
              />
              <button type="button" class="btn-ghost min-h-8 rounded-xl px-3 py-1 text-xs" @click="rollRandomSeed">
                <Dices class="size-3.5" />
                <span>{{ tr('สุ่มเลข', 'Roll') }}</span>
              </button>
            </div>
          </div>
          <p class="mt-2 text-[11px] text-slate-500">
            {{
              tr(
                'ค่า Seed เดียวกันบนข้อมูลและเงื่อนไขเดียวกัน จะจัดตารางได้ผลลัพธ์ตรงกัน 100% ทุกครั้ง เหมาะสำหรับตรวจสอบซ้ำ หรือเลือก "สุ่มใหม่ทุกรอบ" หากต้องการให้ AI ลองจัดรูปแบบตารางอื่น',
                'Using the same Seed with identical data & rules always reproduces the exact same schedule. Choose Random to explore alternative valid layouts.',
              )
            }}
          </p>
        </div>

        <!-- ================================================================
             STATE 1: RUNNING — Live AI Pipeline & Reading Inspector
             (No stale Export / Open Timetable buttons or previous Seed tags!)
             ================================================================ -->
        <div v-if="status === 'running'" class="space-y-5 p-5 sm:p-6">
          <!-- Active Stage Hero Progress Strip -->
          <div class="ai-running-banner rounded-2xl border border-emerald-200 bg-emerald-50 p-4 sm:p-5">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="flex min-w-0 items-start gap-3">
                <span class="ai-live-dot mt-1.5 shrink-0" aria-hidden="true" />
                <div class="min-w-0">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="text-xs font-bold text-primary-700">
                      {{
                        tr(
                          `ขั้นตอนที่ ${activeStageIndex + 1} จาก ${AI_PIPELINE_STAGES.length}`,
                          `Step ${activeStageIndex + 1} of ${AI_PIPELINE_STAGES.length}`,
                        )
                      }}
                    </span>
                    <span
                      v-if="currentProgress?.isRepairing"
                      class="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800"
                    >
                      {{ tr('โหมดปรับแก้เพิ่มเติมอัตโนมัติ', 'Adaptive Repair Active') }}
                    </span>
                    <span class="font-mono text-[11px] text-emerald-800">
                      Seed #{{ activeRunSeed }}
                    </span>
                  </div>
                  <p class="mt-1 text-base font-bold text-emerald-950">
                    {{
                      currentProgress
                        ? tr(currentProgress.headlineTh, currentProgress.headlineEn)
                        : tr('กำลังเริ่มต้นระบบจัดตาราง AI...', 'Initializing AI scheduler...')
                    }}
                  </p>
                  <p class="mt-0.5 text-xs leading-relaxed text-emerald-800">
                    {{
                      currentProgress
                        ? tr(currentProgress.detailTh, currentProgress.detailEn)
                        : ''
                    }}
                  </p>
                </div>
              </div>

              <!-- Elapsed Timer + Percentage -->
              <div class="flex shrink-0 items-center gap-3 self-center">
                <div class="ai-timer-pill inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-white px-3 py-1.5 font-mono text-xs font-semibold text-slate-700 tabular-nums">
                  <Clock class="size-3.5 text-primary-700" />
                  <span>{{ formatElapsedClock(elapsedMs) }}</span>
                </div>
                <span class="min-w-12 text-right text-xl font-extrabold tabular-nums text-primary-700">
                  {{ progressPct }}%
                </span>
              </div>
            </div>

            <!-- Smooth Progress Track -->
            <div class="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-white">
              <div
                class="ai-progress-fill h-full rounded-full bg-primary-600 transition-all duration-300"
                :style="{ width: `${Math.max(4, progressPct)}%` }"
              />
            </div>

            <div class="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-emerald-800">
              <span>
                {{
                  activeRunMode === 'backend'
                    ? tr('กำลังคำนวณด้วยเครื่องมือ OR-Tools CP-SAT บนเซิร์ฟเวอร์', 'Solving with OR-Tools CP-SAT engine on server')
                    : tr('กำลังคำนวณด้วยโหมดเร็วในเบราว์เซอร์ (Local AI Solver)', 'Solving with fast browser engine (Local AI Solver)')
                }}
              </span>
              <span v-if="queueInfo" class="font-mono">
                {{
                  queueInfo.queuedCount > 0
                    ? tr(`คิวบนเซิร์ฟเวอร์: กำลังทำงาน ${queueInfo.activeCount}/${queueInfo.maxConcurrentJobs} • รอคิว ${queueInfo.queuedCount}`, `Server Queue: ${queueInfo.activeCount}/${queueInfo.maxConcurrentJobs} active • ${queueInfo.queuedCount} queued`)
                    : tr(`คิวเซิร์ฟเวอร์พร้อมทำงาน (${queueInfo.activeCount}/${queueInfo.maxConcurrentJobs})`, `Worker active (${queueInfo.activeCount}/${queueInfo.maxConcurrentJobs})`)
                }}
              </span>
            </div>
          </div>

          <!-- 2-Column Live Inspector: 6-Step Pipeline + Currently Reading & Live Feed -->
          <div class="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
            <!-- Left: 6-Step Pipeline Stepper -->
            <div class="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <div class="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
                <h3 class="text-xs font-bold tracking-wide uppercase text-slate-700">
                  {{ tr('ลำดับการทำงานของ AI', 'AI Execution Pipeline') }}
                </h3>
                <span class="text-[11px] font-semibold tabular-nums text-primary-700">
                  {{ activeStageIndex + 1 }}/{{ AI_PIPELINE_STAGES.length }}
                </span>
              </div>

              <ol class="mt-3 space-y-2">
                <li
                  v-for="(stage, idx) in AI_PIPELINE_STAGES"
                  :key="stage.id"
                  class="ai-step-row flex items-start gap-3 rounded-xl border px-3 py-2.5 transition-all"
                  :class="
                    idx < activeStageIndex
                      ? 'ai-step-done border-emerald-200 bg-white'
                      : idx === activeStageIndex
                        ? 'ai-step-active border-primary-700 bg-emerald-50'
                        : 'ai-step-pending border-transparent bg-transparent opacity-65'
                  "
                >
                  <!-- Step Indicator -->
                  <span
                    class="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold"
                    :class="
                      idx < activeStageIndex
                        ? 'bg-primary-700 text-white'
                        : idx === activeStageIndex
                          ? 'bg-primary-600 text-white'
                          : 'border border-slate-300 bg-white text-slate-500'
                    "
                  >
                    <Check v-if="idx < activeStageIndex" class="size-3.5" />
                    <Loader2 v-else-if="idx === activeStageIndex" class="size-3.5 animate-spin" />
                    <span v-else>{{ stage.order }}</span>
                  </span>

                  <div class="min-w-0 flex-1">
                    <div class="flex items-center justify-between gap-2">
                      <p
                        class="text-xs font-bold"
                        :class="
                          idx === activeStageIndex
                            ? 'text-emerald-950'
                            : idx < activeStageIndex
                              ? 'text-slate-800'
                              : 'text-slate-600'
                        "
                      >
                        {{ tr(stage.titleTh, stage.titleEn) }}
                      </p>
                      <span
                        class="shrink-0 text-[10px] font-bold"
                        :class="
                          idx < activeStageIndex
                            ? 'text-primary-700'
                            : idx === activeStageIndex
                              ? 'text-primary-700'
                              : 'text-slate-400'
                        "
                      >
                        {{
                          idx < activeStageIndex
                            ? tr('เสร็จแล้ว', 'Done')
                            : idx === activeStageIndex
                              ? tr('กำลังทำ', 'Active')
                              : tr('รอคิว', 'Pending')
                        }}
                      </span>
                    </div>
                    <p
                      v-if="idx === activeStageIndex"
                      class="mt-1 text-[11px] leading-relaxed text-emerald-800"
                    >
                      {{ currentProgress ? tr(currentProgress.detailTh, currentProgress.detailEn) : tr(stage.descTh, stage.descEn) }}
                    </p>
                  </div>
                </li>
              </ol>
            </div>

            <!-- Right: What AI Is Reading Right Now + Live Activity Log -->
            <div class="flex flex-col gap-4">
              <!-- Currently Reading Card -->
              <div class="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <div class="flex items-center gap-2 pb-2.5 border-b border-slate-200">
                  <FileSpreadsheet class="size-4 text-primary-700" />
                  <h3 class="text-xs font-bold tracking-wide uppercase text-slate-700">
                    {{ tr('AI กำลังอ่านและพิจารณาข้อมูล', 'Currently Reading & Checking') }}
                  </h3>
                </div>

                <div class="mt-3 flex flex-wrap gap-1.5">
                  <span
                    v-for="item in currentProgress?.readingItems || []"
                    :key="item.key"
                    class="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold"
                    :class="
                      item.kind === 'rule'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-slate-200 bg-white text-slate-700'
                    "
                  >
                    <ShieldCheck v-if="item.kind === 'rule'" class="size-3 text-primary-700" />
                    <Database v-else class="size-3 text-slate-500" />
                    <span>{{ tr(item.th, item.en) }}</span>
                  </span>
                </div>
              </div>

              <!-- Live Timestamped Activity Log -->
              <div class="flex-1 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <div class="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200">
                  <h3 class="text-xs font-bold tracking-wide uppercase text-slate-700">
                    {{ tr('บันทึกการทำงานแบบเรียลไทม์', 'Live Activity Log') }}
                  </h3>
                  <span class="font-mono text-[11px] text-slate-500">
                    {{ activityLog.length }} {{ tr('รายการ', 'events') }}
                  </span>
                </div>

                <ul class="mt-3 max-h-56 space-y-2 overflow-y-auto pr-1">
                  <li
                    v-for="(entry, idx) in activityLog"
                    :key="entry.id"
                    class="flex items-start gap-2.5 text-xs"
                  >
                    <span class="mt-0.5 shrink-0 font-mono text-[11px] tabular-nums text-slate-400">
                      {{ entry.at }}
                    </span>
                    <div class="min-w-0 flex-1">
                      <p
                        class="font-semibold leading-snug"
                        :class="idx === activityLog.length - 1 ? 'text-primary-700' : 'text-slate-700'"
                      >
                        {{ tr(entry.headlineTh, entry.headlineEn) }}
                      </p>
                    </div>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </div>

        <!-- ================================================================
             STATE 2: CANCELLED — Clean Recovery State (NO stale export buttons)
             ================================================================ -->
        <div v-else-if="status === 'cancelled'" class="p-5 sm:p-6">
          <div class="rounded-2xl border border-amber-200 bg-amber-50 p-5">
            <div class="flex flex-wrap items-start justify-between gap-4">
              <div class="flex items-start gap-3">
                <div class="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-white text-amber-700 border border-amber-200">
                  <AlertTriangle class="size-5" />
                </div>
                <div>
                  <h3 class="text-base font-bold text-amber-900">
                    {{ tr('ยกเลิกการประมวลผลรอบนี้เรียบร้อยแล้ว', 'This Scheduling Run Was Cancelled') }}
                  </h3>
                  <p class="mt-1 text-xs leading-relaxed text-amber-800">
                    {{
                      lastStageBeforeCancel
                        ? tr(
                            `หยุดการทำงานระหว่างขั้นตอน: "${lastStageBeforeCancel.headlineTh}" — คุณสามารถปรับเงื่อนไขเสริม A–E หรือเปลี่ยนค่า Seed แล้วกดจัดตารางใหม่ได้ทันที`,
                            `Stopped during: "${lastStageBeforeCancel.headlineEn}". Adjust policy rules or Seed and run again anytime.`,
                          )
                        : tr(
                            'ระบบหยุดการทำงานของ AI เรียบร้อยแล้ว คุณสามารถปรับเงื่อนไขเสริมหรือค่า Seed แล้วเริ่มจัดตารางใหม่ได้ทันที',
                            'AI solver stopped cleanly. Adjust your constraints or Seed and try again.',
                          )
                    }}
                  </p>
                  <p v-if="ws.hasSchedule" class="mt-2 text-[11px] text-amber-800">
                    {{
                      tr(
                        'หมายเหตุ: ตารางเรียนที่เคยจัดสำเร็จไว้ก่อนหน้ายังคงดูได้จากเมนู "แสดงผลตารางเรียน" ด้านซ้าย',
                        'Note: Your previously completed timetable is still accessible via "Timetable Viewer" in the sidebar.',
                      )
                    }}
                  </p>
                </div>
              </div>

              <button type="button" class="btn shrink-0" @click="handleRunSolver">
                <RotateCcw class="size-4" />
                <span>{{ tr('เริ่มจัดตารางใหม่', 'Run AI Again') }}</span>
              </button>
            </div>
          </div>
        </div>

        <!-- ================================================================
             STATE 3: FAILED / INFEASIBLE — Structured Cause & Recovery Report
             ================================================================ -->
        <div v-else-if="status === 'failed'" class="p-5 sm:p-6">
          <div class="rounded-2xl border border-red-200 bg-red-50 p-5">
            <div class="flex flex-wrap items-start justify-between gap-4">
              <div class="flex items-start gap-3">
                <div class="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-red-200 bg-white text-red-600">
                  <XCircle class="size-5" />
                </div>
                <div>
                  <div class="flex flex-wrap items-center gap-2">
                    <h3 class="text-base font-bold text-red-800">
                      {{
                        lastFailedResult?.solverStatus === 'INFEASIBLE'
                          ? tr('ไม่สามารถจัดตารางให้สอดคล้องกับทุกเงื่อนไขพร้อมกันได้', 'Cannot Generate Timetable Under Active Constraints')
                          : tr('จัดตารางเรียนไม่สำเร็จในรอบนี้', 'Timetable Generation Failed')
                      }}
                    </h3>
                    <span
                      class="status-chip border border-red-300 bg-white font-mono font-bold text-red-700"
                      :title="tr(failedSolverStatus.descTh, failedSolverStatus.descEn)"
                    >
                      {{ tr(failedSolverStatus.labelTh, failedSolverStatus.labelEn) }}
                    </span>
                  </div>
                  <p class="mt-1 text-xs text-red-700">
                    {{
                      tr(
                        `สถานะตัวจัดตาราง: ${failedSolverStatus.code} • ตรวจพบสาเหตุทั้งหมด ${failedDiagnostics.length || 1} ข้อ`,
                        `Solver Status: ${failedSolverStatus.code} • Found ${failedDiagnostics.length || 1} cause(s)`,
                      )
                    }}
                  </p>
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  v-if="auth.isBackendSession"
                  type="button"
                  class="btn-ghost min-h-10 rounded-xl px-3.5 text-xs"
                  @click="handleRunSolver({ forceLocal: true })"
                >
                  <Play class="size-3.5 text-primary-700" />
                  <span>{{ tr('จัดด้วยโหมดเร็วในเบราว์เซอร์', 'Run Fast Browser Mode') }}</span>
                </button>
                <button type="button" class="btn shrink-0" @click="handleRunSolver">
                  <RotateCcw class="size-4" />
                  <span>{{ tr('ลองจัดตารางใหม่', 'Retry Solver') }}</span>
                </button>
              </div>
            </div>

            <ul v-if="failedDiagnostics.length > 0" class="mt-4 space-y-2.5">
              <li
                v-for="item in failedDiagnostics"
                :key="item.id"
                class="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-red-200 bg-white p-3.5 text-xs"
              >
                <div class="min-w-0 flex-1 space-y-1">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="rounded-md border border-red-200 bg-red-50 px-2 py-0.5 font-mono text-[11px] font-bold text-red-700">
                      {{ tr(getRuleDisplayName(item.rule).th, getRuleDisplayName(item.rule).en) }}
                    </span>
                    <p class="font-bold text-slate-900">{{ tr(item.titleTh, item.titleEn) }}</p>
                  </div>
                  <p class="leading-relaxed text-slate-700">
                    <strong>{{ tr('สาเหตุ:', 'Why:') }}</strong> {{ tr(item.reasonTh, item.reasonEn) }}
                  </p>
                  <p class="text-[11px] font-semibold text-primary-700">
                    {{ tr('แนวทางแก้ไข:', 'Suggested fix:') }} {{ tr(item.fixTh, item.fixEn) }}
                  </p>
                </div>

                <button
                  v-if="item.disableSpecialRule && ws.specialRules.includes(item.disableSpecialRule)"
                  type="button"
                  class="btn min-h-9 shrink-0 rounded-xl px-3.5 py-1.5 text-xs"
                  @click="disableRuleAndRetry(item.disableSpecialRule)"
                >
                  {{ tr(`ปิดกฎ ${item.disableSpecialRule} แล้วลองใหม่`, `Disable Rule ${item.disableSpecialRule} & Retry`) }}
                </button>
              </li>
            </ul>
            <p v-else-if="errorMessage" class="mt-3 rounded-xl border border-red-200 bg-white p-3 text-xs font-medium text-red-700">
              {{ errorMessage }}
            </p>
          </div>
        </div>

        <!-- ================================================================
             STATE 4: COMPLETED RESULT — Clean Summary + Next-Step Footer
             ================================================================ -->
        <div v-else-if="showCompletedResult" class="space-y-4 p-5 sm:p-6">
          <!-- Outcome Banner -->
          <div
            class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4"
            :class="
              activeAudit.passed
                ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                : 'border-amber-200 bg-amber-50 text-amber-900'
            "
          >
            <div class="flex items-center gap-3">
              <CheckCircle2 v-if="activeAudit.passed" class="size-6 shrink-0 text-primary-700" />
              <AlertTriangle v-else class="size-6 shrink-0 text-amber-700" />
              <div>
                <p class="text-sm font-bold sm:text-base">
                  {{
                    activeAudit.passed
                      ? tr(
                          'จัดตารางเรียนสำเร็จ 100% — ผ่านครบทุกข้อ H1–H10 และเงื่อนไขพิเศษ!',
                          '100% Verified — Passed all H1–H10 and active policy rules!',
                        )
                      : tr(
                          `จัดตารางได้ ${activeAudit.totalScheduled}/${activeAudit.totalRequired} คาบ — พบข้อขัดแย้ง ${activeAudit.totalViolations} รายการ`,
                          `Scheduled ${activeAudit.totalScheduled}/${activeAudit.totalRequired} periods — ${activeAudit.totalViolations} conflict(s) found`,
                        )
                  }}
                </p>
                <p class="mt-0.5 text-xs opacity-85">
                  {{
                    tr(
                      `สถานะตัวจัดตาราง: ${completedSolverStatus.code} • จัดครบ ${activeAudit.totalScheduled} จาก ${activeAudit.totalRequired} คาบ ใช้เวลา ${formatDurationLabel(ws.scheduleResult.durationMs, lang)}`,
                      `Solver Status: ${completedSolverStatus.code} • Scheduled ${activeAudit.totalScheduled} of ${activeAudit.totalRequired} periods in ${formatDurationLabel(ws.scheduleResult.durationMs, lang)}`,
                    )
                  }}
                </p>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-1.5">
              <span
                class="status-chip border font-mono font-bold"
                :class="
                  completedSolverStatus.tone === 'emerald'
                    ? 'border-primary-700 bg-primary-700 text-white'
                    : completedSolverStatus.tone === 'amber'
                      ? 'border-amber-300 bg-white text-amber-800'
                      : 'border-red-300 bg-white text-red-700'
                "
                :title="tr(completedSolverStatus.descTh, completedSolverStatus.descEn)"
              >
                {{ tr(completedSolverStatus.labelTh, completedSolverStatus.labelEn) }}
              </span>
              <span class="status-chip bg-white font-mono text-emerald-900 border border-emerald-200">
                Seed #{{ ws.scheduleResult.seed }}
              </span>
              <span class="status-chip bg-white font-mono text-slate-700 border border-slate-200">
                [{{ (ws.scheduleResult.specialRules || []).join('+') || 'H1–H10' }}]
              </span>
            </div>
          </div>

          <!-- 4-Column Crisp KPI Strip -->
          <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div class="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <p class="text-[11px] font-semibold text-slate-500">{{ tr('คาบที่จัดได้', 'Scheduled Periods') }}</p>
              <p class="mt-1 text-xl font-bold tabular-nums text-primary-700">
                {{ activeAudit.totalScheduled }}<span class="text-sm font-semibold text-slate-400">/{{ activeAudit.totalRequired }}</span>
              </p>
            </div>
            <div class="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <p class="text-[11px] font-semibold text-slate-500">{{ tr('ข้อขัดแย้งจริง', 'Rule Conflicts') }}</p>
              <p
                class="mt-1 text-xl font-bold tabular-nums"
                :class="activeAudit.totalViolations === 0 ? 'text-primary-700' : 'text-red-600'"
              >
                {{ activeAudit.totalViolations }}
                <span class="text-xs font-semibold text-slate-500">{{ tr('รายการ', '') }}</span>
              </p>
            </div>
            <div class="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <p class="text-[11px] font-semibold text-slate-500">{{ tr('อัตราใช้ห้องเรียน', 'Room Utilization') }}</p>
              <p class="mt-1 text-xl font-bold tabular-nums text-primary-900">
                {{ activeAudit.kpi.roomUtilizationPct }}%
              </p>
            </div>
            <div class="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <p class="text-[11px] font-semibold text-slate-500">{{ tr('ภาระสอนครูสูงสุด', 'Max Teacher Load') }}</p>
              <p class="mt-1 text-xl font-bold tabular-nums text-primary-900">
                {{ activeAudit.kpi.maxTeacherWeekly }}<span class="text-sm font-semibold text-slate-400">/26</span>
              </p>
            </div>
          </div>

          <!-- Detailed Cause & Fix Diagnostics when Partial or Conflicts Exist -->
          <div
            v-if="postRunDiagnostics.length > 0"
            class="rounded-2xl border border-red-200 bg-red-50 p-4"
          >
            <div class="flex items-center gap-2 text-sm font-bold text-red-800">
              <AlertTriangle class="size-4 shrink-0" />
              <span>{{ tr('สาเหตุที่จัดตารางได้ไม่สมบูรณ์และวิธีแก้ไขแนะนำ', 'Why the Schedule Has Unplaced Periods / Conflicts') }}</span>
            </div>
            <ul class="mt-3 space-y-2">
              <li
                v-for="item in postRunDiagnostics"
                :key="item.id"
                class="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-red-200 bg-white p-3 text-xs"
              >
                <div class="min-w-0 flex-1 space-y-1">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="rounded-md border border-red-200 bg-red-50 px-2 py-0.5 font-mono text-[11px] font-bold text-red-700">
                      {{ tr(getRuleDisplayName(item.rule).th, getRuleDisplayName(item.rule).en) }}
                    </span>
                    <p class="font-bold text-slate-900">{{ tr(item.titleTh, item.titleEn) }}</p>
                  </div>
                  <p class="text-slate-700">{{ tr(item.reasonTh, item.reasonEn) }}</p>
                  <p class="text-[11px] font-semibold text-primary-700">
                    {{ tr('แนวทางแก้ไข:', 'Suggested fix:') }} {{ tr(item.fixTh, item.fixEn) }}
                  </p>
                </div>
                <button
                  v-if="item.disableSpecialRule && ws.specialRules.includes(item.disableSpecialRule)"
                  type="button"
                  class="btn min-h-8 shrink-0 rounded-xl px-3 py-1 text-xs"
                  @click="disableRuleAndRetry(item.disableSpecialRule)"
                >
                  {{ tr(`ปิดกฎ ${item.disableSpecialRule} แล้วลองใหม่`, `Disable Rule ${item.disableSpecialRule} & Retry`) }}
                </button>
              </li>
            </ul>
          </div>

          <!-- Unscheduled Items Report if any -->
          <div
            v-if="activeAudit.missingPairs.length > 0"
            class="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800"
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

          <!-- Next-Step Footer (Strictly visible ONLY in Completed State) -->
          <div class="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
            <p class="text-xs text-slate-600">
              {{
                tr(
                  'พร้อมตรวจสอบตารางรายกลุ่ม ครู ห้องเรียน ปรับย้ายคาบ หรือส่งออกเอกสารแล้ว',
                  'Ready to inspect group/teacher/room schedules, fine-tune slots, or export official files.',
                )
              }}
            </p>
            <div class="flex flex-wrap items-center gap-2">
              <button type="button" class="btn-ghost" @click="router.push('/export')">
                <Download class="size-4" />
                <span>{{ tr('ส่งออก CSV / Excel / PDF', 'Export CSV / Excel / PDF') }}</span>
              </button>
              <button type="button" class="btn" @click="router.push('/timetable')">
                <span>{{ tr('เปิดดูตารางและสถิติ', 'Open Timetable & KPIs') }}</span>
                <ArrowRight class="size-4" />
              </button>
            </div>
          </div>
        </div>

        <!-- ================================================================
             STATE 5: INITIAL IDLE — Informative 6-Step Preview (Zero Blank Void)
             ================================================================ -->
        <div v-else class="p-5 sm:p-6">
          <div class="flex flex-wrap items-center justify-between gap-2 mb-3.5">
            <p class="text-xs font-bold text-slate-700">
              {{ tr('สิ่งที่ AI จะดำเนินการเมื่อคุณกด "เริ่มจัดตารางเรียน AI"', 'What the AI will do when you start') }}
            </p>
            <span class="text-[11px] text-slate-500">
              {{ tr('ทำงานอัตโนมัติ 6 ขั้นตอน พร้อมแสดงสถานะสดทุกวินาที', '6 automated stages with live progress visibility') }}
            </span>
          </div>

          <ol class="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            <li
              v-for="stage in AI_PIPELINE_STAGES"
              :key="stage.id"
              class="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
            >
              <span class="inline-flex size-6 shrink-0 items-center justify-center rounded-lg bg-primary-50 font-mono text-[11px] font-bold text-primary-700">
                {{ stage.order }}
              </span>
              <div class="min-w-0">
                <p class="font-bold text-slate-800">{{ tr(stage.titleTh, stage.titleEn) }}</p>
                <p class="mt-0.5 text-[11px] leading-relaxed text-slate-600">
                  {{ tr(stage.descTh, stage.descEn) }}
                </p>
              </div>
            </li>
          </ol>
        </div>
      </section>

      <!-- Performance Comparison + Processing Log (ONLY shown when Completed) -->
      <section v-if="showCompletedResult" class="mt-5 grid gap-5 xl:grid-cols-2">
        <!-- Basic vs AI Comparison Table -->
        <div class="card">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2.5">
              <div class="icon-tile"><GitCompareArrows class="size-5" /></div>
              <div>
                <p class="section-label">{{ tr('เปรียบเทียบประสิทธิภาพการจัดตาราง', 'SCHEDULER PERFORMANCE COMPARISON') }}</p>
                <h2 class="mt-0.5 text-base font-bold">
                  {{
                    baseline?.source === 'backend'
                      ? tr('เทียบการจัดตารางแบบพื้นฐาน vs AI (CP-SAT)', 'Basic Greedy vs AI Engine (CP-SAT)')
                      : tr('เทียบการจัดตารางแบบพื้นฐาน vs AI (ชุดข้อมูลและ Seed เดียวกัน)', 'Basic Greedy vs AI Solver (Same Data & Seed)')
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
              <span>{{ runningBenchmark ? tr('กำลังเปรียบเทียบ...', 'Comparing...') : tr('เปรียบเทียบประสิทธิภาพ', 'Run Comparison') }}</span>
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
                  <td class="px-3 py-2 font-semibold">{{ tr('สถานะผลตัวจัดตาราง (Solver Status)', 'Solver Status') }}</td>
                  <td class="px-3 py-2 text-center font-mono font-bold text-slate-700">
                    {{ baseline.baselineStatus || (baseline.unscheduled === 0 && baseline.violations === 0 ? 'FEASIBLE' : 'PARTIAL') }}
                  </td>
                  <td class="bg-emerald-50 px-3 py-2 text-center font-mono font-bold text-primary-700">
                    {{ baseline.aiStatus || completedSolverStatus.code }}
                  </td>
                </tr>
                <tr>
                  <td class="px-3 py-2 font-semibold">{{ tr('คาบที่จัดได้ / คาบทั้งหมด', 'Scheduled / Required') }}</td>
                  <td class="px-3 py-2 text-center tabular-nums">
                    {{ baseline.scheduled }} / {{ baseline.totalRequired }}
                  </td>
                  <td class="bg-emerald-50 px-3 py-2 text-center font-bold tabular-nums text-primary-700">
                    {{ baseline.aiScheduled ?? activeAudit.totalScheduled }} / {{ baseline.totalRequired }}
                  </td>
                </tr>
                <tr>
                  <td class="px-3 py-2 font-semibold">{{ tr('คาบที่จัดไม่ได้ (ตกหล่น)', 'Unscheduled Periods') }}</td>
                  <td class="px-3 py-2 text-center font-bold tabular-nums text-red-600">
                    {{ baseline.unscheduled }}
                  </td>
                  <td class="bg-emerald-50 px-3 py-2 text-center font-bold tabular-nums text-primary-700">
                    {{ Math.max(0, baseline.totalRequired - (baseline.aiScheduled ?? activeAudit.totalScheduled)) }}
                  </td>
                </tr>
                <tr>
                  <td class="px-3 py-2 font-semibold">{{ tr('จำนวนข้อขัดแย้ง (H1–H10 + A–E)', 'Constraint Violations') }}</td>
                  <td class="px-3 py-2 text-center tabular-nums text-amber-700">{{ baseline.violations }}</td>
                  <td class="bg-emerald-50 px-3 py-2 text-center font-bold tabular-nums text-primary-700">
                    {{ baseline.aiViolations ?? activeAudit.totalViolations }}
                  </td>
                </tr>
                <tr>
                  <td class="px-3 py-2 font-semibold">{{ tr('เวลาคำนวณ', 'Runtime') }}</td>
                  <td class="px-3 py-2 text-center tabular-nums">{{ formatDurationLabel(baseline.durationMs, lang) }}</td>
                  <td class="bg-emerald-50 px-3 py-2 text-center font-bold tabular-nums">
                    {{ formatDurationLabel(baseline.aiDurationMs ?? ws.scheduleResult.durationMs, lang) }}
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
            {{
              tr(
                'กดปุ่ม "เปรียบเทียบประสิทธิภาพ" ด้านบนเพื่อเทียบผลลัพธ์ระหว่างการจัดแบบพื้นฐานกับระบบ AI บนชุดข้อมูลเดียวกัน',
                'Click "Run Comparison" above to compare basic scheduling vs the AI engine on the exact same dataset & seed.',
              )
            }}
          </p>
        </div>

        <!-- Localized Step-by-Step AI Processing Summary -->
        <div v-if="localizedAgentTrace.length" class="card">
          <div class="flex items-center gap-2.5">
            <div class="icon-tile"><Bot class="size-5" /></div>
            <div>
              <p class="section-label">{{ tr('ขั้นตอนการทำงานของระบบจัดตาราง', 'SCHEDULER EXECUTION LOG') }}</p>
              <h2 class="mt-0.5 text-base font-bold">
                {{ tr('สรุปลำดับขั้นตอนที่ AI ดำเนินการในรอบนี้', 'Step-by-Step AI Processing Summary') }}
              </h2>
            </div>
          </div>

          <ol class="mt-4 space-y-2.5">
            <li
              v-for="(step, idx) in localizedAgentTrace"
              :key="idx"
              class="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
            >
              <div class="flex items-center justify-between gap-2">
                <p class="font-bold text-primary-900">
                  {{ tr(step.titleTh, step.titleEn) }}
                </p>
                <span class="shrink-0 font-mono text-[11px] tabular-nums text-slate-500">
                  {{
                    step.durationMs !== undefined
                      ? formatDurationLabel(step.durationMs, lang)
                      : step.status || ''
                  }}
                </span>
              </div>
              <p class="mt-1 leading-relaxed text-slate-600">
                {{ tr(step.summaryTh, step.summaryEn) }}
              </p>
            </li>
          </ol>
        </div>
      </section>

      <!-- Independent Post-Schedule Validation Audit Table (ONLY shown when Completed) -->
      <section v-if="showCompletedResult" class="card mt-5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p class="section-label">{{ tr('ผลการตรวจสอบความถูกต้องของตารางเรียน', 'TIMETABLE VERIFICATION REPORT') }}</p>
            <h2 class="mt-0.5 text-lg font-bold">
              {{ tr('ตรวจสอบเงื่อนไขครบทุกข้อ (H1–H10 และ A–E)', 'Rule-by-Rule Verification (H1–H10 & A–E)') }}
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
            :class="item.passed ? 'border-emerald-200 bg-emerald-50' : 'border-red-300 bg-red-50'"
          >
            <div class="min-w-0">
              <p class="font-bold text-slate-800">
                <span class="mr-1.5 rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-primary-700">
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
    </template>

    <ActionModal ref="modalRef" />
  </div>
</template>

<style scoped>
.ai-live-dot {
  width: 10px;
  height: 10px;
  border-radius: 9999px;
  background-color: #059669;
  box-shadow: 0 0 0 0 rgba(5, 150, 105, 0.55);
  animation: ai-pulse-ring 1.6s cubic-bezier(0.22, 1, 0.36, 1) infinite;
}

.ai-icon-pulse {
  animation: ai-soft-breathe 2s ease-in-out infinite;
}

@keyframes ai-pulse-ring {
  0% {
    box-shadow: 0 0 0 0 rgba(5, 150, 105, 0.55);
  }
  70% {
    box-shadow: 0 0 0 9px rgba(5, 150, 105, 0);
  }
  100% {
    box-shadow: 0 0 0 0 rgba(5, 150, 105, 0);
  }
}

@keyframes ai-soft-breathe {
  0%,
  100% {
    transform: scale(1);
  }
  50% {
    transform: scale(1.04);
  }
}

@media (prefers-reduced-motion: reduce) {
  .ai-live-dot,
  .ai-icon-pulse {
    animation: none;
  }
}
</style>

<style>
:root[data-theme="dark"] .ai-live-dot {
  background-color: #34d399;
  box-shadow: 0 0 0 0 rgba(52, 211, 153, 0.5);
}

:root[data-theme="dark"] .ai-step-done {
  background-color: #162622;
}

:root[data-theme="dark"] .ai-step-active {
  background-color: rgba(16, 185, 129, 0.16);
  border-color: #34d399;
}

:root[data-theme="dark"] .ai-timer-pill {
  background-color: #13201d;
  border-color: rgba(52, 211, 153, 0.35);
  color: #e2e8f0;
}
</style>
