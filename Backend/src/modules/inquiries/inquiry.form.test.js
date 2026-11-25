/*
 * Run with: node --test src/modules/inquiries/inquiry.form.test.js
 *
 * Custom inquiry forms: the definition a business may save, what a visitor's submission must
 * be against the published definition (hostile input included), the label snapshot, the
 * notification and the CSV export.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const form = require('./inquiry.form')
const { updateProfileSchema } = require('../profile/profile.schema')
const { inquiryReceived } = require('../notifications/notification.content')
const { buildEmail } = require('../notifications/notification.email')

const EVIL = '<img src=x onerror=alert(1)><script>alert(2)</script>'

const field = (overrides = {}) => ({ id: 'q1', label: 'Preferred Country', type: 'text', required: false, ...overrides })
const definition = (overrides = {}) => ({ enabled: true, title: 'Study Abroad', intro: 'Tell us a little.', submit_label: 'Send', fields: [field()], ...overrides })
const parse = (inquiry_form) => updateProfileSchema.safeParse({ business: { inquiry_form } })
const stored = (inquiry_form) => updateProfileSchema.parse({ business: { inquiry_form } }).business.inquiry_form
const messages = (result) => result.error.errors.map((e) => e.message).join(' | ')

/* ── The definition ──────────────────────────────────────────────────────── */

test('a well-formed form is stored tidy: options only on choice questions, empty extras left out', () => {
  const out = stored(definition({
    title: '  Study   Abroad ',
    fields: [
      field({ id: 'country', type: 'choice', required: true, options: [' Australia ', 'Canada', 'UK'], help: ' Pick one ' }),
      field({ id: 'score', label: 'IELTS/PTE Score', type: 'text', options: ['left', 'over'], help: '' }),
      field({ id: 'first', label: 'First Visit?', type: 'yes_no' }),
    ],
  }))
  assert.deepEqual(out, {
    enabled: true,
    title: 'Study Abroad',
    intro: 'Tell us a little.',
    submit_label: 'Send',
    fields: [
      { id: 'country', label: 'Preferred Country', type: 'choice', required: true, options: ['Australia', 'Canada', 'UK'], help: 'Pick one' },
      { id: 'score', label: 'IELTS/PTE Score', type: 'text', required: false },
      { id: 'first', label: 'First Visit?', type: 'yes_no', required: false },
    ],
  })
})

test('an unused form leaves the business JSON as it was; a drafted one is kept while off', () => {
  const none = updateProfileSchema.parse({ business: {} }).business
  assert.equal('inquiry_form' in none, false)
  assert.equal('inquiry_form' in updateProfileSchema.parse({ business: { inquiry_form: null } }).business, false)
  assert.equal('inquiry_form' in updateProfileSchema.parse({ business: { inquiry_form: { enabled: false, fields: [] } } }).business, false)
  const off = stored(definition({ enabled: false, title: '', intro: '', submit_label: '' }))
  assert.deepEqual(off, { enabled: false, fields: [{ id: 'q1', label: 'Preferred Country', type: 'text', required: false }] })
})

