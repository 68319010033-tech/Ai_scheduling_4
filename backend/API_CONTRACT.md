# AI Scheduling 4 — Backend API Contract

Single source of truth for frontend integration.  
Base URL (local dev): `http://localhost:4000`  
Base URL (Render): `https://<your-service>.onrender.com`  
Postman / Insomnia / Thunder Client 1-click import: `backend/postman_collection.json`

---

## Global Conventions

- **Auth:** HTTP-only cookies `ai4_access` (2h) + `ai4_refresh` (7d). Every authenticated fetch from a browser MUST include `credentials: 'include'`. Optional `Authorization: Bearer <token>` is also accepted for API tools.
- **Tracing Header:** Every response includes `X-Request-Id`. Clients may pass their own `X-Request-Id` header to correlate logs.
- **Google OAuth Popup Header:** Every response sets `Cross-Origin-Opener-Policy: same-origin-allow-popups`.
- **Ownership Isolation:** Every authenticated resource (`datasets`, `jobs`, `schedules`, `benchmarks`) strictly checks `ownerId === req.user.id` and returns `403 FORBIDDEN` on cross-account access.
- **Optimistic Concurrency:** Mutating dataset/schedule endpoints require `expectedVersion` and return `409 VERSION_CONFLICT` on mismatch.
- **Standard Error Envelope:**
  ```json
  {
    "error": {
      "code": "ERROR_CODE",
      "message": "Human-readable explanation",
      "details": null,
      "requestId": "uuid"
    }
  }
  ```

---

## 1. Health

### `GET /api/health` *(Public)*
**Response `200`:**
```json
{
  "ok": true,
  "service": "ai-scheduling-4-backend",
  "adapter": "firebase",
  "timestamp": "2026-12-17T03:00:00.000Z"
}
```

---

## 2. Authentication (`/api/auth`)

### `GET /api/auth/config` *(Public)*
Returns runtime auth capabilities for UI buttons.
```json
{
  "googleEnabled": true,
  "googleClientId": "your-google-client-id.apps.googleusercontent.com",
  "passwordResetEnabled": true,
  "cookieSameSite": "lax",
  "accessTtlSec": 7200,
  "refreshTtlSec": 604800
}
```

### `POST /api/auth/register` *(Public)*
**Body:** `{ "email": "user@example.com", "password": "min8chars", "name": "Optional Name" }`  
**Response `201`:** Sets `ai4_access` + `ai4_refresh` cookies, returns `{ "user": { "id", "email", "name", "authProvider", "createdAt" } }`.  
**Errors:** `400 INVALID_EMAIL`, `400 INVALID_PASSWORD`, `409 EMAIL_TAKEN`.

### `POST /api/auth/login` *(Public)*
**Body:** `{ "email": "user@example.com", "password": "..." }`  
**Response `200`:** Sets cookies, returns `{ "user": { ... } }`.  
**Errors:** `400 MISSING_CREDENTIALS`, `401 INVALID_CREDENTIALS`.

### `POST /api/auth/google` *(Public)*
**Body:** `{ "idToken": "<Google Identity Services JWT>" }` *(also accepts `{ "credential": "..." }`)*.  
**Response `200`:** Links/creates account, sets cookies, returns `{ "user": { ... } }`.  
**Errors:** `400 INVALID_GOOGLE_TOKEN`, `401 INVALID_GOOGLE_TOKEN`, `401 UNVERIFIED_GOOGLE_EMAIL`, `503 GOOGLE_AUTH_DISABLED`.

### `POST /api/auth/refresh` *(Cookie: `ai4_refresh`)*
Rotates and re-issues `ai4_access` + `ai4_refresh` cookies.  
**Response `200`:** `{ "user": { ... } }`.  
**Errors:** `401 MISSING_REFRESH_TOKEN`, `401 INVALID_REFRESH_TOKEN`, `401 TOKEN_REVOKED`.

### `POST /api/auth/logout` *(Public / Cookie)*
Revokes user session (`tokenVersion++`) and clears auth cookies.  
**Response `200`:** `{ "ok": true }`.

### `GET /api/auth/me` *(Cookie Auth)*
**Response `200`:** `{ "user": { "id", "email", "name", "authProvider", "createdAt" } }`.  
**Errors:** `401 UNAUTHORIZED`, `401 INVALID_TOKEN`, `401 TOKEN_REVOKED`.

