import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { validateSchedule } from '../src/lib/validator.js'

function makeMiniDataset() {
  return {
    teachers: [
      { teacher_id: 'T1', teacher_name: 'Teacher 1', role: 'Teacher' },
      { teacher_id: 'T2', teacher_name: 'Leader 2', role: 'Leader' },
    ],
    rooms: [
      { room_id: 'R1', room_name: 'Theory 1', room_type: 'Theory', capacity: 40 },
      { room_id: 'L1', room_name: 'Lab 1', room_type: 'Lab', capacity: 35 },
      { room_id: 'S1', room_name: 'Small Room', room_type: 'Theory', capacity: 20 },
    ],
    studentGroups: [
      { group_id: 'G1', group_name: 'Group 1', student_count: 30, advisor: 'T1' },
      { group_id: 'G2', group_name: 'Group 2', student_count: 30, advisor: 'T2' },
    ],
    subjects: [
      { subject_id: 'HR01', subject_name: 'Homeroom', theory: 1, practice: 0, credit: 0, total_periods: 1 },
      { subject_id: 'ACT01', subject_name: 'Activity', theory: 0, practice: 2, credit: 0, total_periods: 2 },
      { subject_id: 'TH01', subject_name: 'Theory Subj', theory: 2, practice: 0, credit: 2, total_periods: 2 },
      { subject_id: 'LB01', subject_name: 'Lab Subj', theory: 1, practice: 1, credit: 1, total_periods: 2 },
    ],
    teaches: [
      { teacher_id: 'T1', subject_id: 'HR01' },
      { teacher_id: 'T2', subject_id: 'HR01' },
      { teacher_id: 'T1', subject_id: 'ACT01' },
      { teacher_id: 'T2', subject_id: 'ACT01' },
      { teacher_id: 'T1', subject_id: 'TH01' },
      { teacher_id: 'T2', subject_id: 'TH01' },
      { teacher_id: 'T1', subject_id: 'LB01' },
    ],
    registers: [
      { group_id: 'G1', subject_id: 'HR01' },
      { group_id: 'G1', subject_id: 'ACT01' },
      { group_id: 'G1', subject_id: 'TH01' },
      { group_id: 'G1', subject_id: 'LB01' },
    ],
    timeslots: [
      { timeslot_id: '101', day: 'Mon', period: 1, start: '08:00', end: '09:00' },
      { timeslot_id: '102', day: 'Mon', period: 2, start: '09:00', end: '10:00' },
      { timeslot_id: '104', day: 'Mon', period: 4, start: '11:00', end: '12:00' },
      { timeslot_id: '105', day: 'Mon', period: 5, start: '12:00', end: '13:00' },
      { timeslot_id: '106', day: 'Mon', period: 6, start: '13:00', end: '14:00' },
      { timeslot_id: '208', day: 'Tue', period: 8, start: '15:00', end: '16:00' },
      { timeslot_id: '308', day: 'Wed', period: 8, start: '15:00', end: '16:00' },
      { timeslot_id: '309', day: 'Wed', period: 9, start: '16:00', end: '17:00' },
    ],
  }
}