test('every limit of the definition is enforced', () => {
  const cases = [
    [definition({ title: 'x'.repeat(61) }), /form title must be 60/],
    [definition({ intro: 'x'.repeat(201) }), /introduction must be 200/],
    [definition({ submit_label: 'x'.repeat(31) }), /button label must be 30/],
    [definition({ fields: Array.from({ length: 11 }, (_, i) => field({ id: `q${i}` })) }), /up to 10 questions/],
    [definition({ fields: [field({ label: 'x'.repeat(61) })] }), /question must be 60/],
    [definition({ fields: [field({ label: '   ' })] }), /needs its text/],
    [definition({ fields: [field({ help: 'x'.repeat(101) })] }), /hint must be 100/],
    [definition({ fields: [field({ type: 'file' })] }), /question type must be one of/],
    [definition({ fields: [field({ type: 'html' })] }), /question type must be one of/],
    [definition({ fields: [field({ id: 'has space' })] }), /question id/],
    [definition({ fields: [field({ id: '__proto__' })] }), /question id/],
    [definition({ fields: [field({ id: 'x'.repeat(25) })] }), /question id/],
    [definition({ fields: [field({ id: '' })] }), /question id/],
    [definition({ fields: [field(), field({ label: 'Again' })] }), /own id/],
    [definition({ fields: [field({ id: 'A' }), field({ id: 'a' })] }), /own id/],
    [definition({ fields: [field({ type: 'choice', options: ['Only one'] })] }), /at least 2 options/],
    [definition({ fields: [field({ type: 'multi_choice' })] }), /at least 2 options/],
    [definition({ fields: [field({ type: 'choice', options: ['Buy', 'buy'] })] }), /only be listed once/],
    [definition({ fields: [field({ type: 'choice', options: ['Buy', '  '] })] }), /cannot be empty/],
    [definition({ fields: [field({ type: 'choice', options: ['Buy', 'x'.repeat(41)] })] }), /option must be 40/],
    [definition({ fields: [field({ type: 'choice', options: Array.from({ length: 11 }, (_, i) => `Option ${i}`) })] }), /up to 10 options/],
    [definition({ fields: [] }), /at least one question/],
  ]
  for (const [value, pattern] of cases) {
    const result = parse(value)
    assert.equal(result.success, false, JSON.stringify(value).slice(0, 120))
    assert.match(messages(result), pattern)
  }
  // Exactly at the limits is fine.
  assert.equal(parse(definition({
    title: 'x'.repeat(60), intro: 'x'.repeat(200), submit_label: 'x'.repeat(30),
    fields: Array.from({ length: 10 }, (_, i) => field({ id: `q${i}`, label: 'y'.repeat(60), type: 'multi_choice', options: Array.from({ length: 10 }, (_, o) => `${o}`.padEnd(40, 'z')), help: 'h'.repeat(100) })),
  })).success, false, 'ten full questions with ten full options each go over the total size cap')
  assert.equal(parse(definition({
    title: 'x'.repeat(60), intro: 'x'.repeat(200), submit_label: 'x'.repeat(30),
    fields: Array.from({ length: 10 }, (_, i) => field({ id: `q${i}`, label: 'y'.repeat(60), type: 'choice', options: ['Yes please', 'No thanks', 'Maybe later'], help: 'h'.repeat(100) })),
  })).success, true)
})

test('the definition is strict: unknown keys and wrong types are refused', () => {
  for (const value of [
    definition({ redirect_url: 'https://evil.example' }),
    definition({ fields: [field({ html: '<b>x</b>' })] }),
    definition({ fields: [field({ required: 'yes' })] }),
    definition({ fields: [field({ options: 'a,b' })] }),
    definition({ fields: 'none' }),
    definition({ enabled: 'true' }),
    definition({ title: 5 }),
    'a form',
    [],
  ]) {
    assert.equal(parse(value).success, false, JSON.stringify(value).slice(0, 100))
  }
})

test('the owner\'s text is sanitised to plain single lines; markup stays characters', () => {
  const out = stored(definition({
    title: `Ask\u0000 Us\n\tNow`,
    fields: [field({ label: ` ${EVIL} `.slice(0, 58), type: 'choice', options: ['A\r\nB', 'C\u0007D'], help: 'Line\none' })],
  }))
  assert.equal(out.title, 'Ask Us Now')
  assert.deepEqual(out.fields[0].options, ['A B', 'C D'])
  assert.equal(out.fields[0].help, 'Line one')
  assert.ok(out.fields[0].label.startsWith('<img src=x'))
})

/* ── Reading a stored definition ─────────────────────────────────────────── */

