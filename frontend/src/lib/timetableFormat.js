import { DAY_ORDER } from './schemas.js'
import { getSortedPeriods } from './mockSolver.js'

/**
 * Deterministic soft pastel HSL styles for subjects that stay readable in both Light & Dark mode.
 */
export function getLessonChipVars(subjectId, isDarkMode = false) {
  let hash = 0
  const str = String(subjectId || 'SUBJ')
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0
  }
  const hue = (hash * 47) % 360

  if (isDarkMode) {
    return {
      '--lesson-fill': `hsla(${hue}, 52%, 26%, 0.45)`,
      '--lesson-edge': `hsla(${hue}, 64%, 56%, 0.55)`,
      '--lesson-ink': `hsl(${hue}, 82%, 88%)`,
    }
  }
  return {
    '--lesson-fill': `hsl(${hue}, 78%, 94%)`,
    '--lesson-edge': `hsl(${hue}, 56%, 72%)`,
    '--lesson-ink': `hsl(${hue}, 64%, 22%)`,
  }
}

export function getEntitiesByMode(datasets, mode) {
  const teacherMap = new Map(
    (datasets.teacher || []).map((t) => [String(t.teacher_id).trim(), String(t.teacher_name).trim()]),
  )

  if (mode === 'teacher') {
    return (datasets.teacher || [])
      .map((t) => {
        const id = String(t.teacher_id).trim()
        const name = String(t.teacher_name).trim()
        const role = String(t.role).trim()
        return {
          id,
          code: id,
          name,
          sublabel: role,
          filterGroup: role,
          metaTh: `ครูผู้สอน: ${name} (${id}) • ตำแหน่ง: ${role}`,
          metaEn: `Teacher: ${name} (${id}) • Role: ${role}`,
        }
      })
      .sort((a, b) => a.code.localeCompare(b.code))
  }

  if (mode === 'room') {
    return (datasets.room || [])
      .map((r) => {
        const id = String(r.room_id).trim()
        const name = String(r.room_name).trim()
        const type = String(r.room_type).trim()
        const cap = String(r.capacity).trim()
        return {
          id,
          code: id,
          name,
          sublabel: `${type} (${cap})`,
          filterGroup: type,
          metaTh: `ห้องเรียน: ${name} (${id}) • ประเภท: ${type} • ความจุ ${cap} ที่นั่ง`,
          metaEn: `Room: ${name} (${id}) • Type: ${type} • Capacity ${cap}`,
        }
      })
      .sort((a, b) => a.code.localeCompare(b.code))
  }

  return (datasets.student_group || [])
    .map((g) => {
      const id = String(g.group_id).trim()
      const name = String(g.group_name).trim()
      const cnt = String(g.student_count).trim()
      const advId = String(g.advisor).trim()
      const advName = teacherMap.get(advId)
      const advDisplay = advName ? `${advId} (${advName})` : advId || '-'
      return {
        id,
        code: id,
        name,
        sublabel: advDisplay,
        filterGroup: advDisplay,
        metaTh: `กลุ่มเรียน: ${id} — ${name} (${cnt} คน) • ที่ปรึกษา: ${advDisplay}`,
        metaEn: `Group: ${id} — ${name} (${cnt} students) • Advisor: ${advDisplay}`,
      }
    })
    .sort((a, b) => a.code.localeCompare(b.code))
}

export function getEntriesForEntity(entries, mode, entityId) {
  if (!entries || !entityId) return []
  if (mode === 'teacher') return entries.filter((e) => e.teacher_id === entityId)
  if (mode === 'room') return entries.filter((e) => e.room_id === entityId)
  return entries.filter((e) => e.group_id === entityId)
}

export function buildEntitySubjectSummary(entries) {
  const map = new Map()
  for (const e of entries || []) {
    const key = `${e.subject_id}::${e.teacher_id}::${e.group_id}`
    if (!map.has(key)) {
      map.set(key, {
        subject_id: e.subject_id,
        subject_name: e.subject_name,
        teacher_id: e.teacher_id,
        teacher_name: e.teacher_name,
        group_id: e.group_id,
        theoryCount: 0,
        practiceCount: 0,
        total: 0,
      })
    }
    const rec = map.get(key)
    if (e.sessionType === 'Practice') rec.practiceCount += 1
    else rec.theoryCount += 1
    rec.total += 1
  }
  return [...map.values()].sort((a, b) => a.subject_id.localeCompare(b.subject_id))
}

