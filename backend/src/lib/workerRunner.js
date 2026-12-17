import { spawn } from 'node:child_process'
import path from 'node:path'
import { BACKEND_ROOT } from '../config.js'

const SOLVER_SCRIPT = path.join(BACKEND_ROOT, 'worker', 'solver.py')

export function spawnSolverWorker({ payload, config, onProgress }) {
  let child = null
  let cancelled = false
  let killTimer = null
  let hardTimer = null

  const promise = new Promise((resolve, reject) => {
    child = spawn(config.pythonBin, [SOLVER_SCRIPT], {
      cwd: BACKEND_ROOT,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })

    let stdout = ''
    let stderrTail = ''
    let stderrBuf = ''

    const timeLimitMs = Math.max(1000, Number(payload.timeLimitSec || 20) * 1000)
    const hardTimeoutMs = timeLimitMs + Number(config.workerTimeoutGraceMs || 15000)

    hardTimer = setTimeout(() => {
      if (!child || child.killed) return
      try {
        child.kill('SIGTERM')
      } catch {
        // ignore
      }
      killTimer = setTimeout(() => {
        try {
          child?.kill('SIGKILL')
        } catch {
          // ignore
        }
      }, 500)
    }, hardTimeoutMs)

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      stdout += chunk
    })

    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk) => {
      stderrBuf += chunk
      const lines = stderrBuf.split(/\r?\n/)
      stderrBuf = lines.pop() || ''
      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed) continue
        try {
          const parsed = JSON.parse(trimmed)
          if (parsed?.type === 'progress' && typeof onProgress === 'function') {
            onProgress(parsed)
            continue
          }
        } catch {
          // Non-JSON stderr line
        }
        stderrTail = `${stderrTail}\n${trimmed}`.slice(-2000)
      }
    })

    child.on('error', (err) => {
      clearTimeout(hardTimer)
      clearTimeout(killTimer)
      reject(new Error(`Failed to spawn Python solver worker: ${err.message}`))
    })

    child.on('close', (code, signal) => {
      clearTimeout(hardTimer)
      clearTimeout(killTimer)

      if (stderrBuf.trim()) {
        try {
          const parsed = JSON.parse(stderrBuf.trim())
          if (parsed?.type === 'progress' && typeof onProgress === 'function') {
            onProgress(parsed)
          }
        } catch {
          stderrTail = `${stderrTail}\n${stderrBuf.trim()}`.slice(-2000)
        }
      }

      if (cancelled) {
        return resolve({ cancelled: true })
      }

      if (code !== 0) {
        return reject(
          new Error(
            `Solver worker exited with code=${code} signal=${signal || 'none'}${stderrTail ? `: ${stderrTail.trim()}` : ''}`
          )
        )
      }

      try {
        const parsed = JSON.parse(stdout)
        resolve({ cancelled: false, result: parsed })
      } catch (err) {
        reject(new Error(`Solver worker returned invalid JSON output: ${err.message}`))
      }
    })

    try {
      child.stdin.write(JSON.stringify(payload))
      child.stdin.end()
    } catch (err) {
      reject(new Error(`Failed to write payload to solver worker: ${err.message}`))
    }
  })

  function cancel() {
    cancelled = true
    if (!child || child.exitCode !== null) return
    try {
      child.kill('SIGTERM')
    } catch {
      // ignore
    }
    killTimer = setTimeout(() => {
      if (child && child.exitCode === null) {
        try {
          child.kill('SIGKILL')
        } catch {
          // ignore
        }
      }
    }, 500)
  }

  return { promise, cancel }
}
