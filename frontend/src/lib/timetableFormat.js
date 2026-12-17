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

/**
 * Build day rows sorted strictly by DAY_ORDER and numeric period (never CSV row order),
 * with optional horizontal merging of identical adjacent periods.
 */
export function buildGridMatrix(entityEntries, timeslots, mergeAdjacent = true) {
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
          coveredPeriods: [pInfo.period],
        })
        i += 1
        continue
      }

      let span = 1
      const covered = [pInfo.period]
      while (i + span < periods.length) {
        const nextP = periods[i + span]
        // Never merge across Period 5 (lunch break)
        if (nextP.period === 5 || periods[i + span - 1].period === 5) break
        const nextEntry = entryMap.get(`${day}:${nextP.period}`)
        const sameSession =
          nextEntry &&
          nextEntry.subject_id === entry.subject_id &&
          nextEntry.teacher_id === entry.teacher_id &&
          nextEntry.room_id === entry.room_id &&
          nextEntry.group_id === entry.group_id
        if (!sameSession) break
        covered.push(nextP.period)
        span += 1
      }

      cells.push({
        day,
        period: pInfo.period,
        colspan: span,
        entry,
        coveredPeriods: covered,
      })
      i += span
    }
    return { day, cells }
  })

  return { periods, rows }
}
