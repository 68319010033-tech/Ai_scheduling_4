<script setup>
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  CheckCircle2,
  Dices,
  FolderClock,
  Loader2,
  Play,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-vue-next'
import CustomConstraintsEditor from '../components/CustomConstraintsEditor.vue'
import WorkflowHeader from '../components/WorkflowHeader.vue'
import { tr } from '../lib/preferences'
import { generateScheduleRequest } from '../services/schedulerService'
import { useWorkspaceStore } from '../stores/workspace'

const router = useRouter()
const ws = useWorkspaceStore()

const status = ref('idle') // 'idle' | 'running' | 'succeeded' | 'failed'
const errorMessage = ref('')
const snapshotName = ref('')
const modalRef = ref(null)

const optionalRuleCards = computed(() => [
  {
    key: 'lunchBreak',
    title: tr('เว้นคาบพักกลางวัน (คาบ 5)', 'Reserve Lunch Break (Period 5)'),
    desc: tr('หลีกเลี่ยงการจัดเรียนในช่วง 12:00–13:00 ของทุกวัน', 'Keep period 5 (12:00–13:00) free every day.'),
  },
  {
    key: 'labBlock',
    title: tr('จัดคาบปฏิบัติติดกัน 2 คาบ', 'Consecutive 2-Hour Lab Blocks'),
    desc: tr('รวมคาบปฏิบัติ 2 ชม. ให้อยู่คาบต่อเนื่องกันในห้องเดิม', 'Pack 2-hour lab sessions into consecutive periods in the same lab.'),
  },
  {
    key: 'spreadSubjects',
    title: tr('กระจายรายวิชาไม่ซ้ำวัน', 'Spread Subjects Across Days'),
    desc: tr('ลดการเรียนวิชาเดียวกันหลายรอบในวันเดียวกัน', 'Avoid scheduling the same subject multiple times in a single day.'),
  },
  {
    key: 'balanceDailyLoad',
    title: tr('กระจายภาระเรียนแต่ละวันให้สมดุล', 'Balance Daily Workload'),
    desc: tr('เกลี่ยจำนวนคาบเรียนของแต่ละกลุ่มไม่ให้หนักเกินไปในวันเดียว', 'Distribute daily class hours evenly across Mon–Fri.'),
  },
  {
    key: 'morningTheory',
    title: tr('เน้นวิชาทฤษฎีช่วงเช้า', 'Prefer Morning Theory'),
    desc: tr('จัดวิชาทฤษฎีไว้ช่วงเช้า (คาบ 1–4) และปฏิบัติช่วงบ่าย', 'Prioritize morning slots (1–4) for theory and afternoon for practice.'),
  },
  {
    key: 'advisorHomeRoom',
    title: tr('เว้นคาบแรกวันศุกร์สำหรับโฮมรูม', 'Reserve Fri Period 1 for Homeroom'),
    desc: tr('หลีกเลี่ยงการจัดเรียนคาบ 1 วันศุกร์เพื่อกิจกรรมพบครูที่ปรึกษา', 'Avoid scheduling classes on Friday Period 1 for advisor sessions.'),
  },
])

function rollRandomSeed() {
  ws.fixedSeed = Math.floor(Math.random() * 2147483647)
}

async function handleRunSolver() {
  if (!ws.isReadyToGenerate) return
  status.value = 'running'
  errorMessage.value = ''

  const effectiveSeed =
    ws.seedMode === 'fixed'
      ? Math.max(0, Math.min(2147483647, Number.parseInt(ws.fixedSeed, 10) || 0))
      : Math.floor(Math.random() * 2147483647)

  if (ws.seedMode === 'fixed') ws.fixedSeed = effectiveSeed

  try {
    const result = await generateScheduleRequest({
      datasets: ws.datasets,
      rules: ws.rules,
      customConstraints: ws.customConstraints,
      seed: effectiveSeed,
    })
    ws.setScheduleResult(result)
    status.value = 'succeeded'
  } catch (err) {
    status.value = 'failed'
    errorMessage.value = err?.message || tr('เกิดข้อผิดพลาดระหว่างการจัดตารางเรียน', 'Failed to generate timetable')
  }
}

