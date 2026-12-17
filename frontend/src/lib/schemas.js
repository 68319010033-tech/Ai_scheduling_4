export const DAY_ORDER = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']

export const DAY_LABELS = {
  Mon: { th: 'จันทร์', en: 'Monday', shortTh: 'จ.', shortEn: 'Mon' },
  Tue: { th: 'อังคาร', en: 'Tuesday', shortTh: 'อ.', shortEn: 'Tue' },
  Wed: { th: 'พุธ', en: 'Wednesday', shortTh: 'พ.', shortEn: 'Wed' },
  Thu: { th: 'พฤหัสบดี', en: 'Thursday', shortTh: 'พฤ.', shortEn: 'Thu' },
  Fri: { th: 'ศุกร์', en: 'Friday', shortTh: 'ศ.', shortEn: 'Fri' },
}

export const DATASET_ORDER = [
  'student_group',
  'teacher',
  'room',
  'subject',
  'teach',
  'timeslot',
]

export const DATASET_SCHEMAS = {
  student_group: {
    key: 'student_group',
    fileName: 'student_group.csv',
    titleTh: 'กลุ่มเรียน',
    titleEn: 'Student Groups',
    descTh: 'ข้อมูลรหัสกลุ่มเรียน ชื่อกลุ่ม จำนวนผู้เรียน และครูที่ปรึกษา',
    descEn: 'Group codes, group names, student counts, and advisors.',
    primaryKey: 'group_id',
    columns: ['group_id', 'group_name', 'student_count', 'advisor'],
    columnLabels: {
      group_id: { th: 'รหัสกลุ่ม', en: 'Group ID' },
      group_name: { th: 'ชื่อกลุ่มเรียน', en: 'Group Name' },
      student_count: { th: 'จำนวนนักเรียน', en: 'Student Count' },
      advisor: { th: 'ครูที่ปรึกษา', en: 'Advisor' },
    },
  },
  teacher: {
    key: 'teacher',
    fileName: 'teacher.csv',
    titleTh: 'อาจารย์ผู้สอน',
    titleEn: 'Teachers',
    descTh: 'รหัสอาจารย์ ชื่อ-สกุล ตำแหน่ง (Teacher / Leader) และแผนกวิชา',
    descEn: 'Teacher IDs, full names, roles (Teacher / Leader), and departments.',
    primaryKey: 'teacher_id',
    columns: ['teacher_id', 'teacher_name', 'role', 'department'],
    columnLabels: {
      teacher_id: { th: 'รหัสอาจารย์', en: 'Teacher ID' },
      teacher_name: { th: 'ชื่อ-สกุล', en: 'Teacher Name' },
      role: { th: 'ตำแหน่ง', en: 'Role' },
      department: { th: 'แผนกวิชา', en: 'Department' },
    },
  },
  room: {
    key: 'room',
    fileName: 'room.csv',
    titleTh: 'ห้องเรียน / ปฏิบัติการ',
    titleEn: 'Rooms & Labs',
    descTh: 'รหัสห้อง ชื่อห้อง ประเภทห้อง (Theory / Lab) และความจุที่นั่ง',
    descEn: 'Room IDs, room names, room types (Theory / Lab), and seat capacity.',
    primaryKey: 'room_id',
    columns: ['room_id', 'room_name', 'room_type', 'capacity'],
    columnLabels: {
      room_id: { th: 'รหัสห้อง', en: 'Room ID' },
      room_name: { th: 'ชื่อห้อง', en: 'Room Name' },
      room_type: { th: 'ประเภทห้อง', en: 'Room Type' },
      capacity: { th: 'ความจุ', en: 'Capacity' },
    },
  },
  subject: {
    key: 'subject',
    fileName: 'subject.csv',
    titleTh: 'รายวิชา',
    titleEn: 'Subjects',
    descTh: 'รหัสวิชา ชื่อวิชา คาบทฤษฎี คาบปฏิบัติ และประเภทห้องที่ต้องการ',
    descEn: 'Subject codes, names, theory/practice hours, and required room type.',
    primaryKey: 'subject_id',
    columns: ['subject_id', 'subject_name', 'theory_hours', 'practice_hours', 'room_type'],
    columnLabels: {
      subject_id: { th: 'รหัสวิชา', en: 'Subject ID' },
      subject_name: { th: 'ชื่อรายวิชา', en: 'Subject Name' },
      theory_hours: { th: 'ทฤษฎี (คาบ)', en: 'Theory Hrs' },
      practice_hours: { th: 'ปฏิบัติ (คาบ)', en: 'Practice Hrs' },
      room_type: { th: 'ประเภทห้อง', en: 'Room Type' },
    },
  },
  teach: {
    key: 'teach',
    fileName: 'teach.csv',
    titleTh: 'มอบหมายการสอน',
    titleEn: 'Teaching Assignments',
    descTh: 'จับคู่กลุ่มเรียน รายวิชา และอาจารย์ผู้สอนที่รับผิดชอบในภาคเรียน',
    descEn: 'Mapping between student groups, subjects, and assigned teachers.',
    primaryKey: null,
    columns: ['group_id', 'subject_id', 'teacher_id'],
    columnLabels: {
      group_id: { th: 'รหัสกลุ่ม', en: 'Group ID' },
      subject_id: { th: 'รหัสวิชา', en: 'Subject ID' },
      teacher_id: { th: 'รหัสอาจารย์', en: 'Teacher ID' },
    },
  },
  timeslot: {
    key: 'timeslot',
    fileName: 'timeslot.csv',
    titleTh: 'คาบเรียน (Timeslots)',
    titleEn: 'Timeslots',
    descTh: 'โครงสร้างวัน คาบที่ เวลาเริ่ม และเวลาสิ้นสุดของแต่ละคาบเรียน',
    descEn: 'Weekly day, period number, start time, and end time slots.',
    primaryKey: 'timeslot_id',
    columns: ['timeslot_id', 'day', 'period', 'start', 'end'],
    columnLabels: {
      timeslot_id: { th: 'รหัสคาบ', en: 'Timeslot ID' },
      day: { th: 'วัน', en: 'Day' },
      period: { th: 'คาบที่', en: 'Period' },
      start: { th: 'เวลาเริ่ม', en: 'Start' },
      end: { th: 'เวลาสิ้นสุด', en: 'End' },
    },
  },
}

