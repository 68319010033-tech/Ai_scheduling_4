import { validateDatasets } from './validate.js'

function cloneDatasets(datasets) {
  const copy = {}
  for (const [k, rows] of Object.entries(datasets)) {
    copy[k] = (rows || []).map((row) => ({ ...row }))
  }
  return copy
}

/**
 * Apply a single Rule-4.2-compliant fix (whitespace trim or exact duplicate/blank row deletion).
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

  if (issue.fixType === 'trim' && issue.suggestedValue !== null && issue.suggestedValue !== undefined) {
    const before = String(tableRows[issue.row][issue.field] ?? '')
    const after = String(issue.suggestedValue)
    tableRows[issue.row][issue.field] = after
    return {
      datasets: next,
      logEntry: {
        timestamp,
        source: 'auto-fix',
        table: issue.table,
        row: issue.row + 1,
        field: issue.field,
        before,
        after,
        reason: issue.code,
      },
    }
  }

  return { datasets: next, logEntry: null }
}

/**
 * Safe "Auto-Fix All" strictly complying with AI60-FINAL Rule 4.2 & 4.3:
 * 1. Trim leading/trailing whitespace first (exposing exact post-trim duplicates)
 * 2. Delete exact duplicates & blank rows bottom-up (highest row index first)
 * Never guesses missing values, never alters IDs/capacities/hours.
 */
export function executeSafeAutoFixAll(datasets, maxIterations = 500) {
  let working = cloneDatasets(datasets)
  const logs = []
  let iterations = 0

  while (iterations < maxIterations) {
    iterations += 1
    const report = validateDatasets(working)
    const autoList = report.autoIssues
    if (autoList.length === 0) break

    // Step 1: Trim whitespace first
    const trimFix = autoList.find((i) => i.fixType === 'trim')
    if (trimFix) {
      const res = applyIssueFix(working, trimFix)
      working = res.datasets
      if (res.logEntry) logs.push(res.logEntry)
      continue
    }

    // Step 2: Bottom-up exact duplicate & blank row deletions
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
