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
  return applyToCopy(cloneDatasets(datasets), issue)
}

function applyToCopy(next, issue) {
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
        ...(issue.duplicateOfRow ? { duplicateOfRow: issue.duplicateOfRow } : {}),
        after: '(deleted)',
        reason: issue.code,
      },
    }
  }

  if (
    (issue.fixType === 'trim' || issue.fixType === 'replace') &&
    issue.suggestedValue !== null &&
    issue.suggestedValue !== undefined
  ) {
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
export function executeSafeAutoFixAll(datasets, limit = Infinity) {
  const working = cloneDatasets(datasets)
  const { autoIssues } = validateDatasets(working)
  // Validation already compares trimmed rows. Process the entire report once
  // so preview and commit use the same row numbers even for large batches.
  const cellFixes = autoIssues.filter(
    (issue) => issue.fixType === 'trim' || issue.fixType === 'replace',
  )
  const deletions = autoIssues
    .filter((issue) => issue.fixType === 'delete_row')
    .sort((a, b) => b.row - a.row)
  const logs = []
  for (const issue of [...cellFixes, ...deletions]) {
    if (logs.length >= limit) break
    const { logEntry } = applyToCopy(working, issue)
    if (logEntry) logs.push(logEntry)
  }
  return { datasets: working, logs, fixedCount: logs.length }
}
