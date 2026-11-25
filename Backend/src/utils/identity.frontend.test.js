/*
 * The sign-up pages keep a small mirror of the username rules (Frontend/src/lib/username-rules.js)
 * so they can speak before anything is sent. This runs that file against the server's own
 * rules (utils/identity.js) on the same values, so the two cannot drift apart.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const identity = require('./identity')

const mirror = () => import(pathToFileURL(path.join(__dirname, '..', '..', '..', 'Frontend', 'src', 'lib', 'username-rules.js')).href)

const VALUES = [
  '', 'a', 'ab', 'abc', 'Aarav', 'aarav_shrestha', 'a'.repeat(20), 'a'.repeat(21), 'ram thapa', 'ram-thapa', 'ram.thapa', 'ram@x',
  'ａｄｍｉｎ', 'аdmin', 'ad‍min', '‮nimda', 'राम', '_ram', 'ram_', 'ram__thapa', '123', '9800000000', '98ram', 'r_a_m',
  'sita_sharma99', ' ram', 'ram\n', 'RAM_THAPA', null, undefined, 42,
]

test('the pages and the server give the same reason for every value (reserved names apart)', async () => {
  const page = await mirror()
  assert.equal(page.USERNAME_MIN, identity.USERNAME_MIN)
  assert.equal(page.USERNAME_MAX, identity.USERNAME_MAX)
  for (const value of VALUES) {
    const server = identity.usernameProblem(value)
    // Reserved names are the server's alone to know: to the page such a name is only a valid shape.
    assert.equal(page.usernameProblem(value), server === 'reserved' ? null : server, JSON.stringify(value))
  }
  for (const word of ['admin', 'support', 'dashboard', 'adm1n', 'qrcard_help']) {
    assert.equal(identity.usernameProblem(word), 'reserved')
    assert.equal(page.usernameProblem(word), null, word)
  }
})

test('what the username box keeps is always a shape the server takes, and never a look-alike turned into ASCII', async () => {
  const page = await mirror()
  for (const typed of ['Aarav_Shrestha', 'RAM THAPA', 'ａｄｍｉｎ', 'аdmin', 'ad‍min', 'राम bahadur', 'x'.repeat(50), 'José', 'ram.thapa-99']) {
    const kept = page.cleanUsernameInput(typed)
    assert.match(kept, /^[a-z0-9_]{0,20}$/, typed)
    if (kept.length >= 3) assert.equal(identity.normalizeUsername(kept).username, kept, typed)
  }
  assert.equal(page.cleanUsernameInput('ａｄｍｉｎ'), '')
  assert.equal(page.cleanEmailInput('  Ram@Example.COM '), identity.normalizeEmail('  Ram@Example.COM ').email)
})

test('every reason the server can give has a sentence on the pages', async () => {
  const page = await mirror()
  for (const reason of Object.keys(identity.USERNAME_MESSAGES)) assert.ok(page.USERNAME_REASONS.includes(reason), `username: ${reason}`)
  for (const reason of Object.keys(identity.EMAIL_MESSAGES)) assert.ok(page.EMAIL_REASONS.includes(reason), `email: ${reason}`)
})
