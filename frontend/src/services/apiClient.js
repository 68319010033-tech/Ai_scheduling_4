import { triggerBlobDownload } from '../lib/csv.js'

const API_BASE = String(import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '')

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'API_ERROR', details = null, requestId = null } = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
    this.requestId = requestId
  }
}

export function buildApiUrl(path) {
  const clean = path.startsWith('/') ? path : `/${path}`
  return `${API_BASE}${clean}`
}

let activeRefreshPromise = null

async function tryRefreshSession() {
  if (!activeRefreshPromise) {
    activeRefreshPromise = fetch(buildApiUrl('/api/auth/refresh'), {
      method: 'POST',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        activeRefreshPromise = null
      })
  }
  return activeRefreshPromise
}

async function parseErrorResponse(res) {
  const requestId = res.headers.get('X-Request-Id') || null
  let payload = null
  try {
    payload = await res.json()
  } catch {
    /* non-JSON body */
  }
  const errObj = payload?.error || {}
  return new ApiError(
    errObj.message || `Request failed with HTTP ${res.status}`,
    {
      status: res.status,
      code: errObj.code || `HTTP_${res.status}`,
      details: errObj.details ?? null,
      requestId: errObj.requestId || requestId,
    },
  )
}

/**
 * Cookie-authenticated JSON API request helper (`credentials: 'include'`).
 * Automatically retries once after POST /api/auth/refresh on 401 responses.
 */
export async function apiRequest(path, options = {}) {
  const {
    method = 'GET',
    body = undefined,
    headers = {},
    signal = undefined,
    skipAuthRefresh = false,
  } = options

  const reqHeaders = {
    Accept: 'application/json',
    ...headers,
  }
  let serializedBody = body
  if (body !== undefined && body !== null && typeof body === 'object' && !(body instanceof FormData)) {
    reqHeaders['Content-Type'] = 'application/json'
    serializedBody = JSON.stringify(body)
  }

  const doFetch = () =>
    fetch(buildApiUrl(path), {
      method,
      credentials: 'include',
      headers: reqHeaders,
      body: serializedBody,
      signal,
    })

  let res
  try {
    res = await doFetch()
  } catch (err) {
    if (err?.name === 'AbortError') throw err
    throw new ApiError('Cannot reach backend server', { status: 0, code: 'NETWORK_ERROR' })
  }

  const isAuthEndpoint =
    path.startsWith('/api/auth/login') ||
    path.startsWith('/api/auth/register') ||
    path.startsWith('/api/auth/refresh') ||
    path.startsWith('/api/auth/google')

  if (res.status === 401 && !skipAuthRefresh && !isAuthEndpoint) {
    const refreshed = await tryRefreshSession()
    if (refreshed) {
      res = await doFetch()
    }
  }

  if (!res.ok) {
    throw await parseErrorResponse(res)
  }

  if (res.status === 204) return null
  const contentType = res.headers.get('content-type') || ''
  if (contentType.includes('application/json')) {
    return res.json()
  }
  return res.text()
}

/**
 * Download binary/text file from an authenticated backend endpoint (`credentials: 'include'`).
 */
export async function apiDownloadFile(path, fallbackFileName) {
  let res = await fetch(buildApiUrl(path), {
    method: 'GET',
    credentials: 'include',
  })

  if (res.status === 401) {
    const refreshed = await tryRefreshSession()
    if (refreshed) {
      res = await fetch(buildApiUrl(path), {
        method: 'GET',
        credentials: 'include',
      })
    }
  }

  if (!res.ok) {
    throw await parseErrorResponse(res)
  }

  const disp = res.headers.get('content-disposition') || ''
  const match = disp.match(/filename="?([^";]+)"?/i)
  const fileName = match?.[1] || fallbackFileName
  const blob = await res.blob()
  triggerBlobDownload(blob, fileName)
  return fileName
}

/**
 * Lightweight backend health check with 2.5s timeout.
 */
export async function checkBackendHealth(timeoutMs = 2500) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(buildApiUrl('/api/health'), {
      method: 'GET',
      credentials: 'include',
      signal: ctrl.signal,
    })
    if (!res.ok) return { online: false, info: null }
    const info = await res.json()
    return { online: Boolean(info?.ok), info }
  } catch {
    return { online: false, info: null }
  } finally {
    clearTimeout(timer)
  }
}
