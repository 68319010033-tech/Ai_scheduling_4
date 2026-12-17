import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { CookieJar, pollJob, startTestServer } from './helpers.js'

describe('Authentication Lifecycle & Strict Cross-Account 403 Isolation', () => {
  let srv
  let jarA
  let jarB

  before(async () => {
    srv = await startTestServer({
      googleClientId: 'test-google-client-id',
      googleVerifier: async (token) => {
        if (token !== 'valid-google-token') {
          throw new Error('bad token')
        }
        return {
          sub: 'google-sub-123',
          email: 'google.user@loeitech.ac.th',
          name: 'Google Tester',
        }
      },
    })
    jarA = new CookieJar(srv.baseUrl)
    jarB = new CookieJar(srv.baseUrl)
  })

  after(async () => {
    await srv.close()
  })

  it('exposes public auth config', async () => {
    const res = await jarA.request('GET', '/api/auth/config')
    assert.equal(res.status, 200)
    assert.equal(res.data.googleEnabled, true)
    assert.equal(res.data.googleClientId, 'test-google-client-id')
    assert.equal(res.data.passwordResetEnabled, true)
  })

  it('registers, refreshes, checks /me, logs out, and revokes old tokens', async () => {
    const reg = await jarA.request('POST', '/api/auth/register', {
      body: { email: 'alice@loeitech.ac.th', password: 'Password123!', name: 'Alice' },
    })
    assert.equal(reg.status, 201)
    assert.equal(reg.data.user.email, 'alice@loeitech.ac.th')
    assert.ok(jarA.cookies.has('ai4_access'))
    assert.ok(jarA.cookies.has('ai4_refresh'))

    const oldAccess = jarA.cookies.get('ai4_access')

    // Duplicate email rejected
    const dup = await jarA.request('POST', '/api/auth/register', {
      body: { email: 'alice@loeitech.ac.th', password: 'Password123!' },
    })
    assert.equal(dup.status, 409)
    assert.equal(dup.data.error.code, 'EMAIL_TAKEN')

    const me = await jarA.request('GET', '/api/auth/me')
    assert.equal(me.status, 200)
    assert.equal(me.data.user.email, 'alice@loeitech.ac.th')

    const ref = await jarA.request('POST', '/api/auth/refresh')
    assert.equal(ref.status, 200)
    assert.equal(ref.data.user.email, 'alice@loeitech.ac.th')

    const out = await jarA.request('POST', '/api/auth/logout')
    assert.equal(out.status, 200)

    // Revoked token must fail with 401
    const afterLogout = await jarA.request('GET', '/api/auth/me', {
      headers: { Authorization: `Bearer ${oldAccess}` },
    })
    assert.equal(afterLogout.status, 401)
    assert.equal(afterLogout.data.error.code, 'TOKEN_REVOKED')

    // Login back in
    const login = await jarA.request('POST', '/api/auth/login', {
      body: { email: 'alice@loeitech.ac.th', password: 'Password123!' },
    })
    assert.equal(login.status, 200)
  })

  it('supports Google Sign-In and Brevo password reset flow', async () => {
    const gJar = new CookieJar(srv.baseUrl)
    const gRes = await gJar.request('POST', '/api/auth/google', {
      body: { idToken: 'valid-google-token' },
    })
    assert.equal(gRes.status, 200)
    assert.equal(gRes.data.user.email, 'google.user@loeitech.ac.th')

    // Forgot & reset password for Alice
    const fp = await jarA.request('POST', '/api/auth/forgot-password', {
      body: { email: 'alice@loeitech.ac.th' },
    })
    assert.equal(fp.status, 200)
    const sent = srv.app.locals.emailService.getSentLog()
    assert.equal(sent.length, 1)
    const resetToken = sent[0].resetToken

    const rp = await jarA.request('POST', '/api/auth/reset-password', {
      body: { token: resetToken, newPassword: 'NewPassword456!' },
    })
    assert.equal(rp.status, 200)

    // Reuse of same reset token fails
    const rpAgain = await jarA.request('POST', '/api/auth/reset-password', {
      body: { token: resetToken, newPassword: 'AnotherPassword789!' },
    })
    assert.equal(rpAgain.status, 400)

    // Old password fails, new password works
    const badLogin = await jarA.request('POST', '/api/auth/login', {
      body: { email: 'alice@loeitech.ac.th', password: 'Password123!' },
    })
    assert.equal(badLogin.status, 401)

    const goodLogin = await jarA.request('POST', '/api/auth/login', {
      body: { email: 'alice@loeitech.ac.th', password: 'NewPassword456!' },
    })
    assert.equal(goodLogin.status, 200)
  })

  it('enforces strict 403 FORBIDDEN cross-account isolation across datasets, jobs, schedules, and benchmarks', async () => {
    // Register second user Bob
    const regB = await jarB.request('POST', '/api/auth/register', {
      body: { email: 'bob@loeitech.ac.th', password: 'BobPassword123!', name: 'Bob' },
    })
    assert.equal(regB.status, 201)

    // Alice imports small sample, runs solve job & benchmark
    const dsRes = await jarA.request('POST', '/api/datasets', {
      body: { sampleId: 'small', name: 'Alice Private Dataset' },
    })
    assert.equal(dsRes.status, 201)
    const dsId = dsRes.data.dataset.id

    const jobRes = await jarA.request('POST', '/api/jobs', {
      body: { datasetId: dsId, specialRules: ['A', 'E'], seed: 7, timeLimitSec: 10 },
    })
    assert.equal(jobRes.status, 202)
    const doneJob = await pollJob(jarA, jobRes.data.job.id)
    assert.equal(doneJob.status, 'completed')
    const schId = doneJob.scheduleId
    assert.ok(schId)

    const bmkRes = await jarA.request('POST', '/api/benchmarks/compare', {
      body: { datasetId: dsId, specialRules: ['A', 'E'], seed: 7, timeLimitSec: 10 },
    })
    assert.equal(bmkRes.status, 201)
    const bmkId = bmkRes.data.benchmark.id

    // Bob tries accessing ALL of Alice's resources -> every single one MUST be 403 FORBIDDEN!
    const checks = [
      jarB.request('GET', `/api/datasets/${dsId}`),
      jarB.request('PUT', `/api/datasets/${dsId}`, { body: { expectedVersion: 1, name: 'Hijack' } }),
      jarB.request('DELETE', `/api/datasets/${dsId}`),
      jarB.request('GET', `/api/datasets/${dsId}/cleansing-log`),
      jarB.request('POST', '/api/jobs', { body: { datasetId: dsId } }),
      jarB.request('GET', `/api/jobs/${doneJob.id}`),
      jarB.request('POST', `/api/jobs/${doneJob.id}/cancel`),
      jarB.request('GET', `/api/schedules/${schId}`),
      jarB.request('POST', `/api/schedules/${schId}/validate`),
      jarB.request('POST', `/api/schedules/${schId}/edit`, { body: { dryRun: true, edits: [{ op: 'remove', index: 0 }] } }),
      jarB.request('GET', `/api/schedules/${schId}/export?format=csv`, { responseType: 'text' }),
      jarB.request('GET', `/api/benchmarks/${bmkId}`),
      jarB.request('POST', '/api/benchmarks/compare', { body: { datasetId: dsId } }),
    ]

    const results = await Promise.all(checks)
    for (const r of results) {
      assert.equal(r.status, 403)
    }
  })
})