async function handleSaveSnapshot() {
  if (!ws.scheduleResult) return
  const label =
    snapshotName.value.trim() ||
    tr(
      `ตารางเรียน Seed #${ws.scheduleResult.seed}`,
      `Timetable Seed #${ws.scheduleResult.seed}`,
    )
  ws.saveCurrentSchedule(label)
  snapshotName.value = ''
  await modalRef.value?.notify(
    tr(`บันทึกชุดตาราง "${label}" ลงในประวัติเครื่องเรียบร้อยแล้ว`, `Saved snapshot "${label}" locally.`),
    { title: tr('บันทึกตารางสำเร็จ', 'Snapshot Saved'), tone: 'primary' },
  )
}

async function handleLoadSaved(snap) {
  const ok = await modalRef.value?.ask(
    tr(`ต้องการโหลดชุดตาราง "${snap.name}" กลับมาใช้งานหรือไม่?`, `Load saved snapshot "${snap.name}"?`),
    tr('โหลดตาราง', 'Load Snapshot'),
    { title: tr('ยืนยันการโหลดตารางที่บันทึกไว้', 'Confirm Load Snapshot') },
  )
  if (ok) {
    ws.loadSavedSchedule(snap.id)
    status.value = 'succeeded'
    router.push('/timetable')
  }
}

async function handleDeleteSaved(snap) {
  const ok = await modalRef.value?.ask(
    tr(`ต้องการลบประวัติตาราง "${snap.name}" หรือไม่?`, `Delete saved snapshot "${snap.name}"?`),
    tr('ลบ', 'Delete'),
    { title: tr('ยืนยันการลบประวัติตาราง', 'Confirm Delete Snapshot'), tone: 'danger' },
  )
  if (ok) ws.deleteSavedSchedule(snap.id)
}
</script>

