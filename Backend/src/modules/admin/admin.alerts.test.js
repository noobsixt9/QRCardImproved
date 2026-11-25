/*
 * Run with: node --test src/modules/admin/admin.alerts.test.js
 * No database: what each admin notification says, its link and dedupe key, the switches and
 * how the two sets of switches share one JSON column without dropping each other.
 */
const test = require('node:test')
const assert = require('node:assert/strict')

const alerts = require('./admin.alerts')
const audit = require('./admin.audit')
const content = require('../notifications/notification.content')
const { mergeStoredPrefs } = require('../notifications/notification.service')

const { builders } = alerts
const ORDER_ID = '0b6f2c1e-1111-4222-8333-444455556666'
const customer = { name: 'Sita Rai' }
const order = { id: ORDER_ID, user_id: 'u1', quantity: 100, total_amount: 150000, payment_method: 'BANK_TRANSFER', payment_status: 'UNPAID' }

const everyPayload = () => [
  builders.orderPlaced({ order, customer }),
  builders.orderPlaced({ order: { ...order, team_id: 't1', team_members: [{}, {}], design_config: { team_name: 'Himal Traders' } }, customer }),
  builders.orderProofUploaded({ order, customer, round: 0 }),
  builders.orderPaid({ payment: { id: 'p1', order_id: ORDER_ID, amount: 150000, provider: 'ESEWA', reference: 'QR-1' }, customer }),
  builders.duplicatePayment({ payment: { id: 'p2', order_id: ORDER_ID, amount: 150000, provider: 'KHALTI', reference: 'QR-2' }, customer }),
  builders.duplicatePayment({ payment: { id: 'p3', order_id: null, amount: 99900, provider: 'ESEWA', reference: 'QR-3' }, customer }),
  builders.planProofUploaded({ purchase: { id: 'pp1', user_id: 'u1', plan_name: 'Growth', months: 12, amount: 499900 }, customer }),
  builders.planProofUploaded({ purchase: { id: 'pp2', user_id: 'u1', plan_name: 'Teams', team_id: 't1', seats: 1, amount: 99900 }, customer }),
  builders.messageReceived({ id: 'm-1', name: 'Hari', topic: 'SALES', message: 'Do you print in bulk?' }),
]

test('ADMIN is a notification type, and every payload is that type, in the app only, with a kind that has a switch', () => {
  assert.ok(content.TYPES.includes('ADMIN'))
  assert.equal(content.ADMIN_TYPE, 'ADMIN')
  // No email switch belongs to it: it can never be emailed through the owner's preferences.
  assert.equal(content.PREF_KEY.ADMIN, undefined)
  for (const payload of everyPayload()) {
    assert.equal(payload.type, 'ADMIN')
    assert.equal(payload.email, false)
    assert.ok(alerts.KINDS.includes(payload.data.kind), payload.title)
    assert.ok(payload.dedupeKey.startsWith('admin:'), payload.dedupeKey)
    assert.ok(payload.title.length > 0 && payload.title.length <= 200)
    assert.ok(payload.body.length > 0 && payload.body.length <= 500)
    assert.equal(payload.i18n, undefined, 'the admin panel is English only')
  }
})

test('every link is an in-app /_admin/<page> path that safeLink keeps', () => {
  for (const payload of everyPayload()) {
    assert.match(payload.link, /^\/_admin\/[a-z-]+(\?[A-Za-z0-9_=&%.~-]+)?$/)
    assert.equal(content.safeLink(payload.link), payload.link)
    assert.ok(alerts.LINK_PAGES.includes(payload.link.split(/[/?]/)[2]))
  }
  assert.equal(builders.orderPlaced({ order, customer }).link, `/_admin/orders?q=${ORDER_ID}&order=${ORDER_ID}`)
  assert.equal(builders.messageReceived({ id: 'm-1', name: 'Hari', message: 'Hello there' }).link, '/_admin/messages?message=m-1')
  assert.equal(builders.planProofUploaded({ purchase: { id: 'pp1', plan_name: 'Growth', months: 1, amount: 1 }, customer }).link, '/_admin/plans')
  assert.equal(builders.duplicatePayment({ payment: { id: 'p2', amount: 1, provider: 'ESEWA', reference: 'r' }, customer }).link, '/_admin/payments')
})

