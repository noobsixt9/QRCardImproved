const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const identity = require('./identity')
const { newUsernameField, emailField } = require('./identityFields')

const { normalizeUsername, usernameProblem, checkNewUsername, isReservedUsername, skeleton, usernameBase } = identity
const { normalizeEmail, emailIdentityKey, sameMailbox, classifyLoginIdentifier } = identity

const name = (value) => normalizeUsername(value)
const mail = (value) => normalizeEmail(value)

/* ── Usernames: the shape ────────────────────────────────────────────────── */

test('usernames: every letter case is one name, stored in lower case', () => {
  for (const typed of ['admin', 'Admin', 'ADMIN', 'aDmIn']) assert.deepEqual(name(typed), { ok: true, username: 'admin' })
  assert.deepEqual(name('Sita_Sharma99'), { ok: true, username: 'sita_sharma99' })
  assert.equal(checkNewUsername('Aarav_Shrestha').username, 'aarav_shrestha')
})

test('usernames: 3 to 20 characters of a-z, 0-9 and underscore', () => {
  assert.equal(name('ab').reason, 'too_short')
  assert.equal(name('abc').ok, true)
  assert.equal(name('a'.repeat(20)).ok, true)
  assert.equal(name('a'.repeat(21)).reason, 'too_long')
  assert.equal(name('').reason, 'empty')
  for (const value of [undefined, null, 42, {}, ['admin'], true]) assert.equal(name(value).reason, 'empty', String(value))
  for (const value of ['ram-thapa', 'ram.thapa', 'ram thapa', 'ram@thapa', 'ram/thapa', 'ram+thapa', 'ram%20', "ram'--", '<ram>', 'ram\\']) {
    assert.equal(name(value).reason, 'characters', value)
  }
  assert.match(name('ram thapa').message, /letters, numbers, and underscores/)
})

test('usernames: nothing outside ASCII is repaired, it is refused', () => {
  const lookAlikes = {
    'Cyrillic а': 'аdmin', // U+0430
    'Cyrillic о': 'rооt', // U+043E
    'Greek ο': 'supροrt', // U+03BF, U+03C1
    'full-width': 'ａｄｍｉｎ',
    'zero-width joiner': 'ad‍min',
    'zero-width space': 'ad​min',
    'right-to-left override': '‮nimda',
    'left-to-right mark': 'admin‎',
    'combining acute': 'ádmin',
    'precomposed é': 'séte',
    'dotless ı': 'admın',
    'Kelvin sign': 'Kumar',
    'long s': 'teſt',
    'NUL': 'adm\u0000in',
    'tab': 'ad\tmin',
    'newline': 'admin\n',
    'leading space': ' admin',
    'trailing space': 'admin ',
    'no-break space': 'ad min',
    'byte order mark': '﻿admin',
    'Devanagari': 'राम',
    'emoji': 'ram😀',
  }
  for (const [label, value] of Object.entries(lookAlikes)) {
    assert.equal(name(value).reason, 'characters', label)
    assert.equal(usernameProblem(value), 'characters', label)
    assert.equal(newUsernameField.safeParse(value).success, false, label)
  }
  // The two letters whose upper/lower forms cross scripts must not arrive by lower-casing.
  assert.equal('K'.toLowerCase(), 'k')
  assert.equal(name('Kumar').ok, false)
})

/* ── Usernames: new names ────────────────────────────────────────────────── */

test('new usernames: underscores only between letters, and never digits alone', () => {
  for (const value of ['_ram', 'ram_', '_ram_', 'ram__thapa', '___']) assert.equal(usernameProblem(value), 'underscores', value)
  for (const value of ['123', '9800000000', '0000000000000', '2024']) assert.equal(usernameProblem(value), 'digits', value)
  for (const value of ['ram_thapa', 'r_a_m', 'ram2024', '98ram', 'a1b']) assert.equal(usernameProblem(value), null, value)
  // Accounts made under the older rules keep the shape they have.
  for (const value of ['_ram_', 'ram__thapa', '9800000000']) assert.equal(name(value).ok, true, value)
})

