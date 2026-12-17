import crypto from 'node:crypto'
import { AppError, assertOwner } from './errors.js'
import { ALL_SPECIAL_RULES, validateSchedule } from './validator.js'
import { spawnSolverWorker } from './workerRunner.js'

const MAX_SEED = 2147483647
const VALID_STRATEGIES = new Set(['agentic', 'cpsat', 'greedy'])

export function validateSolveOptions(body = {}) {
  const seedProvided =
    body.seed !== undefined &&
    body.seed !== null &&
    !(typeof body.seed === 'string' && body.seed.trim() === '')
  const seedRaw = seedProvided ? body.seed : 42
  if (typeof seedRaw === 'boolean') {
    throw new AppError(400, 'INVALID_SEED', `seed must be a 32-bit non-negative integer between 0 and ${MAX_SEED}`, {
      received: seedRaw,
    })
  }
  const seed = Number(seedRaw)
  if (!Number.isInteger(seed) || seed < 0 || seed > MAX_SEED) {
    throw new AppError(
      400,
      'INVALID_SEED',
      `seed must be a 32-bit non-negative integer between 0 and ${MAX_SEED}`,
      { received: seedRaw }
    )
  }

  const timeProvided =
    body.timeLimitSec !== undefined &&
    body.timeLimitSec !== null &&
    !(typeof body.timeLimitSec === 'string' && body.timeLimitSec.trim() === '')
  const timeLimitRaw = timeProvided ? body.timeLimitSec : 20
  if (typeof timeLimitRaw === 'boolean') {
    throw new AppError(400, 'INVALID_TIME_LIMIT', 'timeLimitSec must be a number between 1 and 120 seconds', {
      received: timeLimitRaw,
    })
  }
  const timeLimitSec = Number(timeLimitRaw)
  if (!Number.isFinite(timeLimitSec) || timeLimitSec < 1 || timeLimitSec > 120) {
    throw new AppError(
      400,
      'INVALID_TIME_LIMIT',
      'timeLimitSec must be a number between 1 and 120 seconds',
      { received: timeLimitRaw }
    )
  }

  const strategy = String(body.strategy || 'agentic').trim().toLowerCase()
  if (!VALID_STRATEGIES.has(strategy)) {
    throw new AppError(
      400,
      'INVALID_STRATEGY',
      `strategy must be one of: ${[...VALID_STRATEGIES].join(', ')}`,
      { received: body.strategy }
    )
  }

  const rawRules = body.specialRules === undefined ? [] : body.specialRules
  if (!Array.isArray(rawRules)) {
    throw new AppError(400, 'INVALID_SPECIAL_RULES', 'specialRules must be an array of rule codes (A-E)')
  }
  const normalizedSet = new Set()
  for (const r of rawRules) {
    const code = String(r || '').trim().toUpperCase()
    if (!ALL_SPECIAL_RULES.includes(code)) {
      throw new AppError(
        400,
        'INVALID_SPECIAL_RULES',
        `Unknown special rule '${r}'. Allowed values: ${ALL_SPECIAL_RULES.join(', ')}`,
        { invalidRule: r }
      )
    }
    normalizedSet.add(code)
  }
  const specialRules = ALL_SPECIAL_RULES.filter((r) => normalizedSet.has(r))
  const optimizeSoft = body.optimizeSoft !== false

  return { seed, timeLimitSec, strategy, specialRules, optimizeSoft }
}

