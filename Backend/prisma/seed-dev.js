/**
 * Local development seed: test accounts with sample data, so every page has
 * something to show. For a local database only — never run against production.
 *
 * Usage: node prisma/seed-dev.js   (safe to run again; it updates in place)
 *
 * ── Test accounts ───────────────────────────────────────────────
 *   User   demo@qrcard.test   password: Demo@12345
 *   Admin  admin@qrcard.test  password: Admin@12345
 */
require('dotenv').config()
const { PrismaClient } = require('@prisma/client')
const bcrypt = require('bcrypt')
const crypto = require('crypto')
const { buildVCard } = require('../src/utils/vcard')
const { qrDataUrl } = require('../src/utils/qrImage')
const { calculateCompleteness } = require('../src/utils/completeness')
const { seedDemoNotifications } = require('./seed-notifications')

const USER = { email: 'demo@qrcard.test', username: 'aarav', password: 'Demo@12345' }
const ADMIN = { email: 'admin@qrcard.test', username: 'admin', password: 'Admin@12345' }

const prisma = new PrismaClient()
const daysAgo = (n) => new Date(Date.now() - n * 864e5)

async function upsertAccount({ email, username, password }, role) {
  const password_hash = await bcrypt.hash(password, 12)
  return prisma.user.upsert({
    where: { username },
    // email_key: the mailbox key every lookup by address uses (utils/identity.js); these are plain addresses.
    update: { email, email_key: email.toLowerCase(), password_hash, role, is_active: true, is_verified: true },
    create: { email, email_key: email.toLowerCase(), username, password_hash, role, is_active: true, is_verified: true },
  })
}

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Refusing to seed test accounts in production.')

  const user = await upsertAccount(USER, 'USER')
  const admin = await upsertAccount(ADMIN, 'ADMIN')

  // Profiles
  const profile = {
    full_name: 'Aarav Shrestha',
    job_title: 'Product Designer',
    company: 'Studio',
    bio: 'Aarav Shrestha is a product designer in Kathmandu who turns complicated workflows into interfaces people enjoy using.',
    phone: '+977 980 000 0000',
    // Obviously fake sample numbers, stored the way the API stores them.
    whatsapp: '+9779800000000',
    viber: '+9779800000000',
    public_email: 'aarav@studio.example',
    address: 'Kathmandu, Nepal',
    social_links: { linkedin: 'https://linkedin.com/in/aarav', github: 'https://github.com/aarav' },
    is_public: true,
  }
  profile.completeness_score = calculateCompleteness(profile).score
  await prisma.profile.upsert({ where: { user_id: user.id }, update: profile, create: { user_id: user.id, ...profile } })
  await prisma.profile.upsert({
    where: { user_id: admin.id },
    update: {},
    create: { user_id: admin.id, full_name: 'QRCard Admin', job_title: 'Administrator', company: 'QRCard', completeness_score: 35 },
  })

  // QR codes
  const base = require('../src/config/surfaces').surfaceUrl('site') || 'http://localhost:5173'
  const vcard = buildVCard(profile, user.username)
  // The online code holds the short scan address; the site counts it as a scan of the printed code.
  const online = await qrDataUrl(`${base}/s/${user.username}`)
  const offline = await qrDataUrl(vcard)
  await prisma.qRCode.upsert({
    where: { user_id_type: { user_id: user.id, type: 'ONLINE' } },
    update: { qr_data_url: online },
    create: { user_id: user.id, type: 'ONLINE', qr_data_url: online },
  })
  await prisma.qRCode.upsert({
    where: { user_id_type: { user_id: user.id, type: 'OFFLINE' } },
    update: { qr_data_url: offline, vcard_content: vcard },
    create: { user_id: user.id, type: 'OFFLINE', qr_data_url: offline, vcard_content: vcard },
  })

  // A vendor, and a few orders in different states (only on the first run)
  const vendor = await prisma.vendor.upsert({
    where: { email: 'orders@himalprint.test' },
    update: {},
    create: { name: 'Himal Print House', email: 'orders@himalprint.test', phone: '9811111111', address: 'Kathmandu', notes: 'Sample vendor' },
  })
  if ((await prisma.printingOrder.count({ where: { user_id: user.id } })) === 0) {
    const design_config = { template: 'Minimal', primary_color: '#10b981', secondary_color: '#ffffff', show_avatar: true, font: 'inter' }
    const note = (paper) => `Name: Aarav Shrestha. Paper: ${paper}. Address: Baneshwor, Kathmandu. Phone: 9800000000. Notes: None`
    const orders = [
      {
        quantity: 100, status: 'PENDING', created_at: daysAgo(1), notes: note('Standard'),
        delivery_zone: 'INSIDE_RING_ROAD', delivery_city: 'Kathmandu', delivery_landmark: 'Baneshwor',
        total_amount: 90000, payment_method: 'BANK_TRANSFER', payment_status: 'UNPAID',
      },
      {
        quantity: 200, status: 'PROCESSING', created_at: daysAgo(6), notes: note('Premium'), vendor_id: vendor.id,
        delivery_zone: 'KATHMANDU_VALLEY', delivery_city: 'Lalitpur', delivery_landmark: 'Pulchowk',
        total_amount: 160000, payment_method: 'COD', payment_status: 'UNPAID',
      },
      {
        quantity: 500, status: 'COMPLETED', created_at: daysAgo(20), notes: note('Glossy'), vendor_id: vendor.id,
        delivery_zone: 'INSIDE_RING_ROAD', delivery_city: 'Kathmandu', delivery_landmark: 'Thamel',
        total_amount: 360000, payment_method: 'ESEWA', payment_status: 'PAID', paid_at: daysAgo(20),
      },
      {
        quantity: 100, status: 'CANCELLED', created_at: daysAgo(90), notes: note('Matte'),
        delivery_zone: 'OUTSIDE_VALLEY', delivery_city: 'Pokhara', delivery_landmark: 'Lakeside',
        total_amount: 90000, payment_method: 'KHALTI', payment_status: 'UNPAID',
      },
    ]
    for (const order of orders) {
      const created = await prisma.printingOrder.create({ data: { user_id: user.id, design_config, qr_type: 'ONLINE', ...order } })
      if (order.payment_method === 'ESEWA' && order.payment_status === 'PAID') {
        await prisma.payment.create({
          data: {
            order_id: created.id,
            user_id: user.id,
            provider: 'ESEWA',
            reference: `QR-SEED-${created.id.slice(0, 8).toUpperCase()}`,
            provider_ref: 'ESEWA-TXN-DEMO01',
            amount: order.total_amount,
            status: 'PAID',
            paid_at: order.paid_at,
            created_at: order.created_at,
          },
        })
      }
    }
  }

  // A sample coupon so the Coupons page and checkout can be tested right away
  await prisma.coupon.upsert({
    where: { code: 'WELCOME10' },
    update: {},
    create: {
      code: 'WELCOME10',
      note: '10% off your first print order',
      kind: 'PERCENT',
      value: 10,
      min_amount: 50000,
      is_active: true,
    },
  })

  // Everything below is added only when the demo user has none of that kind yet,
  // so running the seed again never duplicates it.
  const hoursAgo = (n) => new Date(Date.now() - n * 36e5)
  const daysAhead = (n) => new Date(Date.now() + n * 864e5)

  // Links on the public profile
  if ((await prisma.profileLink.count({ where: { user_id: user.id } })) === 0) {
    const links = [
      { title: 'Portfolio', url: 'https://aaravshrestha.example', icon: 'globe', clicks: 42 },
      { title: 'Book a call', url: 'https://cal.example/aarav', icon: 'calendar', clicks: 17 },
      { title: 'LinkedIn', url: 'https://linkedin.com/in/aarav', icon: 'linkedin', clicks: 29 },
      { title: 'Case study: Sajilo Pay redesign', url: 'https://aaravshrestha.example/sajilo-pay', icon: 'link', clicks: 8 },
    ]
    await prisma.profileLink.createMany({
      data: links.map((link, position) => ({ user_id: user.id, position, active: true, ...link })),
    })
  }

  // Contacts: different places met, and follow-ups that are due, upcoming, done or switched off
  if ((await prisma.contact.count({ where: { user_id: user.id } })) === 0) {
    const contacts = [
      { name: 'Sujata Karki', role: 'Marketing Lead', company: 'Himal Foods', email: 'sujata@himalfoods.example', phone: '+977 980 111 2201',
        source: 'Printed card', tags: ['Lead'], note: 'Wants a quote for a packaging refresh.', is_new: true,
        met_at: 'Nepal Tech Summit 2026', met_on: daysAgo(2), follow_up_at: daysAhead(1), follow_up_done: false, created_at: daysAgo(2) },
      { name: 'Bikash Thapa', role: 'Founder', company: 'Sajilo Pay', email: 'bikash@sajilopay.example', phone: '+977 980 111 2202',
        source: 'NFC tap', tags: ['Client'], note: 'Asked about a design audit of the merchant app.', is_new: true,
        met_at: 'Nepal Tech Summit 2026', met_on: daysAgo(5), follow_up_at: daysAgo(2), follow_up_done: false, created_at: daysAgo(5) },
      { name: 'Priya Maharjan', role: 'UX Researcher', company: 'Patan Labs', email: 'priya@patanlabs.example',
        source: 'Shared link', tags: ['Peer'], note: 'Shared her research repository template.', is_new: false,
        met_at: 'Design Meetup, Patan', met_on: daysAgo(9), follow_up_at: daysAgo(6), follow_up_done: true, created_at: daysAgo(9) },
      { name: 'Rohan Gurung', role: 'Engineering Manager', company: 'Everest Cloud', phone: '+977 980 111 2204',
        source: 'Printed card', tags: ['Lead'], note: '', is_new: false,
        met_at: 'Coffee at Himalayan Java, Thamel', met_on: daysAgo(12), follow_up_at: daysAgo(9), follow_up_done: false, created_at: daysAgo(12) },
      { name: 'Anisha Rai', role: 'Product Manager', company: 'Yeti Airlines', email: 'anisha.rai@yeti.example',
        source: 'Email signature', tags: ['Client'], note: 'Intro call done. Send the proposal deck.', is_new: false,
        met_at: '', met_on: daysAgo(15), follow_up_at: daysAgo(12), follow_up_done: true, created_at: daysAgo(15) },
      { name: 'Dipesh Adhikari', role: 'Freelance Developer', company: '', email: 'dipesh@devmail.example', phone: '+977 980 111 2206',
        source: 'NFC tap', tags: ['Peer'], note: 'Open to collaborating on client builds.', is_new: false,
        met_at: 'Startup Weekend Kathmandu', met_on: daysAgo(20), follow_up_at: null, follow_up_done: false, created_at: daysAgo(20) },
      { name: 'Sneha Tamang', role: 'Brand Designer', company: 'Studio Kala', email: 'sneha@studiokala.example',
        source: 'Shared link', tags: [], note: '', is_new: true,
        met_at: null, met_on: daysAgo(1), follow_up_at: daysAhead(2), follow_up_done: false, created_at: daysAgo(1) },
      { name: 'Manish Bhandari', role: 'Operations Head', company: 'Pokhara Lakeside Hotel', phone: '+977 980 111 2208',
        source: 'Printed card', tags: ['Lead'], note: 'Needs a booking site redesign before the season.', is_new: false,
        met_at: 'Hospitality Expo, Pokhara', met_on: daysAgo(27), follow_up_at: daysAgo(24), follow_up_done: true, created_at: daysAgo(27) },
    ]
    for (const contact of contacts) {
      await prisma.contact.create({ data: { user_id: user.id, ...contact, met_at: contact.met_at || null, company: contact.company || null, note: contact.note || null } })
    }
  }

  // One visitor waiting for the phone number. It shows in the dashboard whatever the
  // phone privacy is; visitors can only send new ones while it is set to "request".
  if ((await prisma.accessRequest.count({ where: { user_id: user.id } })) === 0) {
    await prisma.accessRequest.create({
      data: {
        user_id: user.id,
        name: 'Kiran Lama',
        contact: 'kiran.lama@mail.example',
        message: 'We met at the Nepal Tech Summit. Could I get your number to talk about a project?',
        status: 'PENDING',
        token: crypto.randomBytes(24).toString('hex'),
        created_at: hoursAgo(5),
      },
    })
  }

  // Activity across the last 30 days, shaped like what the server records now: one SCAN row per
  // visit, each from a visitor with their own key, and now and then something that visitor did next.
  // City is only known when the host reports it, so some stay empty.
  // Seeded rows carry a marker in user_agent: real local visits also create scan events,
  // so "none yet" is judged by the marker rather than by the table being empty.
  const SEED_MARK = 'seed-dev'
  if ((await prisma.scanEvent.count({ where: { user_id: user.id, user_agent: SEED_MARK } })) === 0) {
    const cities = ['Kathmandu', 'Lalitpur', 'Pokhara', 'Bhaktapur', null, 'Kathmandu', null, 'Biratnagar', 'Kathmandu', null]
    // Mostly the printed code, then shared links, the email signature, the link inside a
    // saved contact, and a few NFC taps.
    const sources = ['qr', 'link', 'qr', 'email-sig', 'qr', 'vcard', 'link', 'qr', 'email-sig', 'qr',
      'link', 'nfc', 'qr', 'vcard', 'qr', 'link', 'qr', 'email-sig', 'qr', 'nfc']
    const devices = ['iPhone', 'Android', 'Android', 'Desktop', 'iPhone']
    // Stand-ins for real visitor keys (which are hashes too), so unique and returning visitors mean something.
    const visitorKey = (i) => crypto.createHash('sha256').update(`seed-dev-visitor-${i}`).digest('hex').slice(0, 32)
    const linkIds = (await prisma.profileLink.findMany({ where: { user_id: user.id }, orderBy: { position: 'asc' }, select: { id: true } })).map((l) => l.id)
    const events = []
    let n = 0
    let people = 0
    for (let day = 29; day >= 0; day -= 1) {
      // A fixed pattern (no randomness): busier on some days, quiet on others.
      const perDay = 1 + ((day * 7) % 5)
      const knownBefore = people
      for (let i = 0; i < perDay; i += 1) {
        // The second visit of a day is someone who was here on an earlier day; the rest are new people.
        const comesBack = i === 1 && knownBefore > 0
        const person = comesBack ? (day * 3) % knownBefore : people
        if (!comesBack) people += 1
        const at = Date.now() - day * 864e5 - (10 + ((n * 53) % 600)) * 6e4
        const base = {
          user_id: user.id,
          source: sources[n % sources.length],
          device: devices[person % devices.length],
          city: cities[person % cities.length],
          visitor_key: visitorKey(person),
          user_agent: SEED_MARK,
        }
        events.push({ ...base, event_type: 'SCAN', created_at: new Date(at) })
        if (n % 3 === 1) events.push({ ...base, event_type: 'LINK_CLICK', link_id: linkIds[n % (linkIds.length || 1)] || null, created_at: new Date(at + 3 * 6e4) })
        if (n % 7 === 2) events.push({ ...base, event_type: 'CONTACT_SAVE', created_at: new Date(at + 2 * 6e4) })
        if (n % 13 === 5) events.push({ ...base, event_type: 'CONTACT_EXCHANGE', created_at: new Date(at + 6 * 6e4) })
        n += 1
      }
    }
    await prisma.scanEvent.createMany({ data: events })
  }

  // The online code's own counter is the number of visits that came from it.
  const qrScans = await prisma.scanEvent.count({ where: { user_id: user.id, event_type: 'SCAN', source: 'qr' } })
  await prisma.qRCode.updateMany({ where: { user_id: user.id, type: 'ONLINE' }, data: { scan_count: qrScans } })

  // ── Notifications (the bell) ────────────────────────────────────
  // Written from the demo data above, and only when the demo user has none
  // (prisma/seed-notifications.js).
  await seedDemoNotifications(prisma, user)
  // ────────────────────────────────────────────────────────────────

  console.log('Seeded local test data.')
  console.log(`  User : ${USER.email}`)
  console.log(`  Admin: ${ADMIN.email}`)
  console.log('  Passwords are listed at the top of prisma/seed-dev.js')
}

main()
  .catch((err) => { console.error('Seed failed:', err.message); process.exit(1) })
  .finally(() => prisma.$disconnect())