test('readForm tolerates anything in the column and uses only well-formed questions', () => {
  for (const business of [null, undefined, 'x', [], {}, { inquiry_form: 'x' }, { inquiry_form: [] }, { inquiry_form: { enabled: true, fields: 'x' } }]) {
    const read = form.readForm(business)
    assert.equal(read.enabled, false)
    assert.deepEqual(read.fields, [])
    assert.equal(read.title, 'Send an Inquiry')
  }
  const read = form.readForm({
    inquiry_form: {
      enabled: true,
      title: '',
      fields: [
        { id: 'ok', label: 'Fine', type: 'text', required: true },
        { id: 'ok', label: 'Same id again', type: 'text' },
        { id: 'bad id', label: 'Bad', type: 'text' },
        { id: 'nolabel', label: '  ', type: 'text' },
        { id: 'type', label: 'Bad type', type: 'script' },
        { id: 'lonely', label: 'One option', type: 'choice', options: ['A'] },
        { id: 'pick', label: 'Pick', type: 'choice', options: ['A', 'B', 'A', 5, ''] },
        null,
        'x',
      ],
    },
  })
  assert.equal(read.enabled, true)
  assert.equal(read.title, 'Send an Inquiry')
  assert.deepEqual(read.fields.map((f) => f.id), ['ok', 'pick'])
  assert.deepEqual(read.fields[1].options, ['A', 'B', '5'])
  // Switched on with nothing usable to ask is not a form.
  assert.equal(form.readForm({ inquiry_form: { enabled: true, fields: [] } }).enabled, false)
  assert.equal(form.readForm({ inquiry_form: { enabled: 'true', fields: [field()] } }).enabled, false)
})

test('only a Business profile with a switched-on form takes inquiries', () => {
  const business = { inquiry_form: definition() }
  assert.equal(form.acceptsInquiries({ profile_type: 'BUSINESS', business }), true)
  assert.equal(form.acceptsInquiries({ profile_type: 'BUSINESS', business: { inquiry_form: definition({ enabled: false }) } }), false)
  for (const profile_type of ['PERSONAL', 'STUDENT', undefined]) assert.equal(form.acceptsInquiries({ profile_type, business }), false)
  assert.equal(form.acceptsInquiries(null), false)
})

/* ── A submission ────────────────────────────────────────────────────────── */

const FORM = form.readForm({
  inquiry_form: {
    enabled: true,
    title: 'Study Abroad',
    fields: [
      { id: 'country', label: 'Preferred Country', type: 'choice', required: true, options: ['Australia', 'Canada', 'UK', 'Other'] },
      { id: 'score', label: 'IELTS/PTE Score', type: 'text' },
      { id: 'about', label: 'Tell Us More', type: 'long_text' },
      { id: 'budget', label: 'Budget (Rs.)', type: 'number' },
      { id: 'intakes', label: 'Intake', type: 'multi_choice', options: ['February', 'July', 'November'] },
      { id: 'visit', label: 'Preferred Date', type: 'date' },
      { id: 'first', label: 'First Visit?', type: 'yes_no', required: true },
    ],
  },
})
const good = (answers = {}, extra = {}) => ({ name: 'Maya Gurung', contact: '9812345678', answers: { country: 'Canada', first: 'yes', ...answers }, ...extra })
const errorOf = (input, key) => {
  const result = form.checkSubmission(FORM, input)
  assert.equal(result.ok, false, `expected a refusal for ${key}`)
  return result.errors[key]?.code
}
const valueOf = (answers, id) => {
  const result = form.checkSubmission(FORM, good(answers))
  assert.equal(result.ok, true, JSON.stringify(result.errors))
  return result.data.answers.find((a) => a.id === id)?.value
}

