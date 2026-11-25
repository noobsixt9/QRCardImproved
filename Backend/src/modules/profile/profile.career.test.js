/*
 * Run with: node --test src/modules/profile/profile.career.test.js
 * No database is touched: the CV privacy decision and the Open to Work rules are pure.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const { careerSchema, publicCareer, offersCv, cvForViewer, takesCvRequests } = require('./profile.career')
const { readPrivacy } = require('./profile.privacy')
const { accessRequestCreateSchema, updateProfileSchema } = require('./profile.schema')
const { buildPublicProfile } = require('./profile.service')

const CV = 'https://cdn.example/cv/aarav.pdf'
const student = (over = {}) => ({ profile_type: 'STUDENT', cv_url: CV, privacy: null, career: null, ...over })
const request = (over = {}) => ({ kind: 'CV', status: 'APPROVED', ...over })

test('the CV privacy choice defaults to public and unknown values read as public', () => {
  assert.equal(readPrivacy(null).cv, 'public')
  assert.equal(readPrivacy({ privacy: { phone: 'hidden' } }).cv, 'public')
  assert.equal(readPrivacy({ privacy: { cv: 'everyone' } }).cv, 'public')
  assert.equal(readPrivacy({ privacy: { cv: 'request' } }).cv, 'request')
  assert.equal(readPrivacy({ privacy: { cv: 'hidden' } }).cv, 'hidden')
})

test('each CV privacy mode, with and without an approved request', () => {
  const approved = request()
  const cases = [
    // mode, request, link given, cv_access
    ['public', null, true, 'public'],
    ['public', approved, true, 'public'],
    ['request', null, false, 'request'],
    ['request', approved, true, 'granted'],
    ['hidden', null, false, 'hidden'],
    ['hidden', approved, false, 'hidden'],
  ]
  for (const [mode, req, given, access] of cases) {
    const result = cvForViewer(student({ privacy: { cv: mode } }), req)
    assert.equal(result.cv_url, given ? CV : null, `${mode} ${req ? 'with' : 'without'} a request`)
    assert.equal(result.cv_access, access, `${mode} ${req ? 'with' : 'without'} a request`)
  }
})

test('only an approved request for the CV opens it', () => {
  const onRequest = student({ privacy: { cv: 'request' } })
  assert.equal(cvForViewer(onRequest, request({ status: 'PENDING' })).cv_url, null)
  assert.equal(cvForViewer(onRequest, request({ status: 'DENIED' })).cv_url, null)
  // An approved request for the phone number is not a request for the CV.
  assert.equal(cvForViewer(onRequest, request({ kind: 'PHONE' })).cv_url, null)
  assert.equal(cvForViewer(onRequest, {}).cv_url, null)
})

test('who has a CV on offer at all', () => {
  assert.equal(offersCv(student()), true)
  assert.equal(offersCv(student({ cv_url: null })), false)
  assert.equal(offersCv(student({ profile_type: 'BUSINESS' })), false)
  // A Personal profile offers its CV only while it is open to work.
  assert.equal(offersCv(student({ profile_type: 'PERSONAL' })), false)
  assert.equal(offersCv(student({ profile_type: 'PERSONAL', career: { open_to_work: false, roles: ['Designer'] } })), false)
  assert.equal(offersCv(student({ profile_type: 'PERSONAL', career: { open_to_work: true } })), true)
  assert.equal(offersCv({ cv_url: CV, career: { open_to_work: true } }), true)

  assert.deepEqual(cvForViewer(student({ cv_url: null, privacy: { cv: 'request' } }), request()), { cv_url: null, cv_access: null })
  assert.deepEqual(cvForViewer(student({ profile_type: 'BUSINESS' }), request()), { cv_url: null, cv_access: null })

  assert.equal(takesCvRequests(student({ privacy: { cv: 'request' } })), true)
  assert.equal(takesCvRequests(student()), false)
  assert.equal(takesCvRequests(student({ privacy: { cv: 'hidden' } })), false)
  assert.equal(takesCvRequests(student({ cv_url: null, privacy: { cv: 'request' } })), false)
})

test('the public response never carries a CV link that is on request or hidden', async () => {
  const user = { id: 'u1', username: 'aarav' }
  const base = { full_name: 'Aarav Shrestha', ...student() }

  const open = await buildPublicProfile(user, base, [])
  assert.equal(open.cv_url, CV)
  assert.equal(open.cv_access, 'public')

  for (const mode of ['request', 'hidden']) {
    const data = await buildPublicProfile(user, { ...base, privacy: { cv: mode } }, [])
    assert.equal(data.cv_url, null)
    assert.equal(data.cv_access, mode)
    assert.equal(JSON.stringify(data).includes('aarav.pdf'), false)
  }

  // As before, a Business page never shows a CV, and a plain Personal one does not either.
  for (const profile_type of ['BUSINESS', 'PERSONAL']) {
    const data = await buildPublicProfile(user, { ...base, profile_type }, [])
    assert.equal(data.cv_url, null)
    assert.equal(data.cv_access, null)
  }
})

test('career validation: roles are trimmed, de-duplicated and capped', () => {
  const parsed = careerSchema.parse({ open_to_work: true, roles: [' Product Designer ', 'product designer', '', 'UX Researcher'], note: '  Remote or Kathmandu  ' })
  assert.deepEqual(parsed, { open_to_work: true, roles: ['Product Designer', 'UX Researcher'], note: 'Remote or Kathmandu' })
  assert.deepEqual(careerSchema.parse({}), { open_to_work: false, roles: [], note: '' })
  assert.equal(careerSchema.parse(null), null)

  assert.equal(careerSchema.safeParse({ roles: ['a', 'b', 'c', 'd', 'e'] }).success, true)
  assert.equal(careerSchema.safeParse({ roles: ['a', 'b', 'c', 'd', 'e', 'f'] }).success, false)
  assert.equal(careerSchema.safeParse({ roles: ['x'.repeat(40)] }).success, true)
  assert.equal(careerSchema.safeParse({ roles: ['x'.repeat(41)] }).success, false)
  assert.equal(careerSchema.safeParse({ note: 'x'.repeat(120) }).success, true)
  assert.equal(careerSchema.safeParse({ note: 'x'.repeat(121) }).success, false)
  assert.equal(careerSchema.safeParse({ open_to_work: 'yes' }).success, false)
  assert.equal(careerSchema.safeParse({ roles: 'Designer' }).success, false)
  // Keys nobody asked for are dropped.
  assert.deepEqual(Object.keys(careerSchema.parse({ open_to_work: true, salary: '1 lakh' })), ['open_to_work', 'roles', 'note'])

  assert.equal(updateProfileSchema.safeParse({ career: { open_to_work: true, roles: ['Designer'] } }).success, true)
  assert.equal(updateProfileSchema.safeParse({ privacy: { cv: 'request' } }).success, true)
  assert.equal(updateProfileSchema.safeParse({ privacy: { cv: 'friends' } }).success, false)
})

test('Open to Work is public only when switched on, on a Personal or Student profile', () => {
  const career = { open_to_work: true, roles: ['Product Designer'], note: 'Internships welcome' }
  assert.deepEqual(publicCareer({ profile_type: 'STUDENT', career }), career)
  assert.deepEqual(publicCareer({ profile_type: 'PERSONAL', career }), career)
  assert.deepEqual(publicCareer({ career }), career)
  assert.equal(publicCareer({ profile_type: 'BUSINESS', career }), null)
  assert.equal(publicCareer({ profile_type: 'STUDENT', career: { ...career, open_to_work: false } }), null)
  assert.equal(publicCareer({ profile_type: 'STUDENT', career: null }), null)
  assert.equal(publicCareer({ profile_type: 'STUDENT', career: ['x'] }), null)
  // Stored values that were never validated are still cut to size.
  const messy = publicCareer({ career: { open_to_work: true, roles: ['a', 2, ' ', 'b', 'c', 'd', 'e', 'f'], note: 7 } })
  assert.deepEqual(messy, { open_to_work: true, roles: ['a', 'b', 'c', 'd', 'e'], note: '' })
})

test('an access request says what it is for, and is for the phone number unless told otherwise', () => {
  const base = { name: 'Sita', contact: 'sita@example.com' }
  assert.equal(accessRequestCreateSchema.parse(base).kind, 'PHONE')
  assert.equal(accessRequestCreateSchema.parse({ ...base, kind: 'CV' }).kind, 'CV')
  assert.equal(accessRequestCreateSchema.safeParse({ ...base, kind: 'EMAIL' }).success, false)
})
