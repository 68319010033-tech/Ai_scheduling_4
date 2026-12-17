import express from 'express'
import { AppError, assertOwner } from '../lib/errors.js'
import { validateSolveOptions } from '../lib/jobQueue.js'

export function createJobsRouter({ store, jobQueue, requireAuth }) {
  const router = express.Router()

  router.get('/queue/status', requireAuth, async (req, res) => {
    const status = await jobQueue.getQueueStatus(req.user.id)
    res.json({ queue: status })
  })

  router.post('/', requireAuth, async (req, res) => {
    const datasetId = String(req.body?.datasetId || '').trim()
    if (!datasetId) {
      throw new AppError(400, 'MISSING_DATASET_ID', 'datasetId is required')
    }

    const dataset = await store.get('datasets', datasetId)
    assertOwner(dataset, req.user.id, 'Dataset')
    if (dataset.deletedAt) {
      throw new AppError(404, 'NOT_FOUND', 'Dataset not found')
    }

    const options = validateSolveOptions(req.body)
    const idempotencyKeyRaw = req.get('idempotency-key') || req.body?.idempotencyKey || ''
    const idempotencyKey = String(idempotencyKeyRaw).trim().slice(0, 128) || null
    const label = req.body?.label ? String(req.body.label).trim() : ''

    const { job, deduplicated } = await jobQueue.enqueueJob({
      ownerId: req.user.id,
      dataset,
      options,
      idempotencyKey,
      label,
    })

    res.status(deduplicated ? 200 : 202).json({ job, deduplicated })
  })

  router.get('/', requireAuth, async (req, res) => {
    const datasetId = req.query.datasetId ? String(req.query.datasetId).trim() : null
    const status = req.query.status ? String(req.query.status).trim().toLowerCase() : null

    const jobs = await store.list('jobs', (j) => {
      if (String(j.ownerId) !== String(req.user.id)) return false
      if (datasetId && j.datasetId !== datasetId) return false
      if (status && j.status !== status) return false
      return true
    })

    jobs.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    res.json({ jobs })
  })

  router.get('/:id', requireAuth, async (req, res) => {
    const job = await store.get('jobs', req.params.id)
    assertOwner(job, req.user.id, 'Job')
    res.json({ job })
  })

  router.post('/:id/cancel', requireAuth, async (req, res) => {
    const job = await jobQueue.cancelJob(req.params.id, req.user.id)
    res.json({ job })
  })

  return router
}
