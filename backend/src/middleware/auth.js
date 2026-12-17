import jwt from 'jsonwebtoken'
import { AppError } from '../lib/errors.js'

export const ACCESS_COOKIE = 'ai4_access'
export const REFRESH_COOKIE = 'ai4_refresh'

export function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    authProvider: user.authProvider || 'local',
    createdAt: user.createdAt,
  }
}

export function cookieOptions(config, maxAgeSec) {
  return {
    httpOnly: true,
    sameSite: config.cookieSameSite,
    secure: config.cookieSecure,
    path: '/',
    maxAge: maxAgeSec * 1000,
  }
}

export function issueAuthCookies(res, user, config) {
  const tokenVersion = user.tokenVersion ?? 0
  const accessToken = jwt.sign(
    {
      sub: user.id,
      email: user.email,
      tv: tokenVersion,
      type: 'access',
    },
    config.jwtAccessSecret,
    { expiresIn: config.accessTtlSec }
  )

  const refreshToken = jwt.sign(
    {
      sub: user.id,
      tv: tokenVersion,
      type: 'refresh',
    },
    config.jwtRefreshSecret,
    { expiresIn: config.refreshTtlSec }
  )

  res.cookie(ACCESS_COOKIE, accessToken, cookieOptions(config, config.accessTtlSec))
  res.cookie(REFRESH_COOKIE, refreshToken, cookieOptions(config, config.refreshTtlSec))

  return { accessToken, refreshToken }
}

export function clearAuthCookies(res, config) {
  const clearOpts = {
    httpOnly: true,
    sameSite: config.cookieSameSite,
    secure: config.cookieSecure,
    path: '/',
  }
  res.clearCookie(ACCESS_COOKIE, clearOpts)
  res.clearCookie(REFRESH_COOKIE, clearOpts)
}

export function createRequireAuth(store, config) {
  return async function requireAuth(req, _res, next) {
    try {
      let token = req.cookies?.[ACCESS_COOKIE]
      if (!token) {
        const authHeader = req.get('authorization') || ''
        if (authHeader.toLowerCase().startsWith('bearer ')) {
          token = authHeader.slice(7).trim()
        }
      }
      if (!token) {
        throw new AppError(401, 'UNAUTHORIZED', 'Authentication required')
      }

      let payload
      try {
        payload = jwt.verify(token, config.jwtAccessSecret)
      } catch {
        throw new AppError(401, 'INVALID_TOKEN', 'Access token is invalid or expired')
      }

      if (payload?.type !== 'access' || !payload?.sub) {
        throw new AppError(401, 'INVALID_TOKEN', 'Invalid token payload')
      }

      const user = await store.get('users', payload.sub)
      if (!user) {
        throw new AppError(401, 'UNAUTHORIZED', 'User account no longer exists')
      }

      if ((user.tokenVersion ?? 0) !== (payload.tv ?? 0)) {
        throw new AppError(401, 'TOKEN_REVOKED', 'Session has been invalidated; please sign in again')
      }

      req.user = publicUser(user)
      next()
    } catch (err) {
      next(err)
    }
  }
}
