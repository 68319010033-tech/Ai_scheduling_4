import { OAuth2Client } from 'google-auth-library'
import { AppError } from './errors.js'

export function createGoogleAuthVerifier(config) {
  const client = config.googleClientId ? new OAuth2Client(config.googleClientId) : null

  return async function verifyGoogleIdToken(idToken) {
    if (!idToken || typeof idToken !== 'string') {
      throw new AppError(400, 'INVALID_GOOGLE_TOKEN', 'Google idToken/credential is required')
    }

    if (typeof config.googleVerifier === 'function') {
      return config.googleVerifier(idToken)
    }

    if (!config.googleClientId || !client) {
      throw new AppError(503, 'GOOGLE_AUTH_DISABLED', 'Google Sign-In is not configured on this server')
    }

    try {
      const ticket = await client.verifyIdToken({
        idToken,
        audience: config.googleClientId,
      })
      const payload = ticket.getPayload()
      if (!payload || !payload.email) {
        throw new AppError(401, 'INVALID_GOOGLE_TOKEN', 'Google token payload is missing email')
      }
      if (payload.email_verified === false) {
        throw new AppError(401, 'UNVERIFIED_GOOGLE_EMAIL', 'Google account email is not verified')
      }
      return {
        sub: payload.sub,
        email: payload.email.toLowerCase(),
        name: payload.name || payload.email.split('@')[0],
        picture: payload.picture || null,
      }
    } catch (err) {
      if (err instanceof AppError) throw err
      throw new AppError(401, 'INVALID_GOOGLE_TOKEN', 'Google ID token verification failed')
    }
  }
}