test('adminLink refuses a page that is not listed and a suffix that is not a plain query string', () => {
  assert.equal(alerts.adminLink('orders'), '/_admin/orders')
  assert.equal(alerts.adminLink('orders', '?queue=proofs'), '/_admin/orders?queue=proofs')
  assert.equal(alerts.adminLink('login'), null)
  assert.equal(alerts.adminLink('../../evil'), null)
  assert.equal(alerts.adminLink('orders', '/../users'), null)
  assert.equal(alerts.adminLink('orders', '?q=a b'), null)
  assert.equal(alerts.adminLink('orders', '?next=//evil.example'), null)
  assert.equal(alerts.adminLink('orders', '#x'), null)
})

test('what each one says', () => {
  const placed = builders.orderPlaced({ order, customer })
  assert.equal(placed.title, 'New Print Order from Sita Rai')
  assert.equal(placed.body, 'Order #0B6F2C1E: 100 cards, Rs. 1,500, paying by bank transfer. Review it and confirm it.')
  assert.match(builders.orderPlaced({ order: { ...order, quantity: 1, payment_status: 'PAID', total_amount: 0 }, customer }).body, /1 card, Rs\. 0, already paid/)

  const team = builders.orderPlaced({ order: { ...order, team_id: 't1', team_members: [{}, {}, {}], design_config: { team_name: 'Himal Traders' } }, customer })
  assert.equal(team.title, 'New Team Print Order from Himal Traders')
  assert.match(team.body, /100 cards for 3 members/)
  assert.match(team.body, /artwork has to be prepared and uploaded/)
  assert.equal(team.data.team_order, true)

  const proof = builders.orderProofUploaded({ order, customer })
  assert.equal(proof.title, 'Transfer Slip to Check for Order #0B6F2C1E')
  assert.match(proof.body, /^Sita Rai uploaded a bank transfer slip for Rs\. 1,500\./)
  assert.equal(proof.data.kind, 'payment')

  const paid = builders.orderPaid({ payment: { order_id: ORDER_ID, amount: 150000, provider: 'ESEWA' }, customer })
  assert.equal(paid.title, 'Payment Received for Order #0B6F2C1E')
  assert.match(paid.body, /paid Rs\. 1,500 with eSewa/)

  const twice = builders.duplicatePayment({ payment: { id: 'p2', order_id: ORDER_ID, amount: 150000, provider: 'KHALTI', reference: 'QR-2' }, customer })
  assert.equal(twice.title, 'Duplicate Payment Needs a Refund')
  assert.match(twice.body, /Khalti \(reference QR-2\) for order #0B6F2C1E, which was already paid/)
  assert.match(builders.duplicatePayment({ payment: { id: 'p3', amount: 1, provider: 'ESEWA', reference: 'r' }, customer }).body, /for a plan purchase, which was already paid/)

  const plan = builders.planProofUploaded({ purchase: { id: 'pp1', plan_name: 'Growth', months: 12, amount: 499900 }, customer })
  assert.equal(plan.title, 'Plan Purchase Awaiting Review: Growth')
  assert.match(plan.body, /Rs\. 4,999 \(12 months\)/)
  assert.match(builders.planProofUploaded({ purchase: { id: 'pp2', plan_name: 'Teams', team_id: 't1', seats: 1, months: 1, amount: 1 }, customer }).body, /a team plan with 1 seat\)/)

  const message = builders.messageReceived({ id: 'm-1', name: 'Hari', topic: 'SALES', message: 'Do you print in bulk?' })
  assert.equal(message.title, 'New Message from Hari')
  assert.equal(message.body, 'Sales: Do you print in bulk?')
  assert.equal(builders.messageReceived({ id: 'm-2', name: '', topic: 'NOPE', message: 'Hi there' }).title, 'New Message from a Visitor')
  assert.match(builders.messageReceived({ id: 'm-2', name: '', topic: 'NOPE', message: 'Hi there' }).body, /^General question: /)
})

