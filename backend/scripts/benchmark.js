#!/usr/bin/env node
/**
 * Reproducible Compute Worker Benchmark Harness (AI60-FINAL)
 * Usage:
 *   npm --prefix backend run benchmark
 *   npm --prefix backend run benchmark -- C:\path\to\DATA_DIR
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { BACKEND_ROOT, loadConfig } from '../src/config.js'
import { parseAndAuditDataset } from '../src/lib/datasetService.js'
import { INPUT_FILES } from '../src/lib/samples.js'
import { validateSchedule } from '../src/lib/validator.js'
import { spawnSolverWorker } from '../src/lib/workerRunner.js'

function loadDatasetFromDir(dirPath) {
  const files = {}
  for (const spec of INPUT_FILES) {
    const full = path.join(dirPath, spec.filename)
    if (!fs.existsSync(full)) {
      throw new Error(`Missing required CSV file: ${full}`)
    }
    files[spec.key] = fs.readFileSync(full, 'utf8')
  }
  const audit = parseAndAuditDataset(files, { autoCleanse: true })
  if (!audit.ok) {
    throw new Error(`Dataset failed audit: ${JSON.stringify(audit.errors)}`)
  }
  return audit
}

function hashAssignments(assignments) {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(assignments || []))
    .digest('hex')
    .slice(0, 12)
}

async function runOne({ dataset, specialRules, strategy = 'agentic', seed = 42, timeLimitSec = 20, optimizeSoft = true, config }) {
  const t0 = performance.now()
  const { result } = await spawnSolverWorker({
    payload: { dataset, specialRules, strategy, seed, timeLimitSec, optimizeSoft },
    config,
  }).promise
  const wallMs = Math.round(performance.now() - t0)
  const validation = validateSchedule(dataset, result.assignments || [], specialRules)
  return { result, wallMs, validation, hash: hashAssignments(result.assignments) }
}

async function main() {
  const config = loadConfig({ dbAdapter: 'memory', nodeEnv: 'benchmark' })
  const dataDir = process.argv[2]
    ? path.resolve(process.argv[2])
    : path.join(BACKEND_ROOT, 'data', 'DATA_A')

  console.log(`# AI60-FINAL Compute Worker Benchmark`)
  console.log(`Dataset Directory: ${dataDir}`)
  const audit = loadDatasetFromDir(dataDir)
  console.log(
    `Entities: ${audit.summary.counts.studentGroups} groups, ${audit.summary.counts.teachers} teachers, ${audit.summary.counts.rooms} rooms, ${audit.summary.counts.registers} regs, ${audit.summary.totalRequiredPeriods} required periods (cleansing items: ${audit.cleansingLog.length})\n`
  )

  const scenarios = [
    { name: 'Baseline (H1-H10 only)', rules: [] },
    { name: 'Pair A+B', rules: ['A', 'B'] },
    { name: 'Pair A+C', rules: ['A', 'C'] },
    { name: 'Pair A+D', rules: ['A', 'D'] },
    { name: 'Pair A+E', rules: ['A', 'E'] },
    { name: 'Pair B+C', rules: ['B', 'C'] },
    { name: 'Pair B+D', rules: ['B', 'D'] },
    { name: 'Pair B+E', rules: ['B', 'E'] },
    { name: 'Pair C+D', rules: ['C', 'D'] },
    { name: 'Pair C+E', rules: ['C', 'E'] },
    { name: 'Pair D+E', rules: ['D', 'E'] },
    { name: 'ALL 5 Stress (A+B+C+D+E)', rules: ['A', 'B', 'C', 'D', 'E'] },
  ]

  console.log('## 1. Full Scenario Matrix (Agentic CP-SAT, seed=42)\n')
  console.log('| Scenario | Rules | Status | Periods | Wall (ms) | JS Validator | Gaps | P10 | Cloud Risk |')
  console.log('|---|---|---|---:|---:|---|---:|---:|---|')

  let allPassed = true
  for (const sc of scenarios) {
    const r = await runOne({ dataset: audit.data, specialRules: sc.rules, strategy: 'agentic', seed: 42, config })
    const pass = r.validation.valid
    if (!pass) allPassed = false
    const risk = r.wallMs > 5000 ? 'WARN (>5s)' : 'LOW'
    console.log(
      `| ${sc.name} | ${sc.rules.join(',') || '-'} | ${r.result.status} | ${r.validation.summary.scheduledPeriods}/${r.validation.summary.requiredPeriods} | ${r.wallMs} | ${pass ? 'PASS (0)' : `FAIL (${r.validation.summary.totalViolations})`} | ${r.validation.kpis.totalStudentIdleGaps} | ${r.validation.kpis.totalPeriod10Classes} | ${risk} |`
    )
  }

  console.log('\n## 2. AI Engine (CP-SAT) vs Greedy Baseline (Same Dataset, Rules A+B+C+D+E, seed=42)\n')
  const greedyCmp = await runOne({
    dataset: audit.data,
    specialRules: ['A', 'B', 'C', 'D', 'E'],
    strategy: 'greedy',
    seed: 42,
    optimizeSoft: false,
    config,
  })
  const aiCmp = await runOne({
    dataset: audit.data,
    specialRules: ['A', 'B', 'C', 'D', 'E'],
    strategy: 'agentic',
    seed: 42,
    config,
  })
  console.log('| Engine | Status | Scheduled | Completion | Violations | Gaps | P10 | Wall (ms) |')
  console.log('|---|---|---:|---:|---:|---:|---:|---:|')
  for (const [label, r] of [
    ['Greedy Baseline', greedyCmp],
    ['OR-Tools CP-SAT (Agentic)', aiCmp],
  ]) {
    console.log(
      `| ${label} | ${r.result.status} | ${r.validation.summary.scheduledPeriods}/${r.validation.summary.requiredPeriods} | ${r.validation.summary.completionPct}% | ${r.validation.summary.totalViolations} | ${r.validation.kpis.totalStudentIdleGaps} | ${r.validation.kpis.totalPeriod10Classes} | ${r.wallMs} |`
    )
  }

  console.log('\n## 3. Seed Determinism, Diversity & Fast Infeasibility Checks\n')
  const det1 = await runOne({ dataset: audit.data, specialRules: ['A', 'E'], seed: 1, config })
  const det2 = await runOne({ dataset: audit.data, specialRules: ['A', 'E'], seed: 1, config })
  const div42 = await runOne({ dataset: audit.data, specialRules: ['A', 'E'], seed: 42, config })
  const deterministic = det1.hash === det2.hash && det1.validation.valid
  const diverse = det1.hash !== div42.hash && div42.validation.valid

  // Synthesize mathematically infeasible dataset (shrink all rooms below largest student_count)
  const badDataset = JSON.parse(JSON.stringify(audit.data))
  badDataset.rooms.forEach((rm) => {
    rm.capacity = 10
  })
  const inf = await runOne({ dataset: badDataset, specialRules: ['A', 'E'], seed: 1, config })
  const fastInf = inf.result.status === 'INFEASIBLE' && inf.wallMs < 1500 && inf.result.diagnostics.length > 0

  console.log(`- **Determinism (seed=1 twice):** ${deterministic ? 'PASS' : 'FAIL'} (hash1=${det1.hash}, hash2=${det2.hash})`)
  console.log(`- **Diversity (seed=1 vs seed=42):** ${diverse ? 'PASS' : 'FAIL'} (seed1=${det1.hash}, seed42=${div42.hash})`)
  console.log(`- **Fast Infeasibility Pre-Check:** ${fastInf ? 'PASS' : 'FAIL'} (status=${inf.result.status}, wall=${inf.wallMs}ms, diagnostics=${inf.result.diagnostics.length})`)

  if (!allPassed || !deterministic || !diverse || !fastInf) {
    process.exitCode = 1
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
