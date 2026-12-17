import { defineStore } from 'pinia'
import { ref } from 'vue'

const SESSION_KEY = 'ai-sched-demo-user'
const USERS_KEY = 'ai-sched-demo-accounts'

function loadStoredAccounts() {
  try {
    const raw = localStorage.getItem(USERS_KEY)
    if (raw) return JSON.parse(raw)
  } catch {
    /* ignore */
  }
  return [
    {
      email: 'admin@school.ac.th',
      password: 'password123',
      displayName: 'ผู้ดูแลระบบจัดตาราง (Demo)',
      role: 'Academic Coordinator',
    },
  ]
}

export const useAuth = defineStore('auth', () => {
  const user = ref(null)
  const initialized = ref(false)

  async function initialize() {
    if (initialized.value) return user.value
    try {
      const raw = sessionStorage.getItem(SESSION_KEY)
      if (raw) {
        user.value = JSON.parse(raw)
      }
    } catch {
      user.value = null
    }
    initialized.value = true
    return user.value
  }

  async function signIn({ email, password }) {
    const normalized = String(email || '').trim().toLowerCase()
    const accounts = loadStoredAccounts()
    const match = accounts.find(
      (acc) => acc.email.toLowerCase() === normalized && acc.password === password,
    )
    if (!match) {
      throw new Error('INVALID_CREDENTIALS')
    }
    const sessionUser = {
      email: match.email,
      displayName: match.displayName,
      role: match.role,
      mode: 'demo',
    }
    user.value = sessionUser
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(sessionUser))
    } catch {
      /* ignore */
    }
    return sessionUser
  }

  async function register({ displayName, email, password }) {
    const normalized = String(email || '').trim().toLowerCase()
    const accounts = loadStoredAccounts()
    if (accounts.some((acc) => acc.email.toLowerCase() === normalized)) {
      throw new Error('EMAIL_EXISTS')
    }
    const created = {
      email: normalized,
      password,
      displayName: String(displayName || '').trim() || normalized.split('@')[0],
      role: 'Academic Planner',
    }
    accounts.push(created)
    try {
      localStorage.setItem(USERS_KEY, JSON.stringify(accounts))
    } catch {
      /* ignore */
    }
    return signIn({ email: normalized, password })
  }

  async function signInDemo() {
    return signIn({ email: 'admin@school.ac.th', password: 'password123' })
  }

  async function logout() {
    user.value = null
    try {
      sessionStorage.removeItem(SESSION_KEY)
    } catch {
      /* ignore */
    }
  }

  return {
    user,
    initialized,
    initialize,
    signIn,
    register,
    signInDemo,
    logout,
  }
})
