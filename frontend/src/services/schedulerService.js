import { solveScheduleLocally } from '../lib/mockSolver'

/**
 * Clean service boundary between Frontend UI and Scheduling Backend.
 * Set VITE_USE_BACKEND_API=true in .env once the backend `/api/schedule/generate` is ready.
 */
const USE_BACKEND_API = import.meta.env.VITE_USE_BACKEND_API === 'true'

export async function generateScheduleRequest({ datasets, rules, customConstraints, seed }) {
  if (USE_BACKEND_API) {
    const response = await fetch('/api/schedule/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ datasets, rules, customConstraints, seed }),
    })
    if (!response.ok) {
      const errData = await response.json().catch(() => ({}))
      throw new Error(errData?.error?.message || `HTTP ${response.status}`)
    }
    return response.json()
  }

  // Simulate realistic short async processing latency for smooth UX feedback
  await new Promise((resolve) => setTimeout(resolve, 260))
  return solveScheduleLocally({ datasets, rules, customConstraints, seed })
}