export function createJobQueue({ store, config }) {
  const maxConcurrent = Math.max(1, Number(config.maxConcurrentJobs || 1))
  const pendingIds = []
  const activeRunners = new Map() // jobId -> { cancel, job }

  async function recoverStaleJobs() {
    const stale = await store.list(
      'jobs',
      (j) => j.status === 'queued' || j.status === 'running'
    )
    const now = new Date().toISOString()
    for (const job of stale) {
      job.status = 'failed'
      job.error = {
        code: 'SERVER_RESTARTED',
        message: 'Job was interrupted by a server restart; please re-run',
      }
      job.finishedAt = now
      job.updatedAt = now
      await store.set('jobs', job.id, job)
    }
    return stale.length
  }

  async function enqueueJob({ ownerId, dataset, options, idempotencyKey = null, label = '' }) {
    if (idempotencyKey) {
      const idxKey = `${ownerId}:${idempotencyKey}`
      const existingJobId = await store.getIndex('job_idempotency', idxKey)
      if (existingJobId) {
        const existingJob = await store.get('jobs', existingJobId)
        if (existingJob && String(existingJob.ownerId) === String(ownerId)) {
          return { job: existingJob, deduplicated: true }
        }
      }
    }

    const now = new Date().toISOString()
    const job = {
      id: `job_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`,
      ownerId,
      datasetId: dataset.id,
      datasetName: dataset.name,
      datasetVersion: dataset.version,
      label: String(label || `${dataset.name} (${options.strategy})`).slice(0, 160),
      status: 'queued',
      options,
      progress: {
        phase: 'queued',
        percent: 0,
        message: 'Waiting in FIFO solve queue',
      },
      scheduleId: null,
      solverStatus: null,
      validationSummary: null,
      unscheduled: [],
      diagnostics: [],
      agentTrace: [],
      stats: null,
      error: null,
      createdAt: now,
      startedAt: null,
      finishedAt: null,
      updatedAt: now,
    }

    await store.set('jobs', job.id, job)
    if (idempotencyKey) {
      await store.setIndex('job_idempotency', `${ownerId}:${idempotencyKey}`, job.id)
    }

    pendingIds.push(job.id)
    void drain()

    return { job, deduplicated: false }
  }

  async function drain() {
    while (activeRunners.size < maxConcurrent && pendingIds.length > 0) {
      const nextJobId = pendingIds.shift()
      const job = await store.get('jobs', nextJobId)
      if (!job || job.status !== 'queued') continue

      void runSingleJob(job)
    }
  }

  async function runSingleJob(job) {
    const startIso = new Date().toISOString()
    job.status = 'running'
    job.startedAt = startIso
    job.updatedAt = startIso
    job.progress = {
      phase: 'starting',
      percent: 5,
      message: 'Launching optimization worker',
    }
    await store.set('jobs', job.id, job)

    const datasetRecord = await store.get('datasets', job.datasetId)
    if (!datasetRecord || !datasetRecord.data) {
      job.status = 'failed'
      job.error = { code: 'DATASET_MISSING', message: 'Dataset snapshot is no longer available' }
      job.finishedAt = new Date().toISOString()
      job.updatedAt = job.finishedAt
      await store.set('jobs', job.id, job)
      void drain()
      return
    }

    let lastProgressWrite = 0
    const runner = spawnSolverWorker({
      payload: {
        dataset: datasetRecord.data,
        specialRules: job.options.specialRules,
        strategy: job.options.strategy,
        seed: job.options.seed,
        timeLimitSec: job.options.timeLimitSec,
        optimizeSoft: job.options.optimizeSoft,
      },
      config,
      onProgress: (evt) => {
        job.progress = {
          phase: evt.phase || 'running',
          percent: Number(evt.percent ?? job.progress.percent),
          message: evt.message || '',
        }
        job.updatedAt = new Date().toISOString()
        const nowMs = Date.now()
        if (nowMs - lastProgressWrite >= 250 || evt.percent >= 100) {
          lastProgressWrite = nowMs
          void store.set('jobs', job.id, job).catch(() => {})
        }
      },
    })

    activeRunners.set(job.id, { cancel: runner.cancel, ownerId: job.ownerId })

    try {
      const outcome = await runner.promise
      activeRunners.delete(job.id)

      // Reload latest job state in case cancelJob already marked it cancelled
      const fresh = (await store.get('jobs', job.id)) || job
      if (outcome.cancelled || fresh.status === 'cancelled') {
        fresh.status = 'cancelled'
        fresh.finishedAt = fresh.finishedAt || new Date().toISOString()
        fresh.updatedAt = fresh.finishedAt
        fresh.progress = { phase: 'cancelled', percent: 100, message: 'Job cancelled by user' }
        await store.set('jobs', fresh.id, fresh)
        return
      }

      const workerRes = outcome.result
      const tVal0 = performance.now()
      const validation = validateSchedule(
        datasetRecord.data,
        workerRes.assignments || [],
        job.options.specialRules
      )
      const valMs = Math.round((performance.now() - tVal0) * 100) / 100

      const agentTrace = [
        ...(workerRes.agentTrace || []),
        {
          agent: 'IndependentVerifierAgent',
          status: validation.valid ? 'passed' : 'failed',
          durationMs: valMs,
          summary: validation.valid
            ? `Independent JS verification PASSED: 0 violations across H1-H10 & active rules [${job.options.specialRules.join(',') || 'none'}] (${validation.summary.scheduledPeriods}/${validation.summary.requiredPeriods} periods).`
            : `Independent JS verification found ${validation.summary.totalViolations} violation(s) (${validation.summary.scheduledPeriods}/${validation.summary.requiredPeriods} periods scheduled).`,
          details: validation.summary,
        },
      ]

      let scheduleId = null
      if (Array.isArray(workerRes.assignments) && workerRes.assignments.length > 0) {
        const nowIso = new Date().toISOString()
        const scheduleRecord = {
          id: `sch_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`,
          ownerId: job.ownerId,
          datasetId: job.datasetId,
          datasetName: job.datasetName,
          jobId: job.id,
          name: `${job.datasetName} — ${job.options.strategy.toUpperCase()} (seed ${job.options.seed})`,
          version: 1,
          strategy: job.options.strategy,
          seed: job.options.seed,
          specialRules: job.options.specialRules,
          solverStatus: workerRes.status,
          assignments: workerRes.assignments,
          validation,
          agentTrace,
          stats: workerRes.stats || null,
          editHistory: [],
          createdAt: nowIso,
          updatedAt: nowIso,
        }
        await store.set('schedules', scheduleRecord.id, scheduleRecord)
        scheduleId = scheduleRecord.id
      }

      const doneIso = new Date().toISOString()
      fresh.status = 'completed'
      fresh.scheduleId = scheduleId
      fresh.solverStatus = workerRes.status
      fresh.validationSummary = validation.summary
      fresh.unscheduled = workerRes.unscheduled || validation.unscheduledItems || []
      fresh.diagnostics = workerRes.diagnostics || []
      fresh.agentTrace = agentTrace
      fresh.stats = workerRes.stats || null
      fresh.progress = {
        phase: 'completed',
        percent: 100,
        message: validation.valid
          ? `Schedule verified with 0 conflicts (${validation.summary.scheduledPeriods}/${validation.summary.requiredPeriods})`
          : `Finished with status ${workerRes.status} (${validation.summary.totalViolations} violation(s))`,
      }
      fresh.finishedAt = doneIso
      fresh.updatedAt = doneIso
      await store.set('jobs', fresh.id, fresh)
    } catch (err) {
      activeRunners.delete(job.id)
      const fresh = (await store.get('jobs', job.id)) || job
      if (fresh.status !== 'cancelled') {
        const doneIso = new Date().toISOString()
        fresh.status = 'failed'
        fresh.error = {
          code: 'WORKER_FAILED',
          message: err?.message || 'Solver worker failed unexpectedly',
        }
        fresh.progress = { phase: 'failed', percent: 100, message: fresh.error.message }
        fresh.finishedAt = doneIso
        fresh.updatedAt = doneIso
        await store.set('jobs', fresh.id, fresh)
      }
    } finally {
      void drain()
    }
  }

  async function cancelJob(jobId, ownerId) {
    const job = await store.get('jobs', jobId)
    assertOwner(job, ownerId, 'Job')

    if (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') {
      return job
    }

    const now = new Date().toISOString()
    job.status = 'cancelled'
    job.finishedAt = now
    job.updatedAt = now
    job.progress = { phase: 'cancelled', percent: 100, message: 'Job cancelled by user' }
    await store.set('jobs', job.id, job)

    const qIdx = pendingIds.indexOf(job.id)
    if (qIdx >= 0) {
      pendingIds.splice(qIdx, 1)
    }

    const active = activeRunners.get(job.id)
    if (active) {
      active.cancel()
    }

    return job
  }

  async function getQueueStatus(ownerId) {
    const userJobs = await store.list(
      'jobs',
      (j) => String(j.ownerId) === String(ownerId) && (j.status === 'queued' || j.status === 'running')
    )
    return {
      maxConcurrentJobs: maxConcurrent,
      activeCount: activeRunners.size,
      queuedCount: pendingIds.length,
      userRunningCount: userJobs.filter((j) => j.status === 'running').length,
      userQueuedCount: userJobs.filter((j) => j.status === 'queued').length,
      pendingJobIds: userJobs.map((j) => j.id),
    }
  }

  function shutdown() {
    pendingIds.length = 0
    for (const { cancel } of activeRunners.values()) {
      cancel()
    }
    activeRunners.clear()
  }

  return {
    recoverStaleJobs,
    enqueueJob,
    cancelJob,
    getQueueStatus,
    shutdown,
  }
}
