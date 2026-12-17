import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import ExcelJS from 'exceljs'
import { CookieJar, pollJob, startTestServer } from './helpers.js'

describe('End-to-End Jobs, CP-SAT Determinism/Diversity, Manual Edit/Undo, Exports & Benchmarks', () => {
  let srv
  let jar
  let smallDsId
  let dataADsId

  before(async () => {
    srv = await startTestServer()
    jar = new CookieJar(srv.baseUrl)
    await jar.request('POST', '/api/auth/register', {
      body: { email: 'solver@loeitech.ac.th', password: 'Password123!', name: 'Solver Tester' },
    })

    const s1 = await jar.request('POST', '/api/datasets', {
      body: { sampleId: 'small', name: 'Small Test Campus' },
    })
    smallDsId = s1.data.dataset.id

    const s2 = await jar.request('POST', '/api/datasets', {
      body: { sampleId: 'data_a', name: 'DATA_A Official' },
    })
    dataADsId = s2.data.dataset.id
  })

  after(async () => {
    await srv.close()
  })

  it('rejects out-of-range seeds, invalid rules, and unknown strategies before spawning workers', async () => {
    for (const badSeed of [-1, 99999999999, 'abc', 1.5]) {
      const r = await jar.request('POST', '/api/jobs', {
        body: { datasetId: smallDsId, seed: badSeed },
      })
      assert.equal(r.status, 400)
      assert.equal(r.data.error.code, 'INVALID_SEED')
    }

    const badRule = await jar.request('POST', '/api/jobs', {
      body: { datasetId: smallDsId, specialRules: ['A', 'Z'] },
    })
    assert.equal(badRule.status, 400)
    assert.equal(badRule.data.error.code, 'INVALID_SPECIAL_RULES')

    const badStrat = await jar.request('POST', '/api/jobs', {
      body: { datasetId: smallDsId, strategy: 'magic' },
    })
    assert.equal(badStrat.status, 400)
    assert.equal(badStrat.data.error.code, 'INVALID_STRATEGY')
  })

  it('solves small sample under all 5 special rules, supports Idempotency-Key, determinism, and diversity', async () => {
    const j1 = await jar.request('POST', '/api/jobs', {
      headers: { 'Idempotency-Key': 'idem-run-1' },
      body: { datasetId: smallDsId, specialRules: ['A', 'B', 'C', 'D', 'E'], seed: 1, timeLimitSec: 15 },
    })
    assert.equal(j1.status, 202)
    assert.equal(j1.data.deduplicated, false)

    // Same Idempotency-Key returns same job without enqueuing twice
    const j1Dup = await jar.request('POST', '/api/jobs', {
      headers: { 'Idempotency-Key': 'idem-run-1' },
      body: { datasetId: smallDsId, specialRules: ['A', 'B', 'C', 'D', 'E'], seed: 1, timeLimitSec: 15 },
    })
    assert.equal(j1Dup.status, 200)
    assert.equal(j1Dup.data.deduplicated, true)
    assert.equal(j1Dup.data.job.id, j1.data.job.id)

    const done1 = await pollJob(jar, j1.data.job.id)
    assert.equal(done1.status, 'completed')
    assert.equal(done1.validationSummary.totalViolations, 0)
    assert.ok(done1.agentTrace.some((a) => a.agent === 'IndependentVerifierAgent' && a.status === 'passed'))

    // Run seed=1 again (no idempotency key) -> deterministic match
    const j2 = await jar.request('POST', '/api/jobs', {
      body: { datasetId: smallDsId, specialRules: ['A', 'B', 'C', 'D', 'E'], seed: 1, timeLimitSec: 15 },
    })
    const done2 = await pollJob(jar, j2.data.job.id)

    // Run seed=99 -> valid distinct schedule
    const j3 = await jar.request('POST', '/api/jobs', {
      body: { datasetId: smallDsId, specialRules: ['A', 'B', 'C', 'D', 'E'], seed: 99, timeLimitSec: 15 },
    })
    const done3 = await pollJob(jar, j3.data.job.id)
    assert.equal(done3.validationSummary.totalViolations, 0)

    const exp1 = await jar.request('GET', `/api/schedules/${done1.scheduleId}/export?format=csv`, { responseType: 'text' })
    const exp2 = await jar.request('GET', `/api/schedules/${done2.scheduleId}/export?format=csv`, { responseType: 'text' })
    const exp3 = await jar.request('GET', `/api/schedules/${done3.scheduleId}/export?format=csv`, { responseType: 'text' })

    assert.equal(exp1.data, exp2.data, 'Identical seeds must be 100% deterministic')
    assert.notEqual(exp1.data, exp3.data, 'Different seeds should produce diverse valid timetables')
  })

  it('supports schedule views, manual edit dryRun/commit/undo, and strict CSV/XLSX/HTML/JSON exports', async () => {
    const j = await jar.request('POST', '/api/jobs', {
      body: { datasetId: smallDsId, specialRules: ['A', 'C'], seed: 42, timeLimitSec: 15 },
    })
    const done = await pollJob(jar, j.data.job.id)
    const schId = done.scheduleId

    // Group grid view + filter
    const detail = await jar.request('GET', `/api/schedules/${schId}?view=group&groupId=G001`)
    assert.equal(detail.status, 200)
    assert.equal(detail.data.grids.length, 1)
    assert.equal(detail.data.grids[0].id, 'G001')

    // Manual edit dryRun introducing a deliberate lunch period 5 conflict -> wouldBeValid=false
    const dryBad = await jar.request('POST', `/api/schedules/${schId}/edit`, {
      body: {
        dryRun: true,
        edits: [{ op: 'update', index: 0, timeslot_id: '5' }], // Mon P5 lunch
      },
    })
    assert.equal(dryBad.status, 200)
    assert.equal(dryBad.data.dryRun, true)
    assert.equal(dryBad.data.wouldBeValid, false)
    assert.ok(dryBad.data.validation.violationsByRule.H2.length > 0)

    // Commit bad edit without allowInvalid -> 422 SCHEDULE_CONFLICT
    const commitBad = await jar.request('POST', `/api/schedules/${schId}/edit`, {
      body: {
        expectedVersion: 1,
        edits: [{ op: 'update', index: 0, timeslot_id: '5' }],
      },
    })
    assert.equal(commitBad.status, 422)
    assert.equal(commitBad.data.error.code, 'SCHEDULE_CONFLICT')

    // Force-commit with allowInvalid=true, then undo back to valid version!
    const commitForce = await jar.request('POST', `/api/schedules/${schId}/edit`, {
      body: {
        expectedVersion: 1,
        allowInvalid: true,
        edits: [{ op: 'update', index: 0, timeslot_id: '5' }],
      },
    })
    assert.equal(commitForce.status, 200)
    assert.equal(commitForce.data.schedule.version, 2)
    assert.equal(commitForce.data.schedule.undoAvailable, 1)

    // Wrong expectedVersion on undo -> 409 VERSION_CONFLICT
    const badUndo = await jar.request('POST', `/api/schedules/${schId}/undo`, {
      body: { expectedVersion: 1 },
    })
    assert.equal(badUndo.status, 409)

    // Valid undo -> restores 0-conflict schedule at version 3
    const goodUndo = await jar.request('POST', `/api/schedules/${schId}/undo`, {
      body: { expectedVersion: 2 },
    })
    assert.equal(goodUndo.status, 200)
    assert.equal(goodUndo.data.schedule.version, 3)
    assert.equal(goodUndo.data.validation.valid, true)

    // Strict 5-column output.csv
    const csvRes = await jar.request('GET', `/api/schedules/${schId}/export?format=csv`, { responseType: 'text' })
    assert.equal(csvRes.status, 200)
    const csvLines = csvRes.data.trim().split('\n')
    assert.equal(csvLines[0], 'group_id,timeslot_id,subject_id,teacher_id,room_id')
    assert.equal(csvLines.length - 1, done.validationSummary.requiredPeriods)
    for (const line of csvLines.slice(1)) {
      assert.equal(line.split(',').length, 5)
    }

    // Excel .xlsx workbook with all 5 worksheets
    const xlsxRes = await jar.request('GET', `/api/schedules/${schId}/export?format=xlsx`, { responseType: 'buffer' })
    assert.equal(xlsxRes.status, 200)
    assert.equal(xlsxRes.data.subarray(0, 2).toString('utf8'), 'PK')
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(xlsxRes.data)
    assert.deepEqual(
      wb.worksheets.map((w) => w.name),
      ['Summary & KPIs', 'Master Schedule', 'By Group', 'By Teacher', 'By Room']
    )

    // Printable HTML
    const htmlRes = await jar.request('GET', `/api/schedules/${schId}/export?format=html&view=teacher`, { responseType: 'text' })
    assert.equal(htmlRes.status, 200)
    assert.ok(htmlRes.data.includes('<!DOCTYPE html>'))
    assert.ok(htmlRes.data.includes('PASS · 0 Conflicts'))

    // JSON report
    const jsonRes = await jar.request('GET', `/api/schedules/${schId}/export?format=json`)
    assert.equal(jsonRes.status, 200)
    assert.equal(jsonRes.data.validation.valid, true)
  })

  it('compares Greedy Baseline vs Agentic CP-SAT on official DATA_A under all 5 rules A-E', async () => {
    const cmp = await jar.request('POST', '/api/benchmarks/compare', {
      body: {
        datasetId: dataADsId,
        specialRules: ['A', 'B', 'C', 'D', 'E'],
        seed: 42,
        timeLimitSec: 20,
      },
    })
    assert.equal(cmp.status, 201)
    const b = cmp.data.benchmark
    assert.equal(b.aiEngine.valid, true)
    assert.equal(b.aiEngine.scheduledPeriods, 518)
    assert.equal(b.aiEngine.totalViolations, 0)
    assert.ok(b.aiEngine.scheduledPeriods >= b.baseline.scheduledPeriods)
    assert.ok(b.comparison.aiAchievedZeroConflicts)
  })

  it('supports queue status and cancelling a queued/running job cleanly', async () => {
    const qStatus = await jar.request('GET', '/api/jobs/queue/status')
    assert.equal(qStatus.status, 200)
    assert.equal(qStatus.data.queue.maxConcurrentJobs, 1)

    // Launch two jobs back-to-back and cancel the second while queued
    const first = await jar.request('POST', '/api/jobs', {
      body: { datasetId: dataADsId, specialRules: ['A', 'B', 'C', 'D', 'E'], seed: 5, timeLimitSec: 15 },
    })
    const second = await jar.request('POST', '/api/jobs', {
      body: { datasetId: dataADsId, specialRules: ['A', 'B', 'C', 'D', 'E'], seed: 6, timeLimitSec: 15 },
    })
    const cancelled = await jar.request('POST', `/api/jobs/${second.data.job.id}/cancel`)
    assert.equal(cancelled.status, 200)
    assert.equal(cancelled.data.job.status, 'cancelled')

    const doneFirst = await pollJob(jar, first.data.job.id)
    assert.equal(doneFirst.status, 'completed')
    assert.equal(doneFirst.validationSummary.totalViolations, 0)
  })
})