test('dedupe keys: the same record is the same key, a new slip after a rejection is a new one', () => {
  assert.equal(builders.orderPlaced({ order, customer }).dedupeKey, builders.orderPlaced({ order, customer: { name: 'Renamed' } }).dedupeKey)
  assert.notEqual(builders.orderPlaced({ order, customer }).dedupeKey, builders.orderPlaced({ order: { ...order, id: 'other' }, customer }).dedupeKey)
  assert.equal(builders.orderProofUploaded({ order, customer, round: 0 }).dedupeKey, `admin:order-proof:${ORDER_ID}:0`)
  assert.equal(builders.orderProofUploaded({ order, customer }).dedupeKey, builders.orderProofUploaded({ order, customer, round: 0 }).dedupeKey)
  assert.notEqual(builders.orderProofUploaded({ order, customer, round: 0 }).dedupeKey, builders.orderProofUploaded({ order, customer, round: 1 }).dedupeKey)
  assert.notEqual(builders.planProofUploaded({ purchase: { id: 'a', amount: 1 }, customer, round: 0 }).dedupeKey, builders.planProofUploaded({ purchase: { id: 'a', amount: 1 }, customer, round: 1 }).dedupeKey)
  // The four things that can be said about one order never share a key.
  const keys = [
    builders.orderPlaced({ order, customer }),
    builders.orderProofUploaded({ order, customer }),
    builders.orderPaid({ payment: { order_id: ORDER_ID, amount: 1, provider: 'ESEWA' }, customer }),
    builders.duplicatePayment({ payment: { id: ORDER_ID, order_id: ORDER_ID, amount: 1, provider: 'ESEWA', reference: 'r' }, customer }),
  ].map((payload) => payload.dedupeKey)
  assert.equal(new Set(keys).size, keys.length)
})

test('text from strangers is one line of plain text, capped, and never turns into markup or a link', () => {
  const hostile = '<script>alert(1)</script>\u0000\r\n<img src=x onerror=alert(2)>‮\t' + 'A'.repeat(600)
  const message = builders.messageReceived({ id: 'm-9', name: hostile, topic: 'GENERAL', message: `line one\nline two\u0007\u001b[31m ${'x'.repeat(2000)}` })
  // eslint-disable-next-line no-control-regex
  const control = /[\u0000-\u001f\u007f]/
  assert.doesNotMatch(message.title, control)
  assert.doesNotMatch(message.body, control)
  assert.ok(message.title.length <= 'New Message from '.length + 80)
  assert.ok(message.body.length <= 'General question: '.length + 300)
  // Kept as the characters that were typed: the bell renders text, so nothing is "escaped" into something else.
  assert.ok(message.title.includes('<script>alert(1)</script>'))
  assert.equal(message.link, '/_admin/messages?message=m-9')

  const placed = builders.orderPlaced({ order, customer: { name: `Evil\n\n${'B'.repeat(500)}` } })
  assert.doesNotMatch(placed.title, control)
  assert.ok(placed.title.length <= 'New Print Order from '.length + 80)
  assert.equal(builders.orderPlaced({ order, customer: { name: ' \n ' } }).title, 'New Print Order from A customer')
  assert.equal(builders.orderPlaced({ order, customer: null }).title, 'New Print Order from A customer')

  const team = builders.orderPlaced({ order: { ...order, team_id: 't', design_config: { team_name: `T\u0000eam\n${'C'.repeat(300)}` } }, customer })
  assert.doesNotMatch(team.title, control)
  assert.ok(team.title.length <= 'New Team Print Order from '.length + 80)

  // A message id is ours (a uuid); anything else is encoded and cannot leave the Messages page.
  const odd = builders.messageReceived({ id: 'a/../b?x=1#y', name: 'N', message: 'hello' })
  assert.equal(odd.link, '/_admin/messages?message=a%2F..%2Fb%3Fx%3D1%23y')
  const plan = builders.planProofUploaded({ purchase: { id: 'pp', plan_name: `<b>Pro</b>\n${'D'.repeat(200)}`, months: 1, amount: 1 }, customer })
  assert.doesNotMatch(plan.title, control)
  assert.ok(plan.title.length <= 'Plan Purchase Awaiting Review: '.length + 60)
})

