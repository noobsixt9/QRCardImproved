/*
 * Run with: RUN_DB_TESTS=1 node --test src/modules/cards/cards.integration.test.js
 *
 * Additional cards end to end, against the real app and a local database: a card is a public
 * page at its own address; its address follows every username rule and is unique across
 * accounts, other cards and team card addresses, also when many ask at once; switched off it
 * is a 404 and never the main profile; nobody but its owner can touch it. Everything created
 * is deleted at the end.
 */
const enabled = process.env.RUN_DB_TESTS === '1'
if (enabled) {
  process.env.TRUST_PROXY = '1'
  process.env.RESEND_API_KEY = ''
  process.env.RECAPTCHA_SITE_KEY = ''
  process.env.RECAPTCHA_SECRET_KEY = ''
  process.env.DISABLE_NOTIFICATION_JOB = '1'
}
require('dotenv').config()
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')

const tag = crypto.randomBytes(3).toString('hex')
const BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
const QUIET = { contact: false, number_request: false, order: false, payment: false, follow_up: false, summary: false }

test('additional cards', { skip: !enabled && 'set RUN_DB_TESTS=1 to run' }, async (t) => {
  const prisma = require('../../config/db')
  const app = require('../../app')
  const { signToken } = require('../../utils/jwt')
  const identityStore = require('../../utils/identityStore')
  const rules = require('./card.rules')

  const made = []
  let server
  t.after(async () => {
    await prisma.user.deleteMany({ where: { id: { in: made } } })
    await new Promise((resolve) => server.close(resolve))
    await prisma.$disconnect()
  })
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve) })
  const base = `http://127.0.0.1:${server.address().port}`

  async function makeUser(label, profile = {}) {
    const username = `cd${label}_${tag}`
    const user = await prisma.user.create({
      data: {
        email: `${username}@qrcard.test`, username, role: 'USER', is_active: true, is_verified: true,
        profile: { create: { full_name: `Card ${label}`, job_title: 'Engineer', company: 'Himal Tech', bio: 'Main bio', phone: '9800000001', public_email: `mail.${label}.${tag}@pub.test`, website: 'https://main.example', privacy: { phone: 'request' }, notification_prefs: QUIET, ...profile } },
      },
    })
    made.push(user.id)
    return { id: user.id, username, token: signToken({ id: user.id, username, role: 'USER', token_version: user.token_version }) }
  }
  const A = await makeUser('a')
  const B = await makeUser('b')

  let clients = 0
  async function call(method, path, { token, body } = {}) {
    clients += 1
    const headers = { 'user-agent': BROWSER, 'x-forwarded-for': `10.78.${(clients >> 8) & 255}.${clients & 255}`, 'content-type': 'application/json' }
    if (token) headers.authorization = `Bearer ${token}`
    const res = await fetch(base + path, { method, headers, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) })
    return { status: res.status, json: await res.json().catch(() => null), headers: res.headers }
  }
  const pub = (username) => call('GET', `/api/profile/public/${username}`)
  const name = (stem) => `${stem}_${tag}`
  const newCard = (owner, username, extra = {}) => call('POST', '/api/cards', { token: owner.token, body: { label: 'Second', username, name: 'Card Name', ...extra } })

  let card

  await t.test('the first read makes the primary card: the profile itself', async () => {
    const [one, two] = await Promise.all([call('GET', '/api/cards', { token: A.token }), call('GET', '/api/cards', { token: A.token })])
    assert.deepEqual([one.status, two.status], [200, 200])
    assert.equal(one.headers.get('cache-control'), 'no-store')
    const rows = await prisma.userCard.findMany({ where: { user_id: A.id } })
    assert.equal(rows.length, 1, 'two first visits at once make one primary card')
    const list = (await call('GET', '/api/cards', { token: A.token })).json.data
    assert.deepEqual([list[0].primary, list[0].username, list[0].enabled, list[0].live, list[0].name, list[0].content], [true, A.username, true, true, 'Card a', null])
  })

  await t.test('a new card starts switched off, and its address is a 404 until it is switched on', async () => {
    const res = await newCard(A, name('Photo').toUpperCase(), { title: 'Photographer', accent: '#f59e0b', theme: 'sunrise' })
    assert.equal(res.status, 201, JSON.stringify(res.json))
    card = res.json.data
    assert.deepEqual([card.username, card.primary, card.enabled, card.live, card.scans], [name('photo'), false, false, false, 0])
    const off = await pub(card.username)
    assert.equal(off.status, 404)
    assert.deepEqual(off.json, (await pub(`nobody_${tag}`)).json, 'the same answer as a name nobody has')

    const on = await call('POST', `/api/cards/${card.id}/activate`, { token: A.token })
    assert.equal(on.status, 200)
    assert.equal(on.json.data.find((c) => c.id === card.id).live, true)
  })

  await t.test('the card\'s page: the same key list as the main profile, its own name and look, the profile\'s privacy', async () => {
    const [mainPage, cardPage] = [await pub(A.username), await pub(card.username.toUpperCase())]
    assert.deepEqual([mainPage.status, cardPage.status], [200, 200])
    assert.deepEqual(Object.keys(cardPage.json.data).sort(), Object.keys(mainPage.json.data).sort())
    const data = cardPage.json.data
    assert.deepEqual([data.username, data.full_name, data.job_title, data.company], [card.username, 'Card Name', 'Photographer', null])
    assert.deepEqual([data.appearance.themeId, data.appearance.accent], ['sunrise', '#f59e0b'])
    assert.deepEqual([data.bio, data.website], ['Main bio', 'https://main.example'])
    // On request on the profile: not opened by the card.
    assert.deepEqual([data.phone, data.phone_access], [null, 'request'])
    // Nothing on the card's page names the account behind it.
    assert.equal(JSON.stringify(data).includes(A.username), false)
  })

  await t.test('content overrides: validated, stored clean, and only the caller\'s own links', async () => {
    const mine = await prisma.profileLink.create({ data: { user_id: A.id, title: 'Mine', url: 'https://mine.example', position: 0 } })
    const also = await prisma.profileLink.create({ data: { user_id: A.id, title: 'Also', url: 'https://also.example', position: 1 } })
    const theirs = await prisma.profileLink.create({ data: { user_id: B.id, title: 'Theirs', url: 'https://theirs.example', position: 0 } })
    const res = await call('PATCH', `/api/cards/${card.id}`, { token: A.token, body: { content: { bio: 'Weekend photographer', email: 'Photo@Example.COM', show: { website: false }, link_ids: [mine.id, theirs.id] } } })
    assert.equal(res.status, 200, JSON.stringify(res.json))
    const stored = (await prisma.userCard.findUnique({ where: { id: card.id } })).content
    assert.deepEqual(stored, { bio: 'Weekend photographer', email: 'photo@example.com', show: { website: false }, link_ids: [mine.id] })
    const data = (await pub(card.username)).json.data
    assert.deepEqual([data.bio, data.public_email, data.website], ['Weekend photographer', 'photo@example.com', null])
    assert.deepEqual(data.links.map((l) => l.title), ['Mine'])
    assert.deepEqual((await pub(A.username)).json.data.links.map((l) => l.title), ['Mine', 'Also'])
    assert.ok(also.id)

    for (const body of [{ content: { admin: true } }, { is_active: true }, { user_id: B.id }, { scans: 9 }, { content: { website: 'javascript:alert(1)' } }, { name: 'a\nb' }]) {
      assert.equal((await call('PATCH', `/api/cards/${card.id}`, { token: A.token, body })).status, 400, JSON.stringify(body))
    }
  })

  await t.test('the live preview shows unsaved values and stores nothing', async () => {
    const before = JSON.stringify(await prisma.userCard.findUnique({ where: { id: card.id } }))
    const res = await call('POST', '/api/cards/preview', { token: A.token, body: { name: 'Draft Name', content: { bio: 'Draft bio', show: { links: false } } } })
    assert.equal(res.status, 200, JSON.stringify(res.json))
    assert.deepEqual([res.json.data.full_name, res.json.data.bio, res.json.data.links.length, res.json.data.preview], ['Draft Name', 'Draft bio', 0, true])
    assert.equal(JSON.stringify(await prisma.userCard.findUnique({ where: { id: card.id } })), before)
    assert.equal((await call('POST', '/api/cards/preview', { body: {} })).status, 401)
  })

  await t.test('the address follows every username rule', async () => {
    for (const [username, reason] of [['ab', 'too_short'], ['a'.repeat(21), 'too_long'], ['my-card', 'characters'], ['ａｄｍｉｎ', 'characters'], ['_card', 'underscores'], ['12345', 'digits'], ['admin', 'reserved'], ['adm1n', 'reserved'], ['support_ram', 'reserved'], ['qrcard_help', 'reserved'], ['verify_id', 'reserved'], ['', 'empty']]) {
      const res = await newCard(A, username)
      assert.deepEqual([res.status, res.json.code, res.json.reason], [400, 'USERNAME_INVALID', reason], username)
    }
  })

  await t.test('the address is unique across accounts, other cards and team card addresses, in any letter case', async () => {
    const taken = async (username) => { const res = await newCard(B, username); return [res.status, res.json.code] }
    assert.deepEqual(await taken(A.username.toUpperCase()), [409, 'USERNAME_TAKEN'], 'another account\'s username')
    assert.deepEqual(await taken(B.username), [409, 'USERNAME_TAKEN'], 'the caller\'s own username')
    assert.deepEqual(await taken(card.username.toUpperCase()), [409, 'USERNAME_TAKEN'], 'another card\'s address')

    const team = await prisma.team.create({ data: { name: `Card Team ${tag}`, slug: `card-team-${tag}`, owner_id: A.id } })
    await prisma.teamMember.create({ data: { team_id: team.id, name: 'Invited', email: `inv_${tag}@qrcard.test`, status: 'INVITED', card_slug: name('slug') } })
    assert.deepEqual(await taken(name('SLUG')), [409, 'USERNAME_TAKEN'], 'a team card address')

    // The other way round: a card's address cannot be registered as a username, and the
    // sign-up page's "is it free" check says so.
    const free = await call('GET', `/api/auth/username-available?username=${card.username.toUpperCase()}`)
    assert.equal(free.json.data?.available ?? free.json.available, false, JSON.stringify(free.json))
    assert.equal((await identityStore.usernameAvailability(card.username)).reason, 'taken')
    assert.equal(await identityStore.isCardUsernameHeld(card.username.toUpperCase()), true)
    // The primary card only mirrors its account: it is not a second holder of that name.
    assert.equal(await identityStore.isCardUsernameHeld(A.username), false)

    // Renaming to a taken name is refused; renaming to its own name in another case is not a claim.
    assert.equal((await call('PATCH', `/api/cards/${card.id}`, { token: A.token, body: { username: B.username } })).status, 409)
    assert.equal((await call('PATCH', `/api/cards/${card.id}`, { token: A.token, body: { username: card.username.toUpperCase() } })).status, 200)
    await prisma.team.delete({ where: { id: team.id } })
  })

  await t.test('RACE: many accounts asking for one address at once, cards and sign-ups together: exactly one gets it', async () => {
    const wanted = name('race')
    const users = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => makeUser(`r${n}`)))
    // A sign-up's own claim, as auth.signup.service makes it: the lock, the check, the write.
    const signUp = (n) => prisma.$transaction(async (tx) => {
      await identityStore.lockUsername(tx, wanted)
      const answer = await identityStore.usernameAvailability(wanted, tx)
      if (!answer.available) return 409
      const user = await tx.user.create({ data: { email: `race${n}_${tag}@qrcard.test`, username: wanted, role: 'USER', is_active: true, is_verified: true } })
      made.push(user.id)
      return 201
    })
    const results = await Promise.all([...users.map((user) => newCard(user, wanted).then((res) => res.status)), signUp(1), signUp(2), signUp(3)])
    assert.equal(results.filter((status) => status === 201).length, 1, JSON.stringify(results))
    assert.equal(results.filter((status) => status === 409).length, results.length - 1, JSON.stringify(results))
    const holders = (await prisma.userCard.count({ where: { username: wanted, is_primary: false } })) + (await prisma.user.count({ where: { username: wanted } }))
    assert.equal(holders, 1)
  })

  await t.test('RACE: the card limit holds when many are added at once', async () => {
    const user = await makeUser('lim')
    const results = await Promise.all(Array.from({ length: rules.MAX_CARDS + 5 }, (_, n) => newCard(user, name(`lim${n}`)).then((res) => [res.status, res.json.code])))
    assert.equal(await prisma.userCard.count({ where: { user_id: user.id } }), rules.MAX_CARDS)
    assert.equal(results.filter(([status]) => status === 201).length, rules.MAX_CARDS - 1)
    assert.ok(results.filter(([status]) => status !== 201).every(([status, code]) => status === 400 && code === 'CARD_LIMIT'), JSON.stringify(results))
  })

  await t.test('a card belongs to its owner alone: anyone else gets 404 and changes nothing', async () => {
    const before = JSON.stringify(await prisma.userCard.findUnique({ where: { id: card.id } }))
    for (const [method, path, body] of [
      ['PATCH', `/api/cards/${card.id}`, { label: 'Stolen' }], ['POST', `/api/cards/${card.id}/activate`, { active: false }],
      ['GET', `/api/cards/${card.id}/qr`], ['DELETE', `/api/cards/${card.id}`],
    ]) {
      assert.equal((await call(method, path, { token: B.token, body })).status, 404, `${method} ${path}`)
      assert.equal((await call(method, path, { body })).status, 401, `${method} ${path} signed out`)
    }
    assert.equal(JSON.stringify(await prisma.userCard.findUnique({ where: { id: card.id } })), before)
    assert.equal((await call('GET', '/api/cards', { token: B.token })).json.data.some((c) => c.id === card.id), false)
  })

  await t.test('the primary card cannot be switched off, deleted or given other content here', async () => {
    const primary = (await call('GET', '/api/cards', { token: A.token })).json.data.find((c) => c.primary)
    assert.equal((await call('POST', `/api/cards/${primary.id}/activate`, { token: A.token, body: { active: false } })).status, 400)
    assert.equal((await call('DELETE', `/api/cards/${primary.id}`, { token: A.token })).status, 400)
    assert.equal((await call('PATCH', `/api/cards/${primary.id}`, { token: A.token, body: { username: name('hijack') } })).status, 400)
    assert.equal((await call('PATCH', `/api/cards/${primary.id}`, { token: A.token, body: { label: 'Main' } })).status, 200)
    assert.equal((await pub(A.username)).status, 200)
  })

  await t.test('its own QR codes: the scan address of the card, and a vCard of what its page shows', async () => {
    const res = await call('GET', `/api/cards/${card.id}/qr`, { token: A.token })
    assert.equal(res.status, 200, JSON.stringify(res.json))
    const data = res.json.data
    assert.ok(data.online.url.endsWith(`/s/${card.username}`))
    assert.ok(data.url.endsWith(`/u/${card.username}`))
    assert.ok(data.nfc_url.endsWith(`/n/${card.username}`))
    assert.match(data.online.qr_data_url, /^data:image\/png;base64,/)
    assert.match(data.offline.qr_data_url, /^data:image\/png;base64,/)
    assert.match(data.offline.vcard_content, /FN:Card Name/)
    assert.match(data.offline.vcard_content, /EMAIL:photo@example\.com/)
    // On request on the profile and hidden on the card: neither is in the card's vCard.
    assert.doesNotMatch(data.offline.vcard_content, /9800000001|main\.example/)
    assert.equal(data.offline.vcard_content.includes(A.username), false)
  })

  await t.test('a visit and a shared contact count on the card as well as on the account', async () => {
    const visit = await call('POST', `/api/profile/public/${card.username}/view`, { body: { vid: crypto.randomUUID(), src: 'qr' } })
    assert.deepEqual([visit.status, visit.json.data.counted], [200, true])
    const lead = await call('POST', `/api/contacts/public/${card.username}`, { body: { name: 'Visitor', phone: '9811111111' } })
    assert.equal(lead.status, 201, JSON.stringify(lead.json))
    assert.equal(lead.json.data.user_id, undefined)
    const row = await prisma.userCard.findUnique({ where: { id: card.id } })
    assert.deepEqual([row.scans, row.contacts], [1, 1])
    assert.equal(await prisma.scanEvent.count({ where: { user_id: A.id, event_type: 'SCAN' } }), 1)
    assert.equal(await prisma.contact.count({ where: { user_id: A.id } }), 1)
    const list = (await call('GET', '/api/cards', { token: A.token })).json.data
    assert.deepEqual(list.map((c) => [c.primary, c.scans, c.contacts]), [[true, 1, 1], [false, 1, 1]])
  })

  await t.test('a card\'s address does not sign anyone in', async () => {
    await prisma.user.update({ where: { id: A.id }, data: { password_hash: await require('bcrypt').hash('Right-Password-1', 4) } })
    const login = (email) => call('POST', '/api/auth/login', { body: { email, password: 'Right-Password-1' } })
    assert.equal((await login(A.username)).status, 200, 'the account\'s own username signs in')
    const asCard = await login(card.username)
    const asNobody = await login(`nobody_${tag}`)
    assert.deepEqual([asCard.status, asCard.json], [asNobody.status, asNobody.json], 'a card\'s address answers like a name nobody has')
    assert.ok([400, 401].includes(asCard.status))
  })

  await t.test('switched off: a 404 on every public route, never the main profile in its place', async () => {
    assert.equal((await call('POST', `/api/cards/${card.id}/activate`, { token: A.token, body: { active: false } })).status, 200)
    const unknown = await pub(`nobody_${tag}`)
    const off = await pub(card.username)
    assert.deepEqual([off.status, off.json], [404, unknown.json])
    for (const [method, path, body] of [
      ['POST', `/api/profile/public/${card.username}/view`, { vid: crypto.randomUUID() }],
      ['POST', `/api/contacts/public/${card.username}`, { name: 'Visitor', phone: '9811111112' }],
      ['POST', `/api/profile/public/${card.username}/access-request`, { name: 'Visitor', contact: '9811111112' }],
      ['GET', `/api/queues/public/${card.username}`],
      ['GET', `/api/preview/u/${card.username}`],
    ]) assert.equal((await call(method, path, { body })).status, 404, `${method} ${path}`)
    assert.equal((await prisma.userCard.findUnique({ where: { id: card.id } })).scans, 1)
    // The name is still held while the card exists.
    assert.equal((await newCard(B, card.username)).status, 409)
    assert.equal((await call('POST', `/api/cards/${card.id}/activate`, { token: A.token })).status, 200)
    assert.equal((await pub(card.username)).status, 200)
  })

  await t.test('a private profile, a deactivated account and a card the team switched off take the card with them', async () => {
    await prisma.profile.update({ where: { user_id: A.id }, data: { is_public: false } })
    assert.equal((await pub(card.username)).status, 404)
    assert.equal((await call('GET', '/api/cards', { token: A.token })).json.data.find((c) => c.id === card.id).live, false)
    await prisma.profile.update({ where: { user_id: A.id }, data: { is_public: true } })

    await prisma.user.update({ where: { id: A.id }, data: { is_active: false } })
    assert.equal((await pub(card.username)).status, 404)
    await prisma.user.update({ where: { id: A.id }, data: { is_active: true } })

    const team = await prisma.team.create({ data: { name: `Locked Co ${tag}`, slug: `locked-${tag}`, owner_id: B.id, public_verify: true, locked_fields: { company: true, theme: false, logo: false, disclaimer: false } } })
    const member = await prisma.teamMember.create({ data: { team_id: team.id, user_id: A.id, name: 'Card a', email: `cda_${tag}@qrcard.test`, status: 'ACTIVE', joined_at: new Date(), verify_code: 'ZZZZZ' + crypto.randomBytes(3).toString('hex').toUpperCase().replace(/[^0-9A-F]/g, '0').slice(0, 5) } })
    // A locked company still wins over the card's own; the staff line is for the main card only.
    const branded = (await pub(card.username)).json.data
    assert.equal(branded.company, `Locked Co ${tag}`)
    assert.equal(branded.staff_check, undefined)
    assert.equal((await pub(A.username)).json.data.staff_check.company, `Locked Co ${tag}`)
    await prisma.teamMember.update({ where: { id: member.id }, data: { status: 'DEACTIVATED' } })
    const gone = await pub(card.username)
    assert.deepEqual(gone.json.data, { inactive: true, team: { name: `Locked Co ${tag}` } })
    assert.equal((await call('POST', `/api/contacts/public/${card.username}`, { body: { name: 'Visitor', phone: '9811111113' } })).status, 410)
    await prisma.team.delete({ where: { id: team.id } })
    assert.equal((await pub(card.username)).status, 200)
  })

  await t.test('a deleted card: the page is gone, nothing is kept, and the address is held 90 days for its owner', async () => {
    assert.equal((await call('DELETE', `/api/cards/${card.id}`, { token: A.token })).status, 200)
    assert.equal((await pub(card.username)).status, 404)
    // Nothing of the card is left in the row that holds the address.
    const row = await prisma.userCard.findUnique({ where: { id: card.id } })
    assert.deepEqual([row.name, row.title, row.company, row.is_active, Object.keys(row.content)], ['', null, null, false, ['deleted_at']])
    // It is no card any more: not listed, not counted, not reachable by its id.
    assert.equal((await call('GET', '/api/cards', { token: A.token })).json.data.some((c) => c.id === card.id), false)
    for (const [method, path] of [['PATCH', `/api/cards/${card.id}`], ['POST', `/api/cards/${card.id}/activate`], ['GET', `/api/cards/${card.id}/qr`], ['DELETE', `/api/cards/${card.id}`]]) {
      assert.equal((await call(method, path, { token: A.token, body: method === 'PATCH' ? { label: 'Back' } : undefined })).status, 404, `${method} ${path}`)
    }
    // Held: nobody else can take the address, as a card or as a username.
    assert.equal((await newCard(B, card.username)).status, 409)
    assert.equal((await identityStore.usernameAvailability(card.username)).reason, 'taken')
    // After 90 days it is an ordinary free name.
    const { CARD_HOLD_DAYS } = identityStore
    assert.equal(CARD_HOLD_DAYS, 90)
    const later = new Date(Date.now() + (CARD_HOLD_DAYS + 1) * 86400000)
    assert.equal((await identityStore.cardUsernameHolderIds(card.username, prisma, { now: later })).length, 0)
    assert.equal((await identityStore.cardUsernameHolderIds(card.username, prisma, { now: new Date(Date.now() + (CARD_HOLD_DAYS - 1) * 86400000) })).length, 1)

    // The owner may take it back at any time: that ends the hold, with a fresh, switched-off card.
    const again = await newCard(A, card.username)
    assert.equal(again.status, 201, JSON.stringify(again.json))
    assert.equal(await prisma.userCard.count({ where: { user_id: A.id, username: card.username } }), 1)
    assert.equal((await pub(card.username)).status, 404, 'a new card starts switched off')
    assert.equal((await call('DELETE', `/api/cards/${again.json.data.id}`, { token: A.token })).status, 200)

    // A hold that has run out: someone else can take the address.
    await prisma.userCard.updateMany({ where: { user_id: A.id, username: card.username }, data: { content: { deleted_at: new Date(Date.now() - (CARD_HOLD_DAYS + 1) * 86400000).toISOString() } } })
    const res = await newCard(B, card.username)
    assert.equal(res.status, 201, JSON.stringify(res.json))
  })
})
