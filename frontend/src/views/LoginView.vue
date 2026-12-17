<script setup>
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { CalendarDays, Eye, EyeOff, Lock, Mail, Sparkles, User } from 'lucide-vue-next'
import PreferenceControls from '../components/PreferenceControls.vue'
import { tr } from '../lib/preferences'
import { useAuth } from '../stores/auth'

const route = useRoute()
const router = useRouter()
const auth = useAuth()

const mode = ref('login') // 'login' | 'register'
const displayName = ref('')
const email = ref('admin@school.ac.th')
const password = ref('password123')
const showPassword = ref(false)
const submitting = ref(false)
const fieldErrors = ref({})
const formError = ref('')

const ORBIT_RADII = [273, 334, 405, 486, 580, 685, 805]

function validateForm() {
  const errors = {}
  if (mode.value === 'register' && !displayName.value.trim()) {
    errors.displayName = tr('กรุณากรอกชื่อผู้ใช้งาน', 'Please enter your display name')
  }
  if (!email.value.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) {
    errors.email = tr('กรุณากรอกอีเมลให้ถูกต้อง', 'Please enter a valid email address')
  }
  if (!password.value || password.value.length < 6) {
    errors.password = tr('รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร', 'Password must be at least 6 characters')
  }
  fieldErrors.value = errors
  return Object.keys(errors).length === 0
}

async function handleSubmit() {
  formError.value = ''
  if (!validateForm()) return
  submitting.value = true
  try {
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
    if (err?.message === 'EMAIL_EXISTS') {
      formError.value = tr('อีเมลนี้ถูกลงทะเบียนแล้ว กรุณาเข้าสู่ระบบ', 'This email is already registered.')
    } else {
      formError.value = tr(
        'อีเมลหรือรหัสผ่านไม่ถูกต้อง (บัญชีทดลอง: admin@school.ac.th / password123)',
        'Invalid email or password (Demo: admin@school.ac.th / password123)',
      )
    }
  } finally {
    submitting.value = false
  }
}

async function handleQuickDemo() {
  formError.value = ''
  submitting.value = true
  try {
    await auth.signInDemo()
    const nextPath = typeof route.query.next === 'string' ? route.query.next : '/'
    router.replace(nextPath)
  } finally {
    submitting.value = false
  }
}

function switchMode(nextMode) {
  mode.value = nextMode
  fieldErrors.value = {}
  formError.value = ''
}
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
      <g v-for="(radius, idx) in ORBIT_RADII" :key="radius" class="orbit-ring" :class="idx % 2 === 0 ? 'spin-cw' : 'spin-ccw'" :style="{ '--orbit-dur': `${52 + idx * 14}s` }">
        <circle
          cx="900"
          cy="900"
          :r="radius"
          stroke="rgba(167, 243, 208, 0.2)"
          stroke-width="1.5"
          :stroke-dasharray="idx % 2 === 0 ? '18 14 6 14' : '120 40 24 40'"
        />
        <circle
          :cx="900 + radius"
          cy="900"
          r="5"
          fill="rgba(167, 243, 208, 0.72)"
        />
      </g>
    </svg>

    <!-- Centered Auth Panel -->
    <section class="auth-panel w-full max-w-[460px] rounded-2xl border border-emerald-100 bg-white px-5 py-7 shadow-2xl sm:px-9 sm:py-9">
      <div class="flex items-center gap-3">
        <div class="inline-flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary-50 text-primary-700">
          <CalendarDays class="size-6" />
        </div>
        <div>
          <p class="text-xs font-bold uppercase tracking-wider text-primary-700">AI-SCHEDULING-4</p>
          <h1 class="text-xl font-bold sm:text-2xl">
            {{ tr('ระบบจัดตารางเรียนอัตโนมัติ', 'AI Class Timetable Scheduler') }}
          </h1>
        </div>
      </div>

      <p class="mt-3 text-sm text-slate-600">
        {{
          tr(
            'ลงชื่อเข้าใช้เพื่อจัดการข้อมูลรายวิชา ตรวจสอบความถูกต้อง ประมวลผลตารางเรียน และส่งออกเอกสาร',
            'Sign in to upload course datasets, validate data, generate timetables, and export documents.',
          )
        }}
      </p>

      <!-- Mode Switcher -->
      <div class="mt-5 grid grid-cols-2 rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-semibold">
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
          {{ tr('สร้างบัญชีทดลอง', 'Create Account') }}
        </button>
      </div>

      <div
        v-if="formError"
        role="alert"
        class="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
      >
        {{ formError }}
      </div>

      <form class="mt-5 space-y-4" novalidate @submit.prevent="handleSubmit">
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

        <div>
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
              placeholder="admin@school.ac.th"
            />
          </div>
          <p v-if="fieldErrors.email" role="alert" class="mt-1 text-xs text-red-600">
            {{ fieldErrors.email }}
          </p>
        </div>

        <div>
          <label for="auth-password" class="block text-xs font-semibold text-slate-700">
            {{ tr('รหัสผ่าน', 'Password') }}
          </label>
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
              : tr('เข้าสู่ระบบ', 'Sign In')
          }}
        </button>
      </form>

      <div class="mt-4 border-t border-slate-200 pt-4">
        <button
          type="button"
          class="btn-ghost min-h-11 w-full rounded-xl text-sm"
          :disabled="submitting"
          @click="handleQuickDemo"
        >
          <Sparkles class="size-4 text-primary-700" />
          <span>{{ tr('เข้าใช้งานด่วนด้วยบัญชี Demo (ไม่ต้องต่อ Backend)', 'Quick Demo Sign-In (No Backend Required)') }}</span>
        </button>
        <p class="mt-2 text-center text-[11px] text-slate-500">
          {{ tr('บัญชี Demo: admin@school.ac.th / password123', 'Demo credentials: admin@school.ac.th / password123') }}
        </p>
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
