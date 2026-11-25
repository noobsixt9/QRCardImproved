/*
 * Run with: RUN_DB_TESTS=1 node --test src/modules/admin/admin.integration.test.js
 *
 * The admin Users & Teams actions against the database in DATABASE_URL (a local one only):
 * the last-admin guard, credit adjustments racing each other, manual verifications and a
 * team's plan. It creates throwaway accounts and a team and deletes every one of them at
 * the end. No email is sent. Skipped unless RUN_DB_TESTS=1 is set.
 */
require('dotenv').config()
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')

const enabled = process.env.RUN_DB_TESTS === '1'
const tag = crypto.randomBytes(4).toString('hex')
const made = []

let prisma
let users
let credit
let verification
let teams
let rewards
let profiles

// Every email switch off, so nothing here can send mail.
const QUIET = { contact: false, number_request: false, order: false, payment: false, follow_up: false, summary: false }

async function makeUser(label, role = 'USER', profile = {}) {
  const username = `adt${label}_${tag}`.slice(0, 20)
  const user = await prisma.user.create({
    data: { email: `${username}@qrcard.test`, username, role, is_verified: true, profile: { create: { full_name: `Test ${label}`, notification_prefs: QUIET, ...profile } } },
  })
  made.push(user.id)
  return user
}

const refused = async (promise, status, code) => {
  await assert.rejects(promise, (err) => {
    assert.equal(err.status, status, err.message)
    if (code) assert.equal(err.adminCode, code)
    return true
  })
}

