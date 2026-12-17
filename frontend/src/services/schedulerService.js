import { solveScheduleLocally } from '../lib/mockSolver.js'
import { validateScheduleResult } from '../lib/scheduleValidator.js'
import {
  cancelSolveJob,
  enqueueSolveJob,
  fetchScheduleFromBackend,
  getJobStatus,
  getQueueStatus,
  runBackendBenchmarkCompare,
} from './backendApi.js'
import { mapBackendAssignmentsToEntries } from '../stores/workspace.js'

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function makeIdempotencyKey({ datasetId, specialRules, strategy, seed, timeLimitSec }) {
  return `ui-${datasetId}-${strategy}-${[...specialRules].sort().join('')}-${seed}-${timeLimitSec}-${Date.now()}`
}

/**
 * Unified Scheduling Orchestrator:
 * - When `useBackend` is true (authenticated backend session):
 *   Uses POST /api/jobs (Idempotency-Key) -> polls GET /api/jobs/:id & GET /api/jobs/queue/status
 *   -> supports real POST /api/jobs/:id/cancel -> fetches GET /api/schedules/:id!
 * - When offline (`useBackend` is false):
 *   Seamlessly runs our local deterministic CSP+MRV+Repair solver as offline fallback.
 */
export async function generateScheduleRequest({
  useBackend = false,
  datasetId = null,
  datasets,
  specialRules = [],
  customConstraints = [],
  strategy = 'agentic',
  seed = 42,
  timeLimitSec = 20,
  label = '',
  signal,
  onProgress,
  onQueueStatus,
}) {
  if (useBackend && datasetId) {
    const t0 = performance.now()
    onProgress?.(8, 'กำลังส่งคำสั่งจัดตารางเข้าสู่คิว Backend (OR-Tools CP-SAT)...', 'Submitting job to Backend FIFO queue...')

    const { job: queuedJob } = await enqueueSolveJob({
      datasetId,
      specialRules,
      strategy,
      seed,
      timeLimitSec,
      optimizeSoft: true,
      label: label || `Run (${strategy.toUpperCase()} · ${specialRules.join('+') || 'H1-H10'})`,
      idempotencyKey: makeIdempotencyKey({ datasetId, specialRules, strategy, seed, timeLimitSec }),
    })

    const jobId = queuedJob.id
    let cancelledOnServer = false

    const onAbort = () => {
      if (!cancelledOnServer) {
        cancelledOnServer = true
        void cancelSolveJob(jobId).catch(() => {})
      }
    }
    signal?.addEventListener('abort', onAbort, { once: true })

    try {
      let currentJob = queuedJob

      while (currentJob.status === 'queued' || currentJob.status === 'running') {
        if (signal?.aborted) {
          await cancelSolveJob(jobId).catch(() => {})
          const err = new Error('ABORTED')
          err.name = 'AbortError'
          throw err
        }

        const [jobRes, queueRes] = await Promise.all([
          getJobStatus(jobId),
          getQueueStatus().catch(() => null),
        ])
        currentJob = jobRes.job
        if (queueRes?.queue) onQueueStatus?.(queueRes.queue)

        const pct = Math.max(10, Math.min(95, Number(currentJob.progress?.percent ?? 15)))
        const msg = currentJob.progress?.message || `Job ${currentJob.status}...`
        onProgress?.(pct, `Backend (${currentJob.progress?.phase || currentJob.status}): ${msg}`, `Backend (${currentJob.progress?.phase || currentJob.status}): ${msg}`)

        if (currentJob.status === 'queued' || currentJob.status === 'running') {
          await sleep(450)
        }
      }

      if (currentJob.status === 'cancelled') {
        const err = new Error('ABORTED')
        err.name = 'AbortError'
        throw err
      }

      if (currentJob.status === 'failed') {
        throw new Error(currentJob.error?.message || 'Backend solver job failed')
      }

      onProgress?.(96, 'กำลังโหลดผลตารางเรียนและตรวจสอบ H1–H10...', 'Loading generated schedule & verifying H1–H10...')

      let entries = []
      let backendSchedule = null
      let scheduleAgentTrace = currentJob.agentTrace || []
      let scheduleStats = currentJob.stats || null

      if (currentJob.scheduleId) {
        const schRes = await fetchScheduleFromBackend(currentJob.scheduleId, { view: 'list' })
        backendSchedule = schRes.schedule
        entries = mapBackendAssignmentsToEntries(schRes.assignments || [])
        if (Array.isArray(schRes.agentTrace) && schRes.agentTrace.length > 0) {
          scheduleAgentTrace = schRes.agentTrace
        }
        if (schRes.stats) scheduleStats = schRes.stats
      }

      const audit = validateScheduleResult({
        datasets,
        entries,
        specialRules,
      })

      const durationMs = Math.max(
        1,
        Math.round(scheduleStats?.totalTimeMs ?? performance.now() - t0),
      )

      onProgress?.(100, 'จัดตารางเรียนจาก Backend สำเร็จแล้ว', 'Backend schedule completed')

      return {
        entries,
        seed,
        generatedAt: new Date().toISOString(),
        durationMs,
        mode: 'backend',
        strategy,
        solverStatus: currentJob.solverStatus || backendSchedule?.solverStatus || 'COMPLETED',
        backendJobId: jobId,
        backendDatasetId: datasetId,
        backendScheduleId: currentJob.scheduleId || null,
        backendScheduleVersion: backendSchedule?.version || 1,
        backendUndoAvailable: backendSchedule?.undoAvailable || 0,
        algorithmTh: `Backend ${strategy.toUpperCase()} (OR-Tools CP-SAT + Verifier)`,
        algorithmEn: `Backend ${strategy.toUpperCase()} (OR-Tools CP-SAT + Verifier)`,
        specialRules: [...specialRules],
        unscheduled: currentJob.unscheduled || [],
        diagnostics: currentJob.diagnostics || [],
        agentTrace: scheduleAgentTrace,
        baselineBenchmark: null,
        audit,
        stats: {
          totalRequired: audit.totalRequired,
          scheduled: audit.totalScheduled,
          unscheduled: Math.max(0, audit.totalRequired - audit.totalScheduled),
          hardConflicts: audit.totalViolations,
          roomUtilizationPct: audit.kpi.roomUtilizationPct,
          ruleScore:
            audit.totalRequired > 0
              ? Math.max(
                  0,
                  Math.round((audit.totalScheduled / audit.totalRequired) * 100 - audit.totalViolations * 5),
                )
              : 100,
        },
      }
    } finally {
      signal?.removeEventListener('abort', onAbort)
    }
  }

  // Offline / Local Browser Fallback
  const checkAbort = () => {
    if (signal?.aborted) {
      const err = new Error('ABORTED')
      err.name = 'AbortError'
      throw err
    }
  }

  onProgress?.(18, 'Offline Agent 1: กำลังวิเคราะห์ 7 ตารางและจุดคอขวดความจุห้อง...', 'Offline Agent 1: Analyzing 7 tables & room bottlenecks...')
  await sleep(80)
  checkAbort()

  onProgress?.(50, 'Offline Agent 2–3: กำลังจัดสรรครูและรัน CSP + MRV + Repair...', 'Offline Agent 2–3: Balancing teachers & running CSP + MRV + Repair...')
  await sleep(80)
  checkAbort()

  const result = solveScheduleLocally({
    datasets,
    specialRules,
    customConstraints,
    seed,
    includeBaseline: true,
  })
  checkAbort()

  onProgress?.(100, 'เสร็จสิ้นการจัดตารางเรียน (Offline)', 'Offline schedule complete')
  return result
}

