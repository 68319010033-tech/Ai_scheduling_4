import assert from 'node:assert/strict'
import test from 'node:test'
import {
  analyzeScheduleFeasibility,
  buildSchedulingErrorReport,
  previewRuleCompatibility,
} from '../src/lib/scheduleDiagnostics.js'
import {
  formatCustomConstraintLabel,
  getSpecialEmptyCellBadge,
  matchesSpecialRuleFilter,
} from '../src/lib/timetableFormat.js'

const TIMESLOTS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].flatMap((day, dIdx) =>
  Array.from({ length: 10 }, (_, idx) => {
    const period = idx + 1
    return {
      timeslot_id: `TS${dIdx * 10 + period}`,
      day,
      period: String(period),
      start: `${String(7 + period).padStart(2, '0')}:00`,
      end: `${String(8 + period).padStart(2, '0')}:00`,
    }
  }),
)

const BASE_DATASETS = {
  student_group: [
    { group_id: 'G1', group_name: 'IT 1', student_count: '40', advisor: 'T1' },
    { group_id: 'G2', group_name: 'IT 2', student_count: '30', advisor: 'T2' },
  ],
  teacher: [
    { teacher_id: 'T1', teacher_name: 'Teacher One', role: 'Leader' },
    { teacher_id: 'T2', teacher_name: 'Teacher Two', role: 'Teacher' },
  ],
  room: [
    { room_id: 'R1', room_name: 'Theory 1', room_type: 'Theory', capacity: '45' },
    { room_id: 'L1', room_name: 'Lab 1', room_type: 'Lab', capacity: '35' },
  ],
  subject: [
    { subject_id: 'SUB1', subject_name: 'Web Dev', theory: '1', practice: '3', credit: '2' },
    { subject_id: 'SUB2', subject_name: 'Math', theory: '2', practice: '0', credit: '2' },
    { subject_id: 'HR01', subject_name: 'Homeroom', theory: '1', practice: '0', credit: '0' },
    { subject_id: 'ACT01', subject_name: 'Activity', theory: '0', practice: '2', credit: '0' },
  ],
  teach: [
    { teacher_id: 'T1', subject_id: 'SUB1' },
    { teacher_id: 'T2', subject_id: 'SUB2' },
    { teacher_id: 'T1', subject_id: 'HR01' },
    { teacher_id: 'T1', subject_id: 'ACT01' },
  ],
  register: [
    { group_id: 'G1', subject_id: 'SUB1' },
    { group_id: 'G1', subject_id: 'HR01' },
    { group_id: 'G1', subject_id: 'ACT01' },
    { group_id: 'G2', subject_id: 'SUB2' },
    { group_id: 'G2', subject_id: 'HR01' },
    { group_id: 'G2', subject_id: 'ACT01' },
  ],
  timeslot: TIMESLOTS,
}

test('analyzeScheduleFeasibility detects Rule A Lab capacity, Rule C missing advisor HR01, and Rule D ACT01 teacher shortage', () => {
  const issues = analyzeScheduleFeasibility({
    datasets: BASE_DATASETS,
    specialRules: ['A', 'C', 'D'],
    customConstraints: [],
  })

  // G1 has 40 students, Lab L1 only fits 35 -> Rule A room blocker
  assert.ok(issues.some((i) => i.rule === 'A' && i.code === 'NO_ELIGIBLE_ROOM' && i.disableSpecialRule === 'A'))
  // G2 advisor T2 does not have HR01 in teach.csv -> Rule C blocker
  assert.ok(issues.some((i) => i.rule === 'C' && i.code === 'RULE_C_ADVISOR_NO_HR01' && i.disableSpecialRule === 'C'))
  // 2 groups registered for ACT01, only 1 teacher (T1) teaches ACT01 -> Rule D blocker
  assert.ok(issues.some((i) => i.rule === 'D' && i.code === 'INSUFFICIENT_ACT01_TEACHERS' && i.disableSpecialRule === 'D'))
})

