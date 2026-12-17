import fs from 'node:fs'
import path from 'node:path'
import { BACKEND_ROOT } from '../config.js'
import { serializeCsv } from './csv.js'

export const INPUT_FILES = [
  {
    key: 'teacher',
    filename: 'teacher.csv',
    headers: ['teacher_id', 'teacher_name', 'role'],
    description: 'Unique teachers with role Teacher or Leader',
  },
  {
    key: 'room',
    filename: 'room.csv',
    headers: ['room_id', 'room_name', 'room_type', 'capacity'],
    description: 'Classrooms & labs with room_type Theory or Lab and positive integer capacity',
  },
  {
    key: 'student_group',
    filename: 'student_group.csv',
    headers: ['group_id', 'group_name', 'student_count', 'advisor'],
    description: 'Student groups with student_count and advisor teacher_id',
  },
  {
    key: 'teach',
    filename: 'teach.csv',
    headers: ['teacher_id', 'subject_id'],
    description: 'Authorized teacher-subject pairs',
  },
  {
    key: 'timeslot',
    filename: 'timeslot.csv',
    headers: ['timeslot_id', 'day', 'period', 'start', 'end'],
    description: 'Mon-Fri periods 1-10 (period 5 is lunch break)',
  },
  {
    key: 'register',
    filename: 'register.csv',
    headers: ['group_id', 'subject_id'],
    description: 'Registered group-subject pairs to schedule',
  },
  {
    key: 'subject',
    filename: 'subject.csv',
    headers: ['subject_id', 'subject_name', 'theory', 'practice', 'credit'],
    description: 'Subjects with non-negative theory/practice periods and credit units',
  },
]

export const EXTRA_TEMPLATES = [
  {
    key: 'output_template',
    filename: 'output_template.csv',
    headers: ['group_id', 'timeslot_id', 'subject_id', 'teacher_id', 'room_id'],
    description: 'Exact 5-column judging output format (no extra columns, no lunch/free rows)',
  },
  {
    key: 'cleansing_log_template',
    filename: 'CLEANSING_LOG_TEMPLATE.csv',
    headers: ['file', 'row_number', 'field', 'original_value', 'corrected_value', 'reason'],
    description: 'Audit log of whitespace trims and exact duplicate row removals',
  },
]

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
const PERIOD_TIMES = [
  ['08:00', '09:00'],
  ['09:00', '10:00'],
  ['10:00', '11:00'],
  ['11:00', '12:00'],
  ['12:00', '13:00'],
  ['13:00', '14:00'],
  ['14:00', '15:00'],
  ['15:00', '16:00'],
  ['16:00', '17:00'],
  ['17:00', '18:00'],
]

function buildTimeslots(shuffled = false) {
  const rows = []
  let id = 1
  for (const day of DAYS) {
    for (let p = 1; p <= 10; p++) {
      rows.push({
        timeslot_id: String(id),
        day,
        period: String(p),
        start: PERIOD_TIMES[p - 1][0],
        end: PERIOD_TIMES[p - 1][1],
      })
      id += 1
    }
  }
  if (!shuffled) return rows
  // Deterministic non-sequential permutation (tests that solver ignores row order)
  const out = []
  const step = 17
  let idx = 7
  for (let i = 0; i < rows.length; i++) {
    out.push(rows[idx])
    idx = (idx + step) % rows.length
  }
  return out
}

