import crypto from 'node:crypto'

const SAFE_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/

export function requestIdMiddleware(config) {
  return function attachRequestId(req, res, next) {
    const incoming = req.get('x-request-id')
    const requestId = incoming && SAFE_ID_RE.test(incoming.trim())
      ? incoming.trim()
      : crypto.randomUUID()

    req.requestId = requestId
    res.setHeader('X-Request-Id', requestId)

    const start = process.hrtime.bigint()
    res.on('finish', () => {
      if (config.nodeEnv === 'test') return
      const durationMs = Number(process.hrtime.bigint() - start) / 1e6
      console.log(
        JSON.stringify({
          level: 'info',
          requestId,
          method: req.method,
          path: req.originalUrl,
          status: res.statusCode,
          durationMs: Math.round(durationMs * 100) / 100,
        })
      )
    })

    next()
  }
}