const PERIOD_TIMES = [
  ['08:00', '09:00'],
  ['09:00', '10:00'],
  ['10:00', '11:00'],
  ['11:00', '12:00'],
  ['12:00', '13:00'],
  ['13:00', '14:00'],
  ['14:00', '15:00'],
  ['15:00', '16:00'],
]

function buildCleanTimeslots() {
  const rows = []
  let idx = 1
  for (const day of DAY_ORDER) {
    PERIOD_TIMES.forEach(([start, end], pIdx) => {
      rows.push({
        timeslot_id: `TS${String(idx).padStart(2, '0')}`,
        day,
        period: String(pIdx + 1),
        start,
        end,
      })
      idx += 1
    })
  }
  return rows
}

export function createCleanSampleDatasets() {
  return {
    student_group: [
      { group_id: 'IT21', group_name: 'ปวส.1 เทคโนโลยีสารสนเทศ ห้อง 1', student_count: '32', advisor: 'อ.สมชาย ใจดี' },
      { group_id: 'IT22', group_name: 'ปวส.1 เทคโนโลยีสารสนเทศ ห้อง 2', student_count: '30', advisor: 'อ.วิภาดา สุขสันต์' },
      { group_id: 'BC21', group_name: 'ปวส.1 คอมพิวเตอร์ธุรกิจ ห้อง 1', student_count: '28', advisor: 'อ.ณัฐพล รักเรียน' },
    ],
    teacher: [
      { teacher_id: 'T01', teacher_name: 'อ.สมชาย ใจดี', role: 'Leader', department: 'เทคโนโลยีสารสนเทศ' },
      { teacher_id: 'T02', teacher_name: 'อ.วิภาดา สุขสันต์', role: 'Teacher', department: 'เทคโนโลยีสารสนเทศ' },
      { teacher_id: 'T03', teacher_name: 'อ.ณัฐพล รักเรียน', role: 'Teacher', department: 'คอมพิวเตอร์ธุรกิจ' },
      { teacher_id: 'T04', teacher_name: 'อ.กนกวรรณ ศรีใส', role: 'Teacher', department: 'สามัญสัมพันธ์' },
      { teacher_id: 'T05', teacher_name: 'อ.ธนากร มั่นคง', role: 'Teacher', department: 'เทคโนโลยีสารสนเทศ' },
    ],
    room: [
      { room_id: 'R101', room_name: 'ห้องบรรยาย 101', room_type: 'Theory', capacity: '40' },
      { room_id: 'R102', room_name: 'ห้องบรรยาย 102', room_type: 'Theory', capacity: '35' },
      { room_id: 'LAB201', room_name: 'ห้องปฏิบัติการคอมพิวเตอร์ 1', room_type: 'Lab', capacity: '36' },
      { room_id: 'LAB202', room_name: 'ห้องปฏิบัติการเครือข่าย 2', room_type: 'Lab', capacity: '34' },
      { room_id: 'LAB203', room_name: 'ห้องปฏิบัติการพัฒนาเว็บ 3', room_type: 'Lab', capacity: '32' },
    ],
    subject: [
      { subject_id: '30000-1201', subject_name: 'ภาษาอังกฤษเพื่อการสื่อสาร', theory_hours: '2', practice_hours: '0', room_type: 'Theory' },
      { subject_id: '30000-1401', subject_name: 'คณิตศาสตร์และสถิติประยุกต์', theory_hours: '2', practice_hours: '0', room_type: 'Theory' },
      { subject_id: '30901-2001', subject_name: 'การเขียนโปรแกรมคอมพิวเตอร์', theory_hours: '1', practice_hours: '2', room_type: 'Lab' },
      { subject_id: '30901-2002', subject_name: 'การออกแบบและพัฒนาฐานข้อมูล', theory_hours: '1', practice_hours: '2', room_type: 'Lab' },
      { subject_id: '30901-2003', subject_name: 'เครือข่ายคอมพิวเตอร์และความปลอดภัย', theory_hours: '1', practice_hours: '2', room_type: 'Lab' },
      { subject_id: '30901-2004', subject_name: 'การพัฒนาเว็บแอปพลิเคชัน', theory_hours: '1', practice_hours: '2', room_type: 'Lab' },
      { subject_id: '30204-2001', subject_name: 'การจัดการระบบสารสนเทศทางธุรกิจ', theory_hours: '2', practice_hours: '1', room_type: 'Theory' },
      { subject_id: '30204-2002', subject_name: 'พาณิชย์อิเล็กทรอนิกส์และสื่อดิจิทัล', theory_hours: '1', practice_hours: '2', room_type: 'Lab' },
    ],
    teach: [
      { group_id: 'IT21', subject_id: '30000-1201', teacher_id: 'T04' },
      { group_id: 'IT21', subject_id: '30000-1401', teacher_id: 'T04' },
      { group_id: 'IT21', subject_id: '30901-2001', teacher_id: 'T01' },
      { group_id: 'IT21', subject_id: '30901-2002', teacher_id: 'T02' },
      { group_id: 'IT21', subject_id: '30901-2003', teacher_id: 'T05' },
      { group_id: 'IT21', subject_id: '30901-2004', teacher_id: 'T01' },

      { group_id: 'IT22', subject_id: '30000-1201', teacher_id: 'T04' },
      { group_id: 'IT22', subject_id: '30000-1401', teacher_id: 'T04' },
      { group_id: 'IT22', subject_id: '30901-2001', teacher_id: 'T02' },
      { group_id: 'IT22', subject_id: '30901-2002', teacher_id: 'T01' },
      { group_id: 'IT22', subject_id: '30901-2003', teacher_id: 'T05' },
      { group_id: 'IT22', subject_id: '30901-2004', teacher_id: 'T02' },

      { group_id: 'BC21', subject_id: '30000-1201', teacher_id: 'T04' },
      { group_id: 'BC21', subject_id: '30000-1401', teacher_id: 'T04' },
      { group_id: 'BC21', subject_id: '30204-2001', teacher_id: 'T03' },
      { group_id: 'BC21', subject_id: '30204-2002', teacher_id: 'T03' },
      { group_id: 'BC21', subject_id: '30901-2004', teacher_id: 'T05' },
    ],
    timeslot: buildCleanTimeslots(),
  }
}

