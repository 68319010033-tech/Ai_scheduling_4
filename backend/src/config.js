import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const BACKEND_ROOT = path.resolve(__dirname, '..')

dotenv.config({ path: path.join(BACKEND_ROOT, '.env'), quiet: true })

function parseBoolean(value, fallback = false) {
  if (typeof value === 'boolean') return value
  if (value === undefined || value === null || value === '') return fallback
  return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase())
}

function parsePositiveInt(value, fallback) {
  const n = Number(value)
  return Number.isInteger(n) && n > 0 ? n : fallback
}

function parseOrigins(raw) {
  if (Array.isArray(raw)) return raw.map((s) => String(s).trim()).filter(Boolean)
  return String(raw || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

export function loadConfig(overrides = {}) {
  const env = process.env
  const nodeEnv = overrides.nodeEnv ?? env.NODE_ENV ?? 'development'
  const cookieSameSiteRaw = String(overrides.cookieSameSite ?? env.COOKIE_SAMESITE ?? 'lax')
    .trim()
    .toLowerCase()
  const cookieSameSite = ['lax', 'none', 'strict'].includes(cookieSameSiteRaw)
    ? cookieSameSiteRaw
    : 'lax'
  const cookieSecure =
    cookieSameSite === 'none'
      ? true
      : parseBoolean(overrides.cookieSecure ?? env.COOKIE_SECURE, nodeEnv === 'production')

  const dbAdapterRaw = String(overrides.dbAdapter ?? env.DB_ADAPTER ?? 'memory')
    .trim()
    .toLowerCase()
  const dbAdapter = dbAdapterRaw === 'firebase' ? 'firebase' : 'memory'

  const jwtAccessSecret = String(
    overrides.jwtAccessSecret ??
      env.JWT_ACCESS_SECRET ??
      (nodeEnv === 'production' ? '' : 'dev-only-access-secret-ai-scheduling-4')
  )
  const jwtRefreshSecret = String(
    overrides.jwtRefreshSecret ??
      env.JWT_REFRESH_SECRET ??
      (nodeEnv === 'production' ? '' : 'dev-only-refresh-secret-ai-scheduling-4')
  )

  if (nodeEnv === 'production' && (!jwtAccessSecret || !jwtRefreshSecret)) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be set in production')
  }

  return {
    port: parsePositiveInt(overrides.port ?? env.PORT, 4000),
    nodeEnv,
    dbAdapter,
    firebaseDatabaseUrl: String(
      overrides.firebaseDatabaseUrl ?? env.FIREBASE_DATABASE_URL ?? ''
    ).trim(),
    firebaseServiceAccountPath: String(
      overrides.firebaseServiceAccountPath ?? env.FIREBASE_SERVICE_ACCOUNT_PATH ?? ''
    ).trim(),
    firebaseServiceAccountJson: String(
      overrides.firebaseServiceAccountJson ?? env.FIREBASE_SERVICE_ACCOUNT_JSON ?? ''
    ).trim(),
    corsOrigins: parseOrigins(overrides.corsOrigins ?? env.CORS_ORIGIN),
    cookieSameSite,
    cookieSecure,
    jwtAccessSecret,
    jwtRefreshSecret,
    accessTtlSec: parsePositiveInt(overrides.accessTtlSec ?? env.ACCESS_TTL_SEC, 7200),
    refreshTtlSec: parsePositiveInt(overrides.refreshTtlSec ?? env.REFRESH_TTL_SEC, 604800),
    googleClientId: String(overrides.googleClientId ?? env.GOOGLE_CLIENT_ID ?? '').trim(),
    brevoApiKey: String(overrides.brevoApiKey ?? env.BREVO_API_KEY ?? '').trim(),
    brevoSenderEmail: String(overrides.brevoSenderEmail ?? env.BREVO_SENDER_EMAIL ?? '').trim(),
    brevoSenderName: String(
      overrides.brevoSenderName ?? env.BREVO_SENDER_NAME ?? 'AI Scheduling 4'
    ).trim(),
    appBaseUrl: String(overrides.appBaseUrl ?? env.APP_BASE_URL ?? 'http://localhost:5173').trim(),
    maxConcurrentJobs: parsePositiveInt(overrides.maxConcurrentJobs ?? env.MAX_CONCURRENT_JOBS, 1),
    pythonBin: String(overrides.pythonBin ?? env.PYTHON_BIN ?? 'python').trim(),
    workerTimeoutGraceMs: parsePositiveInt(overrides.workerTimeoutGraceMs, 15000),
    frontendDist: String(overrides.frontendDist ?? env.FRONTEND_DIST ?? '').trim(),
    // Optional test hooks (never exposed to HTTP clients)
    googleVerifier: overrides.googleVerifier ?? null,
    emailTransport: overrides.emailTransport ?? null,
  }
}
