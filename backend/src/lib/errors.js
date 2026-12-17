export class AppError extends Error {
  constructor(status, code, message, details = null) {
    super(message)
    this.name = 'AppError'
    this.status = status
    this.code = code
    this.details = details
  }
}

export function assertOwner(record, userId, resourceName = 'Resource') {
  if (!record) {
    throw new AppError(404, 'NOT_FOUND', `${resourceName} not found`)
  }
  if (String(record.ownerId) !== String(userId)) {
    throw new AppError(403, 'FORBIDDEN', `You do not have permission to access this ${resourceName.toLowerCase()}`)
  }
  return record
}

export function notFoundHandler(req, _res, next) {
  next(new AppError(404, 'NOT_FOUND', `Route not found: ${req.method} ${req.originalUrl}`))
}

export function errorHandler(err, req, res, _next) {
  const requestId = req.requestId || null

  if (err instanceof AppError) {
    return res.status(err.status).json({
      error: {
        code: err.code,
        message: err.message,
        details: err.details ?? null,
        requestId,
      },
    })
  }

  if (err?.type === 'entity.too.large') {
    return res.status(413).json({
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request payload exceeds the allowed size limit',
        details: null,
        requestId,
      },
    })
  }

  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON request body',
        details: null,
        requestId,
      },
    })
  }

  if (req.app?.locals?.config?.nodeEnv !== 'test') {
    console.error(
      JSON.stringify({
        level: 'error',
        requestId,
        method: req.method,
        path: req.originalUrl,
        message: err?.message || 'Unhandled error',
      })
    )
  }

  return res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected internal error occurred',
      details: null,
      requestId,
    },
  })
}