test('admin users, credit, verification and teams against the database', { skip: !enabled && 'set RUN_DB_TESTS=1 to run' }, async (t) => {
  prisma = require('../../config/db')
  users = require('./admin.users')
  credit = require('./admin.credit')
  verification = require('./admin.verification')
  teams = require('./admin.teams')
  rewards = require('../rewards/rewards.service')
  profiles = require('../profile/profile.service')

  t.after(async () => {
    await prisma.user.deleteMany({ where: { id: { in: made } } })
    await prisma.$disconnect()
  })

  const adminA = await makeUser('a', 'ADMIN')
  const adminB = await makeUser('b', 'ADMIN')
  const customer = await makeUser('c', 'USER', { company: 'Acme Nepal Pvt. Ltd.' })

  await t.test('creating a user: sign-up rules, uniqueness and reserved card addresses', async () => {
    const body = { username: `adtnew_${tag}`, email: `adtnew_${tag}@qrcard.test`, password: 'longenough1', role: 'USER' }
    assert.equal(users.createUserSchema.safeParse({ ...body, password: '1234567' }).success, false)
    assert.equal(users.createUserSchema.safeParse({ ...body, username: 'no.dots' }).success, false)
    assert.equal(users.createUserSchema.safeParse({ ...body, role: 'OWNER' }).success, false)
    await refused(users.createUser({ ...body, email: customer.email.toUpperCase() }), 409, 'EMAIL_TAKEN')
    await refused(users.createUser({ ...body, username: customer.username }), 409, 'USERNAME_TAKEN')

    const team = await prisma.team.create({
      data: { name: `Adt Team ${tag}`, slug: `adt-team-${tag}`, owner_id: customer.id, members: { create: { name: 'Invited', email: `adtinv_${tag}@qrcard.test`, status: 'INVITED', card_slug: `adtheld_${tag}` } } },
    })
    await refused(users.createUser({ ...body, username: `adtheld_${tag}` }), 409, 'USERNAME_RESERVED')

    const created = await users.createUser(users.createUserSchema.parse(body))
    made.push(created.id)
    assert.equal(created.role, 'USER')

    // The same team, for the plan change.
    const changed = await teams.changePlan(team.id, 'GROWTH')
    assert.equal(changed.plan, 'GROWTH')
    assert.deepEqual([changed.seats.invited, changed.seats.total], [1, 1])
    await refused(teams.changePlan(team.id, 'GROWTH'), 409, 'SAME_PLAN')
    const notices = await prisma.notification.findMany({ where: { user_id: customer.id, type: 'TEAM' } })
    assert.equal(notices.length, 1)
    const listed = await teams.listTeams({ q: `Adt Team ${tag}` })
    assert.deepEqual([listed.items.length, listed.items[0].plan, listed.items[0].owner.username], [1, 'GROWTH', customer.username])
  })

  await t.test('an admin cannot demote or deactivate themselves', async () => {
    await refused(users.changeAccount(adminA.id, { role: 'USER' }, adminA.id), 400, 'SELF')
    await refused(users.changeAccount(adminA.id, { is_active: false }, adminA.id), 400, 'SELF')
    assert.equal((await prisma.user.findUnique({ where: { id: adminA.id } })).role, 'ADMIN')
  })

  await t.test('the last active admin can never be demoted or deactivated', async () => {
    // Every other admin is switched off inside a transaction that is always rolled back.
    const seen = {}
    await prisma.$transaction(async (tx) => {
      await tx.user.updateMany({ where: { role: 'ADMIN', id: { not: adminB.id } }, data: { is_active: false } })
      for (const [name, change] of [['demote', { role: 'USER' }], ['deactivate', { is_active: false }]]) {
        seen[name] = await users.applyAccountChange(tx, adminB.id, change, adminA.id).then(() => 'allowed', (err) => `${err.status}:${err.adminCode}`)
      }
      await tx.user.update({ where: { id: adminA.id }, data: { is_active: true } })
      seen.withAnother = await users.applyAccountChange(tx, adminB.id, { role: 'USER' }, adminA.id).then((result) => result.user.role)
      throw new Error('ROLLBACK')
    }).catch((err) => { if (err.message !== 'ROLLBACK') throw err })
    assert.deepEqual(seen, { demote: '409:LAST_ADMIN', deactivate: '409:LAST_ADMIN', withAnother: 'USER' })
    assert.equal((await prisma.user.findUnique({ where: { id: adminB.id } })).role, 'ADMIN', 'rolled back')
  })

  await t.test('credit: a deduction never takes the balance below zero, even when two race', async () => {
    await refused(credit.adjustCredit(customer.id, { type: 'DEDUCT', amount: 100, note: 'Nothing to take' }, adminA.id), 409, 'BELOW_ZERO')
    const added = await credit.adjustCredit(customer.id, { type: 'ADD', amount: 50000, note: 'Compensation for delayed order #AB12CD34' }, adminA.id)
    assert.equal(added.balance, 50000)
    await refused(credit.adjustCredit(customer.id, { type: 'ADD', amount: 1000001, note: 'Too much at once' }, adminA.id), 400, 'TOO_LARGE')

    const race = await Promise.allSettled([
      credit.adjustCredit(customer.id, { type: 'DEDUCT', amount: 30000, note: 'Race deduction one' }, adminA.id),
      credit.adjustCredit(customer.id, { type: 'DEDUCT', amount: 30000, note: 'Race deduction two' }, adminB.id),
    ])
    assert.deepEqual(race.map((r) => r.status).sort(), ['fulfilled', 'rejected'])
    assert.equal(race.find((r) => r.status === 'rejected').reason.adminCode, 'BELOW_ZERO')
    assert.equal(await rewards.creditBalance(prisma, customer.id), 20000)

    const many = await Promise.allSettled(Array.from({ length: 8 }, (_, i) =>
      credit.adjustCredit(customer.id, { type: 'DEDUCT', amount: 5000, note: `Wide race ${i}` }, adminA.id)))
    assert.equal(many.filter((r) => r.status === 'fulfilled').length, 4)
    assert.equal(await rewards.creditBalance(prisma, customer.id), 0)

    const ledger = await credit.getCredit(customer.id, { limit: 50 })
    const first = ledger.items[ledger.items.length - 1]
    assert.deepEqual([first.reason, first.amount, first.adjusted_by.username], ['ADMIN', 50000, adminA.username])
    // The customer's own history has the note and never the admin.
    const own = await rewards.getSummary(customer.id)
    assert.equal(own.history.find((row) => row.amount === 50000).note, 'Compensation for delayed order #AB12CD34')
    assert.ok(!JSON.stringify(own).includes(adminA.id) && !JSON.stringify(own).includes(adminA.username))
    assert.equal(await prisma.notification.count({ where: { user_id: customer.id, type: 'PAYMENT' } }), 6)
  })

  await t.test('manual verification: needs a subject, never leaks the note, follows the text, can be revoked', async () => {
    const noCompany = await makeUser('n')
    await refused(verification.grant(noCompany.id, { kind: 'WORK', checked: 'PAN', note: 'PAN 301234567' }, adminA.id), 400, 'SUBJECT_MISSING')
    await refused(verification.grant(customer.id, { kind: 'STUDENT', checked: 'STUDENT_ID', note: 'ID KU-1' }, adminA.id), 400, 'NOT_STUDENT_PROFILE')

    await prisma.emailVerification.create({ data: { user_id: customer.id, email: 'x@acme.com.np', kind: 'WORK', code_hash: 'aa', expires_at: new Date(Date.now() + 600e3) } })
    const state = await verification.grant(customer.id, { kind: 'WORK', checked: 'PAN', note: 'PAN 301234567' }, adminA.id)
    assert.deepEqual([state.items[0].verified.method, state.items[0].verified.shown, state.items[0].verified.note, state.items[0].verified.granted_by], ['ADMIN', true, 'PAN 301234567', adminA.username])
    assert.equal(await prisma.emailVerification.count({ where: { user_id: customer.id } }), 0, 'the pending email code is cancelled')

    const page = await profiles.getPublicProfile(customer.username)
    assert.deepEqual(Object.keys(page.verification.work).sort(), ['at', 'checked', 'method', 'organisation'])
    const sent = JSON.stringify(page)
    for (const secret of ['301234567', adminA.id, adminA.username]) assert.ok(!sent.includes(secret), secret)

    await prisma.profile.update({ where: { user_id: customer.id }, data: { company: 'Another Company' } })
    assert.equal((await profiles.getPublicProfile(customer.username)).verification.work, undefined)
    assert.equal((await verification.getVerifications(customer.id)).items[0].verified.shown, false)
    await prisma.profile.update({ where: { user_id: customer.id }, data: { company: 'Acme Nepal Pvt. Ltd.' } })

    const after = await verification.revoke(customer.id, 'WORK')
    assert.equal(after.items[0].verified, null)
    assert.ok(after.items[0].revoked_at)
    assert.deepEqual((await profiles.getPublicProfile(customer.username)).verification, {})
    await refused(verification.revoke(customer.id, 'WORK'), 404, 'NOT_VERIFIED')
    const told = await prisma.notification.findMany({ where: { user_id: customer.id, type: 'ACCOUNT' } })
    assert.equal(told.length, 2)
    assert.ok(!JSON.stringify(told).includes('301234567'))
  })
})