/**
 * Sample datasets intentionally containing unambiguous auto-fixable issues
 * (Thai digits, trailing units, enum aliases, PK separator/casing typos,
 * time formatting, exact duplicate row, blank row) so users can test
 * "Auto-Fix All" + Undo + Audit Log right away.
 */
export function createDirtySampleDatasets() {
  const clean = createCleanSampleDatasets()

  // PK casing typo matching uppercase child refs (it21 -> IT21), Thai digits & trailing unit
  clean.student_group[0].group_id = 'it21'
  clean.student_group[0].student_count = '๓๒ คน'
  clean.student_group[1].student_count = '30.0'
  // Exact duplicate row + blank row
  clean.student_group.push({ ...clean.student_group[2] })
  clean.student_group.push({ group_id: '', group_name: '', student_count: '', advisor: '' })

  // Enum alias in teacher role
  clean.teacher[0].role = 'leader'
  clean.teacher[1].role = 'ครูผู้สอน'

  // Room type alias & trailing unit
  clean.room[0].room_type = 'Lecture'
  clean.room[2].room_type = 'ห้องปฏิบัติการ'
  clean.room[2].capacity = '36 ที่นั่ง'

  // PK separator typo matching hyphenated child refs (30901_2001 -> 30901-2001) & spelled number
  clean.subject[2].subject_id = '30901_2001'
  clean.subject[2].theory_hours = 'one'
  clean.subject[2].room_type = 'Laboratory'

  // Time formatting & Thai day alias in timeslot
  clean.timeslot[0].day = 'วันจันทร์'
  clean.timeslot[0].start = '8.00 น.'
  clean.timeslot[0].end = '09:00:00'
  clean.timeslot[1].day = 'monday'

  return clean
}