test('reserved: authority words, the brand and technical words, in any letter case', () => {
  const words = [
    'admin', 'administrator', 'root', 'superuser', 'sysadmin', 'moderator', 'mod', 'staff', 'support', 'help', 'helpdesk',
    'security', 'official', 'verified', 'system', 'owner', 'team', 'billing', 'payments', 'abuse', 'postmaster', 'webmaster',
    'hostmaster', 'noreply', 'no_reply', 'info', 'contact', 'sales', 'legal', 'privacy', 'terms',
    'qrcard', 'qr_card', 'qrcardnepal',
    'api', 'www', 'mail', 'ftp', 'cdn', 'static', 'assets', 'uploads', 'null', 'undefined', 'true', 'false', 'you',
    'anonymous', 'guest', 'test', 'login', 'register', 'dashboard', 'settings',
  ]
  for (const word of words) {
    assert.equal(usernameProblem(word), 'reserved', word)
    assert.equal(usernameProblem(word.toUpperCase()), 'reserved', word.toUpperCase())
    assert.equal(identity.RESERVED_WORDS.has(word) || isReservedUsername(word), true, word)
  }
  assert.match(checkNewUsername('Admin').message, /not available/)
})

test('reserved: look-alikes of the protected words', () => {
  const blocked = [
    // the whole name reads as the word
    'adm1n', 'admln', 'adm1n1strator', '4dmin', 'aadmin', 'addmin', 'adminn', 'a_d_m_i_n', 'ad_min', 'r00t', 'ro0t', 'rooot',
    'supp0rt', '5upport', 'suport', '0fficial', 'offic1al', 'm0derator', 'secur1ty', 's3curity', 'st4ff', '5taff', 'ver1f1ed',
    'verifi3d', 'qrc4rd', 'qrcard',
    // with digits before or after
    'admin1', 'admin123', '1admin', '007admin', 'support24', 'root1', 'staff2', 'adm1n2', '4dmin5',
    // before or after an underscore
    'admin_ram', 'ram_admin', 'adm1n_ram', 'ram_adm1n', 'admin_2', 'a_d_m_i_n_ram', 'official_ram', 'ram_official',
    'support_nepal', 'nepal_support', 'ncell_staff', 'staff_ncell', 'ram_verified', 'verified_ram', 'security_team',
    'ram_moderator', 'root_user', 'the_admin', 'real_admin_ram',
    // the brand anywhere
    'qrcard_official', 'qrcardhelp', 'qrcardsupport', 'theqrcard', 'the_qr_card', 'qr_card_nepal', 'my_qrc4rd', 'qrcard2',
  ]
  for (const value of blocked) assert.equal(usernameProblem(value), 'reserved', value)
})

test('reserved: ordinary names that merely contain those letters are not refused', () => {
  const allowed = [
    'aarav', 'aarav_shrestha', 'sita_sharma', 'ram_bahadur', 'bishal_thapa', 'pooja_kc', 'anish99', 'kathmandu_cafe',
    'himalaya_treks', 'nabin_tamang', 'dr_sita_maya', 'suman_adhikari', 'everest_bakery', 'momo_ghar', 'tea_house',
    // contain a protected word without a separator
    'badminton', 'adminan', 'sadmina', 'supporter', 'staffan', 'stafford', 'rootless', 'beetroot', 'officially',
    'everestsecurity', 'modnath', 'moderna', 'unverified1x', 'roti', 'rota', 'radmila',
    // words that are only reserved exactly
    'help_nepal', 'team_everest', 'mod_ram', 'info_ktm', 'ram_billing', 'test_ram', 'user_ram', 'sales_ram', 'blog_ram',
  ]
  for (const value of allowed) assert.equal(usernameProblem(value), null, value)
})

test('skeleton: what a name looks like', () => {
  assert.equal(skeleton('Adm1n'), skeleton('admin'))
  assert.equal(skeleton('a_d_m_i_n'), skeleton('admin'))
  assert.equal(skeleton('SUPP0RT'), skeleton('support'))
  assert.equal(skeleton('st4ff'), skeleton('staff'))
  assert.notEqual(skeleton('adminan'), skeleton('admin'))
  assert.equal(skeleton(''), '')
  assert.equal(skeleton(null), '')
})

