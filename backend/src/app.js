import fs from 'node:fs'
import path from 'node:path'
import cookieParser from 'cookie-parser'
import express from 'express'
import { loadConfig } from './config.js'
import { createEmailService } from './lib/emailService.js'
import { errorHandler, notFoundHandler } from './lib/errors.js'
import { createGoogleAuthVerifier } from './lib/googleAuth.js'
import { createJobQueue } from './lib/jobQueue.js'
import { createStore } from './lib/store.js'
import { createRequireAuth } from './middleware/auth.js'
import { requestIdMiddleware } from './middleware/requestId.js'
import { createAuthRouter } from './routes/auth.js'
import { createBenchmarksRouter } from './routes/benchmarks.js'
import { createDatasetsRouter } from './routes/datasets.js'
import { createJobsRouter } from './routes/jobs.js'
import { createSchedulesRouter } from './routes/schedules.js'

export function createApp(configOverrides = {}) {
  const config = loadConfig(configOverrides)
  const store = createStore(config)
  const emailService = createEmailService(config)
  const googleVerifier = createGoogleAuthVerifier(config)
  const requireAuth = createRequireAuth(store, config)
  const jobQueue = createJobQueue({ store, config })

  const app = express()
  app.locals = {
    config,
    store,
    jobQueue,
    emailService,
  }

  app.set('trust proxy', 1)
  app.disable('x-powered-by')

  app.use(requestIdMiddleware(config))

  // CORS with credentials + COOP header for Google Sign-In popups
  app.use((req, res, next) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups')

    const origin = req.get('origin')
    if (origin && config.corsOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Vary', 'Origin')
      res.setHeader('Access-Control-Allow-Credentials', 'true')
      res.setHeader(
        'Access-Control-Allow-Methods',
        'GET,POST,PUT,PATCH,DELETE,OPTIONS'
      )
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type,Authorization,Idempotency-Key,X-Request-Id'
      )
      res.setHeader(
        'Access-Control-Expose-Headers',
        'X-Request-Id,Content-Disposition'
      )
    }

    if (req.method === 'OPTIONS') {
      return res.status(204).end()
    }
    next()
  })

  app.use(cookieParser())
  app.use(express.json({ limit: '15mb' }))

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'ai-scheduling-4-backend',
      adapter: store.adapter,
      timestamp: new Date().toISOString(),
    })
  })

  app.use(
    '/api/auth',
    createAuthRouter({ store, config, requireAuth, googleVerifier, emailService })
  )
  app.use('/api/datasets', createDatasetsRouter({ store, requireAuth }))
  app.use('/api/jobs', createJobsRouter({ store, jobQueue, requireAuth }))
  app.use('/api/schedules', createSchedulesRouter({ store, requireAuth }))
  app.use('/api/benchmarks', createBenchmarksRouter({ store, config, requireAuth }))

  // Optional static frontend serving for single-origin Render deploys
  if (config.frontendDist && fs.existsSync(config.frontendDist)) {
    app.use(express.static(config.frontendDist))
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(config.frontendDist, 'index.html'))
    })
  }

  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
