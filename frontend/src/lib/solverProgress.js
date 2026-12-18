export const AI_PIPELINE_STAGES = [
  {
    id: 'read_data',
    order: 1,
    titleTh: 'อ่านและวิเคราะห์ข้อมูล 7 ตาราง',
    titleEn: 'Read & Analyze 7 Data Tables',
    descTh: 'นำเข้าข้อมูลกลุ่มเรียน ครูผู้สอน ห้องเรียน รายวิชา สิทธิ์สอน การลงทะเบียน และช่วงเวลาคาบเรียน',
    descEn: 'Ingest groups, teachers, rooms, subjects, teaching permissions, registrations, and timeslots.',
  },
  {
    id: 'precheck',
    order: 2,
    titleTh: 'ตรวจสอบความเป็นไปได้และวางแผนกฎ',
    titleEn: 'Pre-Check Feasibility & Plan Rules',
    descTh: 'ตรวจความจุห้องทฤษฎี/ปฏิบัติ เพดานคาบสอนครู และวางกลยุทธ์เงื่อนไข H1–H10 + กฎเสริม',
    descEn: 'Verify room capacities, teacher limits, and configure H1–H10 plus active policy rules.',
  },
  {
    id: 'teacher_alloc',
    order: 3,
    titleTh: 'จัดสรรครูผู้สอนและเกลี่ยภาระงาน',
    titleEn: 'Allocate Teachers & Balance Load',
    descTh: 'จับคู่ครู 1 คนต่อคู่กลุ่ม-วิชา (H6) และควบคุมไม่ให้เกิน 6 คาบ/วัน หรือ 26 คาบ/สัปดาห์ (H9)',
    descEn: 'Assign one qualified teacher per group-subject pair (H6) within daily/weekly caps (H9).',
  },
  {
    id: 'block_schedule',
    order: 4,
    titleTh: 'จัดวางบล็อกคาบติดกันและกิจกรรม',
    titleEn: 'Pack Contiguous Blocks & Activities',
    descTh: 'วางคาบปฏิบัติการต่อเนื่อง กิจกรรม ACT01 และโฮมรูม HR01 โดยไม่ให้กลุ่ม ครู หรือห้องชนกัน',
    descEn: 'Schedule multi-period lab blocks, ACT01 activities, and homeroom using NoOverlap constraints.',
  },
  {
    id: 'flex_polish',
    order: 5,
    titleTh: 'วางรายวิชาที่เหลือและปรับสมดุลตาราง',
    titleEn: 'Place Remaining Subjects & Polish',
    descTh: 'จัดลงช่องว่างที่เหมาะสม ลดคาบว่างระหว่างวัน และเกลี่ยการใช้ห้องเรียนให้สมดุลที่สุด',
    descEn: 'Fill remaining subjects cleanly, minimize idle gaps, and optimize room utilization.',
  },
  {
    id: 'verify_done',
    order: 6,
    titleTh: 'ตรวจสอบความถูกต้องทุกเงื่อนไข',
    titleEn: 'Verify Every Constraint & KPI',
    descTh: 'ตรวจทานตารางเรียนที่ได้ทีละกฎ (H1–H10 และเงื่อนไขพิเศษ) เพื่อยืนยันว่าไม่มีคาบชน',
    descEn: 'Audit every assignment independently against H1–H10 and active policies to confirm 0 conflicts.',
  },
]

const PHASE_TO_STAGE_INDEX = {
  sync: 0,
  queued: 0,
  starting: 0,
  data_auditor: 0,
  feasibility_precheck: 1,
  strategy_planner: 1,
  teacher_allocation: 2,
  block_scheduler: 3,
  flexible_scheduler: 4,
  adaptive_repair: 4,
  solving: 4,
  verifying: 5,
  done: 5,
  completed: 5,
}

export function mapPhaseToStageIndex(phase, percent = 0) {
  const key = String(phase || '').trim().toLowerCase()
  if (key in PHASE_TO_STAGE_INDEX) return PHASE_TO_STAGE_INDEX[key]
  const pct = Number(percent) || 0
  if (pct < 18) return 0
  if (pct < 30) return 1
  if (pct < 45) return 2
  if (pct < 68) return 3
  if (pct < 94) return 4
  return 5
}

