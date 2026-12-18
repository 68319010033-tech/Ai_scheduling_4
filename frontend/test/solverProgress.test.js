import assert from 'node:assert/strict'
import test from 'node:test'
import {
  AI_PIPELINE_STAGES,
  describeProgressEvent,
  formatDurationLabel,
  formatElapsedClock,
  getSolverStatusMeta,
  localizeAgentTraceStep,
  mapPhaseToStageIndex,
} from '../src/lib/solverProgress.js'

const SAMPLE_DATASETS = {
  student_group: [{ group_id: 'G1' }, { group_id: 'G2' }],
  teacher: [{ teacher_id: 'T1' }, { teacher_id: 'T2' }, { teacher_id: 'T3' }],
  room: [{ room_id: 'R1' }, { room_id: 'R2' }],
  subject: [
    { subject_id: 'S1', theory: '2', practice: '2' },
    { subject_id: 'S2', theory: '2', practice: '0' },
  ],
  teach: [{ teacher_id: 'T1', subject_id: 'S1' }],
  register: [
    { group_id: 'G1', subject_id: 'S1' },
    { group_id: 'G2', subject_id: 'S2' },
  ],
  timeslot: Array.from({ length: 50 }, (_, i) => ({ timeslot_id: `TS${i + 1}` })),
}

test('mapPhaseToStageIndex maps every backend and local phase to stages 0..5', () => {
  assert.equal(AI_PIPELINE_STAGES.length, 6)
  assert.equal(mapPhaseToStageIndex('sync', 5), 0)
  assert.equal(mapPhaseToStageIndex('queued', 0), 0)
  assert.equal(mapPhaseToStageIndex('starting', 10), 0)
  assert.equal(mapPhaseToStageIndex('data_auditor', 10), 0)
  assert.equal(mapPhaseToStageIndex('feasibility_precheck', 20), 1)
  assert.equal(mapPhaseToStageIndex('strategy_planner', 25), 1)
  assert.equal(mapPhaseToStageIndex('teacher_allocation', 32), 2)
  assert.equal(mapPhaseToStageIndex('block_scheduler', 50), 3)
  assert.equal(mapPhaseToStageIndex('flexible_scheduler', 75), 4)
  assert.equal(mapPhaseToStageIndex('adaptive_repair', 88), 4)
  assert.equal(mapPhaseToStageIndex('verifying', 96), 5)
  assert.equal(mapPhaseToStageIndex('completed', 100), 5)
})

test('describeProgressEvent extracts dynamic block & remaining subject counts into Thai & reading items', () => {
  const blockEvt = describeProgressEvent({
    phase: 'block_scheduler',
    percent: 50,
    rawMessage: 'Block Scheduler Agent packing 14 block(s) with NoOverlap',
    datasets: SAMPLE_DATASETS,
    specialRules: ['A', 'D'],
  })
  assert.equal(blockEvt.stageIndex, 3)
  assert.match(blockEvt.headlineTh, /14 บล็อก/)
  assert.match(blockEvt.headlineEn, /14 contiguous blocks/)
  assert.ok(blockEvt.readingItems.some((item) => item.key === 'rule_d'))

  const flexEvt = describeProgressEvent({
    phase: 'flexible_scheduler',
    percent: 75,
    rawMessage: 'Flexible Scheduler Agent placing 36 remaining subject(s) & polishing quality',
    datasets: SAMPLE_DATASETS,
    specialRules: ['A', 'D'],
  })
  assert.equal(flexEvt.stageIndex, 4)
  assert.match(flexEvt.headlineTh, /36 รายวิชาที่เหลือ/)
  assert.match(flexEvt.headlineEn, /36 remaining subject/)
  assert.equal(flexEvt.isRepairing, false)

  const repairEvt = describeProgressEvent({
    phase: 'adaptive_repair',
    percent: 88,
    rawMessage: 'Adaptive Repair Agent launching full-joint CP-SAT fallback',
    datasets: SAMPLE_DATASETS,
  })
  assert.equal(repairEvt.stageIndex, 4)
  assert.equal(repairEvt.isRepairing, true)
})

test('describeProgressEvent surfaces all 7 CSV table counts during initial data_auditor stage', () => {
  const evt = describeProgressEvent({
    phase: 'data_auditor',
    percent: 10,
    rawMessage: 'Data Auditor Agent inspecting normalized tables and bottlenecks',
    datasets: SAMPLE_DATASETS,
  })
  assert.equal(evt.stageIndex, 0)
  assert.equal(evt.readingItems.length, 7)
  assert.match(evt.detailTh, /6 คาบ/)
})

test('localizeAgentTraceStep translates backend English agentTrace entries into Thai', () => {
  const auditor = localizeAgentTraceStep(
    {
      agent: 'DataAuditorAgent',
      status: 'completed',
      durationMs: 12.5,
      summary: 'Audited 78 registrations (518 periods) across 6 groups, 16 teachers, 8 rooms.',
    },
    0,
  )
  assert.match(auditor.titleTh, /ตรวจสอบและอ่านข้อมูล 7 ตาราง/)
  assert.match(auditor.summaryTh, /78 รายการลงทะเบียน/)
  assert.match(auditor.summaryTh, /518 คาบ/)

  const planner = localizeAgentTraceStep(
    {
      agent: 'StrategyPlannerAgent',
      status: 'completed',
      durationMs: 2,
      summary: "Planned agentic execution (seed=42, limit=20s, rules=['A', 'D']).",
      details: { seed: 42 },
    },
    2,
  )
  assert.match(planner.summaryTh, /Seed #42/)
  assert.match(planner.summaryTh, /\[A\+D\]/)
})

test('formatDurationLabel and formatElapsedClock format cleanly', () => {
  assert.equal(formatDurationLabel(420, 'th'), '420 ms')
  assert.equal(formatDurationLabel(1850, 'th'), '1.85 วินาที')
  assert.equal(formatDurationLabel(1850, 'en'), '1.85s')
  assert.equal(formatElapsedClock(3450), '00:03.4')
  assert.equal(formatElapsedClock(65200), '01:05.2')
})

test('getSolverStatusMeta resolves OPTIMAL, FEASIBLE, PARTIAL, INFEASIBLE, and SIGTERM TIMEOUT', () => {
  assert.equal(getSolverStatusMeta('OPTIMAL').code, 'OPTIMAL')
  assert.equal(getSolverStatusMeta('OPTIMAL').tone, 'emerald')
  assert.equal(getSolverStatusMeta('FEASIBLE').code, 'FEASIBLE')
  assert.equal(getSolverStatusMeta('INFEASIBLE').tone, 'red')
  assert.equal(
    getSolverStatusMeta('', { errorMessage: 'Solver worker exited with code=null signal=SIGTERM' }).code,
    'TIMEOUT',
  )
  assert.equal(
    getSolverStatusMeta('COMPLETED', { audit: { passed: true, totalScheduled: 50, totalRequired: 50 } }).code,
    'FEASIBLE',
  )
  assert.equal(
    getSolverStatusMeta('', { audit: { passed: false, totalScheduled: 40, totalRequired: 50 } }).code,
    'PARTIAL',
  )
})
