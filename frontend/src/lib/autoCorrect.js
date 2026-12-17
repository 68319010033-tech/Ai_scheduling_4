import { validateDatasets } from './validate.js'

function cloneDatasets(datasets) {
  const copy = {}
  for (const [k, rows] of Object.entries(datasets)) {
    copy[k] = (rows || []).map((row) => ({ ...row }))
  }
  return copy
}

/**
 * Apply a single auto-fixable issue to a cloned datasets object.
 */
export function applyIssueFix(datasets, issue) {
  const next = cloneDatasets(datasets)
  const tableRows = next[issue.table]
  if (!tableRows || issue.row < 0 || issue.row >= tableRows.length) {
    return { datasets: next, logEntry: null }
  }

  const timestamp = new Date().toISOString()

  if (issue.fixType === 'delete_row') {
    const removed = tableRows.splice(issue.row, 1)[0]
    return {
      datasets: next,
      logEntry: {
        timestamp,
        source: 'auto-fix',
        table: issue.table,
        row: issue.row + 1,
        field: '(row)',
        before: JSON.stringify(removed),
        after: '(deleted)',
        reason: issue.code,
      },
    }
  }

  if (issue.suggestedValue !== null && issue.suggestedValue !== undefined) {
    const before = tableRows[issue.row][issue.field] ?? ''
    tableRows[issue.row][issue.field] = String(issue.suggestedValue)
    return {
      datasets: next,
      logEntry: {
        timestamp,
        source: 'auto-fix',
        table: issue.table,
        row: issue.row + 1,
        field: issue.field,
        before: String(before),
        after: String(issue.suggestedValue),
        reason: issue.code,
      },
    }
  }

  return { datasets: next, logEntry: null }
}

/**
 * Safe "Auto-Fix All" guarded execution loop:
 * 1. Primary-key fixes first (clears cascading child FK errors automatically)
 * 2. Standard cell value edits next
 * 3. Row deletions (exact duplicates & blank rows) bottom-up (highest row index first)
 * Re-runs validation after each step to guarantee index integrity.
 */
export function executeSafeAutoFixAll(datasets, maxIterations = 250) {
  let working = cloneDatasets(datasets)
  const logs = []
  let iterations = 0

  while (iterations < maxIterations) {
    iterations += 1
    const report = validateDatasets(working)
    const autoList = report.autoIssues
    if (autoList.length === 0) break

    // Step 1: Primary-key fixes first
    const pkFix = autoList.find((i) => i.fixType === 'pk')
    if (pkFix) {
      const res = applyIssueFix(working, pkFix)
      working = res.datasets
      if (res.logEntry) logs.push(res.logEntry)
      continue
    }

    // Step 2: Standard cell edits next
    const cellFix = autoList.find((i) => i.fixType === 'cell')
    if (cellFix) {
      const res = applyIssueFix(working, cellFix)
      working = res.datasets
      if (res.logEntry) logs.push(res.logEntry)
      continue
    }

    // Step 3: Row deletions bottom-up (highest row index first)
    const deletions = autoList
      .filter((i) => i.fixType === 'delete_row')
      .sort((a, b) => b.row - a.row)

    if (deletions.length > 0) {
      const res = applyIssueFix(working, deletions[0])
      working = res.datasets
      if (res.logEntry) logs.push(res.logEntry)
      continue
    }

    break
  }

  return {
    datasets: working,
    logs,
    fixedCount: logs.length,
  }
}