export function makeSplitBreakKey(groupId, subjectId, day, period) {
  return `${String(groupId).trim()}::${String(subjectId).trim()}::${String(day).trim()}::${Number(period)}`
}

export function isSameSession(a, b) {
  return Boolean(
    a &&
      b &&
      a.subject_id === b.subject_id &&
      a.teacher_id === b.teacher_id &&
      a.room_id === b.room_id &&
      a.group_id === b.group_id,
  )
}

/**
 * Build day rows sorted strictly by DAY_ORDER and numeric period (never CSV row order),
 * merging identical adjacent periods by default unless separated by a user split break.
 *
 * Accepts either a boolean (`mergeAdjacent`) for backward compatibility or
 * `{ mergeAdjacent = true, splitBreaks = [] }`.
 */
export function buildGridMatrix(entityEntries, timeslots, mergeOrOptions = true) {
  const mergeAdjacent =
    typeof mergeOrOptions === 'boolean' ? mergeOrOptions : mergeOrOptions?.mergeAdjacent !== false
  const breakSet = new Set(
    typeof mergeOrOptions === 'object' && mergeOrOptions?.splitBreaks
      ? [...mergeOrOptions.splitBreaks]
      : [],
  )

  const periods = getSortedPeriods(timeslots)
  const entryMap = new Map()
  for (const e of entityEntries || []) {
    entryMap.set(`${e.day}:${Number(e.period)}`, e)
  }

  const rows = DAY_ORDER.map((day) => {
    const cells = []
    let i = 0
    while (i < periods.length) {
      const pInfo = periods[i]
      const entry = entryMap.get(`${day}:${pInfo.period}`) || null
      if (!entry || !mergeAdjacent) {
        cells.push({
          day,
          period: pInfo.period,
          colspan: 1,
          entry,
          entriesInSpan: entry ? [entry] : [],
          coveredPeriods: [pInfo.period],
          canSplit: false,
          canMerge: false,
        })
        i += 1
        continue
      }

      let span = 1
      const covered = [pInfo.period]
      const spanEntries = [entry]
      while (i + span < periods.length) {
        const prevP = periods[i + span - 1]
        const nextP = periods[i + span]
        // Never merge across Period 5 (lunch break) or non-consecutive periods
        if (nextP.period === 5 || prevP.period === 5 || nextP.period !== prevP.period + 1) break
        const nextEntry = entryMap.get(`${day}:${nextP.period}`)
        if (!isSameSession(entry, nextEntry)) break
        // Respect explicit user split breaks
        if (breakSet.has(makeSplitBreakKey(entry.group_id, entry.subject_id, day, prevP.period))) break
        covered.push(nextP.period)
        spanEntries.push(nextEntry)
        span += 1
      }

      cells.push({
        day,
        period: pInfo.period,
        colspan: span,
        entry,
        entriesInSpan: spanEntries,
        coveredPeriods: covered,
        canSplit: span > 1,
        canMerge: false,
        canMergeLeft: false,
        canMergeRight: false,
      })
      i += span
    }

    // Mark cells that can be merged with an immediate matching neighbor (same day, not crossing Period 5)
    for (let idx = 0; idx < cells.length; idx += 1) {
      const cur = cells[idx]
      if (!cur.entry) continue
      const prev = idx > 0 ? cells[idx - 1] : null
      const next = idx < cells.length - 1 ? cells[idx + 1] : null
      const curStart = cur.coveredPeriods[0]
      const curEnd = cur.coveredPeriods[cur.coveredPeriods.length - 1]

      const canMergePrev =
        Boolean(prev?.entry) &&
        isSameSession(cur.entry, prev.entry) &&
        prev.coveredPeriods[prev.coveredPeriods.length - 1] === curStart - 1 &&
        curStart !== 6 // P4 -> P6 crosses lunch P5

      const canMergeNext =
        Boolean(next?.entry) &&
        isSameSession(cur.entry, next.entry) &&
        next.coveredPeriods[0] === curEnd + 1 &&
        curEnd !== 4 // P4 -> P6 crosses lunch P5

      cur.canMergeLeft = canMergePrev
      cur.canMergeRight = canMergeNext
      cur.canMerge = canMergePrev || canMergeNext
    }

    return { day, cells }
  })

  return { periods, rows }
}

