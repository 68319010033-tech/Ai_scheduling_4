<script setup>
import { nextTick, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  CalendarDays,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Server,
  Sparkles,
  User,
  WifiOff,
} from 'lucide-vue-next'
import PreferenceControls from '../components/PreferenceControls.vue'
import { tr } from '../lib/preferences'
import { useAuth } from '../stores/auth'

const route = useRoute()
const router = useRouter()
const auth = useAuth()

const mode = ref('login') // 'login' | 'register' | 'forgot' | 'reset'
const displayName = ref('')
const email = ref('demo@ai-scheduling.local')
const password = ref('DemoPass1234!')
const resetToken = ref('')
const showPassword = ref(false)
const submitting = ref(false)
const fieldErrors = ref({})
const formError = ref('')
const formSuccess = ref('')
const googleBtnRef = ref(null)

const ORBIT_RADII = [273, 334, 405, 486, 580, 685, 805]

function syncRouteMode() {
  if (route.name === 'reset-password' || route.query.token) {
    mode.value = 'reset'
    resetToken.value = String(route.query.token || '')
    password.value = ''
  }
}

function validateForm() {
  const errors = {}
  if (mode.value === 'register' && !displayName.value.trim()) {
    errors.displayName = tr('กรุณากรอกชื่อผู้ใช้งาน', 'Please enter your display name')
  }
  if (mode.value !== 'reset') {
    if (!email.value.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) {
      errors.email = tr('กรุณากรอกอีเมลให้ถูกต้อง', 'Please enter a valid email address')
    }
  }
  if (mode.value === 'reset' && !resetToken.value.trim()) {
    errors.resetToken = tr('กรุณาระบุ Reset Token จากอีเมล', 'Reset token is required')
  }
  if (mode.value === 'login' || mode.value === 'register' || mode.value === 'reset') {
    const minLen = mode.value === 'login' ? 6 : 8
    if (!password.value || password.value.length < minLen) {
      errors.password = tr(
        `รหัสผ่านต้องมีอย่างน้อย ${minLen} ตัวอักษร`,
        `Password must be at least ${minLen} characters`,
      )
    }
  }
  fieldErrors.value = errors
  return Object.keys(errors).length === 0
}

async function handleSubmit() {
  formError.value = ''
  formSuccess.value = ''
  if (!validateForm()) return
  submitting.value = true
  try {
    if (mode.value === 'forgot') {
      await auth.forgotPassword(email.value)
      formSuccess.value = tr(
        'หากมีบัญชีอีเมลนี้ในระบบ ลิงก์สำหรับตั้งรหัสผ่านใหม่ได้ถูกส่งไปแล้ว',
        'If an account exists for that email, a password reset link has been sent.',
      )
      return
    }
    if (mode.value === 'reset') {
      await auth.resetPassword({ token: resetToken.value, newPassword: password.value })
      formSuccess.value = tr(
        'ตั้งรหัสผ่านใหม่เรียบร้อยแล้ว กรุณาเข้าสู่ระบบด้วยรหัสผ่านใหม่',
        'Password updated successfully. Please sign in with your new password.',
      )
      mode.value = 'login'
      password.value = ''
      router.replace({ name: 'login' })
      return
    }
    if (mode.value === 'register') {
      await auth.register({
        displayName: displayName.value,
        email: email.value,
        password: password.value,
      })
    } else {
      await auth.signIn({ email: email.value, password: password.value })
    }
    const nextPath = typeof route.query.next === 'string' ? route.query.next : '/'
    router.replace(nextPath)
  } catch (err) {
    const code = err?.code || err?.message
    if (code === 'EMAIL_TAKEN' || code === 'EMAIL_EXISTS') {
      formError.value = tr('อีเมลนี้ถูกลงทะเบียนแล้ว กรุณาเข้าสู่ระบบ', 'This email is already registered.')
    } else if (code === 'INVALID_PASSWORD') {
      formError.value = tr('รหัสผ่านต้องมี 8–128 ตัวอักษร', 'Password must be 8–128 characters.')
    } else if (code === 'INVALID_RESET_TOKEN') {
      formError.value = tr('ลิงก์หรือ Token รีเซ็ตรหัสผ่านไม่ถูกต้องหรือหมดอายุ', 'Reset token is invalid or expired.')
    } else if (code === 'NETWORK_ERROR') {
      formError.value = tr('ไม่สามารถติดต่อ Backend ได้ สามารถใช้ปุ่มเข้าใช้งานด่วนแบบ Offline ได้', 'Cannot reach Backend. You can use Quick Demo Offline mode.')
    } else {
      formError.value = tr(
        'อีเมลหรือรหัสผ่านไม่ถูกต้อง (หรือกดปุ่มเข้าใช้งานด่วนด้วยบัญชี Demo)',
        'Invalid email or password (or click Quick Demo Sign-In below).',
      )
    }
  } finally {
    submitting.value = false
  }
}