test('analyzeScheduleFeasibility detects custom max_periods_per_day too tight and Rule E block > 5 periods', () => {
  const ds = {
    ...BASE_DATASETS,
    subject: [
      ...BASE_DATASETS.subject,
      { subject_id: 'LONG1', subject_name: 'Long Workshop', theory: '2', practice: '4', credit: '3' },
    ],
    teach: [...BASE_DATASETS.teach, { teacher_id: 'T2', subject_id: 'LONG1' }],
    register: [
      ...BASE_DATASETS.register,
      { group_id: 'G1', subject_id: 'LONG1' },
    ],
  }

  const issues = analyzeScheduleFeasibility({
    datasets: ds,
    specialRules: ['E'],
    customConstraints: [
      { id: 'c1', type: 'max_periods_per_day', targetId: 'G1', maxPeriods: 2, enabled: true },
    ],
  })

  assert.ok(issues.some((i) => i.rule === 'E' && i.code === 'NO_VALID_CONTIGUOUS_WINDOW'))
  assert.ok(issues.some((i) => i.rule === 'CUSTOM' && i.code === 'GROUP_PERIODS_EXCEED_CAP'))
})

test('buildSchedulingErrorReport translates backend MODEL_INFEASIBLE diagnostic into Thai with quick-fix rule', () => {
  const report = buildSchedulingErrorReport({
    result: {
      solverStatus: 'INFEASIBLE',
      specialRules: ['A', 'E'],
      diagnostics: [
        {
          rule: 'COMBINED',
          code: 'MODEL_INFEASIBLE',
          why: 'No timetable satisfies all hard constraints and active special rules.',
          howToFix: 'Disable one special rule at a time.',
        },
      ],
    },
    datasets: { ...BASE_DATASETS, register: [] },
    specialRules: ['A', 'E'],
  })

  assert.equal(report.length, 1)
  assert.equal(report[0].code, 'MODEL_INFEASIBLE')
  assert.equal(report[0].disableSpecialRule, 'E')
  assert.match(report[0].titleTh, /Infeasible/)
})

test('matchesSpecialRuleFilter & getSpecialEmptyCellBadge evaluate Rules A–E and Custom accurately', () => {
  const labEntry = {
    group_id: 'G1',
    subject_id: 'SUB1',
    teacher_id: 'T1',
    room_id: 'L1',
    room_type: 'Lab',
    sessionType: 'Practice',
    day: 'Mon',
    period: 1,
  }
  const hrEntry = {
    group_id: 'G1',
    subject_id: 'HR01',
    teacher_id: 'T1',
    room_id: 'R1',
    sessionType: 'Theory',
    day: 'Fri',
    period: 10,
  }
  const actEntry = {
    group_id: 'G1',
    subject_id: 'ACT01',
    teacher_id: 'T1',
    room_id: 'R1',
    sessionType: 'Practice',
    day: 'Wed',
    period: 8,
  }

  assert.equal(matchesSpecialRuleFilter(labEntry, 'rule_A', { datasets: BASE_DATASETS }), true)
  assert.equal(matchesSpecialRuleFilter(hrEntry, 'rule_A', { datasets: BASE_DATASETS }), false)
  assert.equal(matchesSpecialRuleFilter(hrEntry, 'rule_C', { datasets: BASE_DATASETS }), true)
  assert.equal(matchesSpecialRuleFilter(actEntry, 'rule_D', { datasets: BASE_DATASETS }), true)
  assert.equal(matchesSpecialRuleFilter(labEntry, 'rule_E', { datasets: BASE_DATASETS }), true)
  assert.equal(matchesSpecialRuleFilter(actEntry, 'rule_E', { datasets: BASE_DATASETS }), false)

  // Empty Tue P8 badge for Leader T1 under Rule B
  const badgeB = getSpecialEmptyCellBadge('Tue', 8, {
    activeFilter: 'rule_B',
    mode: 'teacher',
    entity: { id: 'T1' },
    datasets: BASE_DATASETS,
  })
  assert.ok(badgeB)
  assert.equal(badgeB.tone, 'emerald')

  // Custom teacher unavailability empty badge (both generic and per-id with note)
  const customList = [
    { id: 'u1', type: 'teacher_unavailable', targetId: 'T1', day: 'Wed', period: '', note: 'ประชุมแผนก', enabled: true },
    { id: 'u2', type: 'teacher_unavailable', targetId: 'T2', day: 'Thu', period: '3', enabled: true },
  ]
  const badgeCustom = getSpecialEmptyCellBadge('Wed', 3, {
    activeFilter: 'custom:u1',
    mode: 'teacher',
    entity: { id: 'T1' },
    datasets: BASE_DATASETS,
    customConstraints: customList,
  })
  assert.ok(badgeCustom)
  assert.equal(badgeCustom.tone, 'amber')
  assert.equal(badgeCustom.th, 'ประชุมแผนก')

  const badgeOther = getSpecialEmptyCellBadge('Wed', 3, {
    activeFilter: 'custom:u2',
    mode: 'teacher',
    entity: { id: 'T1' },
    datasets: BASE_DATASETS,
    customConstraints: customList,
  })
  assert.equal(badgeOther, null)

  const infoWithNote = formatCustomConstraintLabel(customList[0], BASE_DATASETS, false)
  assert.match(infoWithNote.label, /ประชุมแผนก/)
  assert.equal(infoWithNote.targetMode, 'teacher')
  assert.equal(infoWithNote.targetId, 'T1')

  const infoNoNote = formatCustomConstraintLabel(customList[1], BASE_DATASETS, false)
  assert.match(infoNoNote.label, /ครู T2 \(Teacher Two\) ไม่ว่าง วันพฤหัสบดี \(คาบ 3\)/)
})

