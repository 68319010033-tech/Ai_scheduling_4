import crypto from 'node:crypto'
import express from 'express'
import { AppError, assertOwner } from '../lib/errors.js'
import { validateSolveOptions } from '../lib/jobQueue.js'
import { validateSchedule } from '../lib/validator.js'
import { spawnSolverWorker } from '../lib/workerRunner.js'

export function createBenchmarksRouter({ store, config, requireAuth }) {
  const router = express.Router()
  let compareTail = Promise.resolve()

  function runSequentially(task) {
    const next = compareTail.then(task, task)
    compareTail = next.catch(() => {})
    return next
  }

  router.post('/compare', requireAuth, async (req, res) => {
    const datasetId = String(req.body?.datasetId || '').trim()
    if (!datasetId) {
      throw new AppError(400, 'MISSING_DATASET_ID', 'datasetId is required')
    }

    const dataset = await store.get('datasets', datasetId)
    assertOwner(dataset, req.user.id, 'Dataset')
    if (dataset.deletedAt) {
      throw new AppError(404, 'NOT_FOUND', 'Dataset not found')
    }

    const opts = validateSolveOptions({
      ...req.body,
      strategy: 'agentic',
      timeLimitSec: req.body?.timeLimitSec ?? 15,
    })

    const benchmark = await runSequentially(async () => {
      // 1. Run Greedy Baseline on identical dataset, rules, and seed
      const greedyRun = await spawnSolverWorker({
        payload: {
          dataset: dataset.data,
          specialRules: opts.specialRules,
          strategy: 'greedy',
          seed: opts.seed,
          timeLimitSec: Math.min(10, opts.timeLimitSec),
          optimizeSoft: false,
        },
        config,
      }).promise

      if (greedyRun.cancelled || !greedyRun.result?.ok) {
        throw new AppError(500, 'BENCHMARK_FAILED', 'Greedy baseline worker failed')
      }
      const greedyVal = validateSchedule(
        dataset.data,
        greedyRun.result.assignments || [],
        opts.specialRules
      )

      // 2. Run AI Engine (OR-Tools CP-SAT Agentic) on identical dataset, rules, and seed
      const aiRun = await spawnSolverWorker({
        payload: {
          dataset: dataset.data,
          specialRules: opts.specialRules,
          strategy: 'agentic',
          seed: opts.seed,
          timeLimitSec: opts.timeLimitSec,
          optimizeSoft: opts.optimizeSoft,
        },
        config,
      }).promise

      if (aiRun.cancelled || !aiRun.result?.ok) {
        throw new AppError(500, 'BENCHMARK_FAILED', 'AI CP-SAT worker failed')
      }
      const aiVal = validateSchedule(
        dataset.data,
        aiRun.result.assignments || [],
        opts.specialRules
      )

      const record = {
        id: `bmk_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`,
        ownerId: req.user.id,
        datasetId: dataset.id,
        datasetName: dataset.name,
        seed: opts.seed,
        specialRules: opts.specialRules,
        timeLimitSec: opts.timeLimitSec,
        baseline: {
          strategy: 'greedy',
          solverStatus: greedyRun.result.status,
          solveTimeMs: greedyRun.result.stats?.totalTimeMs ?? 0,
          valid: greedyVal.valid,
          scheduledPeriods: greedyVal.summary.scheduledPeriods,
          requiredPeriods: greedyVal.summary.requiredPeriods,
          completionPct: greedyVal.summary.completionPct,
          totalViolations: greedyVal.summary.totalViolations,
          unscheduledCount: greedyVal.unscheduledItems.length,
          totalStudentIdleGaps: greedyVal.kpis.totalStudentIdleGaps,
          totalPeriod10Classes: greedyVal.kpis.totalPeriod10Classes,
        },
        aiEngine: {
          strategy: 'agentic_cpsat',
          solverStatus: aiRun.result.status,
          solveTimeMs: aiRun.result.stats?.totalTimeMs ?? 0,
          valid: aiVal.valid,
          scheduledPeriods: aiVal.summary.scheduledPeriods,
          requiredPeriods: aiVal.summary.requiredPeriods,
          completionPct: aiVal.summary.completionPct,
          totalViolations: aiVal.summary.totalViolations,
          unscheduledCount: aiVal.unscheduledItems.length,
          totalStudentIdleGaps: aiVal.kpis.totalStudentIdleGaps,
          totalPeriod10Classes: aiVal.kpis.totalPeriod10Classes,
          agentTrace: aiRun.result.agentTrace || [],
        },
        comparison: {
          additionalPeriodsScheduled:
            aiVal.summary.scheduledPeriods - greedyVal.summary.scheduledPeriods,
          violationReduction:
            greedyVal.summary.totalViolations - aiVal.summary.totalViolations,
          completionGainPct:
            Math.round((aiVal.summary.completionPct - greedyVal.summary.completionPct) * 10) / 10,
          idleGapReduction:
            greedyVal.kpis.totalStudentIdleGaps - aiVal.kpis.totalStudentIdleGaps,
          aiAchievedZeroConflicts: aiVal.valid,
          baselineAchievedZeroConflicts: greedyVal.valid,
        },
        createdAt: new Date().toISOString(),
      }

      await store.set('benchmarks', record.id, record)
      return record
    })

    res.status(201).json({ benchmark })
  })

  router.get('/', requireAuth, async (req, res) => {
    const records = await store.list(
      'benchmarks',
      (b) => String(b.ownerId) === String(req.user.id)
    )
    records.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    res.json({ benchmarks: records })
  })

  router.get('/:id', requireAuth, async (req, res) => {
    const record = await store.get('benchmarks', req.params.id)
    assertOwner(record, req.user.id, 'Benchmark')
    res.json({ benchmark: record })
  })

  return router
}