export function computeDatasetMetrics(datasets = {}, totalRequiredFallback = 0) {
  const groups = datasets?.student_group?.length || 0
  const teachers = datasets?.teacher?.length || 0
  const rooms = datasets?.room?.length || 0
  const subjects = datasets?.subject?.length || 0
  const teaches = datasets?.teach?.length || 0
  const registers = datasets?.register?.length || 0
  const timeslots = datasets?.timeslot?.length || 0

  let requiredPeriods = Number(totalRequiredFallback) || 0
  if (!requiredPeriods && registers > 0 && subjects > 0) {
    const subjMap = new Map(
      (datasets.subject || []).map((s) => [
        String(s.subject_id || '').trim(),
        (Number(s.theory) || 0) + (Number(s.practice) || 0),
      ]),
    )
    requiredPeriods = (datasets.register || []).reduce(
      (sum, r) => sum + (subjMap.get(String(r.subject_id || '').trim()) || 0),
      0,
    )
  }

  return {
    groups,
    teachers,
    rooms,
    subjects,
    teaches,
    registers,
    timeslots,
    requiredPeriods,
  }
}

export function getActiveReadingItems(stageIndex, metrics, specialRules = [], phase = '') {
  const m = metrics || {}
  const rulesTag = specialRules.length ? `กฎเสริม [${specialRules.join('+')}]` : 'กฎพื้นฐาน H1–H10'
  const rulesTagEn = specialRules.length ? `Policies [${specialRules.join('+')}]` : 'Core H1–H10'

  switch (stageIndex) {
    case 0:
      return [
        { key: 'student_group', kind: 'file', th: `student_group.csv (${m.groups || 0} กลุ่ม)`, en: `student_group.csv (${m.groups || 0})` },
        { key: 'teacher', kind: 'file', th: `teacher.csv (${m.teachers || 0} ครู)`, en: `teacher.csv (${m.teachers || 0})` },
        { key: 'room', kind: 'file', th: `room.csv (${m.rooms || 0} ห้อง)`, en: `room.csv (${m.rooms || 0})` },
        { key: 'subject', kind: 'file', th: `subject.csv (${m.subjects || 0} วิชา)`, en: `subject.csv (${m.subjects || 0})` },
        { key: 'teach', kind: 'file', th: `teach.csv (${m.teaches || 0} สิทธิ์)`, en: `teach.csv (${m.teaches || 0})` },
        { key: 'register', kind: 'file', th: `register.csv (${m.registers || 0} รายการ)`, en: `register.csv (${m.registers || 0})` },
        { key: 'timeslot', kind: 'file', th: `timeslot.csv (${m.timeslots || 0} ช่อง)`, en: `timeslot.csv (${m.timeslots || 0})` },
      ]
    case 1:
      return [
        { key: 'room', kind: 'file', th: `ความจุห้องเรียน (${m.rooms || 0} ห้อง)`, en: `Room Capacity (${m.rooms || 0})` },
        { key: 'teacher', kind: 'file', th: `เพดานคาบครู H9 (${m.teachers || 0} คน)`, en: `Teacher Caps H9 (${m.teachers || 0})` },
        { key: 'register', kind: 'file', th: `คาบที่ต้องจัด (${m.requiredPeriods || 0} คาบ)`, en: `Required Load (${m.requiredPeriods || 0} periods)` },
        { key: 'rules', kind: 'rule', th: rulesTag, en: rulesTagEn },
      ]
    case 2:
      return [
        { key: 'teach', kind: 'file', th: `teach.csv (${m.teaches || 0} สิทธิ์สอน)`, en: `teach.csv (${m.teaches || 0} mappings)` },
        { key: 'teacher', kind: 'file', th: `teacher.csv (${m.teachers || 0} ครู)`, en: `teacher.csv (${m.teachers || 0} teachers)` },
        { key: 'h6', kind: 'rule', th: 'H6 ครูคนเดิมตลอดวิชา', en: 'H6 Single Teacher/Pair' },
        { key: 'h9', kind: 'rule', th: 'H9 ≤ 6/วัน & 26/สัปดาห์', en: 'H9 ≤ 6/d & 26/wk' },
        ...(specialRules.includes('C') ? [{ key: 'rule_c', kind: 'rule', th: 'กฎ C: ภาระหัวหน้าแผนก', en: 'Rule C: Leader Load' }] : []),
        ...(specialRules.includes('D') ? [{ key: 'rule_d', kind: 'rule', th: 'กฎ D: ครูคุมกิจกรรม ACT01', en: 'Rule D: ACT01 Teachers' }] : []),
      ]
    case 3:
      return [
        { key: 'subject', kind: 'file', th: `subject.csv (คาบปฏิบัติ/ทฤษฎี)`, en: `subject.csv (Theory/Lab)` },
        { key: 'room', kind: 'file', th: `room.csv (ห้องทฤษฎี / Lab)`, en: `room.csv (Theory / Lab)` },
        { key: 'timeslot', kind: 'file', th: `timeslot.csv (คาบ 1–10 เว้นคาบ 5)`, en: `timeslot.csv (P1–10 excl. P5)` },
        { key: 'nooverlap', kind: 'rule', th: 'CP-SAT NoOverlap (ห้ามชนกัน)', en: 'CP-SAT NoOverlap' },
        ...(specialRules.includes('D') ? [{ key: 'rule_d', kind: 'rule', th: 'กฎ D: กิจกรรมพุธคาบ 8–9', en: 'Rule D: Wed P8–9 Activity' }] : []),
        ...(specialRules.includes('E') ? [{ key: 'rule_e', kind: 'rule', th: 'กฎ E: ปฏิบัติการต่อเนื่อง', en: 'Rule E: Contiguous Labs' }] : []),
      ]
    case 4:
      return [
        { key: 'register', kind: 'file', th: `register.csv (${m.registers || 0} รายการ)`, en: `register.csv (${m.registers || 0})` },
        { key: 'room', kind: 'file', th: `ช่องว่างห้องเรียน (${m.rooms || 0} ห้อง)`, en: `Room Slots (${m.rooms || 0})` },
        { key: 'timeslot', kind: 'file', th: `ตารางกลุ่มเรียน (${m.groups || 0} กลุ่ม)`, en: `Group Grids (${m.groups || 0})` },
        {
          key: 'opt',
          kind: 'rule',
          th: phase === 'adaptive_repair' ? 'Adaptive Repair (CP-SAT เต็มรูปแบบ)' : 'เกลี่ยช่องว่างและปรับสมดุล',
          en: phase === 'adaptive_repair' ? 'Adaptive Full-Joint Repair' : 'Gap & Balance Polishing',
        },
      ]
    default:
      return [
        { key: 'h1_h10', kind: 'rule', th: 'ตรวจครบกฎพื้นฐาน H1–H10', en: 'Audit Hard Rules H1–H10' },
        { key: 'special', kind: 'rule', th: rulesTag, en: rulesTagEn },
        { key: 'kpi', kind: 'file', th: 'สรุป KPI ห้องเรียนและภาระครู', en: 'Compute Room & Teacher KPIs' },
      ]
  }
}