test('previewRuleCompatibility flags impossible rules BEFORE toggling them ON and detects A+D+E Lab bottlenecks', () => {
  // Even with NO special rules active yet, previewRuleCompatibility warns that A, C, and D will fail on BASE_DATASETS
  const preview = previewRuleCompatibility({
    datasets: BASE_DATASETS,
    specialRules: [],
    customConstraints: [],
  })
  assert.equal(preview.A.status, 'impossible')
  assert.equal(preview.C.status, 'impossible')
  assert.equal(preview.D.status, 'impossible')
  assert.equal(preview.B.status, 'ok')
  assert.equal(preview.E.status, 'ok')

  // Capacity-tier 4-period block tight bottleneck (8 blocks / 9 windows = 89% under A + D + E)
  const bigDs = {
    student_group: [
      { group_id: 'BG1', group_name: 'Big 1', student_count: '53', advisor: 'T1' },
      { group_id: 'BG2', group_name: 'Big 2', student_count: '53', advisor: 'T2' },
    ],
    teacher: [
      { teacher_id: 'T1', teacher_name: 'T1', role: 'Teacher' },
      { teacher_id: 'T2', teacher_name: 'T2', role: 'Teacher' },
    ],
    room: [
      { room_id: 'FL07', room_name: 'Big Lab', room_type: 'Lab', capacity: '54' },
      { room_id: 'FR07', room_name: 'Big Theory', room_type: 'Theory', capacity: '54' },
    ],
    subject: [
      { subject_id: 'L1', subject_name: 'L1', theory: '1', practice: '3', credit: '2' },
      { subject_id: 'L2', subject_name: 'L2', theory: '1', practice: '3', credit: '2' },
      { subject_id: 'L3', subject_name: 'L3', theory: '1', practice: '3', credit: '2' },
      { subject_id: 'L4', subject_name: 'L4', theory: '1', practice: '3', credit: '2' },
      { subject_id: 'ACT01', subject_name: 'Activity', theory: '0', practice: '2', credit: '0' },
    ],
    teach: [
      ...['L1', 'L2', 'L3', 'L4', 'ACT01'].flatMap((sid) => [
        { teacher_id: 'T1', subject_id: sid },
        { teacher_id: 'T2', subject_id: sid },
      ]),
    ],
    register: [
      ...['L1', 'L2', 'L3', 'L4', 'ACT01'].flatMap((sid) => [
        { group_id: 'BG1', subject_id: sid },
        { group_id: 'BG2', subject_id: sid },
      ]),
    ],
    timeslot: TIMESLOTS,
  }

  const tightIssues = analyzeScheduleFeasibility({
    datasets: bigDs,
    specialRules: ['A', 'D', 'E'],
    customConstraints: [],
  })
  assert.ok(tightIssues.some((i) => i.code === 'TIGHT_LAB_BLOCK_PACKING' && i.severity === 'warning'))

  const previewBeforeE = previewRuleCompatibility({
    datasets: bigDs,
    specialRules: ['A', 'D'],
    customConstraints: [],
  })
  assert.equal(previewBeforeE.E.status, 'warning')
})

test('buildSchedulingErrorReport translates worker SIGTERM error into Thai with local fallback', () => {
  const report = buildSchedulingErrorReport({
    errorMessage: 'Solver worker exited with code=null signal=SIGTERM',
    datasets: { ...BASE_DATASETS, register: [] },
    specialRules: ['A', 'B', 'C', 'D', 'E'],
  })
  assert.equal(report[0].code, 'WORKER_SIGTERM')
  assert.equal(report[0].canFallbackLocal, true)
  assert.equal(report[0].disableSpecialRule, 'E')
  assert.match(report[0].titleTh, /35 วินาที/)
})