test('switches: every kind is on by default; only booleans under `admin` are read', () => {
  assert.deepEqual(alerts.KINDS, ['order', 'payment', 'plan_purchase', 'message'])
  assert.deepEqual(alerts.readAdminPrefs(null), { order: true, payment: true, plan_purchase: true, message: true })
  assert.deepEqual(alerts.readAdminPrefs({ order: false }), alerts.DEFAULT_ADMIN_PREFS, 'the account\'s own email switch for orders is not the admin one')
  assert.deepEqual(alerts.readAdminPrefs({ admin: { order: false, payment: 'no', message: 0, extra: false } }), { order: false, payment: true, plan_purchase: true, message: true })
  assert.deepEqual(alerts.readAdminPrefs({ admin: [false] }), alerts.DEFAULT_ADMIN_PREFS)
  assert.deepEqual(alerts.readAdminPrefs('admin'), alerts.DEFAULT_ADMIN_PREFS)
})

test('the two sets of switches share one column and neither write drops the other', () => {
  const stored = { contact: false, number_request: true, order: true, payment: true, follow_up: true, summary: false }
  // The admin panel saves its switches: the email ones are untouched.
  const afterAdmin = alerts.mergeAdminPrefs(stored, { order: false, payment: true, plan_purchase: true, message: false })
  assert.deepEqual(afterAdmin, { ...stored, admin: { order: false, payment: true, plan_purchase: true, message: false } })
  assert.deepEqual(content.readPrefs(afterAdmin), stored)

  // The owner then saves an email switch in the app: the admin ones are untouched.
  const afterUser = mergeStoredPrefs(afterAdmin, { ...content.readPrefs(afterAdmin), contact: true })
  assert.deepEqual(afterUser.admin, { order: false, payment: true, plan_purchase: true, message: false })
  assert.equal(afterUser.contact, true)
  assert.deepEqual(alerts.readAdminPrefs(afterUser), { order: false, payment: true, plan_purchase: true, message: false })

  // Nothing stored yet, or something that is not an object: each side starts clean.
  assert.deepEqual(mergeStoredPrefs(null, content.DEFAULT_PREFS), content.DEFAULT_PREFS)
  assert.deepEqual(mergeStoredPrefs(['x'], content.DEFAULT_PREFS), content.DEFAULT_PREFS)
  assert.deepEqual(alerts.mergeAdminPrefs(null, alerts.DEFAULT_ADMIN_PREFS), { admin: { ...alerts.DEFAULT_ADMIN_PREFS } })
  // Only the known kinds are ever written under `admin`.
  assert.deepEqual(Object.keys(alerts.mergeAdminPrefs({}, { order: false, evil: true }).admin), alerts.KINDS)
})

test('notifyAdmins never throws: an unknown kind or an empty payload tells nobody', async () => {
  assert.equal(await alerts.notifyAdmins('nope', builders.orderPlaced({ order, customer })), 0)
  assert.equal(await alerts.notifyAdmins('order', null), 0)
  assert.equal(await alerts.events.orderPlaced(null), 0)
  assert.equal(await alerts.events.messageReceived(undefined), 0)
  assert.equal(await alerts.events.orderPaid({ order_id: null }), 0)
})

test('audit: saving the switches is a line; the bell\'s own clicks are left out, with a reason', () => {
  assert.equal(audit.matchAuditRoute('PUT', '/api/admin/notification-preferences').action, 'ADMIN_NOTIFICATION_PREFS_CHANGED')
  for (const [method, path] of [
    ['POST', '/api/admin/notifications/read-all'],
    ['DELETE', '/api/admin/notifications/read'],
    ['PATCH', '/api/admin/notifications/0b6f2c1e-1111-4222-8333-444455556666/read'],
    ['DELETE', '/api/admin/notifications/0b6f2c1e-1111-4222-8333-444455556666'],
  ]) {
    assert.equal(audit.matchAuditRoute(method, path), null)
    assert.equal(audit.isAuditExcluded(method, path), true, `${method} ${path}`)
  }
  // Nothing else is quietly left out.
  assert.equal(audit.isAuditExcluded('PUT', '/api/admin/notification-preferences'), false)
  assert.equal(audit.isAuditExcluded('DELETE', '/api/admin/vendors/abc'), false)
  assert.equal(audit.isAuditExcluded('POST', '/api/admin/notifications'), false)
  assert.equal(audit.isAuditExcluded('DELETE', '/api/admin/notifications/a/b'), false)
})