export function describeProgressEvent({
  phase = '',
  percent = 0,
  rawMessage = '',
  datasets = {},
  totalRequired = 0,
  specialRules = [],
}) {
  const key = String(phase || '').trim().toLowerCase()
  const raw = String(rawMessage || '').trim()
  const metrics = computeDatasetMetrics(datasets, totalRequired)
  const stageIndex = mapPhaseToStageIndex(key, percent)
  const stage = AI_PIPELINE_STAGES[stageIndex]
  const readingItems = getActiveReadingItems(stageIndex, metrics, specialRules, key)

  const blockMatch = raw.match(/packing\s+(\d+)\s+block/i)
  const flexMatch = raw.match(/placing\s+(\d+)\s+remaining\s+subject/i)

  let headlineTh = stage.titleTh
  let headlineEn = stage.titleEn
  let detailTh = stage.descTh
  let detailEn = stage.descEn
  let isRepairing = false

  if (key === 'sync') {
    headlineTh = 'กำลังส่งชุดข้อมูล 7 ตารางเข้าสู่ระบบ AI'
    headlineEn = 'Sending 7 data tables to the AI engine'
    detailTh = `เตรียมข้อมูล ${metrics.groups} กลุ่มเรียน • ${metrics.teachers} ครู • ${metrics.rooms} ห้องเรียน • ${metrics.requiredPeriods} คาบ`
    detailEn = `Syncing ${metrics.groups} groups • ${metrics.teachers} teachers • ${metrics.rooms} rooms • ${metrics.requiredPeriods} periods`
  } else if (key === 'queued') {
    headlineTh = 'กำลังรอคิวประมวลผลบนเซิร์ฟเวอร์'
    headlineEn = 'Waiting in server processing queue'
    detailTh = 'คำสั่งจัดตารางอยู่ในคิวเรียบร้อยแล้ว จะเริ่มประมวลผลอัตโนมัติทันทีที่เครื่องว่าง'
    detailEn = 'Your scheduling job is queued and will start automatically as soon as a worker slot opens.'
  } else if (key === 'starting') {
    headlineTh = 'กำลังเปิดระบบประมวลผล AI (OR-Tools CP-SAT)'
    headlineEn = 'Starting AI optimization worker (OR-Tools CP-SAT)'
    detailTh = `กำลังเตรียมหน่วยประมวลผลเพื่ออ่านข้อมูล ${metrics.requiredPeriods} คาบ จากทั้ง 7 ตาราง`
    detailEn = `Booting solver worker to read ${metrics.requiredPeriods} required periods across 7 tables.`
  } else if (key === 'data_auditor') {
    headlineTh = 'กำลังอ่านข้อมูล 7 ตารางและวิเคราะห์จุดคอขวด'
    headlineEn = 'Reading 7 tables and scanning resource bottlenecks'
    detailTh = `อ่านกลุ่มเรียน ${metrics.groups} กลุ่ม, ครู ${metrics.teachers} คน, ห้อง ${metrics.rooms} ห้อง, วิชา ${metrics.subjects} รายวิชา (${metrics.requiredPeriods} คาบ)`
    detailEn = `Auditing ${metrics.groups} groups, ${metrics.teachers} teachers, ${metrics.rooms} rooms, ${metrics.subjects} subjects (${metrics.requiredPeriods} periods).`
  } else if (key === 'feasibility_precheck') {
    headlineTh = 'กำลังตรวจสอบความเป็นไปได้ทางคณิตศาสตร์'
    headlineEn = 'Verifying mathematical feasibility bounds'
    detailTh = 'ตรวจสอบความเพียงพอของห้องทฤษฎี/ปฏิบัติการและเพดานภาระสอนครูก่อนเริ่มวางคาบ'
    detailEn = 'Checking theory/lab room capacity and teacher load bounds before solving.'
  } else if (key === 'strategy_planner') {
    headlineTh = 'กำลังวางแผนลำดับการแก้สมการจัดตาราง'
    headlineEn = 'Planning AI multi-stage scheduling strategy'
    detailTh = specialRules.length
      ? `ตั้งค่าเงื่อนไข H1–H10 ร่วมกับเงื่อนไขเสริม [${specialRules.join(' + ')}]`
      : 'ตั้งค่าเงื่อนไขพื้นฐาน H1–H10 ครบทุกข้อ'
    detailEn = specialRules.length
      ? `Configuring H1–H10 together with policy rules [${specialRules.join(' + ')}].`
      : 'Configuring core hard rules H1–H10.'
  } else if (key === 'teacher_allocation') {
    headlineTh = 'กำลังจัดสรรครูผู้สอนและเกลี่ยภาระงานให้สมดุล'
    headlineEn = 'Allocating teachers and balancing weekly loads'
    detailTh = `จับคู่ครูจาก teach.csv (${metrics.teaches} สิทธิ์) ให้ครบ ${metrics.registers} รายการลงทะเบียน คุมเพดาน ≤ 6 คาบ/วัน และ ≤ 26 คาบ/สัปดาห์`
    detailEn = `Matching teachers from teach.csv (${metrics.teaches} links) across ${metrics.registers} registrations within H6 & H9 caps.`
  } else if (key === 'block_scheduler') {
    const count = blockMatch ? Number(blockMatch[1]) : null
    headlineTh = count
      ? `กำลังจัดวางบล็อกคาบติดกัน ${count} บล็อก (ปฏิบัติการ / กิจกรรม)`
      : 'กำลังจัดวางบล็อกคาบติดกันและกิจกรรมบังคับ'
    headlineEn = count
      ? `Packing ${count} contiguous blocks (Labs & Activities)`
      : 'Packing contiguous lab blocks and fixed activities'
    detailTh = 'ใช้ตัวแก้สมการ NoOverlap วางคาบต่อเนื่องไม่ให้กลุ่มเรียน ครู และห้องเรียนซ้อนทับกัน'
    detailEn = 'Running CP-SAT NoOverlap to place contiguous blocks without group, teacher, or room overlaps.'
  } else if (key === 'flexible_scheduler') {
    const count = flexMatch ? Number(flexMatch[1]) : null
    headlineTh = count
      ? `กำลังจัดวางอีก ${count} รายวิชาที่เหลือและปรับสมดุลตาราง`
      : 'กำลังจัดวางรายวิชาที่เหลือและปรับคุณภาพตาราง'
    headlineEn = count
      ? `Placing ${count} remaining subject(s) & polishing timetable quality`
      : 'Placing remaining subjects and polishing timetable quality'
    detailTh = 'วางรายวิชาลงช่องเวลาที่เหมาะสม ลดช่องว่างระหว่างวัน และเกลี่ยการใช้ห้องเรียนให้มีประสิทธิภาพ'
    detailEn = 'Filling open slots while minimizing idle gaps and balancing room usage.'
  } else if (key === 'adaptive_repair') {
    isRepairing = true
    headlineTh = 'กำลังปรับแก้ตารางเพิ่มเติมอัตโนมัติ (Adaptive Repair)'
    headlineEn = 'Running Adaptive Repair (Full-Joint CP-SAT)'
    detailTh = 'พบเงื่อนไขที่แน่นเป็นพิเศษ AI กำลังแก้สมการรวมทุกมิติพร้อมกันเพื่อจัดคาบให้ครบ 100%'
    detailEn = 'Tight constraints detected — running full-joint CP-SAT optimization to resolve remaining periods.'
  } else if (key === 'solving') {
    headlineTh = 'กำลังคำนวณการจัดวางตารางเรียน'
    headlineEn = 'Computing timetable assignments'
    detailTh = `กำลังจัดวางทั้งหมด ${metrics.requiredPeriods} คาบเรียนให้สอดคล้องกับทุกเงื่อนไข`
    detailEn = `Computing placements for ${metrics.requiredPeriods} required periods.`
  } else if (key === 'verifying') {
    headlineTh = 'กำลังดึงผลตารางเรียนและตรวจสอบทุกเงื่อนไข'
    headlineEn = 'Loading timetable and auditing every constraint'
    detailTh = 'ตรวจสอบอิสระทีละข้อตั้งแต่ H1–H10 และเงื่อนไขพิเศษเพื่อรับประกัน 0 ข้อขัดแย้ง'
    detailEn = 'Running independent verification across H1–H10 and active policy rules.'
  } else if (key === 'done' || key === 'completed') {
    headlineTh = 'จัดตารางเรียนและตรวจสอบความถูกต้องเสร็จสมบูรณ์'
    headlineEn = 'Timetable generated and verified'
    detailTh = 'พร้อมแสดงผลตารางเรียน สถิติการใช้ห้อง และส่งออกไฟล์เอกสารแล้ว'
    detailEn = 'Ready to inspect timetables, utilization KPIs, and export documents.'
  }

  return {
    phase: key || 'running',
    percent: Math.max(0, Math.min(100, Number(percent) || 0)),
    stageId: stage.id,
    stageIndex,
    headlineTh,
    headlineEn,
    detailTh,
    detailEn,
    readingItems,
    isRepairing,
    rawMessage: raw,
  }
}

