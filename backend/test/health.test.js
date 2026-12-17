import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { CookieJar, startTestServer } from './helpers.js'

describe('Health, Tracing & Error Envelope', () => {
  let srv
  let jar

  before(async () => {
    srv = await startTestServer()
    jar = new CookieJar(srv.baseUrl)
  })

  after(async () => {
    await srv.close()
  })

  it('GET /api/health returns 200 with adapter, X-Request-Id, and COOP header', async () => {
    const res = await jar.request('GET', '/api/health', {
      headers: { 'X-Request-Id': 'req-smoke-001' },
    })
    assert.equal(res.status, 200)
    assert.equal(res.data.ok, true)
    assert.equal(res.data.adapter, 'memory')
    assert.equal(res.headers.get('x-request-id'), 'req-smoke-001')
    assert.equal(res.headers.get('cross-origin-opener-policy'), 'same-origin-allow-popups')
  })

  it('returns standard error envelope for 404 routes and malformed JSON', async () => {
    const r404 = await jar.request('GET', '/api/does-not-exist')
    assert.equal(r404.status, 404)
    assert.equal(r404.data.error.code, 'NOT_FOUND')
    assert.ok(r404.data.error.requestId)

    const rBadJson = await jar.request('POST', '/api/auth/login', {
      headers: { 'Content-Type': 'application/json' },
      rawBody: '{ bad json',
    })
    assert.equal(rBadJson.status, 400)
    assert.equal(rBadJson.data.error.code, 'INVALID_JSON')
  })
})
