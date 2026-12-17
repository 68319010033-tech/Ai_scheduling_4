import express from 'express'
import { AppError, assertOwner } from '../lib/errors.js'
import { buildScheduleExcelBuffer } from '../lib/excelExporter.js'
import { buildPrintableHtml } from '../lib/htmlExporter.js'
import {
  MAX_EDIT_HISTORY,
  applyScheduleEdits,
  buildTimetableGrids,
  enrichAssignments,
  filterEnrichedAssignments,
  serializeJudgingOutputCsv,
} from '../lib/scheduleService.js'
import { ALL_SPECIAL_RULES, validateSchedule } from '../lib/validator.js'

function scheduleSummaryDto(s) {
  return {
    id: s.id,
    ownerId: s.ownerId,
    datasetId: s.datasetId,
    datasetName: s.datasetName,
    jobId: s.jobId,
    name: s.name,
    version: s.version,
    strategy: s.strategy,
    seed: s.seed,
    specialRules: s.specialRules,
    solverStatus: s.solverStatus,
    valid: Boolean(s.validation?.valid),
    validationSummary: s.validation?.summary || null,
    kpis: s.validation?.kpis
      ? {
          overallRoomUtilizationPct: s.validation.kpis.overallRoomUtilizationPct,
          totalStudentIdleGaps: s.validation.kpis.totalStudentIdleGaps,
          totalPeriod10Classes: s.validation.kpis.totalPeriod10Classes,
          maxTeacherWeeklyLoad: s.validation.kpis.maxTeacherWeeklyLoad,
          maxTeacherDailyLoad: s.validation.kpis.maxTeacherDailyLoad,
          maxGroupDailyLoad: s.validation.kpis.maxGroupDailyLoad,
        }
      : null,
    undoAvailable: (s.editHistory || []).length,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  }
}