describe('Independent JS Rule Validator (H1-H10 + Special Rules A-E)', () => {
  it('passes cleanly when all H1-H10 and A-E constraints are satisfied', () => {
    const ds = makeMiniDataset()
    const validRows = [
      { group_id: 'G1', timeslot_id: '101', subject_id: 'HR01', teacher_id: 'T1', room_id: 'L1' }, // HR01 exempt from Rule A
      { group_id: 'G1', timeslot_id: '308', subject_id: 'ACT01', teacher_id: 'T2', room_id: 'R1' }, // Wed 8-9 same teacher/room
      { group_id: 'G1', timeslot_id: '309', subject_id: 'ACT01', teacher_id: 'T2', room_id: 'R1' },
      { group_id: 'G1', timeslot_id: '104', subject_id: 'TH01', teacher_id: 'T2', room_id: 'R1' }, // Theory room
      { group_id: 'G1', timeslot_id: '106', subject_id: 'TH01', teacher_id: 'T2', room_id: 'R1' },
      { group_id: 'G1', timeslot_id: '102', subject_id: 'LB01', teacher_id: 'T1', room_id: 'L1' },
      // Add Mon P3 for contiguous LB01
    ]
    ds.timeslots.push({ timeslot_id: '103', day: 'Mon', period: 3, start: '10:00', end: '11:00' })
    validRows.push({ group_id: 'G1', timeslot_id: '103', subject_id: 'LB01', teacher_id: 'T1', room_id: 'L1' })

    const res = validateSchedule(ds, validRows, ['A', 'B', 'C', 'D', 'E'])
    assert.equal(res.valid, true)
    assert.equal(res.summary.totalViolations, 0)
    assert.equal(res.summary.scheduledPeriods, 7)
  })

  it('detects H2 lunch, H6 unauthorized teacher, H7 capacity, H8 unknown ID, H10 split teacher', () => {
    const ds = makeMiniDataset()
    const badRows = [
      { group_id: 'G1', timeslot_id: '105', subject_id: 'HR01', teacher_id: 'T1', room_id: 'S1' }, // H2 lunch + H7 small room
      { group_id: 'G1', timeslot_id: '101', subject_id: 'LB01', teacher_id: 'T2', room_id: 'L1' }, // H6 T2 cannot teach LB01
      { group_id: 'G1', timeslot_id: '102', subject_id: 'LB01', teacher_id: 'T1', room_id: 'L1' }, // H10 split teachers
      { group_id: 'G_NOPE', timeslot_id: '999', subject_id: 'TH01', teacher_id: 'T1', room_id: 'R1' }, // H8 unknown IDs
    ]

    const res = validateSchedule(ds, badRows, [])
    assert.equal(res.valid, false)
    assert.ok(res.violationsByRule.H1.length > 0)
    assert.ok(res.violationsByRule.H2.length > 0)
    assert.ok(res.violationsByRule.H6.length > 0)
    assert.ok(res.violationsByRule.H7.length > 0)
    assert.ok(res.violationsByRule.H8.length > 0)
    assert.ok(res.violationsByRule.H10.length > 0)
  })

  it('detects all 5 special rules A, B, C, D, E when violated and ignores them when toggled off', () => {
    const ds = makeMiniDataset()
    const rows = [
      // C violated: G1 advisor is T1, taught by T2
      { group_id: 'G1', timeslot_id: '101', subject_id: 'HR01', teacher_id: 'T2', room_id: 'R1' },
      // D violated: ACT01 not on Wed 8-9
      { group_id: 'G1', timeslot_id: '102', subject_id: 'ACT01', teacher_id: 'T1', room_id: 'R1' },
      { group_id: 'G1', timeslot_id: '308', subject_id: 'ACT01', teacher_id: 'T1', room_id: 'L1' },
      // A + B violated: TH01 in Lab room L1, Leader T2 on Tue P8
      { group_id: 'G1', timeslot_id: '208', subject_id: 'TH01', teacher_id: 'T2', room_id: 'L1' },
      { group_id: 'G1', timeslot_id: '309', subject_id: 'TH01', teacher_id: 'T2', room_id: 'L1' },
      // A + E violated: LB01 in Theory room R1 and crossing lunch (Mon P4 + Mon P6)
      { group_id: 'G1', timeslot_id: '104', subject_id: 'LB01', teacher_id: 'T1', room_id: 'R1' },
      { group_id: 'G1', timeslot_id: '106', subject_id: 'LB01', teacher_id: 'T1', room_id: 'R1' },
    ]

    // With special rules OFF -> passes H1-H10!
    const offRes = validateSchedule(ds, rows, [])
    assert.equal(offRes.valid, true)

    // With ALL 5 special rules ON -> catches A, B, C, D, and E!
    const onRes = validateSchedule(ds, rows, ['A', 'B', 'C', 'D', 'E'])
    assert.equal(onRes.valid, false)
    assert.ok(onRes.violationsByRule.A.length > 0)
    assert.ok(onRes.violationsByRule.B.length > 0)
    assert.ok(onRes.violationsByRule.C.length > 0)
    assert.ok(onRes.violationsByRule.D.length > 0)
    assert.ok(onRes.violationsByRule.E.length > 0)
  })
})