function buildSyntheticSample({
  groupCount,
  teacherCount,
  leaderCount,
  theoryRoomCount,
  labRoomCount,
  withDirtyData = false,
  shuffledTimeslots = false,
}) {
  const teachers = []
  for (let i = 1; i <= teacherCount; i++) {
    const tid = `T${String(i).padStart(3, '0')}`
    const role = i > teacherCount - leaderCount ? 'Leader' : 'Teacher'
    teachers.push({
      teacher_id: tid,
      teacher_name: `ครูตัวอย่าง ${String(i).padStart(2, '0')}`,
      role: withDirtyData && i === 2 ? `  ${role} ` : role,
    })
  }
  if (withDirtyData && teachers.length > 0) {
    teachers.push({ ...teachers[0] }) // exact duplicate
  }

  const rooms = []
  for (let i = 1; i <= theoryRoomCount; i++) {
    const cap = 38 + Math.round(((i - 1) / Math.max(1, theoryRoomCount - 1)) * 16)
    rooms.push({
      room_id: withDirtyData && i === 2 ? `  R${String(i).padStart(2, '0')} ` : `R${String(i).padStart(2, '0')}`,
      room_name: `ห้องทฤษฎี ${String(i).padStart(2, '0')}`,
      room_type: 'Theory',
      capacity: String(cap),
    })
  }
  for (let i = 1; i <= labRoomCount; i++) {
    const cap = 38 + Math.round(((i - 1) / Math.max(1, labRoomCount - 1)) * 16)
    rooms.push({
      room_id: `L${String(i).padStart(2, '0')}`,
      room_name: `ห้องปฏิบัติการ ${String(i).padStart(2, '0')}`,
      room_type: 'Lab',
      capacity: String(cap),
    })
  }

  const groups = []
  const tracks = ['เทคโนโลยีสารสนเทศ', 'เทคโนโลยีปัญญาประดิษฐ์', 'เครือข่ายคอมพิวเตอร์', 'ธุรกิจดิจิทัล']
  for (let i = 1; i <= groupCount; i++) {
    const gid = `G${String(i).padStart(3, '0')}`
    const studentCount = i === groupCount ? 50 : 28 + ((i * 3) % 10)
    const advisor = `T${String(((i - 1) % Math.max(1, teacherCount - leaderCount)) + 1).padStart(3, '0')}`
    groups.push({
      group_id: withDirtyData && i === 2 ? `  ${gid} ` : gid,
      group_name: `ปวส.${(i % 2) + 1} ${tracks[(i - 1) % tracks.length]} กลุ่ม ${i}`,
      student_count: String(studentCount),
      advisor,
    })
  }

  const subjects = [
    { subject_id: 'HR01', subject_name: 'โฮมรูม', theory: '1', practice: '0', credit: '0' },
    { subject_id: 'ACT01', subject_name: 'กิจกรรมพัฒนาผู้เรียน', theory: '0', practice: '2', credit: '0' },
    { subject_id: 'GEN-101', subject_name: 'ภาษาไทยเพื่ออาชีพ', theory: '2', practice: '0', credit: '2' },
    { subject_id: 'GEN-102', subject_name: 'ภาษาอังกฤษวิชาชีพ', theory: '2', practice: '0', credit: '2' },
    { subject_id: 'GEN-103', subject_name: 'คณิตศาสตร์เพื่อเทคโนโลยี', theory: '2', practice: '0', credit: '2' },
    { subject_id: 'GEN-104', subject_name: 'กฎหมายและจริยธรรมดิจิทัล', theory: '2', practice: '0', credit: '2' },
    { subject_id: 'LAB-201', subject_name: 'การพัฒนาเว็บขั้นสูง', theory: '1', practice: '3', credit: '2' },
    { subject_id: 'LAB-202', subject_name: 'ระบบฐานข้อมูล', theory: '1', practice: '3', credit: '2' },
    { subject_id: 'LAB-203', subject_name: 'การเรียนรู้ของเครื่อง', theory: '1', practice: '3', credit: '2' },
    { subject_id: 'LAB-204', subject_name: 'การทดสอบซอฟต์แวร์', theory: '1', practice: '1', credit: '1' },
  ]

  if (groupCount >= 7) {
    subjects.push(
      { subject_id: 'GEN-105', subject_name: 'การเป็นผู้ประกอบการ', theory: '2', practice: '0', credit: '2' },
      { subject_id: 'GEN-106', subject_name: 'การจัดการโครงการ', theory: '2', practice: '0', credit: '2' },
      { subject_id: 'LAB-205', subject_name: 'วิศวกรรมข้อมูล', theory: '1', practice: '3', credit: '2' },
      { subject_id: 'LAB-206', subject_name: 'ระบบเครือข่ายและคลาวด์', theory: '1', practice: '3', credit: '2' },
      { subject_id: 'LAB-207', subject_name: 'การรักษาความปลอดภัยเครือข่าย', theory: '1', practice: '3', credit: '2' },
      { subject_id: 'LAB-208', subject_name: 'การนำเสนอข้อมูล', theory: '1', practice: '1', credit: '1' }
    )
  }

  if (groupCount >= 16) {
    subjects.push(
      { subject_id: 'GEN-107', subject_name: 'เศรษฐกิจและสังคมดิจิทัล', theory: '2', practice: '0', credit: '2' },
      { subject_id: 'GEN-108', subject_name: 'ความปลอดภัยในการทำงาน', theory: '2', practice: '0', credit: '2' },
      { subject_id: 'LAB-209', subject_name: 'ระบบประมวลผลภาพ', theory: '1', practice: '3', credit: '2' },
      { subject_id: 'LAB-210', subject_name: 'การพัฒนาระบบ IoT', theory: '1', practice: '3', credit: '2' }
    )
  }

  const teachSet = new Set()
  const teach = []
  const addTeach = (tid, sid) => {
    const k = `${tid}|${sid}`
    if (teachSet.has(k)) return
    teachSet.add(k)
    teach.push({ teacher_id: tid, subject_id: sid })
  }

  // Every group advisor can teach HR01 and ACT01
  for (const g of groups) {
    addTeach(g.advisor, 'HR01')
    addTeach(g.advisor, 'ACT01')
  }
  // Ensure enough teachers can teach ACT01 simultaneously (at least groupCount teachers)
  for (let i = 1; i <= Math.min(teacherCount, groupCount + 2); i++) {
    addTeach(`T${String(i).padStart(3, '0')}`, 'ACT01')
  }

  // Distribute remaining subjects across multiple qualified teachers
  const nonSpecialSubjects = subjects.filter((s) => s.subject_id !== 'HR01' && s.subject_id !== 'ACT01')
  const teachersPerSubject = Math.max(2, Math.min(5, Math.ceil(teacherCount / 5)))
  nonSpecialSubjects.forEach((subj, sIdx) => {
    for (let k = 0; k < teachersPerSubject; k++) {
      const tIdx = ((sIdx * 3 + k * 5) % teacherCount) + 1
      addTeach(`T${String(tIdx).padStart(3, '0')}`, subj.subject_id)
    }
  })

  if (withDirtyData && teach.length > 1) {
    teach[1].subject_id = `  ${teach[1].subject_id} `
    teach.push({ ...teach[0] }) // exact duplicate
  }

  const genSubjects = subjects.filter((s) => s.subject_id.startsWith('GEN-'))
  const lab4Subjects = subjects.filter((s) => s.subject_id.startsWith('LAB-') && Number(s.practice) === 3)
  const lab2Subjects = subjects.filter((s) => s.subject_id.startsWith('LAB-') && Number(s.practice) === 1)

  const register = []
  groups.forEach((g, gIdx) => {
    const cleanGid = g.group_id.trim()
    register.push({ group_id: cleanGid, subject_id: 'HR01' })
    register.push({ group_id: cleanGid, subject_id: 'ACT01' })

    const genPickCount = groupCount <= 3 ? 4 : groupCount <= 7 ? 6 : 8
    for (let i = 0; i < Math.min(genPickCount, genSubjects.length); i++) {
      register.push({ group_id: cleanGid, subject_id: genSubjects[i].subject_id })
    }

    const lab4PickCount = groupCount <= 3 ? 2 : 3
    for (let i = 0; i < Math.min(lab4PickCount, lab4Subjects.length); i++) {
      const s = lab4Subjects[(gIdx + i) % lab4Subjects.length]
      register.push({ group_id: cleanGid, subject_id: s.subject_id })
    }

    if (lab2Subjects.length > 0) {
      const s = lab2Subjects[gIdx % lab2Subjects.length]
      register.push({ group_id: cleanGid, subject_id: s.subject_id })
    }
  })

  if (withDirtyData && register.length > 2) {
    register[1].subject_id = `  ${register[1].subject_id} `
    register.push({ ...register[0] }) // exact duplicate
  }

  const timeslots = buildTimeslots(shuffledTimeslots)

  return {
    teacher: serializeCsv(INPUT_FILES[0].headers, teachers),
    room: serializeCsv(INPUT_FILES[1].headers, rooms),
    student_group: serializeCsv(INPUT_FILES[2].headers, groups),
    teach: serializeCsv(INPUT_FILES[3].headers, teach),
    timeslot: serializeCsv(INPUT_FILES[4].headers, timeslots),
    register: serializeCsv(INPUT_FILES[5].headers, register),
    subject: serializeCsv(INPUT_FILES[6].headers, subjects),
  }
}

