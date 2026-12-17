export const DAY_ORDER = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']

export const DAY_LABELS = {
  Mon: { th: 'จันทร์', en: 'Monday', shortTh: 'จ.', shortEn: 'Mon' },
  Tue: { th: 'อังคาร', en: 'Tuesday', shortTh: 'อ.', shortEn: 'Tue' },
  Wed: { th: 'พุธ', en: 'Wednesday', shortTh: 'พ.', shortEn: 'Wed' },
  Thu: { th: 'พฤหัสบดี', en: 'Thursday', shortTh: 'พฤ.', shortEn: 'Thu' },
  Fri: { th: 'ศุกร์', en: 'Friday', shortTh: 'ศ.', shortEn: 'Fri' },
}

export const DATASET_ORDER = [
  'teacher',
  'room',
  'student_group',
  'teach',
  'timeslot',
  'register',
  'subject',
]

export const DATASET_SCHEMAS = {
  teacher: {
    key: 'teacher',
    fileName: 'teacher.csv',
    titleTh: 'ครูผู้สอน',
    titleEn: 'Teachers',
    descTh: 'รหัสครูไม่ซ้ำ ชื่อครู และตำแหน่ง (Teacher หรือ Leader)',
    descEn: 'Unique teacher IDs, teacher names, and role (Teacher or Leader).',
    primaryKey: 'teacher_id',
    columns: ['teacher_id', 'teacher_name', 'role'],
    columnLabels: {
      teacher_id: { th: 'รหัสครู', en: 'Teacher ID' },
      teacher_name: { th: 'ชื่อ-สกุลครู', en: 'Teacher Name' },
      role: { th: 'ตำแหน่ง', en: 'Role' },
    },
  },
  room: {
    key: 'room',
    fileName: 'room.csv',
    titleTh: 'ห้องเรียนและห้องปฏิบัติการ',
    titleEn: 'Rooms & Labs',
    descTh: 'รหัสห้อง ชื่อห้อง ประเภทห้อง (Theory / Lab) และความจุเป็นจำนวนเต็มบวก',
    descEn: 'Room IDs, names, types (Theory / Lab), and positive seat capacities.',
    primaryKey: 'room_id',
    columns: ['room_id', 'room_name', 'room_type', 'capacity'],
    columnLabels: {
      room_id: { th: 'รหัสห้อง', en: 'Room ID' },
      room_name: { th: 'ชื่อห้อง', en: 'Room Name' },
      room_type: { th: 'ประเภทห้อง', en: 'Room Type' },
      capacity: { th: 'ความจุ', en: 'Capacity' },
    },
  },
  student_group: {
    key: 'student_group',
    fileName: 'student_group.csv',
    titleTh: 'กลุ่มเรียน',
    titleEn: 'Student Groups',
    descTh: 'รหัสกลุ่ม ชื่อกลุ่ม จำนวนนักศึกษา และรหัสครูที่ปรึกษา (advisor อ้างอิง teacher_id)',
    descEn: 'Group IDs, names, student counts, and advisor referencing teacher_id.',
    primaryKey: 'group_id',
    columns: ['group_id', 'group_name', 'student_count', 'advisor'],
    columnLabels: {
      group_id: { th: 'รหัสกลุ่ม', en: 'Group ID' },
      group_name: { th: 'ชื่อกลุ่มเรียน', en: 'Group Name' },
      student_count: { th: 'จำนวนนักศึกษา', en: 'Student Count' },
      advisor: { th: 'ครูที่ปรึกษา (teacher_id)', en: 'Advisor (teacher_id)' },
    },
  },
  teach: {
    key: 'teach',
    fileName: 'teach.csv',
    titleTh: 'สิทธิ์การสอน (ครู–วิชา)',
    titleEn: 'Teaching Eligibility',
    descTh: 'คู่ครูและรายวิชาที่มีสิทธิ์สอนได้ (ไม่ซ้ำ)',
    descEn: 'Unique teacher-subject eligibility pairs.',
    primaryKey: null,
    compositeKey: ['teacher_id', 'subject_id'],
    columns: ['teacher_id', 'subject_id'],
    columnLabels: {
      teacher_id: { th: 'รหัสครู', en: 'Teacher ID' },
      subject_id: { th: 'รหัสวิชา', en: 'Subject ID' },
    },
  },
  timeslot: {
    key: 'timeslot',
    fileName: 'timeslot.csv',
    titleTh: 'ช่วงเวลา / คาบเรียน',
    titleEn: 'Timeslots',
    descTh: 'รหัสคาบ วัน (Mon–Fri) เลขคาบ (1–10) และเวลาเริ่ม–สิ้นสุด (HH:MM) ห้ามยึดลำดับแถว',
    descEn: 'Timeslot ID, day (Mon–Fri), period (1–10), start & end (HH:MM). Never rely on row order.',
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
  register: {
    key: 'register',
    fileName: 'register.csv',
    titleTh: 'การลงทะเบียน (กลุ่ม–วิชา)',
    titleEn: 'Course Registrations',
    descTh: 'คู่กลุ่มเรียนและรายวิชาที่ต้องจัดตารางในภาคเรียน (ไม่ซ้ำ)',
    descEn: 'Unique student group and subject registration pairs.',
    primaryKey: null,
    compositeKey: ['group_id', 'subject_id'],
    columns: ['group_id', 'subject_id'],
    columnLabels: {
      group_id: { th: 'รหัสกลุ่ม', en: 'Group ID' },
      subject_id: { th: 'รหัสวิชา', en: 'Subject ID' },
    },
  },
  subject: {
    key: 'subject',
    fileName: 'subject.csv',
    titleTh: 'รายวิชา',
    titleEn: 'Subjects',
    descTh: 'รหัสวิชา ชื่อวิชา คาบทฤษฎี คาบปฏิบัติ และหน่วยกิต (HR01 = โฮมรูม, ACT01 = กิจกรรม)',
    descEn: 'Subject code, name, theory/practice periods, and credit (HR01 = Homeroom, ACT01 = Activity).',
    primaryKey: 'subject_id',
    columns: ['subject_id', 'subject_name', 'theory', 'practice', 'credit'],
    columnLabels: {
      subject_id: { th: 'รหัสวิชา', en: 'Subject ID' },
      subject_name: { th: 'ชื่อรายวิชา', en: 'Subject Name' },
      theory: { th: 'ทฤษฎี (คาบ)', en: 'Theory' },
      practice: { th: 'ปฏิบัติ (คาบ)', en: 'Practice' },
      credit: { th: 'หน่วยกิต', en: 'Credit' },
    },
  },
}

export const HARD_CONSTRAINTS_META = [
  {
    code: 'H1',
    titleTh: 'ครบคาบตามการลงทะเบียน',
    titleEn: 'Complete Registered Periods',
    descTh: 'จัดทุกคู่กลุ่ม–วิชาใน register.csv ครบ theory + practice ไม่เพิ่มวิชาที่ไม่ได้ลงทะเบียน (credit ไม่ใช่จำนวนคาบ)',
    descEn: 'Schedule every register.csv pair for exact theory + practice periods (credit is not period count).',
  },
  {
    code: 'H2',
    titleTh: 'ใช้คาบจริงและเว้นพักกลางวัน',
    titleEn: 'Valid Timeslots & Lunch Break',
    descTh: 'จัดเฉพาะช่วงเวลาที่มีใน timeslot.csv และห้ามจัดคาบที่ 5 (12:00–13:00 น.) ทุกวัน',
    descEn: 'Use only valid timeslot.csv entries and never schedule Period 5 (12:00–13:00).',
  },
  {
    code: 'H3',
    titleTh: 'กลุ่มเรียนไม่ชน & ≤ 8 คาบ/วัน',
    titleEn: 'No Group Clash & ≤ 8 Periods/Day',
    descTh: 'กลุ่มเรียนเรียนได้ไม่เกิน 1 วิชาต่อช่วงเวลา และรวมไม่เกิน 8 คาบต่อวัน',
    descEn: 'At most 1 class per slot per group and at most 8 periods per day.',
  },
  {
    code: 'H4',
    titleTh: 'ครูไม่สอนชนกัน',
    titleEn: 'No Teacher Clash',
    descTh: 'ครู 1 คนสอนได้เพียง 1 กลุ่มต่อช่วงเวลา',
    descEn: 'A teacher can teach at most one group per timeslot.',
  },
  {
    code: 'H5',
    titleTh: 'ห้องไม่ชนกัน (ห้ามรวมกลุ่ม)',
    titleEn: 'No Room Clash (No Merging)',
    descTh: 'ห้อง 1 ห้องใช้ได้เพียง 1 กลุ่มต่อช่วงเวลา ห้ามรวมกลุ่มเรียนแม้ห้องกว้างพอ',
    descEn: 'A room serves at most one group per timeslot; never combine groups.',
  },
  {
    code: 'H6',
    titleTh: 'ครูมีสิทธิ์สอนตาม teach.csv',
    titleEn: 'Teacher Eligibility',
    descTh: 'ครูผู้สอนต้องได้รับสิทธิ์สอนรายวิชานั้นตาม teach.csv',
    descEn: 'Assigned teacher must be eligible for the subject in teach.csv.',
  },
  {
    code: 'H7',
    titleTh: 'ความจุห้องเพียงพอ',
    titleEn: 'Room Capacity Fit',
    descTh: 'ความจุห้อง (capacity) ต้องมากกว่าหรือเท่ากับจำนวนนักศึกษา (student_count) ทุกคาบ',
    descEn: 'Room capacity must be >= group student_count for every period.',
  },
  {
    code: 'H8',
    titleTh: 'อ้างอิงรหัสจริงใน Output',
    titleEn: 'Authentic IDs in Output',
    descTh: 'รหัสกลุ่ม คาบ วิชา ครู ห้องใน output.csv ต้องเป็นรหัสจริงจากไฟล์นำเข้า ไม่ใช้ชื่อแทนรหัส',
    descEn: 'All IDs in output.csv must reference authentic imported IDs, never display names.',
  },
  {
    code: 'H9',
    titleTh: 'เพดานภาระสอนครู (6/วัน, 26/สัปดาห์)',
    titleEn: 'Teacher Load Caps (6/day, 26/wk)',
    descTh: 'ครูสอนได้ไม่เกิน 6 คาบต่อวัน และไม่เกิน 26 คาบต่อสัปดาห์ รวม HR01 และ ACT01',
    descEn: 'Teachers teach at most 6 periods/day and 26 periods/week including HR01 and ACT01.',
  },
  {
    code: 'H10',
    titleTh: 'ครูคนเดิมตลอดสัปดาห์ต่อคู่กลุ่ม–วิชา',
    titleEn: 'Consistent Teacher per Group-Subject',
    descTh: 'แต่ละคู่ group_id–subject_id ต้องใช้ครูคนเดิมทุกคาบตลอดสัปดาห์',
    descEn: 'Each group_id + subject_id pair must use the exact same teacher all week.',
  },
]

export const SPECIAL_CONSTRAINTS_META = [
  {
    code: 'A',
    titleTh: 'ห้องตรงประเภท',
    titleEn: 'Room Type Matching',
    descTh: 'วิชา practice > 0 ใช้ห้อง Lab ทุกคาบ; วิชา practice = 0 ใช้ห้อง Theory ทุกคาบ ยกเว้น HR01 และ ACT01 ใช้ห้องใดก็ได้ที่จุพอ',
    descEn: 'Subjects with practice > 0 use Lab; practice = 0 use Theory; HR01 & ACT01 may use any fitting room.',
  },
  {
    code: 'B',
    titleTh: 'เวลาประชุมหัวหน้า',
    titleEn: 'Leader Meeting Slot',
    descTh: 'ครูที่ role = Leader ห้ามสอนวันอังคาร คาบ 8 (15:00–16:00 น.)',
    descEn: 'Teachers with role = Leader cannot teach on Tuesday Period 8 (15:00–16:00).',
  },
  {
    code: 'C',
    titleTh: 'โฮมรูมกับที่ปรึกษา',
    titleEn: 'Advisor Homeroom',
    descTh: 'HR01 จำนวน 1 คาบของแต่ละกลุ่ม ต้องสอนโดยครู advisor ของกลุ่ม (และมีสิทธิ์ตาม teach.csv)',
    descEn: 'Each group’s 1-period HR01 must be taught by its advisor (eligible in teach.csv).',
  },
  {
    code: 'D',
    titleTh: 'กิจกรรมพร้อมกัน',
    titleEn: 'Synchronized Activity',
    descTh: 'ACT01 จำนวน 2 คาบของทุกกลุ่ม ต้องจัดวันพุธ คาบ 8–9 ติดกัน ใช้ครูและห้องเดิมตลอดสองคาบ',
    descEn: 'All groups take 2-period ACT01 together on Wednesday Periods 8–9 with same teacher & room.',
  },
  {
    code: 'E',
    titleTh: 'ปฏิบัติแบบบล็อก',
    titleEn: 'Contiguous Practice Blocks',
    descTh: 'ทุกวิชาที่ practice > 0 ยกเว้น ACT01 จัด theory + practice ทั้งหมดเป็นบล็อกเดียวในวันเดียว คาบติดกัน ไม่ข้ามคาบพัก ครูและห้องเดิม',
    descEn: 'Subjects with practice > 0 (except ACT01) run theory + practice as one contiguous single-day block (never crossing Period 5, same teacher & room).',
  },
]

const TEN_PERIOD_TIMES = [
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

function buildTenPeriodTimeslots(shuffled = false) {
  const rows = []
  let id = 1
  for (const day of DAY_ORDER) {
    TEN_PERIOD_TIMES.forEach(([start, end], idx) => {
      rows.push({
        timeslot_id: String(id++),
        day,
        period: String(idx + 1),
        start,
        end,
      })
    })
  }
  if (!shuffled) return rows
  // Deterministic non-sequential permutation so row order != timeslot order
  const out = [...rows]
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = (i * 17 + 7) % (i + 1)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/**
 * Generate independent synthetic Small / Medium / Large competition-schema datasets
 * (7 CSVs including HR01, ACT01, Leader roles, 10 periods/day) for testing & demoing
 * per Rubric Input requirement ("ชุดตัวอย่างเล็ก-กลาง-ใหญ่").
 */
export function createSizedSampleDatasets(size = 'small', { withFormattingDefects = false } = {}) {
  const presets = {
    small: { groups: 3, teachers: 8, leaders: 2, theoryRooms: 2, labRooms: 2, genSubjs: 4, majorSubjs: 4 },
    medium: { groups: 6, teachers: 16, leaders: 3, theoryRooms: 4, labRooms: 4, genSubjs: 6, majorSubjs: 8 },
    large: { groups: 12, teachers: 28, leaders: 5, theoryRooms: 7, labRooms: 7, genSubjs: 8, majorSubjs: 14 },
  }
  const cfg = presets[size] || presets.small

  const teacher = []
  for (let i = 1; i <= cfg.teachers; i += 1) {
    const id = `ST${String(i).padStart(3, '0')}`
    const isLeader = i > cfg.groups && i <= cfg.groups + cfg.leaders
    teacher.push({
      teacher_id: id,
      teacher_name: `ครูตัวอย่าง ${String(i).padStart(2, '0')}`,
      role: isLeader ? 'Leader' : 'Teacher',
    })
  }

  const room = []
  const makeCap = (idx, total) => {
    if (total <= 1) return 54
    return Math.round(32 + ((idx - 1) / (total - 1)) * 22)
  }
  for (let i = 1; i <= cfg.theoryRooms; i += 1) {
    room.push({
      room_id: `SR${String(i).padStart(2, '0')}`,
      room_name: `ห้องทฤษฎี ${String(i).padStart(2, '0')}`,
      room_type: 'Theory',
      capacity: String(makeCap(i, cfg.theoryRooms)),
    })
  }
  for (let i = 1; i <= cfg.labRooms; i += 1) {
    room.push({
      room_id: `SL${String(i).padStart(2, '0')}`,
      room_name: `ห้องปฏิบัติการ ${String(i).padStart(2, '0')}`,
      room_type: 'Lab',
      capacity: String(makeCap(i, cfg.labRooms)),
    })
  }

  const tracks = ['เทคโนโลยีสารสนเทศ', 'เทคโนโลยีปัญญาประดิษฐ์', 'ธุรกิจดิจิทัล', 'เครือข่ายและความปลอดภัย']
  const sortedRoomCaps = room.map((r) => Number(r.capacity)).sort((a, b) => a - b)
  const student_group = []
  for (let i = 1; i <= cfg.groups; i += 1) {
    // Guarantee realistic feasible student counts bounded by sorted room capacities
    const capCeiling = sortedRoomCaps[sortedRoomCaps.length - cfg.groups + (i - 1)] || 40
    const count = Math.max(24, capCeiling - ((i % 3) + 1))
    student_group.push({
      group_id: `SG${String(i).padStart(3, '0')}`,
      group_name: `ปวส.${(i % 2) + 1} ${tracks[(i - 1) % tracks.length]} กลุ่ม ${i}`,
      student_count: String(count),
      advisor: teacher[i - 1].teacher_id,
    })
  }

  const subject = [
    { subject_id: 'HR01', subject_name: 'โฮมรูม', theory: '1', practice: '0', credit: '0' },
    { subject_id: 'ACT01', subject_name: 'กิจกรรมพัฒนาผู้เรียน', theory: '0', practice: '2', credit: '0' },
  ]
  const genNames = [
    'ภาษาไทยเพื่ออาชีพ',
    'ภาษาอังกฤษวิชาชีพ',
    'คณิตศาสตร์เพื่อเทคโนโลยี',
    'การเป็นผู้ประกอบการ',
    'กฎหมายและจริยธรรมดิจิทัล',
    'เศรษฐกิจและสังคมดิจิทัล',
    'การจัดการโครงการ',
    'ความปลอดภัยในการทำงาน',
  ]
  for (let i = 1; i <= cfg.genSubjs; i += 1) {
    subject.push({
      subject_id: `30000-${3000 + i}`,
      subject_name: genNames[(i - 1) % genNames.length],
      theory: '2',
      practice: '0',
      credit: '2',
    })
  }
  const majorNames = [
    'การพัฒนาเว็บขั้นสูง',
    'ระบบฐานข้อมูล',
    'การพัฒนาแอปพลิเคชัน',
    'ระบบเครือข่ายและคลาวด์',
    'การเรียนรู้ของเครื่อง',
    'วิศวกรรมข้อมูล',
    'ระบบประมวลผลภาพ',
    'การพัฒนาระบบปัญญาประดิษฐ์',
    'การออกแบบสื่อดิจิทัล',
    'การวิเคราะห์ข้อมูลธุรกิจ',
    'พาณิชย์อิเล็กทรอนิกส์',
    'การรักษาความปลอดภัยเครือข่าย',
    'การบริหารเซิร์ฟเวอร์',
    'การทดสอบซอฟต์แวร์',
  ]
  for (let i = 1; i <= cfg.majorSubjs; i += 1) {
    const isShort = i % 4 === 0
    subject.push({
      subject_id: `3190${((i - 1) % 4) + 1}-${100 + i}`,
      subject_name: majorNames[(i - 1) % majorNames.length],
      theory: '1',
      practice: isShort ? '1' : '3',
      credit: isShort ? '1' : '2',
    })
  }

  // Build teach.csv eligibility pairs
  const teachSet = new Set()
  const teach = []
  const addTeach = (tid, sid) => {
    const key = `${tid}::${sid}`
    if (teachSet.has(key)) return
    teachSet.add(key)
    teach.push({ teacher_id: tid, subject_id: sid })
  }

  // Every advisor can teach HR01 and ACT01
  for (let i = 0; i < cfg.groups; i += 1) {
    addTeach(teacher[i].teacher_id, 'HR01')
    addTeach(teacher[i].teacher_id, 'ACT01')
  }

  // Assign 3 eligible teachers per general subject and 2-3 per major subject
  const nonSpecialSubjects = subject.filter((s) => s.subject_id !== 'HR01' && s.subject_id !== 'ACT01')
  nonSpecialSubjects.forEach((subj, sIdx) => {
    const count = subj.practice === '0' ? 3 : 2
    for (let k = 0; k < count; k += 1) {
      const tIdx = (sIdx * 2 + k + (subj.practice === '0' ? cfg.groups : 0)) % teacher.length
      addTeach(teacher[tIdx].teacher_id, subj.subject_id)
    }
  })

  // Build register.csv pairs
  const register = []
  const genList = subject.filter((s) => s.subject_id.startsWith('30000-'))
  const majorList = subject.filter((s) => s.subject_id.startsWith('3190'))
  student_group.forEach((grp, gIdx) => {
    register.push({ group_id: grp.group_id, subject_id: 'HR01' })
    register.push({ group_id: grp.group_id, subject_id: 'ACT01' })
    genList.slice(0, Math.min(genList.length, 5)).forEach((s) => {
      register.push({ group_id: grp.group_id, subject_id: s.subject_id })
    })
    // Assign 4 major subjects rotating by track
    const majorCount = Math.min(4, majorList.length)
    for (let m = 0; m < majorCount; m += 1) {
      const mIdx = (gIdx * 2 + m) % majorList.length
      register.push({ group_id: grp.group_id, subject_id: majorList[mIdx].subject_id })
    }
  })

  const timeslot = buildTenPeriodTimeslots(true)

  if (withFormattingDefects) {
    // Inject ONLY Rule-4.2-permitted formatting defects (leading/trailing spaces + exact duplicates)
    teacher[1].role = `  ${teacher[1].role} `
    teacher.push({ ...teacher[0] })
    room[1].room_id = `  ${room[1].room_id} `
    student_group[1].group_id = `  ${student_group[1].group_id} `
    subject[2].subject_id = `  ${subject[2].subject_id} `
    teach[1].subject_id = `  ${teach[1].subject_id} `
    teach.push({ ...teach[0] })
    register[1].subject_id = `  ${register[1].subject_id} `
    register.push({ ...register[0] })
  }

  return {
    teacher,
    room,
    student_group,
    teach,
    timeslot,
    register,
    subject,
  }
}