async function handleQuickDemo() {
  formError.value = ''
  formSuccess.value = ''
  submitting.value = true
  try {
    await auth.signInDemo()
    const nextPath = typeof route.query.next === 'string' ? route.query.next : '/'
    router.replace(nextPath)
  } catch (err) {
    formError.value = err?.message || tr('เข้าใช้งาน Demo ไม่สำเร็จ', 'Demo login failed')
  } finally {
    submitting.value = false
  }
}

function switchMode(nextMode) {
  mode.value = nextMode
  fieldErrors.value = {}
  formError.value = ''
  formSuccess.value = ''
}

function loadGoogleButton() {
  if (!auth.authConfig.googleEnabled || !auth.authConfig.googleClientId || !googleBtnRef.value) return
  const initGsi = () => {
    if (!window.google?.accounts?.id || !googleBtnRef.value) return
    window.google.accounts.id.initialize({
      client_id: auth.authConfig.googleClientId,
      callback: async (response) => {
        if (!response?.credential) return
        submitting.value = true
        formError.value = ''
        try {
          await auth.signInWithGoogle(response.credential)
          const nextPath = typeof route.query.next === 'string' ? route.query.next : '/'
          router.replace(nextPath)
        } catch (err) {
          formError.value = err?.message || tr('เข้าสู่ระบบด้วย Google ไม่สำเร็จ', 'Google Sign-In failed')
        } finally {
          submitting.value = false
        }
      },
    })
    googleBtnRef.value.innerHTML = ''
    window.google.accounts.id.renderButton(googleBtnRef.value, {
      theme: 'outline',
      size: 'large',
      width: 360,
    })
  }

  if (window.google?.accounts?.id) {
    initGsi()
    return
  }
  const scriptId = 'google-gsi-script'
  if (!document.getElementById(scriptId)) {
    const s = document.createElement('script')
    s.id = scriptId
    s.src = 'https://accounts.google.com/gsi/client'
    s.async = true
    s.defer = true
    s.onload = initGsi
    document.head.appendChild(s)
  }
}

watch(
  () => [auth.authConfig.googleEnabled, mode.value],
  () => {
    if (mode.value === 'login' || mode.value === 'register') {
      nextTick(() => loadGoogleButton())
    }
  },
)

onMounted(async () => {
  syncRouteMode()
  await auth.refreshBackendStatus()
  nextTick(() => loadGoogleButton())
})
</script>