export function createSchedulesRouter({ store, requireAuth }) {
  const router = express.Router()

  router.get('/', requireAuth, async (req, res) => {
    const datasetId = req.query.datasetId ? String(req.query.datasetId).trim() : null
    const records = await store.list('schedules', (s) => {
      if (String(s.ownerId) !== String(req.user.id)) return false
      if (datasetId && s.datasetId !== datasetId) return false
      return true
    })
    records.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    res.json({ schedules: records.map(scheduleSummaryDto) })
  })

  router.get('/:id', requireAuth, async (req, res) => {
    const schedule = await store.get('schedules', req.params.id)
    assertOwner(schedule, req.user.id, 'Schedule')

    const datasetRecord = await store.get('datasets', schedule.datasetId)
    if (!datasetRecord || !datasetRecord.data) {
      throw new AppError(404, 'DATASET_NOT_FOUND', 'Associated dataset snapshot not found')
    }

    const enriched = enrichAssignments(datasetRecord.data, schedule.assignments || [])
    const filtered = filterEnrichedAssignments(enriched, req.query)

    const view = String(req.query.view || 'list').toLowerCase()
    let grids = null
    if (view === 'group' || view === 'teacher' || view === 'room') {
      const filterId =
        view === 'group'
          ? req.query.groupId || null
          : view === 'teacher'
            ? req.query.teacherId || null
            : req.query.roomId || null
      grids = buildTimetableGrids(datasetRecord.data, filtered, view, filterId ? String(filterId).trim() : null)
    }

    res.json({
      schedule: scheduleSummaryDto(schedule),
      view,
      totalAssignments: enriched.length,
      filteredCount: filtered.length,
      assignments: filtered,
      ...(grids ? { grids } : {}),
      validation: schedule.validation,
      agentTrace: schedule.agentTrace || [],
      stats: schedule.stats || null,
    })
  })

  router.post('/:id/validate', requireAuth, async (req, res) => {
    const schedule = await store.get('schedules', req.params.id)
    assertOwner(schedule, req.user.id, 'Schedule')

    const datasetRecord = await store.get('datasets', schedule.datasetId)
    if (!datasetRecord || !datasetRecord.data) {
      throw new AppError(404, 'DATASET_NOT_FOUND', 'Associated dataset snapshot not found')
    }

    let rulesToCheck = schedule.specialRules || []
    if (req.body?.specialRules !== undefined) {
      if (!Array.isArray(req.body.specialRules)) {
        throw new AppError(400, 'INVALID_SPECIAL_RULES', 'specialRules must be an array')
      }
      const bad = req.body.specialRules.find(
        (r) => !ALL_SPECIAL_RULES.includes(String(r || '').trim().toUpperCase())
      )
      if (bad !== undefined) {
        throw new AppError(400, 'INVALID_SPECIAL_RULES', `Unknown special rule '${bad}'`)
      }
      rulesToCheck = req.body.specialRules
    }

    const validation = validateSchedule(datasetRecord.data, schedule.assignments || [], rulesToCheck)
    res.json({
      scheduleId: schedule.id,
      checkedSpecialRules: validation.summary.activeSpecialRules,
      validation,
    })
  })

  router.post('/:id/edit', requireAuth, async (req, res) => {
    const schedule = await store.get('schedules', req.params.id)
    assertOwner(schedule, req.user.id, 'Schedule')

    const datasetRecord = await store.get('datasets', schedule.datasetId)
    if (!datasetRecord || !datasetRecord.data) {
      throw new AppError(404, 'DATASET_NOT_FOUND', 'Associated dataset snapshot not found')
    }

    const dryRun = Boolean(req.body?.dryRun)
    const allowInvalid = Boolean(req.body?.allowInvalid)
    const { nextAssignments, applied, validation } = applyScheduleEdits(
      datasetRecord.data,
      schedule.assignments || [],
      req.body?.edits,
      schedule.specialRules || []
    )

    if (dryRun) {
      return res.json({
        dryRun: true,
        wouldBeValid: validation.valid,
        applied,
        validation,
      })
    }

    const expectedVersionRaw = req.body?.expectedVersion
    if (
      expectedVersionRaw === undefined ||
      expectedVersionRaw === null ||
      typeof expectedVersionRaw === 'boolean' ||
      (typeof expectedVersionRaw === 'string' && expectedVersionRaw.trim() === '')
    ) {
      throw new AppError(400, 'MISSING_EXPECTED_VERSION', 'expectedVersion is required when committing edits')
    }
    const expectedVersion = Number(expectedVersionRaw)
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
      throw new AppError(400, 'INVALID_EXPECTED_VERSION', 'expectedVersion must be a positive integer')
    }
    if (expectedVersion !== Number(schedule.version)) {
      throw new AppError(
        409,
        'VERSION_CONFLICT',
        `Schedule version conflict: expected ${expectedVersion}, current is ${schedule.version}`,
        { expectedVersion, currentVersion: schedule.version }
      )
    }

    if (!validation.valid && !allowInvalid) {
      throw new AppError(
        422,
        'SCHEDULE_CONFLICT',
        `Edit introduced ${validation.summary.totalViolations} constraint violation(s). Preview with dryRun=true or pass allowInvalid=true to force save.`,
        { validationSummary: validation.summary, violationsByRule: validation.violationsByRule }
      )
    }

    const history = Array.isArray(schedule.editHistory) ? [...schedule.editHistory] : []
    history.push({
      version: schedule.version,
      savedAt: new Date().toISOString(),
      assignments: schedule.assignments,
    })
    while (history.length > MAX_EDIT_HISTORY) {
      history.shift()
    }

    schedule.assignments = nextAssignments
    schedule.validation = validation
    schedule.editHistory = history
    schedule.version += 1
    schedule.updatedAt = new Date().toISOString()

    await store.set('schedules', schedule.id, schedule)

    res.json({
      dryRun: false,
      schedule: scheduleSummaryDto(schedule),
      applied,
      validation,
    })
  })

  router.post('/:id/undo', requireAuth, async (req, res) => {
    const schedule = await store.get('schedules', req.params.id)
    assertOwner(schedule, req.user.id, 'Schedule')

    const expectedVersionRaw = req.body?.expectedVersion
    if (
      expectedVersionRaw === undefined ||
      expectedVersionRaw === null ||
      typeof expectedVersionRaw === 'boolean' ||
      (typeof expectedVersionRaw === 'string' && expectedVersionRaw.trim() === '')
    ) {
      throw new AppError(400, 'MISSING_EXPECTED_VERSION', 'expectedVersion is required for undo')
    }
    const expectedVersion = Number(expectedVersionRaw)
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
      throw new AppError(400, 'INVALID_EXPECTED_VERSION', 'expectedVersion must be a positive integer')
    }
    if (expectedVersion !== Number(schedule.version)) {
      throw new AppError(
        409,
        'VERSION_CONFLICT',
        `Schedule version conflict: expected ${expectedVersion}, current is ${schedule.version}`,
        { expectedVersion, currentVersion: schedule.version }
      )
    }

    const history = Array.isArray(schedule.editHistory) ? [...schedule.editHistory] : []
    if (history.length === 0) {
      throw new AppError(400, 'NOTHING_TO_UNDO', 'No previous edit snapshot available to undo')
    }

    const datasetRecord = await store.get('datasets', schedule.datasetId)
    if (!datasetRecord || !datasetRecord.data) {
      throw new AppError(404, 'DATASET_NOT_FOUND', 'Associated dataset snapshot not found')
    }

    const prev = history.pop()
    schedule.assignments = prev.assignments
    schedule.validation = validateSchedule(
      datasetRecord.data,
      schedule.assignments,
      schedule.specialRules || []
    )
    schedule.editHistory = history
    schedule.version += 1
    schedule.updatedAt = new Date().toISOString()

    await store.set('schedules', schedule.id, schedule)

    res.json({
      schedule: scheduleSummaryDto(schedule),
      restoredFromVersion: prev.version,
      validation: schedule.validation,
    })
  })

  router.get('/:id/export', requireAuth, async (req, res) => {
    const schedule = await store.get('schedules', req.params.id)
    assertOwner(schedule, req.user.id, 'Schedule')

    const datasetRecord = await store.get('datasets', schedule.datasetId)
    if (!datasetRecord || !datasetRecord.data) {
      throw new AppError(404, 'DATASET_NOT_FOUND', 'Associated dataset snapshot not found')
    }

    const format = String(req.query.format || 'csv').trim().toLowerCase()

    if (format === 'csv') {
      // Strictly 5 columns per AI60-FINAL output_template.csv
      const csvText = serializeJudgingOutputCsv(schedule.assignments || [])
      res.setHeader('Content-Type', 'text/csv; charset=utf-8')
      res.setHeader('Content-Disposition', `attachment; filename="output_${schedule.id}.csv"`)
      return res.send(csvText)
    }

    if (format === 'xlsx' || format === 'excel') {
      const buffer = await buildScheduleExcelBuffer({
        dataset: datasetRecord.data,
        schedule,
      })
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      )
      res.setHeader('Content-Disposition', `attachment; filename="timetable_${schedule.id}.xlsx"`)
      return res.send(buffer)
    }

    if (format === 'html') {
      const view = String(req.query.view || 'group').toLowerCase()
      const filterId =
        req.query.groupId || req.query.teacherId || req.query.roomId || null
      const html = buildPrintableHtml({
        dataset: datasetRecord.data,
        schedule,
        view,
        filterId: filterId ? String(filterId).trim() : null,
      })
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      return res.send(html)
    }

    if (format === 'json' || format === 'report') {
      return res.json({
        schedule: scheduleSummaryDto(schedule),
        validation: schedule.validation,
        agentTrace: schedule.agentTrace || [],
        stats: schedule.stats || null,
        assignments: schedule.assignments || [],
      })
    }

    throw new AppError(
      400,
      'INVALID_EXPORT_FORMAT',
      `Unsupported export format '${format}'. Allowed: csv, xlsx, html, json`
    )
  })

  return router
}