test('a valid submission is stored as { id, label, value } in the form\'s order', () => {
  const result = form.checkSubmission(FORM, good({ score: ' 7.0 ', budget: '1,500,000', intakes: ['November', 'February'], visit: '2026-12-01', about: 'Line one\r\nLine two', first: false }))
  assert.equal(result.ok, true)
  assert.deepEqual(result.data, {
    name: 'Maya Gurung',
    contact: '9812345678',
    answers: [
      { id: 'country', label: 'Preferred Country', value: 'Canada' },
      { id: 'score', label: 'IELTS/PTE Score', value: '7.0' },
      { id: 'about', label: 'Tell Us More', value: 'Line one\nLine two' },
      { id: 'budget', label: 'Budget (Rs.)', value: 1500000 },
      { id: 'intakes', label: 'Intake', value: ['February', 'November'] },
      { id: 'visit', label: 'Preferred Date', value: '2026-12-01' },
      { id: 'first', label: 'First Visit?', value: false },
    ],
  })
})

test('the name and a phone or email are always required', () => {
  assert.equal(errorOf(good({}, { name: '' }), 'name'), 'required')
  assert.equal(errorOf(good({}, { name: '   ' }), 'name'), 'required')
  assert.equal(errorOf(good({}, { name: undefined }), 'name'), 'required')
  assert.equal(errorOf(good({}, { name: 'x'.repeat(81) }), 'name'), 'too_long')
  assert.equal(errorOf(good({}, { contact: '' }), 'contact'), 'required')
  for (const contact of ['hello', '12345', 'a@b', 'not an email@x', '98123456789012345678', { phone: '9812345678' }, ['9812345678'], `9812345678${EVIL}`]) {
    assert.equal(errorOf(good({}, { contact }), 'contact'), 'contact', JSON.stringify(contact))
  }
  assert.equal(form.checkSubmission(FORM, good({}, { contact: '+977 981-2345678' })).data.contact, '+9779812345678')
  assert.equal(form.checkSubmission(FORM, good({}, { contact: ' Maya@Example.com ' })).data.contact, 'Maya@Example.com')
  assert.equal(form.checkSubmission(FORM, good({}, { contact: '01-4412345' })).data.contact, '014412345')
  for (const input of [null, undefined, 'x', [], 5]) assert.equal(form.checkSubmission(FORM, input).ok, false)
})

test('required questions must be answered; optional ones may be left out', () => {
  assert.equal(errorOf({ name: 'Maya', contact: '9812345678', answers: { first: true } }, 'country'), 'required')
  assert.equal(errorOf({ name: 'Maya', contact: '9812345678', answers: { country: 'UK' } }, 'first'), 'required')
  assert.equal(errorOf({ name: 'Maya', contact: '9812345678' }, 'country'), 'required')
  assert.equal(errorOf(good({ country: '' }), 'country'), 'required')
  assert.equal(errorOf(good({ country: null }), 'country'), 'required')
  // `false` is an answer to a yes/no question, not a blank.
  assert.equal(valueOf({ first: false }, 'first'), false)
  const bare = form.checkSubmission(FORM, good({ score: '', about: '   ', budget: null, intakes: [], visit: undefined }))
  assert.equal(bare.ok, true)
  assert.deepEqual(bare.data.answers.map((a) => a.id), ['country', 'first'])
  // A required text question answered with only control characters is still unanswered.
  const strict = form.readForm({ inquiry_form: { enabled: true, fields: [{ id: 't', label: 'T', type: 'text', required: true }] } })
  assert.equal(form.checkSubmission(strict, { name: 'M', contact: '9812345678', answers: { t: '\u0000\u0001' } }).errors.t.code, 'required')
})

test('unknown question ids are dropped without an error', () => {
  const result = form.checkSubmission(FORM, good({ admin: true, status: 'CLOSED', owner_note: 'hi', __proto__: { x: 1 }, constructor: 'x', q99: EVIL }))
  assert.equal(result.ok, true)
  assert.deepEqual(result.data.answers.map((a) => a.id), ['country', 'first'])
  assert.ok(!JSON.stringify(result.data).includes('onerror'))
})

