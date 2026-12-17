import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { CookieJar, startTestServer } from './helpers.js'

describe('Datasets: Templates, Samples (Small/Medium/Large/DATA_A), Cleansing, Version Conflict & Soft Delete', () => {
  let srv
  let jar

  before(async () => {
    srv = await startTestServer()
    jar = new CookieJar(srv.baseUrl)
    await jar.request('POST', '/api/auth/register', {
      body: { email: 'data@loeitech.ac.th', password: 'Password123!', name: 'Data Tester' },
    })
  })

  after(async () => {
    await srv.close()
  })

  it('serves all public templates including exact 5-column output_template.csv', async () => {
    const all = await jar.request('GET', '/api/datasets/templates')
    assert.equal(all.status, 200)
    assert.equal(all.data.templates.length, 9)

    const outCsv = await jar.request('GET', '/api/datasets/templates?file=output_template&format=csv', {
      responseType: 'text',
    })
    assert.equal(outCsv.status, 200)
    assert.equal(outCsv.data.trim(), 'group_id,timeslot_id,subject_id,teacher_id,room_id')
  })

  it('serves small, medium, large, and official DATA_A samples with exact 9 cleansing entries on DATA_A', async () => {
    const list = await jar.request('GET', '/api/datasets/samples')
    assert.equal(list.status, 200)
    assert.deepEqual(
      list.data.samples.map((s) => s.id),
      ['small', 'medium', 'large', 'data_a']
    )

    const dataA = await jar.request('GET', '/api/datasets/samples/data_a')
    assert.equal(dataA.status, 200)
    assert.equal(dataA.data.preview.ok, true)
    assert.equal(dataA.data.preview.summary.counts.teachers, 32)
    assert.equal(dataA.data.preview.summary.counts.rooms, 14)
    assert.equal(dataA.data.preview.summary.counts.studentGroups, 14)
    assert.equal(dataA.data.preview.summary.counts.registers, 210)
    assert.equal(dataA.data.preview.summary.totalRequiredPeriods, 518)
    assert.equal(dataA.data.preview.cleansingLog.length, 9)
    assert.equal(dataA.data.preview.diagnostics.timeslotsWereShuffled, true)
  })

  it('imports DATA_A, downloads exact cleansing_log.csv, enforces 409 version checks, and soft-deletes', async () => {
    const imp = await jar.request('POST', '/api/datasets', {
      body: { sampleId: 'data_a', name: 'DATA_A Official' },
    })
    assert.equal(imp.status, 201)
    assert.equal(imp.data.dataset.version, 1)
    assert.equal(imp.data.cleansingLog.length, 9)
    const dsId = imp.data.dataset.id

    const clogCsv = await jar.request('GET', `/api/datasets/${dsId}/cleansing-log?format=csv`, {
      responseType: 'text',
    })
    assert.equal(clogCsv.status, 200)
    const lines = clogCsv.data.trim().split('\n')
    assert.equal(lines[0], 'file,row_number,field,original_value,corrected_value,reason')
    assert.equal(lines.length, 10) // header + 9 entries

    // Download individual cleaned file
    const cleanTeacher = await jar.request('GET', `/api/datasets/${dsId}/files/teacher`, {
      responseType: 'text',
    })
    assert.equal(cleanTeacher.status, 200)
    assert.equal(cleanTeacher.data.trim().split('\n').length, 33) // header + 32 unique teachers

    // Wrong expectedVersion -> 409 VERSION_CONFLICT
    const conflict = await jar.request('PUT', `/api/datasets/${dsId}`, {
      body: { expectedVersion: 99, name: 'Stale Write' },
    })
    assert.equal(conflict.status, 409)
    assert.equal(conflict.data.error.code, 'VERSION_CONFLICT')

    // Correct expectedVersion -> version increments to 2
    const updated = await jar.request('PUT', `/api/datasets/${dsId}`, {
      body: { expectedVersion: 1, name: 'DATA_A Official v2' },
    })
    assert.equal(updated.status, 200)
    assert.equal(updated.data.dataset.version, 2)

    // Soft-delete
    const del = await jar.request('DELETE', `/api/datasets/${dsId}`)
    assert.equal(del.status, 200)

    const afterDel = await jar.request('GET', `/api/datasets/${dsId}`)
    assert.equal(afterDel.status, 404)
  })

  it('rejects broken foreign keys and missing values without guessing (422 INVALID_DATASET)', async () => {
    const sample = await jar.request('GET', '/api/datasets/samples/small')
    const brokenFiles = {
      ...sample.data.files,
      student_group: 'group_id,group_name,student_count,advisor\nG001,Group 1,30,T999_DOES_NOT_EXIST\n',
    }

    const res = await jar.request('POST', '/api/datasets', {
      body: { name: 'Broken FK', files: brokenFiles },
    })
    assert.equal(res.status, 422)
    assert.equal(res.data.error.code, 'INVALID_DATASET')
    assert.ok(res.data.error.details.errors.some((e) => e.code === 'BROKEN_REFERENCE'))
  })
})