<template>
  <div class="workspace">
    <WorkflowHeader
      :title="tr('ตั้งค่าเงื่อนไขและประมวลผลจัดตาราง', 'Configure Rules & Generate Timetable')"
      :description="
        tr(
          'เปิด/ปิดเงื่อนไขเสริม เพิ่มข้อจำกัดเฉพาะบุคคลหรือห้องเรียน และกำหนดค่า Seed เพื่อสร้างตารางเรียนที่ไม่ชนกันและทำซ้ำได้',
          'Toggle scheduling rules, define custom constraints, set a reproducible Seed, and generate conflict-free timetables.',
        )
      "
    >
      <button
        type="button"
        class="btn"
        :disabled="!ws.isReadyToGenerate || status === 'running'"
        @click="handleRunSolver"
      >
        <Loader2 v-if="status === 'running'" class="size-4 animate-spin" />
        <Play v-else class="size-4" />
        <span>
          {{
            status === 'running'
              ? tr('กำลังจัดตาราง...', 'Generating...')
              : tr('เริ่มจัดตารางเรียน', 'Generate Timetable')
          }}
        </span>
      </button>
    </WorkflowHeader>

    <!-- Not Ready Gate -->
    <div v-if="!ws.isReadyToGenerate" class="empty-state">
      <p class="text-base font-bold text-slate-800">
        {{ tr('ข้อมูลยังไม่พร้อมสำหรับการจัดตารางเรียน', 'Datasets are not ready for scheduling yet') }}
      </p>
      <p class="mt-1 text-sm text-slate-600">
        {{
          !ws.isAllDatasetsLoaded
            ? tr('กรุณานำเข้าข้อมูลให้ครบทั้ง 6 ตารางก่อน', 'Please upload all 6 required CSV datasets first.')
            : tr(`ยังพบข้อผิดพลาดในข้อมูล ${ws.validationReport.totalCount} รายการ กรุณาตรวจสอบและแก้ไขก่อน`, `There are ${ws.validationReport.totalCount} validation issues to resolve first.`)
        }}
      </p>
      <div class="mt-4 flex flex-wrap justify-center gap-2">
        <button
          type="button"
          class="btn-ghost"
          @click="router.push(!ws.isAllDatasetsLoaded ? '/upload' : '/validate')"
        >
          {{ !ws.isAllDatasetsLoaded ? tr('ไปหน้านำเข้าข้อมูล', 'Go to Upload') : tr('ไปหน้าตรวจสอบข้อมูล', 'Go to Validate') }}
        </button>
        <button
          v-if="!ws.isAllDatasetsLoaded"
          type="button"
          class="btn"
          @click="ws.loadSampleData('clean')"
        >
          <Sparkles class="size-4" />
          <span>{{ tr('โหลดชุดข้อมูลสะอาดทันที', 'Load Clean Sample Now') }}</span>
        </button>
      </div>
    </div>

    <template v-else>
      <!-- Core Hard Invariants Card -->
      <section class="card border-emerald-200 bg-emerald-50/40">
        <div class="flex items-start gap-3">
          <div class="icon-tile !bg-white">
            <ShieldCheck class="size-5" />
          </div>
          <div>
            <p class="section-label">{{ tr('กฎหลักบังคับเสมอ (HARD CONSTRAINTS)', 'CORE INVARIANTS (ALWAYS ENFORCED)') }}</p>
            <h2 class="mt-0.5 text-base font-bold">
              {{ tr('เงื่อนไขพื้นฐานที่ระบบรับประกัน 100%', 'Guaranteed Non-Conflict Invariants') }}
            </h2>
            <div class="mt-2.5 flex flex-wrap gap-2 text-xs">
              <span class="status-chip bg-white text-emerald-800 border border-emerald-200">
                ✓ {{ tr('อาจารย์ไม่สอนชนคาบ', 'No teacher double-booking') }}
              </span>
              <span class="status-chip bg-white text-emerald-800 border border-emerald-200">
                ✓ {{ tr('กลุ่มเรียนไม่เรียนชนคาบ', 'No group double-booking') }}
              </span>
              <span class="status-chip bg-white text-emerald-800 border border-emerald-200">
                ✓ {{ tr('ห้องเรียนไม่ใช้งานซ้อนกัน', 'No room double-booking') }}
              </span>
              <span class="status-chip bg-white text-emerald-800 border border-emerald-200">
                ✓ {{ tr('ตรงประเภทห้อง (Theory/Lab) และความจุเพียงพอ', 'Room type & capacity fit') }}
              </span>
            </div>
          </div>
        </div>
      </section>

      <!-- Toggleable Optional Rule Cards -->
      <section class="card mt-5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p class="section-label">{{ tr('เงื่อนไขเสริม (เลือกเปิด-ปิดได้อิสระ)', 'OPTIONAL RULE CARDS') }}</p>
            <h2 class="mt-0.5 text-lg font-bold">
              {{ tr('ปรับแต่งนโยบายการจัดตารางเรียน', 'Customize Scheduling Preferences') }}
            </h2>
          </div>
          <span class="status-chip bg-emerald-50 text-emerald-800">
            {{
              tr(
                `เลือกอยู่ ${ws.enabledRulesCount} / ${optionalRuleCards.length} ข้อ`,
                `${ws.enabledRulesCount} / ${optionalRuleCards.length} enabled`,
              )
            }}
          </span>
        </div>

        <div class="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          <label
            v-for="card in optionalRuleCards"
            :key="card.key"
            class="flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors"
            :class="
              ws.rules[card.key]
                ? 'border-emerald-300 bg-emerald-50/45'
                : 'border-slate-200 bg-white hover:bg-slate-50'
            "
          >
            <input
              v-model="ws.rules[card.key]"
              type="checkbox"
              class="mt-1 size-4 shrink-0 accent-emerald-700"
            />
            <div>
              <p class="text-sm font-bold text-slate-800">{{ card.title }}</p>
              <p class="mt-0.5 text-xs text-slate-600">{{ card.desc }}</p>
            </div>
          </label>
        </div>
      </section>

      <!-- Custom Constraints Editor -->
      <div class="mt-5">
        <CustomConstraintsEditor />
      </div>

      <!-- Reproducible Seed & Run Status Split -->
      <section class="mt-5 grid gap-5 xl:grid-cols-[1fr_1.15fr]">
        <!-- Seed Control -->
        <div class="card">
          <p class="section-label">{{ tr('ความสามารถในการทำซ้ำ (SOLVER SEED)', 'REPRODUCIBLE SEED CONTROL') }}</p>
          <h2 class="mt-0.5 text-lg font-bold">
            {{ tr('กำหนดค่า Seed สำหรับการสุ่มจัดตาราง', 'Configure Solver Seed') }}
          </h2>
          <p class="mt-1 text-xs text-slate-600">
            {{
              tr(
                'โหมด Fixed Seed จะให้ผลตารางเรียนเหมือนเดิมทุกครั้งที่ค่า Seed เท่ากัน ส่วน Random จะสุ่มรูปแบบใหม่ทุกครั้ง',
                'Fixed Seed reproduces identical timetables for the same value; Random generates a fresh arrangement every run.',
              )
            }}
          </p>

          <div class="mt-4 grid grid-cols-2 gap-2">
            <button
              type="button"
              class="cursor-pointer rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors"
              :class="
                ws.seedMode === 'fixed'
                  ? 'border-primary-700 bg-primary-700 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              "
              @click="ws.seedMode = 'fixed'"
            >
              {{ tr('กำหนดค่าคงที่ (Fixed)', 'Fixed Seed') }}
            </button>
            <button
              type="button"
              class="cursor-pointer rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors"
              :class="
                ws.seedMode === 'random'
                  ? 'border-primary-700 bg-primary-700 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              "
              @click="ws.seedMode = 'random'"
            >
              {{ tr('สุ่มใหม่ทุกรอบ (Random)', 'Random Every Run') }}
            </button>
          </div>

          <div v-if="ws.seedMode === 'fixed'" class="mt-4">
            <label for="seed-input" class="block text-xs font-semibold text-slate-600">
              {{ tr('ค่า Seed (จำนวนเต็ม 0 – 2,147,483,647)', 'Seed Integer (0 – 2,147,483,647)') }}
            </label>
            <div class="mt-1.5 flex gap-2">
              <input
                id="seed-input"
                v-model.number="ws.fixedSeed"
                type="number"
                min="0"
                max="2147483647"
                class="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm"
              />
              <button type="button" class="btn-ghost shrink-0" @click="rollRandomSeed">
                <Dices class="size-4" />
                <span>{{ tr('สุ่มเลข', 'Roll') }}</span>
              </button>
            </div>
          </div>

          <div class="mt-5">
            <button
              type="button"
              class="btn w-full"
              :disabled="status === 'running'"
              @click="handleRunSolver"
            >
              <Loader2 v-if="status === 'running'" class="size-4 animate-spin" />
              <Play v-else class="size-4" />
              <span>{{ tr('สั่งประมวลผลจัดตารางเรียนเดี๋ยวนี้', 'Run Timetable Solver Now') }}</span>
            </button>
          </div>
        </div>

        <!-- Live Solver Status Panel -->
        <div class="card flex flex-col justify-between gap-4">
          <div>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p class="section-label">{{ tr('สถานะการประมวลผล', 'SOLVER STATUS') }}</p>
                <h2 class="mt-0.5 text-lg font-bold">
                  {{ tr('ผลลัพธ์การจัดตารางเรียนล่าสุด', 'Latest Generation Result') }}
                </h2>
              </div>

              <span
                v-if="ws.scheduleResult"
                class="status-chip bg-emerald-100 font-mono text-emerald-900"
              >
                Seed #{{ ws.scheduleResult.seed }}
              </span>
            </div>

            <!-- Running -->
            <div v-if="status === 'running'" class="mt-6 flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
              <Loader2 class="size-6 animate-spin text-primary-700" />
              <div>
                <p class="text-sm font-bold text-emerald-950">
                  {{ tr('กำลังจัดตารางเรียนตามเงื่อนไขที่กำหนด...', 'Computing conflict-free schedule...') }}
                </p>
                <p class="text-xs text-slate-600">
                  {{ tr('ตรวจสอบความขัดแย้งอาจารย์ ห้องเรียน กลุ่มเรียน และข้อจำกัดกำหนดเอง', 'Evaluating hard constraints, optional rules, and custom restrictions.') }}
                </p>
              </div>
            </div>

            <!-- Failed -->
            <div v-else-if="status === 'failed'" class="mt-4 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              <p class="font-bold">{{ tr('จัดตารางไม่สำเร็จ', 'Generation Failed') }}</p>
              <p class="mt-1 text-xs">{{ errorMessage }}</p>
            </div>

            <!-- Succeeded / Existing Result -->
            <div v-else-if="ws.scheduleResult" class="mt-4 space-y-4">
              <div class="flex items-center gap-2.5 text-sm font-bold text-primary-700">
                <CheckCircle2 class="size-5" />
                <span>
                  {{
                    tr(
                      `จัดตารางสำเร็จ ${ws.scheduleResult.stats.scheduled}/${ws.scheduleResult.stats.totalRequired} คาบ (${ws.scheduleResult.durationMs} ms)`,
                      `Scheduled ${ws.scheduleResult.stats.scheduled}/${ws.scheduleResult.stats.totalRequired} periods (${ws.scheduleResult.durationMs} ms)`,
                    )
                  }}
                </span>
              </div>

              <div class="grid grid-cols-3 gap-2.5">
                <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p class="text-[11px] font-semibold text-slate-500">{{ tr('คะแนนตามกฎ', 'Rule Score') }}</p>
                  <p class="mt-1 text-xl font-bold tabular-nums text-primary-700">
                    {{ ws.scheduleResult.stats.ruleScore }}%
                  </p>
                </div>
                <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p class="text-[11px] font-semibold text-slate-500">{{ tr('คาบชนกัน', 'Conflicts') }}</p>
                  <p class="mt-1 text-xl font-bold tabular-nums text-primary-700">
                    {{ ws.scheduleResult.stats.hardConflicts }}
                  </p>
                </div>
                <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p class="text-[11px] font-semibold text-slate-500">{{ tr('ทฤษฎีช่วงเช้า', 'Morning Theory') }}</p>
                  <p class="mt-1 text-xl font-bold tabular-nums text-primary-900">
                    {{ ws.scheduleResult.stats.morningTheoryRate }}%
                  </p>
                </div>
              </div>

              <div
                v-if="ws.scheduleResult.warnings?.length > 0"
                class="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
              >
                <p class="flex items-center gap-1.5 font-bold">
                  <AlertTriangle class="size-4" />
                  <span>{{ tr('ข้อสังเกตจากการจัดตาราง', 'Solver Warnings') }}</span>
                </p>
                <ul class="mt-1.5 list-disc space-y-1 pl-5">
                  <li v-for="(w, idx) in ws.scheduleResult.warnings" :key="idx">
                    {{ tr(w.th, w.en) }}
                  </li>
                </ul>
              </div>

              <!-- Save Snapshot Input -->
              <div class="flex flex-wrap gap-2">
                <input
                  v-model="snapshotName"
                  type="text"
                  class="min-w-[180px] flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  :placeholder="tr('ตั้งชื่อเพื่อเก็บเปรียบเทียบ (เช่น แบบ A เน้นเช้า)', 'Snapshot name (e.g. Option A)')"
                />
                <button type="button" class="btn-ghost min-h-9 rounded-xl px-3 py-1.5 text-xs" @click="handleSaveSnapshot">
                  <Bookmark class="size-3.5" />
                  <span>{{ tr('บันทึกชุดนี้', 'Save Snapshot') }}</span>
                </button>
              </div>
            </div>

            <!-- Idle -->
            <div v-else class="mt-6 rounded-2xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
              {{ tr('กดปุ่ม "เริ่มจัดตารางเรียน" เพื่อสร้างผลลัพธ์', 'Click "Generate Timetable" to run the scheduler.') }}
            </div>
          </div>

          <div v-if="ws.scheduleResult" class="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
            <button type="button" class="btn-ghost" @click="router.push('/export')">
              {{ tr('ไปหน้าส่งออกเอกสาร', 'Go to Export') }}
            </button>
            <button type="button" class="btn" @click="router.push('/timetable')">
              <span>{{ tr('เปิดดูตารางเรียน Interactive', 'Open Timetable Viewer') }}</span>
              <ArrowRight class="size-4" />
            </button>
          </div>
        </div>
      </section>

      <!-- Saved Snapshots History -->
      <section v-if="ws.savedSchedules.length > 0" class="card mt-5">
        <div class="flex items-center gap-2">
          <FolderClock class="size-4 text-primary-700" />
          <h2 class="text-sm font-bold">
            {{ tr(`ชุดตารางเรียนที่บันทึกไว้ (${ws.savedSchedules.length})`, `Saved Timetable Snapshots (${ws.savedSchedules.length})`) }}
          </h2>
        </div>

        <div class="mt-3 grid gap-2.5 md:grid-cols-2 lg:grid-cols-3">
          <div
            v-for="snap in ws.savedSchedules"
            :key="snap.id"
            class="flex items-center justify-between gap-2 rounded-xl border border-slate-200 p-3"
          >
            <div class="min-w-0">
              <p class="truncate text-sm font-bold text-slate-800">{{ snap.name }}</p>
              <p class="text-[11px] text-slate-500">
                Seed #{{ snap.result?.seed }} • {{ snap.result?.entries?.length || 0 }} {{ tr('คาบ', 'periods') }}
              </p>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <button
                type="button"
                class="btn-ghost min-h-8 rounded-lg px-2.5 py-1 text-xs"
                @click="handleLoadSaved(snap)"
              >
                {{ tr('โหลด', 'Load') }}
              </button>
              <button
                type="button"
                class="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                :aria-label="tr('ลบชุดที่บันทึก', 'Delete snapshot')"
                @click="handleDeleteSaved(snap)"
              >
                <Trash2 class="size-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>
    </template>

    <ActionModal ref="modalRef" />
  </div>
</template>