test('text answers: capped, single line for text, line breaks kept for long text, HTML stays text', () => {
  assert.equal(valueOf({ score: 'x'.repeat(200) }, 'score').length, 200)
  assert.equal(errorOf(good({ score: 'x'.repeat(201) }), 'score'), 'too_long')
  assert.equal(valueOf({ about: 'x'.repeat(1000) }, 'about').length, 1000)
  assert.equal(errorOf(good({ about: 'x'.repeat(1001) }), 'about'), 'too_long')
  assert.equal(valueOf({ score: 'a\nb\tc\u0000d' }, 'score'), 'a b c d')
  assert.equal(valueOf({ about: 'a\r\n\r\n\r\n\r\nb\u0000c' }, 'about'), 'a\n\nb c')
  // Markup is kept exactly as typed: it is data, shown as text everywhere.
  assert.equal(valueOf({ score: EVIL }, 'score'), EVIL)
  assert.equal(valueOf({ about: `${EVIL}\n=HYPERLINK("x")` }, 'about'), `${EVIL}\n=HYPERLINK("x")`)
  assert.equal(valueOf({ score: 42 }, 'score'), '42')
  for (const value of [{ a: 1 }, ['a'], true]) assert.equal(errorOf(good({ score: value }), 'score'), 'invalid', JSON.stringify(value))
})

test('number answers: real numbers in a sane range only', () => {
  assert.equal(valueOf({ budget: 0 }, 'budget'), 0)
  assert.equal(valueOf({ budget: '-12.5' }, 'budget'), -12.5)
  assert.equal(valueOf({ budget: ' 25,00,000 ' }, 'budget'), 2500000)
  assert.equal(valueOf({ budget: 1e12 }, 'budget'), 1e12)
  for (const value of ['abc', '1e5', '0x10', '12abc', '--1', '1.2.3', 'Infinity', 'NaN', true, [5], { n: 5 }, '1'.repeat(40), 1e13, -1e13, Number.MAX_VALUE]) {
    assert.equal(errorOf(good({ budget: value }), 'budget'), 'number', String(value).slice(0, 20))
  }
})

test('choice answers must be one of the options; multi-choice a subset of them', () => {
  assert.equal(valueOf({ country: 'Other' }, 'country'), 'Other')
  for (const value of ['Nepal', 'canada', ' Canada', EVIL, ['Canada'], 2, true, { v: 'Canada' }]) {
    assert.equal(errorOf(good({ country: value }), 'country'), 'option', JSON.stringify(value))
  }
  assert.deepEqual(valueOf({ intakes: ['July'] }, 'intakes'), ['July'])
  assert.deepEqual(valueOf({ intakes: ['November', 'July', 'July'] }, 'intakes'), ['July', 'November'])
  for (const value of ['July', ['July', 'May'], [EVIL], [5], [['July']], Array(11).fill('July'), { 0: 'July' }]) {
    assert.equal(errorOf(good({ intakes: value }), 'intakes'), 'option', JSON.stringify(value).slice(0, 40))
  }
})

test('date answers must be real calendar days; yes/no answers must be yes or no', () => {
  assert.equal(valueOf({ visit: '2028-02-29' }, 'visit'), '2028-02-29')
  for (const value of ['2026-02-30', '2027-02-29', '2026-13-01', '2026-00-10', '26-01-01', '2026/01/01', '01-01-2026', 'tomorrow', '1899-12-31', '2101-01-01', '2026-01-01T00:00:00Z', 20260101, EVIL]) {
    assert.equal(errorOf(good({ visit: value }), 'visit'), 'date', String(value))
  }
  assert.equal(form.isRealDate('2026-11-23'), true)
  assert.equal(valueOf({ first: 'no' }, 'first'), false)
  assert.equal(valueOf({ first: true }, 'first'), true)
  for (const value of ['maybe', 'true', 1, 0, ['yes'], 'Yes']) assert.equal(errorOf(good({ first: value }), 'first'), 'yes_no', JSON.stringify(value))
})