### `POST /api/auth/forgot-password` *(Public)*
**Body:** `{ "email": "user@example.com" }`  
Sends Brevo reset link (30-min TTL, single-use). Always returns `200` to prevent email enumeration:
```json
{ "ok": true, "message": "If an account exists for that email, a password reset link has been sent." }
```

### `POST /api/auth/reset-password` *(Public)*
**Body:** `{ "token": "<token from email>", "newPassword": "min8chars" }`  
**Response `200`:** `{ "ok": true, "message": "Password updated successfully. Please sign in." }`.  
**Errors:** `400 INVALID_RESET_TOKEN`, `400 INVALID_PASSWORD`.

---

## 3. Datasets, Templates, Cleansing & Samples (`/api/datasets`)

Expected 7 CSV file keys (`files` object accepts either `teacher` or `teacher.csv`):
- `teacher`: `teacher_id,teacher_name,role` (`Teacher|Leader`)
- `room`: `room_id,room_name,room_type,capacity` (`Theory|Lab`, integer > 0)
- `student_group`: `group_id,group_name,student_count,advisor`
- `teach`: `teacher_id,subject_id`
- `timeslot`: `timeslot_id,day,period,start,end` (`Mon..Fri`, `1..10`)
- `register`: `group_id,subject_id`
- `subject`: `subject_id,subject_name,theory,practice,credit`

Permitted auto-cleansing (`autoCleanse: true`, default): trims leading/trailing whitespace and removes exact duplicate rows after trimming, logging every change in exact `CLEANSING_LOG_TEMPLATE.csv` format. Missing values, broken FKs, or conflicting keys are NEVER guessed and return blocking `errors` (`422 INVALID_DATASET`).

### `GET /api/datasets/templates` *(Public)*
Returns all 7 input templates + `output_template.csv` + `CLEANSING_LOG_TEMPLATE.csv` plus `excelTemplateUrl`.  
Optional query params:
- `?format=xlsx` *(no `file` param)* -> downloads styled 7-sheet `ai60_input_template.xlsx` ready to fill in Excel and upload back.
- `?file=teacher` (or `output_template`, `cleansing_log_template`, etc.)
- `?file=output_template&format=csv` -> downloads raw UTF-8 `.csv` file.

### `GET /api/datasets/samples` *(Public)*
Returns built-in sample catalog: `small`, `medium`, `large`, `data_a`.
```json
{
  "samples": [
    { "id": "small", "name": "...", "size": "small", "description": "..." },
    { "id": "medium", "name": "...", "size": "medium", "description": "..." },
    { "id": "large", "name": "...", "size": "large", "description": "..." },
    { "id": "data_a", "name": "Official Competition Dataset (DATA_A)", "size": "official", "description": "..." }
  ]
}
```

### `GET /api/datasets/samples/:sampleId` *(Public)*
Query: `?autoCleanse=true|false` (default JSON), or `?format=xlsx` (downloads 7-sheet Excel workbook), or `?format=zip` (downloads 7-CSV ZIP archive).  
Default JSON returns raw 7 CSV strings (`files`) plus live `preview` (`ok`, `summary`, `diagnostics`, `cleansingLog`, `warnings`, `errors`).

### `POST /api/datasets/preview` *(Cookie Auth)*
Dry-run parse, cleansing preview, and bottleneck diagnostics without saving. Accepts **either** `application/json` **or** `multipart/form-data`:
- **JSON Body:** `{ "files": { "teacher": "<csv>", ... }, "autoCleanse": true }`, OR `{ "tables": { "teacher": [ { ... } ], ... } }`, OR `{ "sampleId": "data_a" }`.
- **Multipart (`FormData`):** Attach 7 `.csv` files, **or** 1 multi-sheet `.xlsx` workbook, **or** 1 `.zip` archive (flat or nested folder), **or** 1 `.json` bundle (max 15 MB/file, max 20 files), plus optional text field `autoCleanse=true|false`.  
**Response `200`:** `{ "ok", "autoCleanse", "detectedFormat", "summary", "diagnostics", "cleansingLog", "warnings", "errors" }`.  
*(Possible `detectedFormat`: `"json_csv"`, `"json_tables"`, `"sample"`, `"csv_multipart"`, `"xlsx"`, `"zip"`, `"json_file"`.)*

