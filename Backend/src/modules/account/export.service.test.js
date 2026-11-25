/*
 * The export's allow / deny lists against the REAL schema. Adding a model that points at an
 * account, or a column to an exported model, fails here until it is put on a list
 * (export.service.js SECTIONS / EXCLUDED) with the decision written down.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const { Prisma } = require('@prisma/client')
const exporter = require('./export.service')

const models = new Map(Prisma.dmmf.datamodel.models.map((model) => [model.name, model]))
const scalarFields = (name) => models.get(name).fields.filter((field) => field.kind !== 'object').map((field) => field.name)

test('every model tied to an account is exported or excluded with a reason, never both', () => {
  const exported = new Set(exporter.SECTIONS.map((section) => section.model))
  const linked = exporter.accountLinkedModels()
  assert.ok(linked.includes('User') && linked.includes('Contact') && linked.includes('Team') && linked.includes('IdentityChange'))
  for (const name of linked) {
    const isExported = exported.has(name)
    const reason = exporter.EXCLUDED[name]
    assert.ok(isExported || (typeof reason === 'string' && reason.length > 20), `${name} points at an account: add it to SECTIONS, or to EXCLUDED with the reason`)
    assert.ok(!(isExported && reason), `${name} is both exported and excluded`)
  }
  for (const name of [...exported, ...Object.keys(exporter.EXCLUDED)]) assert.ok(models.has(name), `${name} is not a model any more`)
  // Every model with a user_id column specifically (the brief's rule), by name.
  for (const model of models.values()) {
    if (model.fields.some((field) => field.name === 'user_id')) assert.ok(exported.has(model.name) || exporter.EXCLUDED[model.name], `${model.name} has user_id`)
  }
})

test('every column of an exported model is on exactly one list', () => {
  for (const section of exporter.SECTIONS) {
    const columns = scalarFields(section.model)
    const omitted = Object.keys(section.omit || {})
    for (const column of columns) {
      const listed = section.fields.includes(column)
      const left = omitted.includes(column)
      assert.ok(listed || left, `${section.model}.${column}: export it (fields) or leave it out with a reason (omit)`)
      assert.ok(!(listed && left), `${section.model}.${column} is on both lists`)
    }
    for (const column of [...section.fields, ...omitted]) assert.ok(columns.includes(column), `${section.model}.${column} is not a column any more`)
    for (const reason of Object.values(section.omit || {})) assert.ok(typeof reason === 'string' && reason.length > 5)
    assert.equal(new Set(section.fields).size, section.fields.length)
  }
  assert.equal(new Set(exporter.SECTIONS.map((section) => section.key)).size, exporter.SECTIONS.length)
})

test('nothing secret is on an export list', () => {
  const SECRET = /password|hash|secret|token|recovery|otp|code_|_code$|^code$|key$|firebase|visitor|user_agent|provider_response|admin_note|plan_note/i
  const ALLOWED = new Set(['User.password_changed_at', 'User.totp_enabled_at', 'Payment.provider_ref', 'PrintingOrder.coupon_code', 'PlanPurchase.coupon_code', 'User.referral_code'])
  for (const section of exporter.SECTIONS) {
    for (const field of section.fields) {
      if (ALLOWED.has(`${section.model}.${field}`)) continue
      assert.ok(!SECRET.test(field), `${section.model}.${field} looks like a secret or someone else's data`)
    }
  }
  const account = exporter.SECTIONS.find((section) => section.key === 'account')
  for (const never of ['password_hash', 'totp_secret_enc', 'totp_recovery_hashes', 'reset_token', 'token_version', 'firebase_uid', 'email_key']) {
    assert.ok(account.omit[never], `User.${never} must be left out`)
  }
  // Sign-in challenges and attempt counters share a table with the pending email change.
  const changes = exporter.SECTIONS.find((section) => section.key === 'identity_changes')
  assert.deepEqual(changes.where('u'), { user_id: 'u', kind: 'EMAIL' })
  assert.ok(changes.omit.token_hash)
})

test('every section is scoped to the account, and the filename has a fixed shape', () => {
  for (const section of exporter.SECTIONS) {
    const where = section.where('the-account-id')
    assert.ok(Object.values(where).includes('the-account-id'), `${section.key} is not filtered by the account`)
  }
  assert.equal(exporter.exportFilename(new Date('2026-01-31T10:00:00Z')), 'qrcard-data-20260131.json')
  assert.match(exporter.exportFilename(), /^qrcard-data-\d{8}\.json$/)
  assert.equal(exporter.EXPORTS_PER_DAY, 2)
})