test('every problem is reported at once, each under its own question', () => {
  const result = form.checkSubmission(FORM, { name: '', contact: 'x', answers: { country: 'Mars', budget: 'lots', visit: 'soon', score: 'x'.repeat(300) } })
  assert.equal(result.ok, false)
  assert.deepEqual(Object.keys(result.errors).sort(), ['budget', 'contact', 'country', 'first', 'name', 'score', 'visit'])
  for (const problem of Object.values(result.errors)) {
    assert.equal(typeof problem.code, 'string')
    assert.equal(typeof problem.message, 'string')
  }
})

test('the total size of the answers is capped', () => {
  const big = form.readForm({ inquiry_form: { enabled: true, fields: Array.from({ length: 10 }, (_, i) => ({ id: `q${i}`, label: `Question ${i}`, type: 'long_text' })) } })
  const answers = Object.fromEntries(big.fields.map((f) => [f.id, 'x'.repeat(1000)]))
  const result = form.checkSubmission(big, { name: 'Maya', contact: '9812345678', answers })
  assert.equal(result.ok, false)
  assert.equal(result.errors._form.code, 'too_large')
  assert.equal(form.checkSubmission(big, { name: 'Maya', contact: '9812345678', answers: Object.fromEntries(big.fields.slice(0, 7).map((f) => [f.id, 'x'.repeat(1000)])) }).ok, true)
})

test('the label is a snapshot: rewording or removing the question later does not change stored answers', () => {
  const before = form.checkSubmission(FORM, good()).data.answers
  const laterForm = form.readForm({ inquiry_form: { enabled: true, fields: [{ id: 'country', label: 'Where Do You Want to Study?', type: 'choice', options: ['Japan', 'Korea'] }] } })
  // What was stored reads as it did on the day.
  assert.deepEqual(form.readAnswers(JSON.parse(JSON.stringify(before))), [
    { id: 'country', label: 'Preferred Country', value: 'Canada' },
    { id: 'first', label: 'First Visit?', value: true },
  ])
  // A new submission carries the new wording, and the old option is no longer accepted.
  assert.equal(form.checkSubmission(laterForm, { name: 'M', contact: '9812345678', answers: { country: 'Canada' } }).errors.country.code, 'option')
  assert.deepEqual(form.checkSubmission(laterForm, { name: 'M', contact: '9812345678', answers: { country: 'Japan', first: 'yes' } }).data.answers, [
    { id: 'country', label: 'Where Do You Want to Study?', value: 'Japan' },
  ])
})

test('stored answers are read back as plain values only', () => {
  assert.deepEqual(form.readAnswers(null), [])
  assert.deepEqual(form.readAnswers('x'), [])
  assert.deepEqual(form.readAnswers([
    { id: 'a', label: 'A', value: 'text' },
    { id: 'b', label: 'B', value: ['x', 'y'] },
    { id: 'c', label: 'C', value: false },
    { id: 'd', label: 'D', value: 3 },
    { id: 'e', label: 'E', value: { html: '<b>' } },
    { id: 'f', label: 'F', value: [1, 2] },
    { id: 'g', value: 'no label' },
    null,
  ]).map((a) => a.id), ['a', 'b', 'c', 'd'])
  assert.equal(form.answerText(true), 'Yes')
  assert.equal(form.answerText(false), 'No')
  assert.equal(form.answerText(['July', 'November']), 'July, November')
  assert.equal(form.answerText(0), '0')
})

test('the same contact is recognised however it is written', () => {
  assert.equal(form.contactKey('+977 981-2345678'), form.contactKey('9812345678'))
  assert.equal(form.contactKey('Maya@Example.com'), form.contactKey(' maya@example.com'))
  assert.notEqual(form.contactKey('9812345678'), form.contactKey('9812345679'))
})

/* ── The owner's notification ────────────────────────────────────────────── */