const AGENT_ROLE_LABELS = {
  DataAuditorAgent: {
    th: '1. ตรวจสอบและอ่านข้อมูล 7 ตาราง',
    en: '1. Data Auditor (7 Tables)',
  },
  FeasibilityPrecheckAgent: {
    th: '2. ตรวจสอบความเป็นไปได้เบื้องต้น',
    en: '2. Feasibility Pre-Check',
  },
  StrategyPlannerAgent: {
    th: '3. วางแผนลำดับการแก้สมการ',
    en: '3. Strategy Planner',
  },
  TeacherAllocationAgent: {
    th: '4. จัดสรรครูและเกลี่ยภาระสอน',
    en: '4. Teacher Allocation (H6/H9)',
  },
  BlockSchedulerAgent: {
    th: '5. จัดวางบล็อกคาบติดกันและกิจกรรม',
    en: '5. Contiguous Block Scheduler',
  },
  FlexibleSchedulerAgent: {
    th: '6. วางรายวิชาที่เหลือและปรับสมดุล',
    en: '6. Flexible Placement & Quality Polish',
  },
  AdaptiveRepairAgent: {
    th: 'ปรับแก้ตารางเพิ่มเติม (Full-Joint CP-SAT)',
    en: 'Adaptive Repair (Full-Joint CP-SAT)',
  },
  GreedyBaselineAgent: {
    th: 'จัดตารางแบบพื้นฐาน (Greedy Baseline)',
    en: 'Greedy Baseline Heuristic',
  },
  VerifierAgent: {
    th: 'ตรวจสอบกฎความถูกต้องทุกข้อ (Verifier)',
    en: 'Independent Rule Verifier',
  },
  ScheduleVerifierAgent: {
    th: 'ตรวจสอบกฎความถูกต้องทุกข้อ (Verifier)',
    en: 'Independent Rule Verifier',
  },
}