function loadDataAFiles() {
  const dir = path.join(BACKEND_ROOT, 'data', 'DATA_A')
  const files = {}
  for (const spec of INPUT_FILES) {
    const full = path.join(dir, spec.filename)
    if (!fs.existsSync(full)) {
      throw new Error(`Bundled sample file missing: ${spec.filename}`)
    }
    files[spec.key] = fs.readFileSync(full, 'utf8')
  }
  return files
}

export function getTemplatesList() {
  return [...INPUT_FILES, ...EXTRA_TEMPLATES].map((t) => ({
    key: t.key,
    filename: t.filename,
    headers: t.headers,
    description: t.description,
    csv: serializeCsv(t.headers, []),
  }))
}

export function getTemplateByKey(keyOrFilename) {
  const norm = String(keyOrFilename || '')
    .trim()
    .toLowerCase()
    .replace(/\.csv$/, '')
  return getTemplatesList().find(
    (t) => t.key.toLowerCase() === norm || t.filename.toLowerCase().replace(/\.csv$/, '') === norm
  ) || null
}

const SAMPLE_CATALOG = [
  {
    id: 'small',
    name: 'Small Campus Sample (3 Groups)',
    size: 'small',
    description: 'Compact 3-group, 6-teacher, 4-room sample for rapid functional testing across all rules A-E.',
    build: () =>
      buildSyntheticSample({
        groupCount: 3,
        teacherCount: 6,
        leaderCount: 1,
        theoryRoomCount: 2,
        labRoomCount: 2,
        withDirtyData: false,
        shuffledTimeslots: false,
      }),
  },
  {
    id: 'medium',
    name: 'Medium Campus Sample (7 Groups + Cleansing Demo)',
    size: 'medium',
    description: 'Mid-size 7-group, 16-teacher, 8-room dataset with shuffled timeslots and realistic whitespace/duplicate issues.',
    build: () =>
      buildSyntheticSample({
        groupCount: 7,
        teacherCount: 16,
        leaderCount: 3,
        theoryRoomCount: 4,
        labRoomCount: 4,
        withDirtyData: true,
        shuffledTimeslots: true,
      }),
  },
  {
    id: 'large',
    name: 'Large Campus Stress Sample (16 Groups)',
    size: 'large',
    description: 'High-volume 16-group, 36-teacher, 16-room stress dataset (~528 periods) with shuffled timeslots.',
    build: () =>
      buildSyntheticSample({
        groupCount: 16,
        teacherCount: 36,
        leaderCount: 6,
        theoryRoomCount: 8,
        labRoomCount: 8,
        withDirtyData: false,
        shuffledTimeslots: true,
      }),
  },
  {
    id: 'data_a',
    name: 'Official Competition Dataset (DATA_A)',
    size: 'official',
    description: 'Official AI60-FINAL DATA_A dataset (14 groups, 32 teachers, 14 rooms, 518 periods, with 9 raw cleansing items).',
    build: () => loadDataAFiles(),
  },
]

export function listSamples() {
  return SAMPLE_CATALOG.map(({ id, name, size, description }) => ({
    id,
    name,
    size,
    description,
  }))
}

export function getSampleBundle(sampleId) {
  const id = String(sampleId || '').trim().toLowerCase()
  const entry = SAMPLE_CATALOG.find((s) => s.id === id)
  if (!entry) return null
  return {
    id: entry.id,
    name: entry.name,
    size: entry.size,
    description: entry.description,
    files: entry.build(),
  }
}