/**
 * Build the formal 2-column Thai educational subject summary (รหัสวิชา | ชื่อวิชา | ท | ป | น | ช)
 * matching official vocational college / university timetable sheets, with totals on the bottom-right row.
 */
export function buildFormalEntitySummary(entityEntries = [], subjectsDataset = []) {
  const subjectById = new Map(
    (subjectsDataset || []).map((s) => [String(s.subject_id ?? '').trim(), s]),
  )

  const map = new Map()
  for (const e of entityEntries || []) {
    const sid = String(e.subject_id ?? '').trim()
    if (!sid) continue
    if (!map.has(sid)) {
      const sub = subjectById.get(sid)
      const theory = sub ? Number(sub.theory) || 0 : 0
      const practice = sub ? Number(sub.practice) || 0 : 0
      const credit = sub ? Number(sub.credit) || 0 : 0
      map.set(sid, {
        subject_id: sid,
        subject_name: String(sub?.subject_name ?? e.subject_name ?? sid).trim(),
        hasMeta: Boolean(sub),
        theory,
        practice,
        credit,
        scheduledTheory: 0,
        scheduledPractice: 0,
        scheduledTotal: 0,
      })
    }
    const rec = map.get(sid)
    if (e.sessionType === 'Practice') rec.scheduledPractice += 1
    else rec.scheduledTheory += 1
    rec.scheduledTotal += 1
  }

  const rows = [...map.values()]
    .map((r) => {
      const theory = r.hasMeta ? r.theory : r.scheduledTheory
      const practice = r.hasMeta ? r.practice : r.scheduledPractice
      const credit = r.credit
      const hours = r.hasMeta ? theory + practice || r.scheduledTotal : r.scheduledTotal
      return {
        subject_id: r.subject_id,
        subject_name: r.subject_name,
        theory,
        practice,
        credit,
        hours,
      }
    })
    .sort((a, b) => a.subject_id.localeCompare(b.subject_id))

  const totals = rows.reduce(
    (acc, r) => {
      acc.theory += r.theory
      acc.practice += r.practice
      acc.credit += r.credit
      acc.hours += r.hours
      return acc
    },
    { theory: 0, practice: 0, credit: 0, hours: 0 },
  )

  // Left column holds up to maxPerCol rows; right column holds the rest, always leaving bottom-right cell for "รวม"
  const rowCount = Math.max(8, Math.ceil((rows.length + 1) / 2))
  const leftRows = rows.slice(0, rowCount)
  const rightRows = rows.slice(rowCount)

  return { rows, totals, leftRows, rightRows, rowCount }
}

/**
 * Build left-side formal document header info (title + key/value metadata lines) for Group / Teacher / Room.
 */
