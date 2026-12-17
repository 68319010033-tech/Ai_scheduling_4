import { createRouter, createWebHistory } from 'vue-router'
import { useAuth } from '../stores/auth'
import DashboardView from '../views/DashboardView.vue'
import LoginView from '../views/LoginView.vue'

const RELOAD_KEY = 'app-chunk-reload'

export function recoverFromChunkError(targetPath) {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0)
    if (Date.now() - last < 15_000) return false
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
  } catch {
    /* storage unavailable */
  }
  if (targetPath) window.location.assign(targetPath)
  else window.location.reload()
  return true
}

export function isChunkLoadError(error) {
  const msg = String(error?.message || error || '')
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError|Unable to preload CSS/i.test(msg)
}

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'dashboard', component: DashboardView },
    { path: '/login', name: 'login', component: LoginView },
    { path: '/reset-password', name: 'reset-password', component: LoginView },
    { path: '/guide', name: 'guide', component: () => import('../views/GuideView.vue') },
    { path: '/upload', name: 'upload', component: () => import('../views/UploadView.vue') },
    { path: '/validate', name: 'validate', component: () => import('../views/ValidateView.vue') },
    { path: '/generate', name: 'generate', component: () => import('../views/GenerateView.vue') },
    { path: '/timetable', name: 'timetable', component: () => import('../views/TimetableView.vue') },
    { path: '/export', name: 'export', component: () => import('../views/ExportView.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

router.beforeEach(async (to) => {
  const auth = useAuth()
  try {
    await auth.initialize()
  } catch {
    /* handled in store */
  }
  if (to.name === 'reset-password') return true
  if (to.name === 'login') return auth.user ? '/' : true
  if (!auth.user) return { name: 'login', query: { next: to.fullPath } }
})

router.onError((error, to) => {
  if (isChunkLoadError(error)) recoverFromChunkError(to?.fullPath)
})

export default router
