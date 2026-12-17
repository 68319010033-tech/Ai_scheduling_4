import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'
import express from 'express'
import jwt from 'jsonwebtoken'
import { AppError } from '../lib/errors.js'
import {
  REFRESH_COOKIE,
  clearAuthCookies,
  issueAuthCookies,
  publicUser,
} from '../middleware/auth.js'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function normalizeEmail(raw) {
  return String(raw || '').trim().toLowerCase()
}

function hashToken(raw) {
  return crypto.createHash('sha256').update(String(raw)).digest('hex')
}

export function createAuthRouter({ store, config, requireAuth, googleVerifier, emailService }) {
  const router = express.Router()

  router.get('/config', (_req, res) => {
    res.json({
      googleEnabled: Boolean(config.googleClientId || config.googleVerifier),
      googleClientId: config.googleClientId || null,
      passwordResetEnabled: Boolean(
        (config.brevoApiKey && config.brevoSenderEmail) || config.emailTransport || config.nodeEnv === 'test'
      ),
      cookieSameSite: config.cookieSameSite,
      accessTtlSec: config.accessTtlSec,
      refreshTtlSec: config.refreshTtlSec,
    })
  })

  router.post('/register', async (req, res) => {
    const email = normalizeEmail(req.body?.email)
    const password = String(req.body?.password || '')
    const name = String(req.body?.name || '').trim() || email.split('@')[0]

    if (!EMAIL_RE.test(email)) {
      throw new AppError(400, 'INVALID_EMAIL', 'A valid email address is required')
    }
    if (password.length < 8 || password.length > 128) {
      throw new AppError(400, 'INVALID_PASSWORD', 'Password must be between 8 and 128 characters')
    }

    const existingId = await store.getIndex('users_by_email', email)
    if (existingId) {
      throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists')
    }

    const passwordHash = await bcrypt.hash(password, 10)
    const user = {
      id: `usr_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`,
      email,
      name: name.slice(0, 120),
      passwordHash,
      authProvider: 'local',
      googleSub: null,
      tokenVersion: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }

    await store.set('users', user.id, user)
    await store.setIndex('users_by_email', email, user.id)

    issueAuthCookies(res, user, config)
    res.status(201).json({ user: publicUser(user) })
  })

  router.post('/login', async (req, res) => {
    const email = normalizeEmail(req.body?.email)
    const password = String(req.body?.password || '')

    if (!email || !password) {
      throw new AppError(400, 'MISSING_CREDENTIALS', 'Email and password are required')
    }

    const userId = await store.getIndex('users_by_email', email)
    const user = userId ? await store.get('users', userId) : null
    if (!user || !user.passwordHash) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password')
    }

    const ok = await bcrypt.compare(password, user.passwordHash)
    if (!ok) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password')
    }

    issueAuthCookies(res, user, config)
    res.json({ user: publicUser(user) })
  })

  router.post('/google', async (req, res) => {
    const idToken = req.body?.idToken || req.body?.credential
    const googleUser = await googleVerifier(idToken)
    const email = normalizeEmail(googleUser.email)

    let userId = await store.getIndex('users_by_email', email)
    let user = userId ? await store.get('users', userId) : null

    if (!user) {
      user = {
        id: `usr_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`,
        email,
        name: String(googleUser.name || email.split('@')[0]).slice(0, 120),
        passwordHash: null,
        authProvider: 'google',
        googleSub: googleUser.sub || null,
        tokenVersion: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }
      await store.set('users', user.id, user)
      await store.setIndex('users_by_email', email, user.id)
    } else if (!user.googleSub && googleUser.sub) {
      user.googleSub = googleUser.sub
      user.updatedAt = new Date().toISOString()
      await store.set('users', user.id, user)
    }

    issueAuthCookies(res, user, config)
    res.json({ user: publicUser(user) })
  })

  router.post('/refresh', async (req, res) => {
    const refreshToken = req.cookies?.[REFRESH_COOKIE]
    if (!refreshToken) {
      throw new AppError(401, 'MISSING_REFRESH_TOKEN', 'Refresh token cookie is missing')
    }

    let payload
    try {
      payload = jwt.verify(refreshToken, config.jwtRefreshSecret)
    } catch {
      clearAuthCookies(res, config)
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired')
    }

    if (payload?.type !== 'refresh' || !payload?.sub) {
      clearAuthCookies(res, config)
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Invalid refresh token payload')
    }

    const user = await store.get('users', payload.sub)
    if (!user || (user.tokenVersion ?? 0) !== (payload.tv ?? 0)) {
      clearAuthCookies(res, config)
      throw new AppError(401, 'TOKEN_REVOKED', 'Refresh session is no longer valid')
    }

    issueAuthCookies(res, user, config)
    res.json({ user: publicUser(user) })
  })

  router.post('/logout', async (req, res) => {
    const refreshToken = req.cookies?.[REFRESH_COOKIE]
    if (refreshToken) {
      try {
        const payload = jwt.verify(refreshToken, config.jwtRefreshSecret)
        if (payload?.sub) {
          const user = await store.get('users', payload.sub)
          if (user) {
            user.tokenVersion = (user.tokenVersion ?? 0) + 1
            user.updatedAt = new Date().toISOString()
            await store.set('users', user.id, user)
          }
        }
      } catch {
        // Always clear cookies even if token expired
      }
    }
    clearAuthCookies(res, config)
    res.json({ ok: true })
  })

  router.get('/me', requireAuth, (req, res) => {
    res.json({ user: req.user })
  })

  router.post('/forgot-password', async (req, res) => {
    const email = normalizeEmail(req.body?.email)
    if (!EMAIL_RE.test(email)) {
      throw new AppError(400, 'INVALID_EMAIL', 'A valid email address is required')
    }

    const userId = await store.getIndex('users_by_email', email)
    const user = userId ? await store.get('users', userId) : null

    if (user) {
      const resetToken = crypto.randomBytes(24).toString('hex')
      const tokenHash = hashToken(resetToken)
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString()

      await store.set('password_resets', tokenHash, {
        tokenHash,
        userId: user.id,
        expiresAt,
        used: false,
        createdAt: new Date().toISOString(),
      })

      const baseUrl = config.appBaseUrl.replace(/\/+$/, '')
      const resetUrl = `${baseUrl}/reset-password?token=${encodeURIComponent(resetToken)}`
      await emailService.sendPasswordResetEmail({
        toEmail: user.email,
        toName: user.name,
        resetToken,
        resetUrl,
      })
    }

    res.json({
      ok: true,
      message: 'If an account exists for that email, a password reset link has been sent.',
    })
  })

  router.post('/reset-password', async (req, res) => {
    const token = String(req.body?.token || '').trim()
    const newPassword = String(req.body?.newPassword ?? req.body?.password ?? '')

    if (!token) {
      throw new AppError(400, 'INVALID_RESET_TOKEN', 'Reset token is required')
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      throw new AppError(400, 'INVALID_PASSWORD', 'Password must be between 8 and 128 characters')
    }

    const tokenHash = hashToken(token)
    const record = await store.get('password_resets', tokenHash)
    if (!record || record.used || new Date(record.expiresAt).getTime() < Date.now()) {
      throw new AppError(400, 'INVALID_RESET_TOKEN', 'Reset token is invalid or expired')
    }

    const user = await store.get('users', record.userId)
    if (!user) {
      throw new AppError(404, 'NOT_FOUND', 'User account not found')
    }

    user.passwordHash = await bcrypt.hash(newPassword, 10)
    user.tokenVersion = (user.tokenVersion ?? 0) + 1
    user.updatedAt = new Date().toISOString()
    await store.set('users', user.id, user)

    record.used = true
    record.usedAt = new Date().toISOString()
    await store.set('password_resets', tokenHash, record)

    clearAuthCookies(res, config)
    res.json({ ok: true, message: 'Password updated successfully. Please sign in.' })
  })

  return router
}
