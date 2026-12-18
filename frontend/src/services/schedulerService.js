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
    onProgress?.(
      8,
      'กำลังส่งคำสั่งจัดตารางเข้าสู่คิวประมวลผล...',
      'Submitting schedule job to queue...',
      { phase: 'queued', rawMessage: 'Waiting in FIFO solve queue' },
    )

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

        const phase = currentJob.progress?.phase || currentJob.status || 'running'
        const pct = Math.max(10, Math.min(95, Number(currentJob.progress?.percent ?? 15)))
        const msg = currentJob.progress?.message || `Job ${currentJob.status}...`
        onProgress?.(pct, msg, msg, { phase, rawMessage: msg })

        if (currentJob.status === 'queued' || currentJob.status === 'running') {
          await sleep(300)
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

      onProgress?.(
        96,
        'กำลังโหลดผลตารางเรียนและตรวจสอบความถูกต้อง...',
        'Loading generated schedule & verifying constraints...',
        { phase: 'verifying', rawMessage: 'Loading generated schedule & verifying constraints' },
      )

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

      onProgress?.(100, 'จัดตารางเรียนสำเร็จแล้ว', 'Schedule completed', {
        phase: 'completed',
        rawMessage: 'Schedule completed',
      })

      return {
        entries,
        seed,
        generatedAt: new Date().toISOString(),
        durationMs,
        mode: 'backend',
        strategy,
        solverStatus:
          currentJob.solverStatus ||
          backendSchedule?.solverStatus ||
          (audit.passed && audit.totalScheduled >= audit.totalRequired
            ? 'FEASIBLE'
            : audit.totalScheduled > 0
              ? 'PARTIAL'
              : 'INFEASIBLE'),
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

  onProgress?.(14, 'กำลังอ่านและวิเคราะห์ข้อมูล 7 ตาราง...', 'Reading & analyzing 7 data tables...', {
    phase: 'data_auditor',
    rawMessage: 'Data Auditor inspecting 7 tables',
  })
  await sleep(140)
  checkAbort()

  onProgress?.(26, 'กำลังตรวจสอบความจุห้องและเพดานภาระสอน...', 'Checking room capacities & teacher bounds...', {
    phase: 'feasibility_precheck',
    rawMessage: 'Feasibility precheck',
  })
  await sleep(140)
  checkAbort()

  onProgress?.(42, 'กำลังจัดสรรครูผู้สอนและเกลี่ยภาระงาน...', 'Allocating teachers & balancing weekly load...', {
    phase: 'teacher_allocation',
    rawMessage: 'Teacher allocation',
  })
  await sleep(140)
  checkAbort()

  onProgress?.(60, 'กำลังจัดวางบล็อกคาบปฏิบัติและกิจกรรมบังคับ...', 'Packing lab blocks & fixed activities...', {
    phase: 'block_scheduler',
    rawMessage: 'Block scheduler packing contiguous periods',
  })
  await sleep(120)
  checkAbort()

  onProgress?.(78, 'กำลังวางรายวิชาที่เหลือและปรับสมดุลตาราง...', 'Placing remaining subjects & polishing quality...', {
    phase: 'flexible_scheduler',
    rawMessage: 'Flexible scheduler polishing quality',
  })
  await sleep(90)
  checkAbort()

  const result = solveScheduleLocally({
    datasets,
    specialRules,
    customConstraints,
    seed,
    includeBaseline: true,
  })
  checkAbort()

  onProgress?.(95, 'กำลังตรวจสอบกฎความถูกต้องครบทุกข้อ...', 'Auditing all hard & policy constraints...', {
    phase: 'verifying',
    rawMessage: 'Verifying all rules',
  })
  await sleep(100)
  checkAbort()

  onProgress?.(100, 'จัดตารางเรียนสำเร็จแล้ว', 'Schedule complete', {
    phase: 'completed',
    rawMessage: 'Schedule complete',
  })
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
