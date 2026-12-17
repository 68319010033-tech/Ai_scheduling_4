#!/usr/bin/env node
/**
 * Live HTTP Smoke Test Runner
 * Usage:
 *   npm --prefix backend run smoke                          # spins up isolated in-memory server
 *   npm --prefix backend run smoke -- https://your.onrender.com
 */
import crypto from 'node:crypto'
import { createApp } from '../src/app.js'

class SimpleCookieJar {
  constructor() {
    this.map = new Map()
  }
  capture(headers) {
    const list =
      typeof headers.getSetCookie === 'function'
        ? headers.getSetCookie()
        : headers.get('set-cookie')
          ? [headers.get('set-cookie')]
          : []
    for (const raw of list) {
      const pair = raw.split(';')[0]
      const eq = pair.indexOf('=')
      if (eq === -1) continue
      const k = pair.slice(0, eq).trim()
      const v = pair.slice(eq + 1).trim()
      if (!v || raw.toLowerCase().includes('max-age=0')) this.map.delete(k)
      else this.map.set(k, v)
    }
  }
  header() {
    return [...this.map.entries()].map(([k, v]) => `${k}=${v}`).join('; ')
  }
}

async function main() {
  const targetUrlArg = process.argv[2] ? process.argv[2].replace(/\/+$/, '') : null
  let server = null
  let app = null
  let baseUrl = targetUrlArg

  if (!baseUrl) {
    app = createApp({ dbAdapter: 'memory', nodeEnv: 'test' })
    server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s))
    })
    baseUrl = `http://127.0.0.1:${server.address().port}`
  }

  const jar = new SimpleCookieJar()
  const results = []

  async function hit(label, method, path, { body = undefined, headers = {}, expectStatus = [200], raw = false } = {}) {
    const t0 = performance.now()
    const reqHeaders = { ...headers }
    const ck = jar.header()
    if (ck) reqHeaders.Cookie = ck
    let payload
    if (body !== undefined) {
      reqHeaders['Content-Type'] = 'application/json'
      payload = JSON.stringify(body)
    }
    const res = await fetch(`${baseUrl}${path}`, { method, headers: reqHeaders, body: payload })
    jar.capture(res.headers)
    const ms = Math.round(performance.now() - t0)
    const data = raw ? await res.text() : await res.json().catch(() => null)
    const ok = expectStatus.includes(res.status)
    results.push({ label, method, path, status: res.status, ms, ok })
    if (!ok) {
      throw new Error(`Smoke check failed on ${method} ${path}: expected ${expectStatus}, got ${res.status} (${JSON.stringify(data)})`)
    }
    return { status: res.status, data }
  }

  try {
    console.log(`Running live HTTP smoke test against ${baseUrl}\n`)
    await hit('Health', 'GET', '/api/health')
    await hit('Auth config', 'GET', '/api/auth/config')
    await hit('CSV templates', 'GET', '/api/datasets/templates')
    await hit('Samples list', 'GET', '/api/datasets/samples')
    await hit('DATA_A sample preview', 'GET', '/api/datasets/samples/data_a')

    const email = `smoke_${crypto.randomBytes(4).toString('hex')}@example.com`
    const password = 'SmokePassword123!'
    await hit('Register', 'POST', '/api/auth/register', { body: { email, password, name: 'Smoke User' }, expectStatus: [201] })
    await hit('Get /me', 'GET', '/api/auth/me')
    await hit('Refresh', 'POST', '/api/auth/refresh')

    const ds = await hit('Import small sample', 'POST', '/api/datasets', {
      body: { sampleId: 'small', name: 'Smoke Small Dataset' },
      expectStatus: [201],
    })
    const dsId = ds.data.dataset.id
    await hit('Get dataset', 'GET', `/api/datasets/${dsId}`)
    await hit('Cleansing log CSV', 'GET', `/api/datasets/${dsId}/cleansing-log?format=csv`, { raw: true })

    const job = await hit('Enqueue job (A-E)', 'POST', '/api/jobs', {
      headers: { 'Idempotency-Key': `smoke-${Date.now()}` },
      body: { datasetId: dsId, specialRules: ['A', 'B', 'C', 'D', 'E'], seed: 42, timeLimitSec: 15 },
      expectStatus: [202],
    })
    const jobId = job.data.job.id

    let doneJob = null
    for (let i = 0; i < 150; i++) {
      const poll = await hit('Poll job', 'GET', `/api/jobs/${jobId}`)
      if (['completed', 'failed', 'cancelled'].includes(poll.data.job.status)) {
        doneJob = poll.data.job
        break
      }
      results.pop() // keep table concise for intermediate polls
      await new Promise((r) => setTimeout(r, 100))
    }
    if (!doneJob || doneJob.status !== 'completed' || doneJob.validationSummary?.totalViolations !== 0) {
      throw new Error(`Job did not complete with 0 violations: ${JSON.stringify(doneJob)}`)
    }

    const schId = doneJob.scheduleId
    await hit('Schedule group grid', 'GET', `/api/schedules/${schId}?view=group`)
    const csvOut = await hit('Export output.csv', 'GET', `/api/schedules/${schId}/export?format=csv`, { raw: true })
    if (!csvOut.data.startsWith('group_id,timeslot_id,subject_id,teacher_id,room_id')) {
      throw new Error('output.csv header mismatch')
    }
    await hit('Export .xlsx', 'GET', `/api/schedules/${schId}/export?format=xlsx`, { raw: true })
    await hit('Export printable HTML', 'GET', `/api/schedules/${schId}/export?format=html&view=group`, { raw: true })
    await hit('Export JSON report', 'GET', `/api/schedules/${schId}/export?format=json`)
    await hit('Logout', 'POST', '/api/auth/logout')

    console.log('| Check | Method | Path | Status | Latency (ms) | Result |')
    console.log('|---|---|---|---:|---:|---|')
    for (const r of results) {
      console.log(`| ${r.label} | \`${r.method}\` | \`${r.path}\` | ${r.status} | ${r.ms} | ${r.ok ? 'PASS' : 'FAIL'} |`)
    }
    console.log(`\nAll ${results.length}/${results.length} smoke checks PASSED!`)
  } finally {
    if (app) app.locals.jobQueue.shutdown()
    if (server) await new Promise((resolve) => server.close(resolve))
    if (app) await app.locals.store.close()
  }
}

main().catch((err) => {
  console.error(err.message || err)
  process.exit(1)
})