export function localizeAgentTraceStep(step = {}, idx = 0) {
  if (step.roleTh && step.summaryTh) {
    return {
      titleTh: step.roleTh,
      titleEn: step.roleEn || step.roleTh,
      summaryTh: step.summaryTh,
      summaryEn: step.summaryEn || step.summaryTh,
      durationMs: step.durationMs,
      status: step.status || 'completed',
    }
  }

  const agentKey = String(step.agent || '').trim()
  const mapped = AGENT_ROLE_LABELS[agentKey]
  const titleTh = mapped ? mapped.th : `${idx + 1}. ${agentKey || 'ขั้นตอนการประมวลผล'}`
  const titleEn = mapped ? mapped.en : `${idx + 1}. ${agentKey || 'Processing Step'}`
  const rawSummary = String(step.summary || '').trim()
  const d = step.details || {}

  let summaryTh = rawSummary
  if (agentKey === 'DataAuditorAgent') {
    const m = rawSummary.match(/Audited\s+(\d+)\s+registrations\s+\((\d+)\s+periods\)\s+across\s+(\d+)\s+groups,\s+(\d+)\s+teachers,\s+(\d+)\s+rooms/i)
    if (m) {
      summaryTh = `อ่านและตรวจสอบ ${m[1]} รายการลงทะเบียน (รวม ${m[2]} คาบ) ครอบคลุม ${m[3]} กลุ่มเรียน, ครู ${m[4]} คน และ ${m[5]} ห้องเรียน`
    }
  } else if (agentKey === 'FeasibilityPrecheckAgent') {
    if (step.status === 'passed') {
      summaryTh = 'ผ่านการตรวจสอบความเป็นไปได้ทางคณิตศาสตร์ทั้งหมด (ความจุห้องเรียน, เพดานคาบครู และเงื่อนไขพิเศษ)'
    } else {
      const issuesCount = Array.isArray(d.issues) ? d.issues.length : 1
      summaryTh = `พบจุดที่เป็นไปไม่ได้ทางคณิตศาสตร์ ${issuesCount} รายการก่อนเริ่มจัดตาราง`
    }
  } else if (agentKey === 'StrategyPlannerAgent') {
    const rulesMatch = rawSummary.match(/rules=\[([^\]]*)\]/i)
    const parsedRules = rulesMatch
      ? rulesMatch[1]
          .split(',')
          .map((s) => s.replace(/['"\s]/g, ''))
          .filter((s) => s && s.toLowerCase() !== 'none')
      : []
    const activeRulesList = Array.isArray(d.activeRules) && d.activeRules.length ? d.activeRules : parsedRules
    const rules = activeRulesList.length ? activeRulesList.join('+') : 'H1–H10'
    summaryTh = `วางแผนประมวลผลแบบ AI Multi-Stage (Seed #${d.seed ?? '-'}, เงื่อนไข [${rules}])`
  } else if (agentKey === 'TeacherAllocationAgent') {
    const m = rawSummary.match(/across\s+(\d+)\s+registrations\s+\(max weekly load\s+(\d+)\/26\)/i)
    if (m) {
      summaryTh = `จับคู่ครูและเกลี่ยภาระสอนครบ ${m[1]} รายการ (ภาระสอนสูงสุด ${m[2]}/26 คาบต่อสัปดาห์)`
    }
  } else if (agentKey === 'BlockSchedulerAgent') {
    const m = rawSummary.match(/for\s+(\d+)\s+blocks/i)
    if (m) {
      summaryTh = `จัดวางบล็อกคาบติดกันและกิจกรรมครบ ${m[1]} บล็อกโดยไม่ชนกัน`
    }
  } else if (agentKey === 'FlexibleSchedulerAgent') {
    summaryTh = 'วางรายวิชาที่เหลือทั้งหมดลงช่องว่างที่เหมาะสมและปรับสมดุลตารางเรียบร้อย'
  } else if (agentKey === 'AdaptiveRepairAgent') {
    const m = rawSummary.match(/\((\d+)\/(\d+)\)/)
    summaryTh = m
      ? `รันโหมดแก้สมการรวม (Full-Joint CP-SAT) จัดได้ ${m[1]}/${m[2]} คาบ`
      : 'รันโหมดแก้สมการรวมเพิ่มเติม (Full-Joint CP-SAT) เรียบร้อย'
  } else if (agentKey === 'VerifierAgent' || agentKey === 'ScheduleVerifierAgent') {
    summaryTh = step.status === 'passed'
      ? 'ตรวจสอบความถูกต้องครบทุกกฎ H1–H10 และเงื่อนไขพิเศษ — ไม่พบข้อขัดแย้ง'
      : rawSummary || 'ตรวจสอบความถูกต้องของตารางเรียนเรียบร้อย'
  }

  return {
    titleTh,
    titleEn,
    summaryTh: summaryTh || rawSummary,
    summaryEn: rawSummary || titleEn,
    durationMs: step.durationMs,
    status: step.status || 'completed',
  }
}

export function formatDurationLabel(ms, lang = 'th') {
  const num = Number(ms)
  if (!Number.isFinite(num) || num < 0) return '—'
  if (num < 1000) return `${Math.round(num)} ms`
  const sec = (num / 1000).toFixed(num >= 10000 ? 1 : 2)
  return lang === 'th' ? `${sec} วินาที` : `${sec}s`
}

export function formatElapsedClock(ms) {
  const safe = Math.max(0, Number(ms) || 0)
  const totalSec = Math.floor(safe / 1000)
  const mins = String(Math.floor(totalSec / 60)).padStart(2, '0')
  const secs = String(totalSec % 60).padStart(2, '0')
  const tenths = Math.floor((safe % 1000) / 100)
  return `${mins}:${secs}.${tenths}`
}

const SOLVER_STATUS_CATALOG = {
  OPTIMAL: {
    code: 'OPTIMAL',
    tone: 'emerald',
    labelTh: 'OPTIMAL • เหมาะสมที่สุด',
    labelEn: 'OPTIMAL • Best Quality',
    descTh: 'ตัวจัดตารางพิสูจน์แล้วว่าเป็นคำตอบที่ดีที่สุดตามเกณฑ์และผ่านครบทุกเงื่อนไข',
    descEn: 'Proven optimal solution satisfying every constraint with best soft quality.',
  },
  FEASIBLE: {
    code: 'FEASIBLE',
    tone: 'emerald',
    labelTh: 'FEASIBLE • ผ่านครบทุกเงื่อนไข',
    labelEn: 'FEASIBLE • Valid Solution',
    descTh: 'พบตารางเรียนที่จัดครบทุกคาบและสอดคล้องกับทุกกฎที่เปิดใช้งาน',
    descEn: 'Valid schedule found satisfying all active hard and special constraints.',
  },
  PARTIAL: {
    code: 'PARTIAL',
    tone: 'amber',
    labelTh: 'PARTIAL • จัดได้บางส่วน',
    labelEn: 'PARTIAL • Incomplete',
    descTh: 'จัดตารางได้บางส่วน ยังมีบางคาบที่จัดไม่ครบหรือมีข้อขัดแย้ง',
    descEn: 'Partially scheduled — some periods could not be placed or have conflicts.',
  },
  INFEASIBLE: {
    code: 'INFEASIBLE',
    tone: 'red',
    labelTh: 'INFEASIBLE • เป็นไปไม่ได้',
    labelEn: 'INFEASIBLE • No Solution',
    descTh: 'พิสูจน์ทางคณิตศาสตร์แล้วว่าไม่มีตารางใดที่ตรงตามทุกเงื่อนไขพร้อมกันได้',
    descEn: 'Mathematically unsatisfiable — no timetable can satisfy all active rules together.',
  },
  TIMEOUT: {
    code: 'TIMEOUT',
    tone: 'red',
    labelTh: 'TIMEOUT • เกินเวลาคำนวณ',
    labelEn: 'TIMEOUT • Time Limit Reached',
    descTh: 'ตัวจัดตารางใช้เวลาเกินกำหนดจึงถูกตัดจบก่อนหาคำตอบเสร็จ',
    descEn: 'Solver exceeded the maximum runtime limit before completing.',
  },
  UNKNOWN: {
    code: 'UNKNOWN',
    tone: 'amber',
    labelTh: 'UNKNOWN • ยังไม่ยืนยันผล',
    labelEn: 'UNKNOWN • Unproven',
    descTh: 'หมดเวลาก่อนที่ตัวจัดตารางจะพิสูจน์ได้ว่ามีคำตอบหรือไม่',
    descEn: 'Solver stopped before proving feasibility or infeasibility.',
  },
  MODEL_INVALID: {
    code: 'MODEL_INVALID',
    tone: 'red',
    labelTh: 'MODEL_INVALID • สมการไม่สมบูรณ์',
    labelEn: 'MODEL_INVALID • Invalid Model',
    descTh: 'โครงสร้างข้อมูลนำเข้าไม่สมบูรณ์สำหรับการสร้างสมการจัดตาราง',
    descEn: 'Input data could not form a valid optimization model.',
  },
  FAILED: {
    code: 'FAILED',
    tone: 'red',
    labelTh: 'FAILED • ประมวลผลไม่สำเร็จ',
    labelEn: 'FAILED • Execution Error',
    descTh: 'เกิดข้อผิดพลาดระหว่างการเรียกใช้งานตัวจัดตาราง',
    descEn: 'An unexpected error occurred during scheduling.',
  },
}

export function getSolverStatusMeta(rawStatus, { audit = null, errorMessage = '' } = {}) {
  const normalized = String(rawStatus || '').trim().toUpperCase()
  if (normalized && normalized !== 'COMPLETED' && SOLVER_STATUS_CATALOG[normalized]) {
    return SOLVER_STATUS_CATALOG[normalized]
  }
  if (errorMessage && /SIGTERM|SIGKILL|code=null|timed?\s*out|timeout/i.test(errorMessage)) {
    return SOLVER_STATUS_CATALOG.TIMEOUT
  }
  if (errorMessage) {
    return SOLVER_STATUS_CATALOG.FAILED
  }
  if (audit) {
    if (audit.passed && audit.totalScheduled >= audit.totalRequired) {
      return SOLVER_STATUS_CATALOG.FEASIBLE
    }
    if (audit.totalScheduled > 0) {
      return SOLVER_STATUS_CATALOG.PARTIAL
    }
    return SOLVER_STATUS_CATALOG.INFEASIBLE
  }
  return SOLVER_STATUS_CATALOG.UNKNOWN
}