test('every first path segment of the site and the API is a reserved name', () => {
  const root = path.join(__dirname, '..', '..', '..')
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')
  const segments = new Set()
  const take = (text, pattern) => { for (const match of text.matchAll(pattern)) segments.add(match[1].toLowerCase()) }

  // The site's route tables: every quoted path, and every path a <Route> declares.
  take(read('Frontend/src/config/surface-routes.js'), /["'`]\/([A-Za-z0-9_-]+)/g)
  take(read('Frontend/src/App.jsx'), /path=["'{`]+\/([A-Za-z0-9_-]+)/g)
  // The API: what app.js mounts ("/api/<module>") and the other top-level paths it answers.
  const app = read('Backend/src/app.js')
  take(app, /app\.(?:use|get|post|all)\(\s*["'`]\/([A-Za-z0-9_-]+)/g)
  take(app, /["'`]\/api\/([A-Za-z0-9_-]+)/g)

  assert.ok(segments.size >= 60, `the route tables were read (${segments.size} segments)`)
  for (const expected of ['login', 'register', 'dashboard', 'blog', 'contact', 'api', 'health', 'uploads', 'auth', 'profile', 'teams', 'admin-users']) {
    assert.ok(segments.has(expected), `"${expected}" was found in the route tables`)
  }

  const unreserved = []
  for (const segment of segments) {
    // A username has no hyphen, so "qr-codes" can only be imitated as "qr_codes" or "qrcodes".
    for (const candidate of new Set([segment, segment.replace(/-/g, '_')])) {
      if (!normalizeUsername(candidate).ok) continue // too short, or a hyphen: can never be a username
      if (usernameProblem(candidate) !== 'reserved') unreserved.push(candidate)
    }
  }
  assert.deepEqual(unreserved, [], 'add these route words to RESERVED_WORDS in utils/identity.js')
})

test('generated names: a base that is always lower-case ASCII with single underscores', () => {
  assert.equal(usernameBase('Aarav Shrestha'), 'aarav_shrestha')
  assert.equal(usernameBase('  Dr. Sita-Maya  Gurung-Shrestha ', 16), 'dr_sita_maya_gur')
  assert.equal(usernameBase('सीता'), '')
  assert.equal(usernameBase('José María'), 'jos_mar_a')
  assert.equal(usernameBase('ram__thapa__'), 'ram_thapa')
  assert.equal(usernameBase('abcdefghijklmno pqr'), 'abcdefghijklmno')
  assert.equal(usernameBase('abcdefghijklmn opqr'), 'abcdefghijklmn')
  assert.equal(usernameBase(null), '')
})

/* ── Email addresses ─────────────────────────────────────────────────────── */

test('email: trimmed and lower-cased throughout; a trailing dot on the domain is dropped', () => {
  assert.deepEqual(mail('User@Example.com'), { ok: true, email: 'user@example.com', local: 'user', domain: 'example.com' })
  assert.equal(mail('  Ram.Thapa@GMAIL.COM \n').email, 'ram.thapa@gmail.com')
  assert.equal(mail('ram@example.com.').email, 'ram@example.com')
  assert.equal(mail('RAM+Tag@Sub.Example.CO.UK').email, 'ram+tag@sub.example.co.uk')
  assert.equal(mail('first_last-x@my-company.com.np').email, 'first_last-x@my-company.com.np')
  assert.equal(mail('a@b.co').email, 'a@b.co')
  assert.equal(mail('ram@xn.example.com').ok, true, 'a label that only starts with "xn" is an ordinary name')
})

test('email: shapes that are refused', () => {
  const refused = {
    empty: ['', '   ', '\n', undefined, null, 42, {}, ['a@b.co']],
    format: [
      'plainaddress', 'a@b@c.com', 'a@@b.com', 'ram @example.com', 'ram@exa mple.com', 'ra m@example.com',
      '"ram"@example.com', '"a b"@example.com', 'ram(comment)@example.com', 'ram@example.com(comment)', 'Ram <ram@example.com>',
      '<ram@example.com>', 'ram@example.com, sita@example.com', 'ram@example.com;sita@example.com', 'ram@[192.168.1.1]',
      'ram\\@example.com', 'mailto:ram@example.com',
      // control characters, and the line breaks that inject a header into a message
      'ram@example.com\r\nBcc: victim@example.com', 'ram@example.com\nBcc: x@y.com', 'ram\r\n@example.com', 'ram@exam\0ple.com',
      'ram\t@example.com', 'ram@example.com\u007f', 'ram%0d%0a@example.com\r\nSubject: hi',
    ],
    local: ['@', '@example.com', '.ram@example.com', 'ram.@example.com', 'ra..m@example.com', `${'a'.repeat(65)}@example.com`, "o'brien@example.com", 'ram!@example.com', 'ram#1@example.com', 'ram%40x@example.com', 'ram$@example.com', 'ram&sita@example.com', 'ram=x@example.com', 'ram/x@example.com', 'ram`x@example.com', 'ram{x}@example.com', 'ram|x@example.com', 'ram~@example.com', 'ram*@example.com', 'ram?@example.com', 'ram^@example.com'],
    domain: ['ram@', 'a@b', 'ram@localhost', 'ram@.com', 'ram@example..com', 'ram@-example.com', 'ram@example-.com', 'ram@exa_mple.com', 'ram@192.168.1.1', 'ram@example.c', 'ram@example.123', `ram@${'a'.repeat(64)}.com`, 'ram@example.com..'],
    non_ascii: ['rám@example.com', 'राम@example.com', 'ram@exámple.com', 'ram@пример.рф', 'ram@аpple.com', 'ram@xn--pple-43d.com', 'ram@mail.xn--80ak6aa92e.com', 'ｒａｍ@example.com', 'ram@example.com​', 'ra‍m@example.com', '‮ram@example.com', 'ram@example．com', 'ram @example.com'],
    too_long: [`${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(63)}.com`, `ram@${'a.'.repeat(600)}com`, 'x'.repeat(5000)],
  }
  for (const [reason, values] of Object.entries(refused)) {
    for (const value of values) {
      const result = mail(value)
      assert.equal(result.ok, false, `${reason}: ${String(value).slice(0, 60)}`)
      assert.equal(result.reason, reason, `${String(value).slice(0, 60)} → ${result.reason}`)
      assert.ok(result.message)
      assert.equal(emailIdentityKey(value), '')
      assert.equal(emailField.safeParse(value).success, false)
    }
  }
})

test('email: length limits are the standard ones (64 before the @, 254 in all)', () => {
  assert.equal(mail(`${'a'.repeat(64)}@example.com`).ok, true)
  const domain = `${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(57)}.com` // 189
  assert.equal(mail(`${'a'.repeat(64)}@${domain}`).email.length, 254)
  assert.equal(mail(`${'a'.repeat(64)}@${domain.replace('.com', 'd.com')}`).reason, 'too_long')
})

test('same mailbox: Gmail ignores dots and "+tags", and googlemail.com is gmail.com', () => {
  const spellings = ['ramthapa@gmail.com', 'Ram.Thapa@gmail.com', 'r.a.m.t.h.a.p.a@gmail.com', 'ramthapa+shop@gmail.com', 'ram.thapa+a+b@GMAIL.com', 'ramthapa@googlemail.com', 'Ram.Thapa+x@GoogleMail.com', ' ramthapa@gmail.com. ']
  for (const value of spellings) assert.equal(emailIdentityKey(value), 'ramthapa@gmail.com', value)
  assert.ok(sameMailbox('ram.thapa@gmail.com', 'RAMTHAPA+x@googlemail.com'))
  assert.equal(emailIdentityKey('ramthapa1@gmail.com'), 'ramthapa1@gmail.com')
  assert.ok(!sameMailbox('ramthapa@gmail.com', 'ramthapa1@gmail.com'))
  // Nothing before the "+": never a Gmail name, so it is only itself.
  assert.equal(emailIdentityKey('+x@gmail.com'), '+x@gmail.com')
})

test('same mailbox: for every other domain only the letter case is ignored', () => {
  assert.equal(emailIdentityKey('Ram.Thapa@Company.com.np'), 'ram.thapa@company.com.np')
  for (const [a, b] of [
    ['ram.thapa@outlook.com', 'ramthapa@outlook.com'],
    ['ram+shop@outlook.com', 'ram@outlook.com'],
    ['ram+a@yahoo.com', 'ram+b@yahoo.com'],
    ['ram@company.com.np', 'ram@company.com'],
    ['ram@gmail.com.np', 'r.am@gmail.com.np'],
    ['ram@mail.gmail.com', 'r.am@mail.gmail.com'],
    ['ram@notgmail.com', 'r.am@notgmail.com'],
  ]) {
    assert.ok(!sameMailbox(a, b), `${a} / ${b}`)
  }
  assert.ok(sameMailbox('RAM@Outlook.com', 'ram@outlook.COM'))
  assert.ok(!sameMailbox('', ''), 'two unusable values are never "the same"')
  assert.ok(!sameMailbox('not an address', 'not an address'))
  // The referral self-check alone also drops a "+tag" elsewhere (rewards.rules.js).
  assert.equal(emailIdentityKey('a.b+x@company.com.np', { plusTagsEverywhere: true }), 'a.b@company.com.np')
  assert.equal(emailIdentityKey('a.b+x@company.com.np'), 'a.b+x@company.com.np')
})

/* ── Sign-in ─────────────────────────────────────────────────────────────── */

test('sign-in: an "@" means an address, then a mobile number, then a username', () => {
  assert.deepEqual(classifyLoginIdentifier(' Ram@Example.com '), { kind: 'email', email: 'ram@example.com' })
  assert.deepEqual(classifyLoginIdentifier('9812345678'), { kind: 'phone', phone: '+9779812345678' })
  assert.deepEqual(classifyLoginIdentifier('+977 981-2345678'), { kind: 'phone', phone: '+9779812345678' })
  assert.deepEqual(classifyLoginIdentifier('Aarav_Shrestha'), { kind: 'username', username: 'aarav_shrestha' })
  assert.deepEqual(classifyLoginIdentifier(' admin\n'), { kind: 'username', username: 'admin' }, 'an older reserved name still signs in')
  // Never a username: anything with an "@", and digits alone.
  assert.deepEqual(classifyLoginIdentifier('ram@'), { kind: 'invalid' })
  assert.deepEqual(classifyLoginIdentifier('@ram'), { kind: 'invalid' })
  assert.deepEqual(classifyLoginIdentifier('014123456'), { kind: 'invalid' })
  assert.deepEqual(classifyLoginIdentifier('12345'), { kind: 'invalid' })
  assert.deepEqual(classifyLoginIdentifier('98123456789999'), { kind: 'invalid' })
  for (const value of ['', '   ', 'ra m', 'аdmin', 'ab', undefined, null, {}, 'x'.repeat(2000)]) {
    assert.deepEqual(classifyLoginIdentifier(value), { kind: 'invalid' }, String(value).slice(0, 20))
  }
})

/* ── The request fields ──────────────────────────────────────────────────── */

test('request fields: leave validation in the stored form, or say which rule refused', () => {
  assert.equal(newUsernameField.parse('Sita_Sharma'), 'sita_sharma')
  assert.equal(emailField.parse(' Sita@Example.COM '), 'sita@example.com')
  const reasonOf = (field, value) => field.safeParse(value).error.issues[0].params?.reason
  assert.equal(reasonOf(newUsernameField, 'Admin'), 'reserved')
  assert.equal(reasonOf(newUsernameField, '9800000000'), 'digits')
  assert.equal(reasonOf(newUsernameField, 'ab'), 'too_short')
  assert.equal(reasonOf(emailField, 'ram@пример.рф'), 'non_ascii')
  assert.equal(newUsernameField.safeParse(undefined).error.issues[0].message, 'Username is required')
  assert.equal(emailField.safeParse(undefined).error.issues[0].message, 'Email is required')
  assert.equal(newUsernameField.safeParse({ $ne: null }).success, false)
  assert.equal(emailField.safeParse(['a@b.co']).success, false)
})