<template>
  <main class="auth-page relative isolate grid min-h-dvh place-items-center overflow-hidden px-4 py-14">
    <!-- Floating Theme & Language Controls -->
    <div class="fixed right-4 top-4 z-20 sm:right-6 sm:top-6">
      <PreferenceControls variant="floating" />
    </div>

    <!-- Animated Concentric Orbit SVG Backdrop -->
    <svg
      class="pointer-events-none absolute left-1/2 top-1/2 -z-10 h-[155vmax] w-[155vmax] -translate-x-1/2 -translate-y-1/2 opacity-50"
      viewBox="0 0 1800 1800"
      fill="none"
      aria-hidden="true"
    >
      <g
        v-for="(radius, idx) in ORBIT_RADII"
        :key="radius"
        class="orbit-ring"
        :class="idx % 2 === 0 ? 'spin-cw' : 'spin-ccw'"
        :style="{ '--orbit-dur': `${52 + idx * 14}s` }"
      >
        <circle
          cx="900"
          cy="900"
          :r="radius"
          stroke="rgba(167, 243, 208, 0.2)"
          stroke-width="1.5"
          :stroke-dasharray="idx % 2 === 0 ? '18 14 6 14' : '120 40 24 40'"
        />
        <circle :cx="900 + radius" cy="900" r="5" fill="rgba(167, 243, 208, 0.72)" />
      </g>
    </svg>

    <!-- Centered Auth Panel -->
    <section class="auth-panel w-full max-w-[460px] rounded-2xl border border-emerald-100 bg-white px-5 py-7 shadow-2xl sm:px-9 sm:py-9">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-3">
          <div class="inline-flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary-50 text-primary-700">
            <CalendarDays class="size-6" />
          </div>
          <div>
            <p class="text-xs font-bold uppercase tracking-wider text-primary-700">AI60-FINAL</p>
            <h1 class="text-xl font-bold sm:text-2xl">
              {{ tr('ระบบจัดตารางสอนอัตโนมัติ', 'AI Timetable Scheduler') }}
            </h1>
          </div>
        </div>
      </div>

      <!-- Live Backend Status Pill -->
      <div class="mt-3 flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
        :class="auth.backendOnline ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-900'"
      >
        <span class="flex items-center gap-1.5 font-semibold">
          <Server v-if="auth.backendOnline" class="size-3.5 text-primary-700" />
          <WifiOff v-else class="size-3.5 text-amber-700" />
          <span>
            {{
              auth.backendOnline
                ? tr(`เชื่อมต่อ Backend สำเร็จ (${auth.backendInfo?.adapter || 'online'})`, `Backend Connected (${auth.backendInfo?.adapter || 'online'})`)
                : tr('โหมดสำรอง Offline (ยังไม่ได้เปิด Backend :4000)', 'Offline Fallback Mode (Backend :4000 not running)')
            }}
          </span>
        </span>
      </div>

      <!-- Mode Switcher (Login / Register) -->
      <div
        v-if="mode === 'login' || mode === 'register'"
        class="mt-4 grid grid-cols-2 rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-semibold"
      >
        <button
          type="button"
          class="cursor-pointer rounded-lg py-2 transition-colors"
          :class="mode === 'login' ? 'bg-primary-700 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'"
          @click="switchMode('login')"
        >
          {{ tr('เข้าสู่ระบบ', 'Sign In') }}
        </button>
        <button
          type="button"
          class="cursor-pointer rounded-lg py-2 transition-colors"
          :class="mode === 'register' ? 'bg-primary-700 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'"
          @click="switchMode('register')"
        >
          {{ tr('สมัครสมาชิก', 'Register') }}
        </button>
      </div>

      <div
        v-if="formError"
        role="alert"
        class="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
      >
        {{ formError }}
      </div>

      <div
        v-if="formSuccess"
        role="status"
        class="mt-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800"
      >
        <CheckCircle2 class="mt-0.5 size-4 shrink-0" />
        <span>{{ formSuccess }}</span>
      </div>

      <form class="mt-4 space-y-4" novalidate @submit.prevent="handleSubmit">
        <div v-if="mode === 'register'">
          <label for="auth-name" class="block text-xs font-semibold text-slate-700">
            {{ tr('ชื่อผู้ใช้งาน', 'Display Name') }}
          </label>
          <div class="relative mt-1.5">
            <User class="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              id="auth-name"
              v-model="displayName"
              type="text"
              autocomplete="name"
              class="auth-input w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-3 text-sm"
              :placeholder="tr('เช่น อ.สมชาย ใจดี', 'e.g. Somchai Jaidee')"
            />
          </div>
          <p v-if="fieldErrors.displayName" role="alert" class="mt-1 text-xs text-red-600">
            {{ fieldErrors.displayName }}
          </p>
        </div>

        <div v-if="mode !== 'reset'">
          <label for="auth-email" class="block text-xs font-semibold text-slate-700">
            {{ tr('อีเมล', 'Email') }}
          </label>
          <div class="relative mt-1.5">
            <Mail class="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              id="auth-email"
              v-model="email"
              type="email"
              autocomplete="email"
              class="auth-input w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-3 text-sm"
              placeholder="demo@ai-scheduling.local"
            />
          </div>
          <p v-if="fieldErrors.email" role="alert" class="mt-1 text-xs text-red-600">
            {{ fieldErrors.email }}
          </p>
        </div>

        <div v-if="mode === 'reset'">
          <label for="auth-token" class="block text-xs font-semibold text-slate-700">
            {{ tr('Reset Token', 'Reset Token') }}
          </label>
          <div class="relative mt-1.5">
            <KeyRound class="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              id="auth-token"
              v-model="resetToken"
              type="text"
              class="auth-input w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-3 font-mono text-xs"
            />
          </div>
          <p v-if="fieldErrors.resetToken" role="alert" class="mt-1 text-xs text-red-600">
            {{ fieldErrors.resetToken }}
          </p>
        </div>

        <div v-if="mode !== 'forgot'">
          <div class="flex items-center justify-between">
            <label for="auth-password" class="block text-xs font-semibold text-slate-700">
              {{ mode === 'reset' ? tr('รหัสผ่านใหม่ (อย่างน้อย 8 ตัวอักษร)', 'New Password (min 8 chars)') : tr('รหัสผ่าน', 'Password') }}
            </label>
            <button
              v-if="mode === 'login' && auth.backendOnline"
              type="button"
              class="cursor-pointer text-[11px] font-semibold text-primary-700 hover:underline"
              @click="switchMode('forgot')"
            >
              {{ tr('ลืมรหัสผ่าน?', 'Forgot password?') }}
            </button>
          </div>
          <div class="relative mt-1.5">
            <Lock class="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              id="auth-password"
              v-model="password"
              :type="showPassword ? 'text' : 'password'"
              autocomplete="current-password"
              class="auth-input w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-11 text-sm"
              placeholder="••••••••"
            />
            <button
              type="button"
              class="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-lg p-1.5 text-slate-400 hover:text-slate-600"
              :aria-label="showPassword ? tr('ซ่อนรหัสผ่าน', 'Hide password') : tr('แสดงรหัสผ่าน', 'Show password')"
              @click="showPassword = !showPassword"
            >
              <EyeOff v-if="showPassword" class="size-4" />
              <Eye v-else class="size-4" />
            </button>
          </div>
          <p v-if="fieldErrors.password" role="alert" class="mt-1 text-xs text-red-600">
            {{ fieldErrors.password }}
          </p>
        </div>

        <button type="submit" class="btn min-h-11 w-full rounded-xl text-sm" :disabled="submitting">
          {{
            mode === 'register'
              ? tr('สร้างบัญชีและเข้าใช้งาน', 'Create Account & Enter')
              : mode === 'forgot'
                ? tr('ส่งลิงก์รีเซ็ตรหัสผ่าน', 'Send Password Reset Link')
                : mode === 'reset'
                  ? tr('บันทึกรหัสผ่านใหม่', 'Update Password')
                  : tr('เข้าสู่ระบบ', 'Sign In')
          }}
        </button>

        <button
          v-if="mode === 'forgot' || mode === 'reset'"
          type="button"
          class="btn-ghost min-h-10 w-full rounded-xl text-xs"
          @click="switchMode('login')"
        >
          {{ tr('กลับไปหน้าเข้าสู่ระบบ', 'Back to Sign In') }}
        </button>
      </form>

      <!-- Google Sign-In Button (rendered when Backend enables Google OAuth) -->
      <div
        v-if="auth.authConfig.googleEnabled && (mode === 'login' || mode === 'register')"
        class="mt-4 flex justify-center"
      >
        <div ref="googleBtnRef" />
      </div>

      <!-- Quick Demo Entry -->
      <div v-if="mode === 'login' || mode === 'register'" class="mt-4 border-t border-slate-200 pt-4">
        <button
          type="button"
          class="btn-ghost min-h-11 w-full rounded-xl text-sm"
          :disabled="submitting"
          @click="handleQuickDemo"
        >
          <Sparkles class="size-4 text-primary-700" />
          <span>
            {{
              auth.backendOnline
                ? tr('เข้าใช้งานด่วนด้วยบัญชี Demo (เชื่อมต่อ Backend Cookie)', 'Quick Demo Sign-In (Live Backend Cookie)')
                : tr('เข้าใช้งานด่วนด้วยโหมดสำรอง Offline', 'Quick Demo Sign-In (Offline Fallback)')
            }}
          </span>
        </button>
      </div>
    </section>
  </main>
</template>

<style scoped>
.auth-page {
  background: radial-gradient(ellipse at 50% 48%, #087158 0%, #064e3b 46%, #032c22 100%);
}

.orbit-ring {
  transform-origin: 900px 900px;
}

.spin-cw {
  animation: orbit-cw var(--orbit-dur, 60s) linear infinite;
}

.spin-ccw {
  animation: orbit-ccw var(--orbit-dur, 72s) linear infinite;
}

@keyframes orbit-cw {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

@keyframes orbit-ccw {
  from {
    transform: rotate(360deg);
  }
  to {
    transform: rotate(0deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .spin-cw,
  .spin-ccw {
    animation: none !important;
  }
}
</style>
