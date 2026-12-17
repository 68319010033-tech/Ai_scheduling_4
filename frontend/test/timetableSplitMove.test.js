import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluateBlockMoveTarget } from '../src/lib/mockSolver.js'
import {
  buildFormalEntityHeader,
  buildFormalEntitySummary,
  buildGridMatrix,
  formatFormalCellLines,
  makeSplitBreakKey,
} from '../src/lib/timetableFormat.js'

const TIMESLOTS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].flatMap((day, dIdx) =>
  Array.from({ length: 10 }, (_, idx) => {
    const period = idx + 1
    const startH = String(7 + period).padStart(2, '0')
    const endH = String(8 + period).padStart(2, '0')
    return {
      timeslot_id: `TS${dIdx * 10 + period}`,
      day,
      period: String(period),
      start: `${startH}:00`,
      end: `${endH}:00`,
    }
  }),
)

function makeEntry(overrides) {
  return {
    id: `e-${overrides.day}-${overrides.period}-${overrides.group_id || 'G1'}`,
    timeslot_id: `TS${overrides.period}`,
    day: 'Mon',
    period: 1,
    start: '08:00',
    end: '09:00',
    group_id: 'G1',
    group_name: 'ปวส.1 IT',
    teacher_id: 'T1',
    teacher_name: 'ครูสมชาย',
    teacher_role: 'Teacher',
    subject_id: '30000-1001',
    subject_name: 'ภาษาไทย',
    room_id: 'R101',
    room_name: 'ห้อง 101',
    room_type: 'Theory',
    sessionType: 'Theory',
    ...overrides,
  }
}

test('buildGridMatrix merges consecutive matching periods by default and respects Period 5 lunch', () => {
  const entries = [
    makeEntry({ id: 'e1', day: 'Mon', period: 1 }),
    makeEntry({ id: 'e2', day: 'Mon', period: 2 }),
    makeEntry({ id: 'e3', day: 'Mon', period: 4 }),
    makeEntry({ id: 'e4', day: 'Mon', period: 6 }),
  ]

  const matrix = buildGridMatrix(entries, TIMESLOTS, { mergeAdjacent: true, splitBreaks: [] })
  const monRow = matrix.rows.find((r) => r.day === 'Mon')

  const p1 = monRow.cells.find((c) => c.period === 1)
  assert.equal(p1.colspan, 2)
  assert.equal(p1.canSplit, true)
  assert.equal(p1.canMerge, false)
  assert.deepEqual(p1.coveredPeriods, [1, 2])
  assert.equal(p1.entriesInSpan.length, 2)

  // P4 and P6 must never merge across lunch Period 5
  const p4 = monRow.cells.find((c) => c.period === 4)
  const p6 = monRow.cells.find((c) => c.period === 6)
  assert.equal(p4.colspan, 1)
  assert.equal(p6.colspan, 1)
  assert.equal(p4.canMerge, false)
  assert.equal(p6.canMerge, false)
})

test('buildGridMatrix splits merged blocks on splitBreaks and flags adjacent cells as canMerge', () => {
  const entries = [
    makeEntry({ id: 'e1', day: 'Mon', period: 1 }),
    makeEntry({ id: 'e2', day: 'Mon', period: 2 }),
    makeEntry({ id: 'e3', day: 'Mon', period: 3 }),
  ]

  const breaks = [
    makeSplitBreakKey('G1', '30000-1001', 'Mon', 1),
    makeSplitBreakKey('G1', '30000-1001', 'Mon', 2),
  ]

  const splitMatrix = buildGridMatrix(entries, TIMESLOTS, { mergeAdjacent: true, splitBreaks: breaks })
  const monCells = splitMatrix.rows.find((r) => r.day === 'Mon').cells

  for (const p of [1, 2, 3]) {
    const cell = monCells.find((c) => c.period === p)
    assert.equal(cell.colspan, 1)
    assert.equal(cell.canSplit, false)
    assert.equal(cell.canMerge, true)
  }

  // Backward-compatible boolean form still works for exports
  const exportMatrix = buildGridMatrix(entries, TIMESLOTS, true)
  const mergedP1 = exportMatrix.rows.find((r) => r.day === 'Mon').cells.find((c) => c.period === 1)
  assert.equal(mergedP1.colspan, 3)
})

test('single-boundary split leaves remaining periods merged (3 -> 1+2 or 2+1) with exact left/right merge seams', () => {
  const entries = [
    makeEntry({ id: 'e1', day: 'Wed', period: 1 }),
    makeEntry({ id: 'e2', day: 'Wed', period: 2 }),
    makeEntry({ id: 'e3', day: 'Wed', period: 3 }),
  ]

  // Cut only after period 1 -> [P1] (1 block) + [P2-P3] (2 blocks still merged)
  const cutAfter1 = buildGridMatrix(entries, TIMESLOTS, {
    mergeAdjacent: true,
    splitBreaks: [makeSplitBreakKey('G1', '30000-1001', 'Wed', 1)],
  })
  const wed1 = cutAfter1.rows.find((r) => r.day === 'Wed').cells
  const c1 = wed1.find((c) => c.period === 1)
  const c23 = wed1.find((c) => c.period === 2)
  assert.equal(c1.colspan, 1)
  assert.equal(c1.canMergeLeft, false)
  assert.equal(c1.canMergeRight, true)
  assert.equal(c23.colspan, 2)
  assert.deepEqual(c23.coveredPeriods, [2, 3])
  assert.equal(c23.canSplit, true)
  assert.equal(c23.canMergeLeft, true)
  assert.equal(c23.canMergeRight, false)

  // Cut only after period 2 -> [P1-P2] (2 blocks still merged) + [P3] (1 block)
  const cutAfter2 = buildGridMatrix(entries, TIMESLOTS, {
    mergeAdjacent: true,
    splitBreaks: [makeSplitBreakKey('G1', '30000-1001', 'Wed', 2)],
  })
  const wed2 = cutAfter2.rows.find((r) => r.day === 'Wed').cells
  const c12 = wed2.find((c) => c.period === 1)
  const c3 = wed2.find((c) => c.period === 3)
  assert.equal(c12.colspan, 2)
  assert.deepEqual(c12.coveredPeriods, [1, 2])
  assert.equal(c12.canMergeRight, true)
  assert.equal(c3.colspan, 1)
  assert.equal(c3.canMergeLeft, true)
})

