import { DAY_ORDER } from './schemas'
import { getSortedPeriods } from './mockSolver'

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
  if (mode === 'teacher') {
    return (datasets.teacher || []).map((t) => ({
      id: t.teacher_id,
      code: t.teacher_id,
      name: t.teacher_name,
      sublabel: t.department || '',
      filterGroup: t.department || '',
      metaTh: `อาจารย์ผู้สอน: ${t.teacher_name} (${t.teacher_id}) • แผนก: ${t.department || '-'}`,
      metaEn: `Teacher: ${t.teacher_name} (${t.teacher_id}) • Dept: ${t.department || '-'}`,
    }))
  }
  if (mode === 'room') {
    return (datasets.room || []).map((r) => ({
      id: r.room_id,
      code: r.room_id,
      name: r.room_name,
      sublabel: `${r.room_type} (${r.capacity})`,
      filterGroup: r.room_type || '',
      metaTh: `ห้องเรียน: ${r.room_name} (${r.room_id}) • ประเภท: ${r.room_type} • ความจุ ${r.capacity} ที่นั่ง`,
      metaEn: `Room: ${r.room_name} (${r.room_id}) • Type: ${r.room_type} • Capacity ${r.capacity}`,
    }))
  }
  return (datasets.student_group || []).map((g) => ({
    id: g.group_id,
    code: g.group_id,
    name: g.group_name,
    sublabel: g.advisor || '',
    filterGroup: g.advisor || '',
    metaTh: `กลุ่มเรียน: ${g.group_id} — ${g.group_name} (${g.student_count} คน) • ที่ปรึกษา: ${g.advisor || '-'}`,
    metaEn: `Group: ${g.group_id} — ${g.group_name} (${g.student_count} students) • Advisor: ${g.advisor || '-'}`,
  }))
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
 * Build day rows with optional horizontal merging of identical adjacent periods.
 */
export function buildGridMatrix(entityEntries, timeslots, mergeAdjacent = true) {
  const periods = getSortedPeriods(timeslots)
  const entryMap = new Map()
  for (const e of entityEntries || []) {
    entryMap.set(`${e.day}:${e.period}`, e)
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
        const nextEntry = entryMap.get(`${day}:${nextP.period}`)
        const sameSession =
          nextEntry &&
          nextEntry.subject_id === entry.subject_id &&
          nextEntry.teacher_id === entry.teacher_id &&
          nextEntry.room_id === entry.room_id &&
          nextEntry.group_id === entry.group_id &&
          nextEntry.sessionType === entry.sessionType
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
