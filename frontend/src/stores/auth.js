import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { apiRequest, checkBackendHealth } from '../services/apiClient.js'

const SESSION_KEY = 'ai-sched-demo-user'
const USERS_KEY = 'ai-sched-demo-accounts'

function loadStoredOfflineAccounts() {
  try {
    const raw = localStorage.getItem(USERS_KEY)
    if (raw) return JSON.parse(raw)
  } catch {
    /* ignore */
  }
  return [
    {
      email: 'demo@ai-scheduling.local',
      password: 'DemoPass1234!',
      name: 'ผู้ดูแลระบบจัดตาราง (Demo)',
      role: 'Academic Coordinator',
    },
    {
      email: 'admin@school.ac.th',
      password: 'password123',
      name: 'ผู้ดูแลระบบจัดตาราง (Offline)',
      role: 'Academic Coordinator',
    },
  ]
}

function normalizeUser(raw, mode = 'backend') {
  if (!raw) return null
  return {
    id: raw.id || 'local-demo',
    email: raw.email || '',
    displayName: raw.name || raw.displayName || raw.email?.split('@')[0] || 'User',
    authProvider: raw.authProvider || (mode === 'backend' ? 'local' : 'offline'),
    createdAt: raw.createdAt || null,
    mode,
  }
}

export const useAuth = defineStore('auth', () => {
  const user = ref(null)
  const initialized = ref(false)
  const backendOnline = ref(false)
  const backendInfo = ref(null)
  const authConfig = ref({
    googleEnabled: false,
    googleClientId: null,
    passwordResetEnabled: false,
  })

  const isBackendSession = computed(() => backendOnline.value && user.value?.mode === 'backend')

  function persistOfflineSession(u) {
    try {
      if (u) sessionStorage.setItem(SESSION_KEY, JSON.stringify(u))
      else sessionStorage.removeItem(SESSION_KEY)
    } catch {
      /* ignore */
    }
  }

  async function refreshBackendStatus() {
    const health = await checkBackendHealth()
    backendOnline.value = health.online
    backendInfo.value = health.info
    if (health.online) {
      try {
        const cfg = await apiRequest('/api/auth/config', { skipAuthRefresh: true })
        if (cfg) {
          authConfig.value = {
            googleEnabled: Boolean(cfg.googleEnabled),
            googleClientId: cfg.googleClientId || null,
            passwordResetEnabled: Boolean(cfg.passwordResetEnabled),
          }
        }
      } catch {
        /* ignore optional config failure */
      }
    }
    return health.online
  }

  async function initialize() {
    if (initialized.value) return user.value
    const online = await refreshBackendStatus()

    if (online) {
      try {
        const data = await apiRequest('/api/auth/me')
        if (data?.user) {
          user.value = normalizeUser(data.user, 'backend')
          persistOfflineSession(null)
          initialized.value = true
          return user.value
        }
      } catch {
        // Not signed into backend yet; check if user explicitly chose offline session
        user.value = null
      }
    }

    try {
      const raw = sessionStorage.getItem(SESSION_KEY)
      if (raw) {
        const saved = JSON.parse(raw)
        if (!online || saved?.mode === 'offline') {
          user.value = normalizeUser(saved, 'offline')
        }
      }
    } catch {
      user.value = null
    }

    initialized.value = true
    return user.value
  }

  async function signIn({ email, password }) {
    const normalized = String(email || '').trim().toLowerCase()
    const online = await refreshBackendStatus()

    if (online) {
      const data = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: { email: normalized, password },
        skipAuthRefresh: true,
      })
      user.value = normalizeUser(data.user, 'backend')
      persistOfflineSession(null)
      return user.value
    }

    // Offline local fallback
    const accounts = loadStoredOfflineAccounts()
    const match = accounts.find(
      (acc) => acc.email.toLowerCase() === normalized && acc.password === password,
    )
    if (!match) {
      throw new Error('INVALID_CREDENTIALS')
    }
    const offlineUser = normalizeUser(match, 'offline')
    user.value = offlineUser
    persistOfflineSession(offlineUser)
    return offlineUser
  }

  async function register({ displayName, email, password }) {
    const normalized = String(email || '').trim().toLowerCase()
    const name = String(displayName || '').trim() || normalized.split('@')[0]
    const online = await refreshBackendStatus()

    if (online) {
      const data = await apiRequest('/api/auth/register', {
        method: 'POST',
        body: { email: normalized, password, name },
        skipAuthRefresh: true,
      })
      user.value = normalizeUser(data.user, 'backend')
      persistOfflineSession(null)
      return user.value
    }

    const accounts = loadStoredOfflineAccounts()
    if (accounts.some((acc) => acc.email.toLowerCase() === normalized)) {
      throw new Error('EMAIL_TAKEN')
    }
    const created = { email: normalized, password, name, role: 'Academic Planner' }
    accounts.push(created)
    try {
      localStorage.setItem(USERS_KEY, JSON.stringify(accounts))
    } catch {
      /* ignore */
    }
    const offlineUser = normalizeUser(created, 'offline')
    user.value = offlineUser
    persistOfflineSession(offlineUser)
    return offlineUser
  }

  async function signInWithGoogle(idToken) {
    const data = await apiRequest('/api/auth/google', {
      method: 'POST',
      body: { idToken },
      skipAuthRefresh: true,
    })
    backendOnline.value = true
    user.value = normalizeUser(data.user, 'backend')
    persistOfflineSession(null)
    return user.value
  }

  async function forgotPassword(email) {
    return apiRequest('/api/auth/forgot-password', {
      method: 'POST',
      body: { email: String(email || '').trim().toLowerCase() },
      skipAuthRefresh: true,
    })
  }

  async function resetPassword({ token, newPassword }) {
    return apiRequest('/api/auth/reset-password', {
      method: 'POST',
      body: { token: String(token || '').trim(), newPassword },
      skipAuthRefresh: true,
    })
  }

  /**
   * 1-click Demo login:
   * - If Backend is online: signs into (or auto-registers) demo@ai-scheduling.local with real HTTP-only cookies!
   * - If Backend is offline: enters Offline Local Mode immediately so the app remains 100% usable.
   */
  async function signInDemo() {
    const demoEmail = 'demo@ai-scheduling.local'
    const demoPass = 'DemoPass1234!'
    const online = await refreshBackendStatus()

    if (online) {
      try {
        return await signIn({ email: demoEmail, password: demoPass })
      } catch (err) {
        if (err?.code === 'INVALID_CREDENTIALS' || err?.status === 401) {
          return register({
            displayName: 'AI60 Demo Coordinator',
            email: demoEmail,
            password: demoPass,
          })
        }
        throw err
      }
    }

    const offlineUser = normalizeUser(
      { email: demoEmail, name: 'AI60 Offline Demo', authProvider: 'offline' },
      'offline',
    )
    user.value = offlineUser
    persistOfflineSession(offlineUser)
    return offlineUser
  }

  async function logout() {
    if (backendOnline.value && user.value?.mode === 'backend') {
      try {
        await apiRequest('/api/auth/logout', { method: 'POST', skipAuthRefresh: true })
      } catch {
        /* always clear local state */
      }
    }
    user.value = null
    persistOfflineSession(null)
  }

  return {
    user,
    initialized,
    backendOnline,
    backendInfo,
    authConfig,
    isBackendSession,
    refreshBackendStatus,
    initialize,
    signIn,
    register,
    signInWithGoogle,
    forgotPassword,
    resetPassword,
    signInDemo,
    logout,
  }
})