### `POST /api/datasets/upload` *(Cookie Auth)*
The endpoint accepts drag-and-drop `FormData` or JSON. Upload seven CSVs or one XLSX, ZIP or JSON file.
Optional fields include `mode` (defaults to `commit`), `name`, `description` and `autoCleanse` (defaults to `true` for preview and commit).

- The upload page uses `mode=extract` to receive `200 { "mode": "extract", "detectedFormat": "...", "autoCleanse": false, "files": { "teacher": "<csv>", ... } }`. This mode unpacks the tables without auditing, cleaning or saving a dataset. The validation page handles edits and previews.
- When `mode=preview`: returns `200 { "ok", "mode": "preview", "detectedFormat", "summary", "diagnostics", "cleansingLog", "warnings", "errors" }`.
- When `mode=commit`: returns `201 { "mode": "commit", "detectedFormat", "dataset": { ... }, "cleansingLog": [...], "warnings": [...] }`.  
**Errors:** `400 MISSING_FILES`, `400 INVALID_MODE`, `400 UNSUPPORTED_FILE_FORMAT`, `400 INVALID_UPLOAD_FILE`, `400 TOO_MANY_FILES`, `413 PAYLOAD_TOO_LARGE`, `422 INVALID_DATASET`.

### `POST /api/datasets` *(Cookie Auth)*
Import and persist a cleaned dataset (version `1`). Accepts **either** `application/json` (`sampleId`, `files`, or `tables`) **or** `multipart/form-data` (`.csv` × 7, `.xlsx`, `.zip`, `.json`).  
**JSON Body example:**
```json
{
  "name": "DATA_A Semester 1",
  "description": "Official dataset",
  "autoCleanse": true,
  "sampleId": "data_a"
}
```
**Response `201`:** `{ "dataset": { ..., "detectedFormat": "sample" }, "detectedFormat": "sample", "cleansingLog": [...], "warnings": [...] }`.  
**Errors:** `400 MISSING_FILES`, `400 UNSUPPORTED_FILE_FORMAT`, `400 INVALID_UPLOAD_FILE`, `404 SAMPLE_NOT_FOUND`, `413 PAYLOAD_TOO_LARGE`, `422 INVALID_DATASET`.

### `GET /api/datasets` *(Cookie Auth)*
Lists authenticated user's datasets (`?includeDeleted=false`).  
**Response `200`:** `{ "datasets": [...] }`.

### `GET /api/datasets/:id` *(Cookie Auth)*
Query: `?includeRows=true|false` (default `true`).  
**Response `200`:** `{ "dataset": { ..., "cleansingLog", "warnings", "data": { ... } } }`.  
**Errors:** `403 FORBIDDEN`, `404 NOT_FOUND`.

### `PUT /api/datasets/:id` *(Cookie Auth)*
Updates metadata and/or replaces CSV files. Requires `expectedVersion`.  
**Body:** `{ "expectedVersion": 1, "name": "...", "description": "...", "files": { ... }, "autoCleanse": true }`  
**Response `200`:** `{ "dataset": { ..., "version": 2 }, "cleansingLog", "warnings" }`.  
**Errors:** `400 MISSING_EXPECTED_VERSION`, `400 INVALID_EXPECTED_VERSION`, `403 FORBIDDEN`, `409 VERSION_CONFLICT`, `422 INVALID_DATASET`.

### `DELETE /api/datasets/:id` *(Cookie Auth)*
Soft-deletes dataset (preserves snapshots for existing schedules).  
**Response `200`:** `{ "ok": true, "id": "ds_...", "deletedAt": "..." }`.

### `GET /api/datasets/:id/cleansing-log` *(Cookie Auth)*
Query: `?format=json|csv` (default `json`).  
When `format=csv`, downloads exact `CLEANSING_LOG_TEMPLATE.csv` format:
`file,row_number,field,original_value,corrected_value,reason`

### `GET /api/datasets/:id/files/:fileKey` *(Cookie Auth)*
Downloads an individual cleaned CSV file (`teacher`, `room`, `student_group`, `teach`, `timeslot`, `register`, `subject`) as `text/csv; charset=utf-8`.

---

## 4. Async Scheduling Jobs (`/api/jobs`)

