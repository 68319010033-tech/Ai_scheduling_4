import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import { CookieJar, pollJob, startTestServer } from './helpers.js'

async function postForm(jar, urlPath, formData) {
  const headers = {}
  const cookieStr = jar._cookieHeader()
  if (cookieStr) headers.Cookie = cookieStr
  const res = await fetch(`${jar.baseUrl}${urlPath}`, {
    method: 'POST',
    headers,
    body: formData,
  })
  jar._storeCookies(res.headers)
  const data = await res.json().catch(() => null)
  return { status: res.status, headers: res.headers, data }
}

describe('Multi-Format Dataset Upload (.xlsx, .zip, .json, multipart multi-CSV) & Templates', () => {
  let srv
  let jar
  let dataASampleFiles

  before(async () => {
    srv = await startTestServer()
    jar = new CookieJar(srv.baseUrl)
    await jar.request('POST', '/api/auth/register', {
      body: { email: 'upload@loeitech.ac.th', password: 'Password123!', name: 'Upload Tester' },
    })

    const sampleRes = await jar.request('GET', '/api/datasets/samples/data_a')
    dataASampleFiles = sampleRes.data.files
  })

  after(async () => {
    await srv.close()
  })

  it('extracts raw CSVs for validation without cleaning, rejecting data issues or saving', async () => {
    const files = { ...dataASampleFiles, teacher: 'teacher_id,teacher_name,role\nT1,A, Teacher \nT1,A, Teacher \nT1,B,Teacher\n,,\n' }
    const form = new FormData()
    form.set('mode', 'extract')
    for (const [key, text] of Object.entries(files)) {
      form.append('files', new Blob([text], { type: 'text/csv' }), `${key}.csv`)
    }
    const before = await jar.request('GET', '/api/datasets')
    const result = await postForm(jar, '/api/datasets/upload', form)
    assert.equal(result.status, 200)
    assert.equal(result.data.detectedFormat, 'csv_multipart')
    assert.equal(result.data.autoCleanse, false)
    assert.deepEqual(result.data.files, files)
    assert.equal(result.data.dataset, undefined)
    const after = await jar.request('GET', '/api/datasets')
    assert.deepEqual(after.data.datasets, before.data.datasets)
  })

  it('keeps blank Excel rows and untrimmed values at their original positions on extraction', async () => {
    const workbook = new ExcelJS.Workbook()
    const sheet = workbook.addWorksheet('teacher')
    sheet.addRow(['teacher_id', 'teacher_name', 'role'])
    sheet.addRow(['T1', 'A', ' Teacher '])
    sheet.getRow(4).values = ['T1', 'A', ' Teacher ']
    const form = new FormData()
    form.set('mode', 'extract')
    form.append('files', new Blob([await workbook.xlsx.writeBuffer()]), 'example.xlsx')
    const result = await postForm(jar, '/api/datasets/upload', form)
    assert.equal(result.status, 200)
    assert.equal(result.data.files.teacher, 'teacher_id,teacher_name,role\nT1,A, Teacher \n,,\nT1,A, Teacher \n')
  })

  it('downloads 7-sheet Excel input template (?format=xlsx) with all required headers', async () => {
    const res = await jar.request('GET', '/api/datasets/templates?format=xlsx', {
      responseType: 'buffer',
    })
    assert.equal(res.status, 200)
    assert.equal(res.data.subarray(0, 2).toString('utf8'), 'PK')

    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(res.data)
    assert.deepEqual(
      wb.worksheets.map((w) => w.name),
      ['teacher', 'room', 'student_group', 'teach', 'timeslot', 'register', 'subject']
    )
  })

  it('downloads DATA_A as .xlsx and uploads it back with exact 9 cleansing entries and 518 periods', async () => {
    const dl = await jar.request('GET', '/api/datasets/samples/data_a?format=xlsx', {
      responseType: 'buffer',
    })
    assert.equal(dl.status, 200)

    // Preview via POST /api/datasets/preview (multipart)
    const previewForm = new FormData()
    previewForm.append('autoCleanse', 'true')
    previewForm.append(
      'file',
      new Blob([dl.data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      'DATA_A.xlsx'
    )
    const prev = await postForm(jar, '/api/datasets/preview', previewForm)
    assert.equal(prev.status, 200)
    assert.equal(prev.data.ok, true)
    assert.equal(prev.data.detectedFormat, 'xlsx')
    assert.equal(prev.data.summary.totalRequiredPeriods, 518)
    assert.equal(prev.data.cleansingLog.length, 9)

    // Commit via POST /api/datasets/upload (multipart)
    const commitForm = new FormData()
    commitForm.append('mode', 'commit')
    commitForm.append('name', 'DATA_A from Excel')
    commitForm.append(
      'file',
      new Blob([dl.data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      'DATA_A.xlsx'
    )
    const up = await postForm(jar, '/api/datasets/upload', commitForm)
    assert.equal(up.status, 201)
    assert.equal(up.data.detectedFormat, 'xlsx')
    assert.equal(up.data.dataset.summary.totalRequiredPeriods, 518)
    assert.equal(up.data.cleansingLog.length, 9)
  })

  it('uploads nested .zip archive (including __MACOSX noise) and solves imported small .zip cleanly', async () => {
    // Download small sample as nested .zip, also inject __MACOSX entry to verify filtering
    const dl = await jar.request('GET', '/api/datasets/samples/small?format=zip', {
      responseType: 'buffer',
    })
    assert.equal(dl.status, 200)

    const zip = await JSZip.loadAsync(dl.data)
    zip.file('__MACOSX/._teacher.csv', 'junk mac resource fork')
    const patchedZipBuf = await zip.generateAsync({ type: 'nodebuffer' })

    const form = new FormData()
    form.append('name', 'Small from ZIP')
    form.append('file', new Blob([patchedZipBuf], { type: 'application/zip' }), 'SMALL_PACKET.zip')

    // Upload directly to existing POST /api/datasets endpoint via multipart
    const imp = await postForm(jar, '/api/datasets', form)
    assert.equal(imp.status, 201)
    assert.equal(imp.data.detectedFormat, 'zip')
    const dsId = imp.data.dataset.id

    // Verify dataset imported from ZIP solves cleanly with 0 violations
    const jobRes = await jar.request('POST', '/api/jobs', {
      body: { datasetId: dsId, specialRules: ['A', 'E'], seed: 42, timeLimitSec: 15 },
    })
    assert.equal(jobRes.status, 202)
    const done = await pollJob(jar, jobRes.data.job.id)
    assert.equal(done.status, 'completed')
    assert.equal(done.validationSummary.totalViolations, 0)
  })

  it('uploads 7 raw .csv files in one multipart/form-data request', async () => {
    const form = new FormData()
    form.append('mode', 'commit')
    form.append('name', 'DATA_A 7x Multipart CSV')
    for (const [key, csvText] of Object.entries(dataASampleFiles)) {
      form.append('files', new Blob([csvText], { type: 'text/csv' }), `${key}.csv`)
    }

    const res = await postForm(jar, '/api/datasets/upload', form)
    assert.equal(res.status, 201)
    assert.equal(res.data.detectedFormat, 'csv_multipart')
    assert.equal(res.data.dataset.summary.totalRequiredPeriods, 518)
    assert.equal(res.data.cleansingLog.length, 9)
  })

  it('supports .json file upload AND JSON body { tables: { ... } } structured arrays', async () => {
    // 1. Upload .json file containing { files: ... }
    const jsonBuf = Buffer.from(JSON.stringify({ files: dataASampleFiles }), 'utf8')
    const form = new FormData()
    form.append('mode', 'preview')
    form.append('file', new Blob([jsonBuf], { type: 'application/json' }), 'data_a_bundle.json')
    const prev = await postForm(jar, '/api/datasets/upload', form)
    assert.equal(prev.status, 200)
    assert.equal(prev.data.ok, true)
    assert.equal(prev.data.detectedFormat, 'json_file')
    assert.equal(prev.data.summary.totalRequiredPeriods, 518)

    // 2. JSON body with { tables: { teacher: [...], ... } }
    const smallDs = await jar.request('POST', '/api/datasets', {
      body: { sampleId: 'small', name: 'Source Small' },
    })
    const fullSmall = await jar.request('GET', `/api/datasets/${smallDs.data.dataset.id}`)
    const tablesRes = await jar.request('POST', '/api/datasets', {
      body: {
        name: 'Small from JSON Tables',
        tables: fullSmall.data.dataset.data,
      },
    })
    assert.equal(tablesRes.status, 201)
    assert.equal(tablesRes.data.detectedFormat, 'json_tables')
    assert.equal(
      tablesRes.data.dataset.summary.totalRequiredPeriods,
      fullSmall.data.dataset.summary.totalRequiredPeriods
    )
  })

  it('rejects unsupported file types (.pdf) and corrupt archives with clear 400 errors', async () => {
    const pdfForm = new FormData()
    pdfForm.append('file', new Blob(['%PDF-1.4 fake'], { type: 'application/pdf' }), 'challenge.pdf')
    const pdfRes = await postForm(jar, '/api/datasets/upload', pdfForm)
    assert.equal(pdfRes.status, 400)
    assert.equal(pdfRes.data.error.code, 'UNSUPPORTED_FILE_FORMAT')

    const badZipForm = new FormData()
    badZipForm.append('file', new Blob(['not a real zip'], { type: 'application/zip' }), 'corrupt.zip')
    const badZipRes = await postForm(jar, '/api/datasets/upload', badZipForm)
    assert.equal(badZipRes.status, 400)
    assert.equal(badZipRes.data.error.code, 'INVALID_UPLOAD_FILE')
  })
})
