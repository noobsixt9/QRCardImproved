/**
 * Demo notifications for the local test user, used by prisma/seed-dev.js.
 *
 * They are written from the demo data that is already there (contacts, the phone number
 * request, orders, scan events) with the same wording and dedupe keys the app uses, so
 * the app never adds a second copy of any of them. Added only when the user has none.
 */
const content = require('../src/modules/notifications/notification.content')
const time = require('../src/modules/notifications/notification.time')
const { FOLLOW_UP_LOOKBACK_DAYS } = require('../src/modules/notifications/notification.generate')

async function seedDemoNotifications(prisma, user) {
  if ((await prisma.notification.count({ where: { user_id: user.id } })) > 0) return 0

  const now = new Date()
  const today = time.nepalDateKey(now)
  const rows = []
  const add = (payload, created_at, read) => {
    if (!payload) return
    rows.push({
      user_id: user.id,
      type: payload.type,
      title: payload.title,
      body: payload.body || null,
      link: payload.link,
      data: payload.data,
      dedupe_key: payload.dedupeKey || null,
      created_at,
      read_at: read ? new Date(Math.min(now.getTime(), created_at.getTime() + 36e5)) : null,
    })
  }

  // People who shared their details: the two newest are still unread.
  const contacts = await prisma.contact.findMany({
    where: { user_id: user.id, tags: { array_contains: ['Lead'] } },
    orderBy: { created_at: 'desc' },
    take: 3,
  })
  contacts.forEach((contact, index) => add(content.contactShared(contact), contact.created_at, index > 0))

  const request = await prisma.accessRequest.findFirst({ where: { user_id: user.id, status: 'PENDING' }, orderBy: { created_at: 'desc' } })
  if (request) add(content.numberRequested(request), request.created_at, false)

  // The order at the printer: confirmed, then sent to print a day later.
  const printing = await prisma.printingOrder.findFirst({ where: { user_id: user.id, status: 'PROCESSING' }, orderBy: { created_at: 'desc' } })
  if (printing) {
    add(content.orderStatusChanged(printing, 'CONFIRMED'), new Date(printing.created_at.getTime() + 2 * 36e5), true)
    add(content.orderStatusChanged(printing, 'PROCESSING'), new Date(Math.min(now.getTime(), printing.created_at.getTime() + 26 * 36e5)), true)
  }

  // Follow-ups that have come due and are not done, each told on its own due day.
  const due = await prisma.contact.findMany({
    where: {
      user_id: user.id,
      follow_up_done: false,
      follow_up_at: { gte: time.nepalDayStart(time.addDays(today, -FOLLOW_UP_LOOKBACK_DAYS)), lt: time.nepalDayStart(time.addDays(today, 1)) },
    },
  })
  for (const contact of due) add(content.followUpDue(contact, time.nepalDateKey(contact.follow_up_at)), contact.follow_up_at, false)

  // Yesterday's visits, told early this morning.
  const yesterday = time.nepalYesterday(now)
  const visits = await prisma.scanEvent.count({
    where: { user_id: user.id, event_type: 'SCAN', created_at: { gte: yesterday.start, lt: yesterday.end } },
  })
  if (visits > 0) add(content.dailySummary(visits, yesterday.key), new Date(Math.min(now.getTime(), yesterday.end.getTime() + 6 * 36e5)), false)

  const result = await prisma.notification.createMany({ data: rows, skipDuplicates: true })
  return result.count
}

module.exports = { seedDemoNotifications }