test('the notification names the visitor, links to the Inquiries tab and lists every answer for the email', () => {
  const inquiry = { id: 'i1', name: `Maya ${EVIL}`, contact: '9812345678', answers: [{ id: 'country', label: 'Preferred Country', value: 'Canada' }, { id: 'first', label: 'First Visit?', value: true }, { id: 'in', label: 'Intake', value: ['July', 'November'] }] }
  const note = inquiryReceived(inquiry, 'Study Abroad')
  assert.equal(note.type, 'INQUIRY')
  assert.equal(note.link, '/requests?tab=inquiries')
  assert.match(note.title, /Sent an Inquiry$/)
  assert.match(note.body, /^Preferred Country: Canada \(and 2 more\)/)
  assert.deepEqual(note.email.rows.slice(1), [['Their contact', '9812345678'], ['Preferred Country', 'Canada'], ['First Visit?', 'Yes'], ['Intake', 'July, November']])
  assert.equal(inquiryReceived({ id: 'i2', name: '', contact: 'a@b.co', answers: [] }).title, 'Someone Sent an Inquiry')

  const email = buildEmail({ type: 'INQUIRY', title: note.title, body: note.body, link: note.link }, note.email)
  assert.equal(email.subject, 'New Inquiry From Your QRCard Page')
  assert.ok(email.html.includes('Preferred Country') && email.html.includes('July, November'))
  assert.ok(!email.html.includes('<img') && !email.html.includes('<script'))
  assert.ok(!email.subject.includes('Maya'))
})

/* ── CSV ─────────────────────────────────────────────────────────────────── */

test('the CSV has one column per question label, a BOM, and cells a spreadsheet cannot run', () => {
  const rows = [
    {
      name: 'Maya', contact: '+9779812345678', status: 'NEW', owner_note: '', created_at: '2026-11-23T06:00:00Z',
      answers: [{ id: 'country', label: 'Preferred Country', value: 'Canada' }, { id: 'in', label: 'Intake', value: ['July', 'November'] }, { id: 'first', label: 'First Visit?', value: false }],
    },
    {
      name: '=HYPERLINK("http://evil.example","Click")', contact: '@SUM(A1)', status: 'CONTACTED', owner_note: '-2+3', created_at: '2026-11-22T18:30:00Z',
      // The question was reworded since: its own column.
      answers: [{ id: 'country', label: 'Where To?', value: '+cmd|\' /C calc\'!A0' }, { id: 'about', label: 'Tell Us More', value: 'He said "hi",\nthen left' }],
    },
    { name: 'Hari', contact: 'hari@example.com', status: 'CLOSED', owner_note: null, created_at: 'bad date', answers: 'broken' },
  ]
  const csv = form.inquiriesCsv(rows)
  assert.equal(csv.charCodeAt(0), 0xfeff)
  assert.ok(csv.endsWith('\r\n'))
  const lines = csv.slice(1).split('\r\n')
  assert.equal(lines[0], '"Received (Nepal Time)","Name","Contact","Status","Note","Preferred Country","Intake","First Visit?","Where To?","Tell Us More"')
  assert.equal(lines[1], '"2026-11-23 11:45","Maya","+9779812345678","New","","Canada","July, November","No","",""')
  // Formulas are defused with an apostrophe; quotes are doubled; a line break stays inside its cell.
  assert.ok(csv.includes(`"'=HYPERLINK(""http://evil.example"",""Click"")","'@SUM(A1)","Contacted","'-2+3","","","","'+cmd|' /C calc'!A0","He said ""hi"",\nthen left"`))
  assert.ok(csv.includes('"2026-11-23 00:15"'))
  assert.ok(csv.includes('"","Hari","hari@example.com","Closed","","","","","",""'))
  // Every cell is quoted, so a comma or a quote can never start a new column.
  assert.equal(form.csvCell('a,b'), '"a,b"')
  assert.equal(form.csvCell('\tTab'), `"'\tTab"`)
  assert.equal(form.csvCell('+977 9812345678'), '"+977 9812345678"')
  assert.equal(form.csvCell(null), '""')
  // No inquiries: a header and nothing else.
  assert.equal(form.inquiriesCsv([]), '﻿"Received (Nepal Time)","Name","Contact","Status","Note"\r\n')
})
