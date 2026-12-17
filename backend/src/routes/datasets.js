import crypto from 'node:crypto'
import express from 'express'
import {
  FILE_KEYS,
  parseAndAuditDataset,
  serializeCleansingLogCsv,
} from '../lib/datasetService.js'
import { AppError, assertOwner } from '../lib/errors.js'
import {
  getSampleBundle,
  getTemplateByKey,
  getTemplatesList,
  listSamples,
} from '../lib/samples.js'

function datasetSummaryDto(record) {
  return {
    id: record.id,
    ownerId: record.ownerId,
    name: record.name,
    description: record.description || '',
    sourceType: record.sourceType || 'upload',
    sampleId: record.sampleId || null,
    version: record.version,
    summary: record.summary,
    diagnostics: record.diagnostics,
    cleansingCount: record.cleansingLog?.length || 0,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

export function createDatasetsRouter({ store, requireAuth }) {
  const router = express.Router()

  // Public: CSV templates (7 input files + output_template + CLEANSING_LOG_TEMPLATE)
  router.get('/templates', (req, res) => {
    const file = req.query.file ? String(req.query.file) : null
    const format = String(req.query.format || 'json').toLowerCase()

    if (file) {
      const tpl = getTemplateByKey(file)
      if (!tpl) {
        throw new AppError(404, 'TEMPLATE_NOT_FOUND', `Unknown CSV template: ${file}`)
      }
      if (format === 'csv') {
        res.setHeader('Content-Type', 'text/csv; charset=utf-8')
        res.setHeader('Content-Disposition', `attachment; filename="${tpl.filename}"`)
        return res.send(tpl.csv)
      }
      return res.json({ template: tpl })
    }

    res.json({ templates: getTemplatesList() })
  })

  // Public: Built-in Small / Medium / Large / DATA_A sample catalog
  router.get('/samples', (_req, res) => {
    res.json({ samples: listSamples() })
  })

  // Public: Fetch sample raw CSVs + live preview audit
  router.get('/samples/:sampleId', (req, res) => {
    const bundle = getSampleBundle(req.params.sampleId)
    if (!bundle) {
      throw new AppError(404, 'SAMPLE_NOT_FOUND', `Unknown sample dataset: ${req.params.sampleId}`)
    }
    const autoCleanse = String(req.query.autoCleanse ?? 'true').toLowerCase() !== 'false'
    const audit = parseAndAuditDataset(bundle.files, { autoCleanse })
    res.json({
      sample: {
        id: bundle.id,
        name: bundle.name,
        size: bundle.size,
        description: bundle.description,
      },
      files: bundle.files,
      preview: {
        ok: audit.ok,
        summary: audit.summary,
        diagnostics: audit.diagnostics,
        cleansingLog: audit.cleansingLog,
        warnings: audit.warnings,
        errors: audit.errors,
      },
    })
  })

  // Auth required below
  router.post('/preview', requireAuth, (req, res) => {
    const autoCleanse = req.body?.autoCleanse !== false
    let rawFiles = req.body?.files

    if (!rawFiles && req.body?.sampleId) {
      const bundle = getSampleBundle(req.body.sampleId)
      if (!bundle) {
        throw new AppError(404, 'SAMPLE_NOT_FOUND', `Unknown sampleId: ${req.body.sampleId}`)
      }
      rawFiles = bundle.files
    }

    if (!rawFiles || typeof rawFiles !== 'object') {
      throw new AppError(400, 'MISSING_FILES', 'Provide files object (7 CSV strings) or sampleId')
    }

    const audit = parseAndAuditDataset(rawFiles, { autoCleanse })
    res.json({
      ok: audit.ok,
      autoCleanse,
      summary: audit.summary,
      diagnostics: audit.diagnostics,
      cleansingLog: audit.cleansingLog,
      warnings: audit.warnings,
      errors: audit.errors,
    })
  })

  router.post('/', requireAuth, async (req, res) => {
    const autoCleanse = req.body?.autoCleanse !== false
    let rawFiles = req.body?.files
    let sourceType = 'upload'
    let sampleId = null
    let defaultName = 'Imported Dataset'

    if (!rawFiles && req.body?.sampleId) {
      const bundle = getSampleBundle(req.body.sampleId)
      if (!bundle) {
        throw new AppError(404, 'SAMPLE_NOT_FOUND', `Unknown sampleId: ${req.body.sampleId}`)
      }
      rawFiles = bundle.files
      sourceType = 'sample'
      sampleId = bundle.id
      defaultName = bundle.name
    }

    if (!rawFiles || typeof rawFiles !== 'object') {
      throw new AppError(400, 'MISSING_FILES', 'Provide files object (7 CSV strings) or sampleId')
    }

    const name = String(req.body?.name || defaultName).trim().slice(0, 160)
    const description = String(req.body?.description || '').trim().slice(0, 500)

    const audit = parseAndAuditDataset(rawFiles, { autoCleanse })
    if (!audit.ok) {
      throw new AppError(422, 'INVALID_DATASET', 'Dataset validation failed with blocking errors', {
        errors: audit.errors,
        warnings: audit.warnings,
        cleansingLog: audit.cleansingLog,
      })
    }

    const now = new Date().toISOString()
    const record = {
      id: `ds_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`,
      ownerId: req.user.id,
      name,
      description,
      sourceType,
      sampleId,
      version: 1,
      data: audit.data,
      summary: audit.summary,
      diagnostics: audit.diagnostics,
      cleansingLog: audit.cleansingLog,
      warnings: audit.warnings,
      cleanedCsvFiles: audit.cleanedCsvFiles,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    }

    await store.set('datasets', record.id, record)

    res.status(201).json({
      dataset: datasetSummaryDto(record),
      cleansingLog: record.cleansingLog,
      warnings: record.warnings,
    })
  })

  router.get('/', requireAuth, async (req, res) => {
    const includeDeleted = String(req.query.includeDeleted || 'false').toLowerCase() === 'true'
    const records = await store.list(
      'datasets',
      (d) => String(d.ownerId) === String(req.user.id) && (includeDeleted || !d.deletedAt)
    )
    records.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    res.json({ datasets: records.map(datasetSummaryDto) })
  })

  router.get('/:id', requireAuth, async (req, res) => {
    const record = await store.get('datasets', req.params.id)
    assertOwner(record, req.user.id, 'Dataset')
    if (record.deletedAt) {
      throw new AppError(404, 'NOT_FOUND', 'Dataset not found')
    }

    const includeRows = String(req.query.includeRows || 'true').toLowerCase() !== 'false'
    res.json({
      dataset: {
        ...datasetSummaryDto(record),
        cleansingLog: record.cleansingLog || [],
        warnings: record.warnings || [],
        ...(includeRows ? { data: record.data } : {}),
      },
    })
  })

  router.put('/:id', requireAuth, async (req, res) => {
    const record = await store.get('datasets', req.params.id)
    assertOwner(record, req.user.id, 'Dataset')
    if (record.deletedAt) {
      throw new AppError(404, 'NOT_FOUND', 'Dataset not found')
    }

    const expectedVersionRaw = req.body?.expectedVersion
    if (
      expectedVersionRaw === undefined ||
      expectedVersionRaw === null ||
      typeof expectedVersionRaw === 'boolean' ||
      (typeof expectedVersionRaw === 'string' && expectedVersionRaw.trim() === '')
    ) {
      throw new AppError(400, 'MISSING_EXPECTED_VERSION', 'expectedVersion is required for updates')
    }
    const expectedVersion = Number(expectedVersionRaw)
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
      throw new AppError(400, 'INVALID_EXPECTED_VERSION', 'expectedVersion must be a positive integer')
    }
    if (expectedVersion !== Number(record.version)) {
      throw new AppError(
        409,
        'VERSION_CONFLICT',
        `Dataset version conflict: expected ${expectedVersion}, current is ${record.version}`,
        { expectedVersion, currentVersion: record.version }
      )
    }

    if (req.body?.name !== undefined) {
      const nextName = String(req.body.name).trim().slice(0, 160)
      if (!nextName) {
        throw new AppError(400, 'INVALID_NAME', 'Dataset name cannot be empty')
      }
      record.name = nextName
    }

    if (req.body?.description !== undefined) {
      record.description = String(req.body.description).trim().slice(0, 500)
    }

    if (req.body?.files) {
      const autoCleanse = req.body?.autoCleanse !== false
      const audit = parseAndAuditDataset(req.body.files, { autoCleanse })
      if (!audit.ok) {
        throw new AppError(422, 'INVALID_DATASET', 'Updated dataset failed validation', {
          errors: audit.errors,
          warnings: audit.warnings,
          cleansingLog: audit.cleansingLog,
        })
      }
      record.data = audit.data
      record.summary = audit.summary
      record.diagnostics = audit.diagnostics
      record.cleansingLog = audit.cleansingLog
      record.warnings = audit.warnings
      record.cleanedCsvFiles = audit.cleanedCsvFiles
    }

    record.version += 1
    record.updatedAt = new Date().toISOString()
    await store.set('datasets', record.id, record)

    res.json({
      dataset: datasetSummaryDto(record),
      cleansingLog: record.cleansingLog,
      warnings: record.warnings,
    })
  })

  router.delete('/:id', requireAuth, async (req, res) => {
    const record = await store.get('datasets', req.params.id)
    assertOwner(record, req.user.id, 'Dataset')
    if (record.deletedAt) {
      throw new AppError(404, 'NOT_FOUND', 'Dataset not found')
    }

    record.deletedAt = new Date().toISOString()
    record.updatedAt = record.deletedAt
    await store.set('datasets', record.id, record)

    res.json({ ok: true, id: record.id, deletedAt: record.deletedAt })
  })

  router.get('/:id/cleansing-log', requireAuth, async (req, res) => {
    const record = await store.get('datasets', req.params.id)
    assertOwner(record, req.user.id, 'Dataset')

    const format = String(req.query.format || 'json').toLowerCase()
    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8')
      res.setHeader('Content-Disposition', `attachment; filename="cleansing_log_${record.id}.csv"`)
      return res.send(serializeCleansingLogCsv(record.cleansingLog))
    }

    res.json({
      datasetId: record.id,
      count: (record.cleansingLog || []).length,
      entries: record.cleansingLog || [],
    })
  })

  router.get('/:id/files/:fileKey', requireAuth, async (req, res) => {
    const record = await store.get('datasets', req.params.id)
    assertOwner(record, req.user.id, 'Dataset')

    const key = String(req.params.fileKey || '')
      .trim()
      .toLowerCase()
      .replace(/\.csv$/, '')
    if (!FILE_KEYS.includes(key) || !record.cleanedCsvFiles?.[key]) {
      throw new AppError(404, 'FILE_NOT_FOUND', `Unknown dataset file: ${req.params.fileKey}`)
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="${key}.csv"`)
    res.send(record.cleanedCsvFiles[key])
  })

  return router
}