test('evaluateBlockMoveTarget validates multi-period block shifts and rejects Period 5 overlap or clashes', () => {
  const blockEntries = [
    makeEntry({ id: 'e1', day: 'Mon', period: 1 }),
    makeEntry({ id: 'e2', day: 'Mon', period: 2 }),
  ]
  const clashEntry = makeEntry({
    id: 'other1',
    day: 'Tue',
    period: 2,
    group_id: 'G2',
    group_name: 'ปวส.1 บัญชี',
    teacher_id: 'T1', // same teacher busy on Tue P2
    room_id: 'R102',
    room_name: 'ห้อง 102',
  })

  const workspace = {
    datasets: {
      timeslot: TIMESLOTS,
      room: [
        { room_id: 'R101', room_name: 'ห้อง 101', room_type: 'Theory', capacity: '40' },
        { room_id: 'R102', room_name: 'ห้อง 102', room_type: 'Theory', capacity: '40' },
      ],
      student_group: [{ group_id: 'G1', group_name: 'ปวส.1 IT', student_count: '30', advisor: 'T1' }],
      subject: [{ subject_id: '30000-1001', subject_name: 'ภาษาไทย', theory: '2', practice: '0', credit: '2' }],
    },
    specialRules: ['A', 'D'],
    customConstraints: [],
  }

  const allEntries = [...blockEntries, clashEntry]

  // Shifting Mon P1-P2 right by 1 period -> Mon P2-P3 should succeed cleanly
  const shiftRight = evaluateBlockMoveTarget(allEntries, blockEntries, 'Mon', 2, workspace)
  assert.equal(shiftRight.valid, true)
  assert.deepEqual(shiftRight.targetPeriods, [2, 3])
  assert.equal(shiftRight.targetSlots.length, 2)

  // Moving onto Mon P4-P5 overlaps lunch P5 -> blocked
  const hitLunch = evaluateBlockMoveTarget(allEntries, blockEntries, 'Mon', 4, workspace)
  assert.equal(hitLunch.valid, false)

  // Moving onto Tue P1-P2 hits teacher clash on Tue P2 -> blocked
  const hitTeacher = evaluateBlockMoveTarget(allEntries, blockEntries, 'Tue', 1, workspace)
  assert.equal(hitTeacher.valid, false)

  // Moving a single split period onto Tue P1 (teacher free on P1) -> valid
  const singleSplitMove = evaluateBlockMoveTarget(allEntries, [blockEntries[0]], 'Tue', 1, workspace)
  assert.equal(singleSplitMove.valid, true)
  assert.deepEqual(singleSplitMove.targetPeriods, [1])
})

test('formal export helpers build 2-column summary with totals and bracketed room line', () => {
  const subjects = Array.from({ length: 11 }, (_, idx) => ({
    subject_id: `21901-${String(1001 + idx)}`,
    subject_name: `รายวิชา ${idx + 1}`,
    theory: '1',
    practice: '2',
    credit: '2',
  }))
  const entries = subjects.map((s, idx) =>
    makeEntry({
      id: `f-${idx}`,
      day: 'Mon',
      period: (idx % 4) + 1,
      subject_id: s.subject_id,
      subject_name: s.subject_name,
    }),
  )

  const summary = buildFormalEntitySummary(entries, subjects)
  assert.equal(summary.rows.length, 11)
  assert.equal(summary.rowCount, 8)
  assert.equal(summary.leftRows.length, 8)
  assert.equal(summary.rightRows.length, 3)
  assert.equal(summary.totals.theory, 11)
  assert.equal(summary.totals.practice, 22)
  assert.equal(summary.totals.credit, 22)
  assert.equal(summary.totals.hours, 33)

  const linesGroup = formatFormalCellLines(entries[0], 'group')
  assert.deepEqual(linesGroup, ['21901-1001', 'ครูสมชาย', '[ห้อง 101]'])
  const linesTeacher = formatFormalCellLines(entries[0], 'teacher')
  assert.deepEqual(linesTeacher, ['21901-1001', 'ปวส.1 IT', '[ห้อง 101]'])

  const header = buildFormalEntityHeader({
    entity: { id: 'G1', code: 'G1', name: 'ปวส.1 IT' },
    mode: 'group',
    datasets: {
      student_group: [{ group_id: 'G1', group_name: 'ปวส.1 IT', student_count: '18', advisor: 'T1' }],
      teacher: [{ teacher_id: 'T1', teacher_name: 'นายนิราชัน กุลชัย', role: 'Teacher' }],
    },
    entityEntries: entries,
    meta: { institutionTh: 'วิทยาลัยเทคนิคเลย', termTh: '2/2568' },
    isEn: false,
  })
  assert.equal(header.institution, 'วิทยาลัยเทคนิคเลย')
  assert.equal(header.docTitle, 'ตารางเรียนนักเรียน นักศึกษา')
  assert.equal(header.infoRows[2].value, 'นายนิราชัน กุลชัย')
  assert.equal(header.infoRows[3].value, '18 คน')
})