Strict FIFO worker queue (`MAX_CONCURRENT_JOBS=1`), supporting all 10 hard constraints (`H1–H10`) and **all 5 toggleable special rules (`A`, `B`, `C`, `D`, `E`)**:
- `A`: Room Type Match (`practice > 0` -> Lab, `practice == 0` -> Theory; `HR01` & `ACT01` exempt)
- `B`: Leader Meeting (`role == Leader` cannot teach `Tue` period `8`)
- `C`: Advisor Homeroom (`HR01` taught by group's `advisor` authorized in `teach.csv`)
- `D`: Simultaneous Activity (`ACT01` 2 periods on `Wed` periods `8-9`, same teacher & room)
- `E`: Practical Block (`practice > 0` except `ACT01` -> single contiguous non-lunch block, same day/teacher/room)

### `POST /api/jobs` *(Cookie Auth)*
Optional header: `Idempotency-Key: <unique-client-key>` (returns `200` with `deduplicated: true` on retry).  
**Body:**
```json
{
  "datasetId": "ds_...",
  "specialRules": ["A", "E"],
  "strategy": "agentic",
  "seed": 42,
  "timeLimitSec": 20,
  "optimizeSoft": true,
  "label": "Run #1 (A+E)"
}
```
- `strategy`: `"agentic"` (default, multi-stage CP-SAT + adaptive repair), `"cpsat"`, or `"greedy"` (MRV baseline).
- `seed`: integer `0..2147483647` (default `42`).
- `timeLimitSec`: number `1..120` (default `20`).
- `specialRules`: any subset of `["A", "B", "C", "D", "E"]` (default `[]`).

**Response `202` (or `200` if deduplicated):**
```json
{
  "job": {
    "id": "job_...",
    "status": "queued",
    "progress": { "phase": "queued", "percent": 0, "message": "Waiting in FIFO solve queue" },
    "options": { "seed": 42, "timeLimitSec": 20, "strategy": "agentic", "specialRules": ["A", "E"], "optimizeSoft": true },
    "scheduleId": null,
    "solverStatus": null,
    "validationSummary": null,
    "unscheduled": [],
    "diagnostics": [],
    "agentTrace": [],
    "stats": null
  },
  "deduplicated": false
}
```
**Errors:** `400 MISSING_DATASET_ID`, `400 INVALID_SEED`, `400 INVALID_TIME_LIMIT`, `400 INVALID_STRATEGY`, `400 INVALID_SPECIAL_RULES`, `403 FORBIDDEN`, `404 NOT_FOUND`.

### `GET /api/jobs/queue/status` *(Cookie Auth)*
**Response `200`:**
```json
{
  "queue": {
    "maxConcurrentJobs": 1,
    "activeCount": 1,
    "queuedCount": 0,
    "userRunningCount": 1,
    "userQueuedCount": 0,
    "pendingJobIds": ["job_..."]
  }
}
```

### `GET /api/jobs` *(Cookie Auth)*
Query: `?datasetId=...&status=queued|running|completed|failed|cancelled`  
**Response `200`:** `{ "jobs": [...] }`.

### `GET /api/jobs/:id` *(Cookie Auth)*
Poll until `job.status` is `completed`, `failed`, or `cancelled`. On `completed`, read `job.scheduleId`, `job.validationSummary`, `job.agentTrace`, `job.diagnostics`, and `job.unscheduled`.

### `POST /api/jobs/:id/cancel` *(Cookie Auth)*
Cancels a `queued` or `running` job (`SIGTERM` -> `SIGKILL` after 500 ms).  
**Response `200`:** `{ "job": { ..., "status": "cancelled" } }`.

---

## 5. Schedules, Validation, Manual Edits & Exports (`/api/schedules`)

### `GET /api/schedules` *(Cookie Auth)*
Query: `?datasetId=...`  
**Response `200`:** `{ "schedules": [...] }`.

### `GET /api/schedules/:id` *(Cookie Auth)*
Query params:
- `view`: `list` (default) | `group` | `teacher` | `room` *(non-`list` adds `grids` Mon–Fri × P1–P10)*
- Filters: `groupId`, `teacherId`, `roomId`, `subjectId`, `day`, `period`, `search`

**Response `200`:**
```json
{
  "schedule": { "id", "datasetId", "version", "strategy", "seed", "specialRules", "valid", "validationSummary", "kpis", "undoAvailable" },
  "view": "group",
  "totalAssignments": 518,
  "filteredCount": 37,
  "assignments": [ ... ],
  "grids": [ ... ],
  "validation": { "valid": true, "summary": { ... }, "violationsByRule": { ... }, "unscheduledItems": [], "kpis": { ... } },
  "agentTrace": [ ... ],
  "stats": { ... }
}
```

### `POST /api/schedules/:id/validate` *(Cookie Auth)*
Independently re-validates the schedule in JS. Optional body `{ "specialRules": ["A", "B", "C", "D", "E"] }` checks against a custom rule set without mutating.  
**Response `200`:** `{ "scheduleId", "checkedSpecialRules", "validation" }`.

### `POST /api/schedules/:id/edit` *(Cookie Auth)*
Dry-run preview or transactional manual override (with bounded undo stack `MAX_EDIT_HISTORY = 10`).  
**Body:**
```json
{
  "dryRun": true,
  "expectedVersion": 1,
  "allowInvalid": false,
  "edits": [
    { "op": "update", "index": 0, "timeslot_id": "12", "room_id": "FR03" },
    { "op": "swap", "indexA": 1, "indexB": 2, "swapRooms": false }
  ]
}
```
Supported `op`s: `update` / `move`, `swap`, `add`, `remove`.  
- When `dryRun: true`: returns `200 { "dryRun": true, "wouldBeValid", "applied", "validation" }`.
- When `dryRun: false`: requires `expectedVersion`, returns `200 { "dryRun": false, "schedule", "applied", "validation" }`.  
**Errors:** `400 EMPTY_EDITS`, `400 MISSING_EXPECTED_VERSION`, `400 INVALID_EXPECTED_VERSION`, `403 FORBIDDEN`, `409 VERSION_CONFLICT`, `422 SCHEDULE_CONFLICT`.

### `POST /api/schedules/:id/undo` *(Cookie Auth)*
**Body:** `{ "expectedVersion": 2 }`  
Restores the previous snapshot from `editHistory`, re-validates, increments `version`.  
**Response `200`:** `{ "schedule", "restoredFromVersion": 1, "validation" }`.  
**Errors:** `400 NOTHING_TO_UNDO`, `409 VERSION_CONFLICT`.

### `GET /api/schedules/:id/export` *(Cookie Auth)*
Query params:
- `format`:
  - `csv` *(default)* — **Exact 5-column AI60-FINAL judging format** (`group_id,timeslot_id,subject_id,teacher_id,room_id`, UTF-8, NO extra columns, NO lunch/free rows).
  - `xlsx` — Multi-sheet styled Excel workbook (`Summary & KPIs`, `Master Schedule`, `By Group`, `By Teacher`, `By Room`).
  - `html` — Self-contained A4-landscape printable Thai/EN timetable (Print-to-PDF ready). Supports `&view=group|teacher|room` and `&groupId=` / `&teacherId=` / `&roomId=`.
  - `json` — Complete structured JSON report (`schedule`, `validation`, `agentTrace`, `stats`, `assignments`).

---

## 6. AI vs Baseline Benchmark (`/api/benchmarks`)

### `POST /api/benchmarks/compare` *(Cookie Auth)*
Runs **Greedy Baseline** vs **OR-Tools CP-SAT (Agentic)** on the exact same dataset, `specialRules`, and `seed`, validating both independently.  
**Body:** `{ "datasetId": "ds_...", "specialRules": ["A", "B", "C", "D", "E"], "seed": 42, "timeLimitSec": 15 }`  
**Response `201`:**
```json
{
  "benchmark": {
    "id": "bmk_...",
    "datasetId": "ds_...",
    "seed": 42,
    "specialRules": ["A", "B", "C", "D", "E"],
    "baseline": { "strategy": "greedy", "solverStatus": "PARTIAL", "valid": false, "scheduledPeriods": 501, "requiredPeriods": 518, "completionPct": 96.7, "totalViolations": 5, "solveTimeMs": 28 },
    "aiEngine": { "strategy": "agentic_cpsat", "solverStatus": "OPTIMAL", "valid": true, "scheduledPeriods": 518, "requiredPeriods": 518, "completionPct": 100, "totalViolations": 0, "solveTimeMs": 2400 },
    "comparison": { "additionalPeriodsScheduled": 17, "violationReduction": 5, "completionGainPct": 3.3, "aiAchievedZeroConflicts": true, "baselineAchievedZeroConflicts": false }
  }
}
```

### `GET /api/benchmarks` & `GET /api/benchmarks/:id` *(Cookie Auth)*
List or inspect saved benchmark comparison runs (strictly owner-isolated `403 FORBIDDEN`).