export function buildFormalEntityHeader({ entity, mode, datasets = {}, entityEntries = [], meta = {}, isEn = false }) {
  const institution = isEn
    ? meta.institutionEn || meta.institutionTh || ''
    : meta.institutionTh || meta.institutionEn || ''
  const term = isEn ? meta.termEn || meta.termTh || '' : meta.termTh || meta.termEn || ''
  const effectiveDate = isEn
    ? meta.effectiveDateEn || meta.effectiveDateTh || ''
    : meta.effectiveDateTh || meta.effectiveDateEn || ''

  let docTitle = isEn ? 'Student Class Timetable' : 'ตารางเรียนนักเรียน นักศึกษา'
  if (mode === 'teacher') docTitle = isEn ? 'Teacher Timetable' : 'ตารางสอนครูผู้สอน'
  if (mode === 'room') docTitle = isEn ? 'Room Timetable' : 'ตารางการใช้ห้องเรียน'

  const infoRows = [{ label: isEn ? 'Term' : 'ภาคเรียน', value: term }]

  if (mode === 'group') {
    const grp = (datasets.student_group || []).find(
      (g) => String(g.group_id).trim() === String(entity?.id).trim(),
    )
    const advId = String(grp?.advisor ?? '').trim()
    const advObj = (datasets.teacher || []).find((t) => String(t.teacher_id).trim() === advId)
    const advName = advObj ? String(advObj.teacher_name).trim() : advId || '-'

    infoRows.push({
      label: isEn ? 'Group' : 'กลุ่มเรียน',
      value: grp ? `${String(grp.group_id).trim()} ${String(grp.group_name).trim()}` : `${entity?.code || ''} ${entity?.name || ''}`.trim(),
    })
    infoRows.push({
      label: isEn ? 'Advisor' : 'ครูที่ปรึกษา',
      value: advName,
    })
    infoRows.push({
      label: isEn ? 'Students' : 'จำนวน นร.',
      value: grp?.student_count
        ? isEn
          ? `${String(grp.student_count).trim()} students`
          : `${String(grp.student_count).trim()} คน`
        : '-',
    })
  } else if (mode === 'teacher') {
    const teacher = (datasets.teacher || []).find(
      (t) => String(t.teacher_id).trim() === String(entity?.id).trim(),
    )
    infoRows.push({
      label: isEn ? 'Teacher' : 'ครูผู้สอน',
      value: teacher
        ? `${String(teacher.teacher_name).trim()} (${String(teacher.teacher_id).trim()})`
        : `${entity?.name || ''} (${entity?.code || ''})`,
    })
    infoRows.push({
      label: isEn ? 'Role' : 'ตำแหน่ง',
      value: teacher?.role ? String(teacher.role).trim() : entity?.sublabel || 'Teacher',
    })
    infoRows.push({
      label: isEn ? 'Load' : 'ภาระสอน',
      value: isEn ? `${entityEntries.length} periods/week` : `${entityEntries.length} คาบ/สัปดาห์`,
    })
  } else {
    const room = (datasets.room || []).find(
      (r) => String(r.room_id).trim() === String(entity?.id).trim(),
    )
    infoRows.push({
      label: isEn ? 'Room' : 'ห้องเรียน',
      value: room
        ? `${String(room.room_name).trim()} (${String(room.room_id).trim()})`
        : `${entity?.name || ''} (${entity?.code || ''})`,
    })
    infoRows.push({
      label: isEn ? 'Type' : 'ประเภทห้อง',
      value: room?.room_type ? String(room.room_type).trim() : '-',
    })
    infoRows.push({
      label: isEn ? 'Capacity' : 'ความจุ',
      value: room?.capacity
        ? isEn
          ? `${String(room.capacity).trim()} seats`
          : `${String(room.capacity).trim()} ที่นั่ง`
        : '-',
    })
  }

  return { institution, docTitle, effectiveDate, infoRows }
}

/**
 * Format the 3 centered lines of a formal timetable cell:
 * Line 1: subject_id
 * Line 2: subject_name
 * Line 3: teacher_name (or group_name in Teacher view)
 */
export function formatFormalCellLines(entry, mode) {
  if (!entry) return []
  const line1 = entry.subject_id || ''
  const line2 = entry.subject_name || entry.subject_id || ''
  const line3 =
    mode === 'teacher'
      ? entry.group_name || entry.group_id || ''
      : entry.teacher_name || entry.teacher_id || ''
  return [line1, line2, line3]
}

/**
 * Human-friendly bilingual label for filter dropdown values (Room types & Teacher roles).
 */
export function formatFilterOptionLabel(mode, rawValue, isEn = false) {
  const val = String(rawValue ?? '').trim()
  const lower = val.toLowerCase()
  if (mode === 'room') {
    if (lower === 'theory') return isEn ? 'Theory Room' : 'ห้องทฤษฎี'
    if (lower === 'lab') return isEn ? 'Lab Room' : 'ห้องปฏิบัติการ'
  }
  if (mode === 'teacher') {
    if (lower === 'teacher') return isEn ? 'Teacher' : 'ครูผู้สอน'
    if (lower === 'leader') return isEn ? 'Department Leader' : 'หัวหน้าแผนก'
  }
  return val
}

/**
 * Decode a PNG/JPEG base64 data URL into raw base64 string & Uint8Array for ExcelJS / docx.
 */
export function parseImageDataUrl(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return null
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg);base64,(.+)$/i)
  if (!match) return null
  const ext = match[1].toLowerCase() === 'png' ? 'png' : 'jpeg'
  const base64 = match[2]
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return { ext, base64, bytes }
}
