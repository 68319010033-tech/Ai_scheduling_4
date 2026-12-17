import { createApp } from './app.js'

const app = createApp()
const { config, store, jobQueue } = app.locals

async function start() {
  const recovered = await jobQueue.recoverStaleJobs()
  const server = app.listen(config.port, () => {
    console.log(
      JSON.stringify({
        level: 'info',
        event: 'server_started',
        port: config.port,
        nodeEnv: config.nodeEnv,
        dbAdapter: store.adapter,
        maxConcurrentJobs: config.maxConcurrentJobs,
        recoveredStaleJobs: recovered,
      })
    )
  })

  const gracefulShutdown = async (signal) => {
    console.log(JSON.stringify({ level: 'info', event: 'shutdown_started', signal }))
    jobQueue.shutdown()
    server.close(async () => {
      await store.close().catch(() => {})
      process.exit(0)
    })
  }

  process.on('SIGINT', () => void gracefulShutdown('SIGINT'))
  process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'))
}

start().catch((err) => {
  console.error(JSON.stringify({ level: 'fatal', message: err?.message || String(err) }))
  process.exit(1)
})