/**
 * Run live Greedy Baseline vs OR-Tools CP-SAT Benchmark via Backend POST /api/benchmarks/compare.
 */
export async function runLiveBackendBenchmark({ datasetId, specialRules = [], seed = 42, timeLimitSec = 15 }) {
  const res = await runBackendBenchmarkCompare({
    datasetId,
    specialRules,
    seed,
    timeLimitSec,
  })
  const bmk = res.benchmark
  return {
    id: bmk.id,
    source: 'backend',
    seed: bmk.seed,
    specialRules: bmk.specialRules,
    algorithmTh: 'Backend Greedy Baseline vs OR-Tools CP-SAT (Agentic)',
    algorithmEn: 'Backend Greedy Baseline vs OR-Tools CP-SAT (Agentic)',
    totalRequired: bmk.baseline.requiredPeriods,
    scheduled: bmk.baseline.scheduledPeriods,
    unscheduled: Math.max(0, bmk.baseline.requiredPeriods - bmk.baseline.scheduledPeriods),
    violations: bmk.baseline.totalViolations,
    durationMs: bmk.baseline.solveTimeMs,
    roomUtilizationPct: null,
    aiScheduled: bmk.aiEngine.scheduledPeriods,
    aiViolations: bmk.aiEngine.totalViolations,
    aiDurationMs: bmk.aiEngine.solveTimeMs,
    aiStatus: bmk.aiEngine.solverStatus,
    baselineStatus: bmk.baseline.solverStatus,
    comparison: bmk.comparison,
    raw: bmk,
  }
}
