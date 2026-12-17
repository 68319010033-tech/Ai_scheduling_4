import { createApp } from '../src/app.js'

export async function startTestServer(overrides = {}) {
  const app = createApp({
    dbAdapter: 'memory',
    nodeEnv: 'test',
    corsOrigins: ['http://localhost:5173'],
    ...overrides,
  })

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s))
  })
  const addr = server.address()
  const baseUrl = `http://127.0.0.1:${addr.port}`

  async function close() {
    app.locals.jobQueue.shutdown()
    await new Promise((resolve) => server.close(resolve))
    await app.locals.store.close()
  }

  return { app, server, baseUrl, close }
}

export class CookieJar {
  constructor(baseUrl) {
    this.baseUrl = baseUrl
    this.cookies = new Map()
  }

  _storeCookies(headers) {
    const setCookies =
      typeof headers.getSetCookie === 'function'
        ? headers.getSetCookie()
        : headers.get('set-cookie')
          ? [headers.get('set-cookie')]
          : []
    for (const raw of setCookies) {
      const firstPart = raw.split(';')[0]
      const eqIdx = firstPart.indexOf('=')
      if (eqIdx === -1) continue
      const name = firstPart.slice(0, eqIdx).trim()
      const val = firstPart.slice(eqIdx + 1).trim()
      if (!val || raw.toLowerCase().includes('max-age=0')) {
        this.cookies.delete(name)
      } else {
        this.cookies.set(name, val)
      }
    }
  }

  _cookieHeader() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ')
  }

  async request(method, path, { body = undefined, headers = {}, rawBody = undefined, responseType = 'json' } = {}) {
    const reqHeaders = { ...headers }
    const cookieStr = this._cookieHeader()
    if (cookieStr) reqHeaders.Cookie = cookieStr

    let payload = rawBody
    if (body !== undefined) {
      reqHeaders['Content-Type'] = 'application/json'
      payload = JSON.stringify(body)
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: reqHeaders,
      body: payload,
    })

    this._storeCookies(res.headers)

    let data = null
    if (responseType === 'buffer') {
      data = Buffer.from(await res.arrayBuffer())
    } else if (responseType === 'text') {
      data = await res.text()
    } else {
      const text = await res.text()
      try {
        data = text ? JSON.parse(text) : null
      } catch {
        data = text
      }
    }

    return { status: res.status, headers: res.headers, data }
  }
}

export async function pollJob(jar, jobId, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const res = await jar.request('GET', `/api/jobs/${jobId}`)
    if (res.status !== 200) throw new Error(`pollJob failed with status ${res.status}`)
    const st = res.data.job.status
    if (st === 'completed' || st === 'failed' || st === 'cancelled') {
      return res.data.job
    }
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error(`Timed out waiting for job ${jobId}`)
}
