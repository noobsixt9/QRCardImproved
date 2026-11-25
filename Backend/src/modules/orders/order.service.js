const prisma = require('../../config/db')
const { parsePagination, paginationMeta } = require('../../utils/pagination')
const crypto = require('crypto')
const { buildProfileSnapshot } = require('../profile/profile.service')
const { decodePrintImages, generatePrintPDF } = require('../../utils/pdf')
const { uploadFile, deleteFile, readFile } = require('../../utils/storageService')
const { providerConfig } = require('../../config/payments')
const { quoteOrder, applyDiscounts, teamQuantitySteps } = require('./order.pricing')
const coupons = require('../coupons/coupon.service')
const rewards = require('../rewards/rewards.service')
const { sniffType, IMAGE_TYPES } = require('../../middleware/upload')
const { summarisePayments } = require('../payments/payment.service')
const orderEvents = require('./order.events')

// The payment attempts loaded with an order: enough to say how it stands, never the
// provider's raw answer beyond the flag that marks a duplicate.
const PAYMENTS_INCLUDE = {
  select: {
    reference: true, provider: true, status: true, amount: true, provider_ref: true,
    provider_response: true, test_mode: true, paid_at: true, created_at: true,
  },
  orderBy: { created_at: 'desc' },
}

const PAYMENT_METHODS = { cod: 'COD', esewa: 'ESEWA', khalti: 'KHALTI', bank: 'BANK_TRANSFER', bank_transfer: 'BANK_TRANSFER' }

// Keys that must never be saved inside design_config: the print renders are large and
// live in the stored PDF instead.
const NEVER_STORED = ['print_front', 'print_back', 'print_file_url']
const DESIGN_CONFIG_MAX_CHARS = 6.5 * 1024 * 1024

// `code` is a short name the site has its own wording for (the `print` text namespace).
function fail(status, message, code) {
  const err = new Error(message)
  err.status = status
  if (code) err.code = code
  return err
}

/**
 * An order as the API returns it. The storage address of the print file stays on the
 * server (it is downloaded through a signed-in route) and is replaced by a yes/no.
 * The editable design can be megabytes, so lists leave it out.
 * Payment attempts, when loaded, are reduced to `payment`: the paid one or the newest.
 * The bank transfer proof is private too: only `has_payment_proof` leaves the server.
 * Of a recorded refund the customer is shown the amount and the day; the admin's own note
 * and who recorded it are only added back by the admin order desk (admin.orders.js).
 */
function presentOrder(order, { withDesign = false } = {}) {
  if (!order) return order
  // eslint-disable-next-line no-unused-vars
  const { print_file_url, payment_proof_url, payments, refunded_by, refund_note, ...rest } = order
  let config = order.design_config
  if (!withDesign && config && typeof config === 'object' && config.design) {
    const { design, ...small } = config
    config = { ...small, has_design: true }
  }
  return {
    ...rest,
    design_config: config,
    has_print_file: Boolean(print_file_url),
    has_payment_proof: Boolean(payment_proof_url),
    is_team_order: Boolean(order.team_id),
    // Whether "Reorder" is offered. A custom design needs its stored print file; whether the
    // file is still there is checked when the reorder is opened.
    can_reorder: !order.team_id && (config?.custom !== true || Boolean(print_file_url)),
    ...(payments ? { payment: summarisePayments(payments) } : {}),
  }
}

/** Validates the two print renders and builds the PDF. Throws a 400 for a bad image. */
async function buildPrintFile(printFront, printBack, meta) {
  const images = decodePrintImages(printFront, printBack)
  try {
    return await generatePrintPDF(images, meta)
  } catch (cause) {
    console.error('Print file generation failed:', cause)
    throw fail(500, 'The print file could not be created. Please try again.')
  }
}

const VALID_TRANSITIONS = {
  PENDING:    ['CONFIRMED', 'CANCELLED'],
  CONFIRMED:  ['PROCESSING', 'CANCELLED'],
  PROCESSING: ['DELIVERED'],
  DELIVERED:  ['COMPLETED'],
  COMPLETED:  [],
  CANCELLED:  [],
}

function canTransition(current, next) {
  return VALID_TRANSITIONS[current]?.includes(next) ?? false
}

/* ── Pricing with discounts ──────────────────────────────────────────────── */

/**
 * What an order would cost for this buyer, for the checkout summary: the same sum
 * placeOrder charges. A coupon that does not apply is reported in `coupon.problem`
 * (a short code) and simply takes nothing off. Nothing is reserved by asking.
 */
async function quoteWithDiscounts(userId, input, { coupon_code: couponCode, use_credit: useCredit } = {}) {
  const base = quoteOrder(input)
  let coupon = null
  let couponInfo = null
  if (couponCode) {
    const checked = await coupons.checkCoupon(userId, couponCode, base.subtotal)
    coupon = checked.coupon || null
    couponInfo = coupon
      ? { code: coupon.code, applied: true, kind: coupon.kind, value: coupon.value }
      : { code: String(couponCode).trim().toUpperCase().slice(0, 20), applied: false, problem: checked.problem, ...(checked.min_amount ? { min_amount: checked.min_amount } : {}) }
  }
  const balance = Math.max(0, await rewards.creditBalance(prisma, userId))
  const price = applyDiscounts(base, { coupon, credit: useCredit ? balance : 0 })
  return {
    ...price,
    coupon: couponInfo,
    // `usable` is what the switch would take off this order; `used` is what it is taking off now.
    credit: { available: balance, usable: Math.min(balance, base.subtotal - price.coupon_discount), used: price.credit_used },
  }
}

/**
 * Creates the order row with its price, in ONE transaction with everything that price
 * depends on: the coupon's use (its row is locked first, so the last use cannot be taken
 * twice), and the credit spent (the buyer's ledger is locked first, so it cannot be spent
 * twice). `row` is every column except the money ones.
 *
 * An order with nothing left to pay is marked paid here and never goes to a payment provider.
 */
async function placeOrder(userId, { row, quoteInput, couponCode, useCredit, expectedTotal }) {
  const now = new Date()
  await prisma.$transaction(async (tx) => {
    const base = quoteOrder(quoteInput)
    const coupon = couponCode ? await coupons.lockCoupon(tx, userId, couponCode, base.subtotal, now) : null
    let credit = 0
    if (useCredit) {
      await rewards.lockUser(tx, userId)
      credit = Math.max(0, await rewards.creditBalance(tx, userId))
    }
    const price = applyDiscounts(base, { coupon, credit })
    if (expectedTotal !== undefined && expectedTotal !== price.total) {
      throw fail(409, 'The price of this order changed while you were checking out. Check the new total and place the order again.', 'PRICE_CHANGED')
    }

    const nothingToPay = price.total === 0
    await tx.printingOrder.create({
      data: {
        ...row,
        total_amount: price.total,
        coupon_code: price.coupon_code,
        coupon_discount: price.coupon_discount,
        credit_used: price.credit_used,
        // Nothing to collect: paid by its discounts, with no payment provider involved.
        ...(nothingToPay ? { payment_status: 'PAID', paid_at: now, payment_method: 'COD' } : {}),
      },
    })
    if (coupon && price.coupon_discount > 0) {
      await coupons.recordRedemption(tx, coupon, { userId, orderId: row.id, amount: price.coupon_discount })
    }
    if (price.credit_used > 0) await rewards.spendCredit(tx, { userId, orderId: row.id, amount: price.credit_used })
    // The first lines of the order's history, written with the order itself (order.events.js).
    await orderEvents.recordOrderEvent(tx, { orderId: row.id, code: 'ORDER_PLACED', status: 'PENDING', actor: orderEvents.customer(userId), at: now })
    if (nothingToPay) await orderEvents.recordOrderEvent(tx, { orderId: row.id, code: 'PAYMENT_NOT_NEEDED', at: new Date(now.getTime() + 1) })
  }, { timeout: 15000 })
  const placed = await prisma.printingOrder.findUnique({ where: { id: row.id }, include: { payments: PAYMENTS_INCLUDE } })
  // The admins' bell (admin/admin.alerts.js): after the commit, never waited for, cannot fail the order.
  require('../admin/admin.alerts').events.orderPlaced(placed)
  return placed
}

function paymentMethodFor(value) {
  // Cash on delivery unless another method was chosen, and that method must be working.
  const paymentMethod = PAYMENT_METHODS[String(value || '').toLowerCase()] || 'COD'
  if (paymentMethod !== 'COD') {
    const provider = providerConfig(paymentMethod)
    if (!provider.available) throw fail(400, `${provider.label} is not set up yet. Choose another payment method.`)
  }
  return paymentMethod
}

/* ── Reordering ──────────────────────────────────────────────────────────── */

// Parts of a stored design_config that belong to one order and are chosen again on a reorder.
const PER_ORDER_KEYS = ['paper_type', 'product_type', 'payment_method']

/** One of the user's own orders that can be ordered again. Throws a coded 4xx when it cannot. */
async function loadReorderSource(userId, orderId) {
  const order = await getUserOrder(userId, orderId)
  if (order.team_id) throw fail(409, 'A team order cannot be reordered from here. Start a new team order from the Teams page.', 'REORDER_TEAM_ORDER')
  const config = order.design_config && typeof order.design_config === 'object' ? order.design_config : {}
  let printFile = null
  if (config.custom === true) {
    printFile = order.print_file_url ? await readFile(order.print_file_url) : null
    if (!printFile) {
      throw fail(409, 'The print file of that order is no longer available. Open Card Design and order the design again.', 'REORDER_FILE_MISSING')
    }
  }
  return { order, config, printFile }
}

/** Splits the checkout's packed notes back into the delivery details. Null when they follow no known shape. */
function parseNotes(notes) {
  const current = /^Product: ([\s\S]*?)\. Name: ([\s\S]*?)\. Address: ([\s\S]*?)\. Phone: ([\s\S]*?)\. Notes: ([\s\S]*)$/.exec(notes || '')
  if (current) return { name: current[2], address: current[3], phone: current[4], notes: current[5] === 'None' ? '' : current[5] }
  const older = /^Name: ([\s\S]*?)\. Paper: ([\s\S]*?)\. Address: ([\s\S]*?)\. Phone: ([\s\S]*?)\. Notes: ([\s\S]*)$/.exec(notes || '')
  if (older) return { name: older[1], address: older[3], phone: older[4], notes: older[5] === 'None' ? '' : older[5] }
  return null
}

/**
 * What the checkout needs to repeat one of the user's own orders: the design (small
 * previews, never the megabytes of editable design), the options and the delivery details.
 * No prices: a reorder is priced like any new order, at today's prices.
 * `changed` lists the profile details that differ from what that order's cards say.
 */
async function getReorderTemplate(userId, orderId) {
  let source
  try {
    source = await loadReorderSource(userId, orderId)
  } catch (err) {
    // Not theirs, or not an order at all: the same 404 as everywhere else.
    if (!err.code) throw err
    return { order_id: orderId, reorderable: false, reason: err.code }
  }
  const { order, config } = source
  const { design, ...smallConfig } = config
  const profile = await prisma.profile.findUnique({ where: { user_id: userId } })
  const printed = order.profile_snapshot && typeof order.profile_snapshot === 'object' ? order.profile_snapshot : null
  const now = buildProfileSnapshot(profile)
  const clean = (value) => (value === null || value === undefined ? '' : String(value).trim())
  const changed = printed
    ? Object.keys(now).filter((field) => clean(printed[field]) !== clean(now[field])).map((field) => ({ field, printed: clean(printed[field]), current: clean(now[field]) }))
    : []

  return {
    order_id: order.id,
    reorderable: true,
    reason: null,
    ordered_at: order.created_at,
    custom: config.custom === true,
    has_print_file: Boolean(order.print_file_url),
    design_config: smallConfig,
    qr_type: order.qr_type,
    quantity: order.quantity,
    product_type: config.product_type || 'PAPER_PACK',
    paper_type: typeof config.paper_type === 'string' ? config.paper_type : '',
    delivery: {
      ...(parseNotes(order.notes) || { name: '', address: '', phone: '', notes: '' }),
      zone: order.delivery_zone || '',
      city: order.delivery_city || '',
      landmark: order.delivery_landmark || '',
      company: order.buyer_company || '',
      pan: order.buyer_pan || '',
    },
    outdated: changed.length > 0,
    changed,
  }
}

/* ── Placing an order ────────────────────────────────────────────────────── */

async function createOrder(userId, data) {
  // The price is decided on the server, from what is being bought. Nothing the browser says
  // about money is used. Throws a 400 for a product or quantity that is not sold.
  const quoteInput = {
    product_type: data.design_config?.product_type,
    quantity: data.quantity,
    delivery_zone: data.delivery_zone,
  }
  quoteOrder(quoteInput)

  const paymentMethod = paymentMethodFor(data.design_config?.payment_method)

  // A reorder takes its design from the earlier order, on the server: only the options
  // chosen again (product, paper, payment) come from this request.
  const source = data.reorder_of ? await loadReorderSource(userId, data.reorder_of) : null

  const isNfc = String(data.design_config?.product_type || '').startsWith('NFC_')
  const qrType = source ? source.order.qr_type : data.qr_type
  const qr = await prisma.qRCode.findUnique({
    where: { user_id_type: { user_id: userId, type: qrType } },
  })

  if (!qr && !isNfc) {
    throw fail(400, `No ${qrType} QR code exists. Generate one first.`)
  }

  const designConfig = source ? { ...source.config } : { ...data.design_config }
  if (source) {
    for (const key of PER_ORDER_KEYS) {
      if (data.design_config?.[key] !== undefined) designConfig[key] = data.design_config[key]
      else delete designConfig[key]
    }
  }
  for (const key of NEVER_STORED) delete designConfig[key]
  if (JSON.stringify(designConfig).length > DESIGN_CONFIG_MAX_CHARS) {
    throw fail(400, 'The design is too large to order. Remove or shrink an image.')
  }

  // A custom design is printed from its own file, so the order is refused without one.
  const isCustom = designConfig.custom === true
  if (isCustom && !source && (!data.print_front || !data.print_back)) {
    throw fail(400, 'This custom design has no print file. Open Card Design and choose Order Prints again.')
  }

  // What the card will say, so a later profile change can be flagged as an outdated print.
  // A repeated custom design still says what the earlier order's cards said.
  const profile = await prisma.profile.findUnique({ where: { user_id: userId } })
  const snapshot = source && isCustom && source.order.profile_snapshot ? source.order.profile_snapshot : buildProfileSnapshot(profile)

  const orderId = crypto.randomUUID()
  let printFileUrl = null
  if (isCustom) {
    // Built and stored before the order exists: if either step fails, nothing is created.
    // A reorder gets its own copy of the earlier order's file, so each order keeps its file
    // whatever happens to the other. (The slug line of a copied file names the earlier order.)
    const pdf = source
      ? source.printFile
      : await buildPrintFile(data.print_front, data.print_back, {
        orderId,
        corner: designConfig.corner,
        quantity: data.quantity,
        paper: designConfig.paper_type,
      })
    try {
      const stored = await uploadFile('print-files', userId, { buffer: pdf, mimetype: 'application/pdf' }, { unguessable: true })
      printFileUrl = stored.url
    } catch (cause) {
      console.error('Print file could not be stored:', cause)
      throw fail(500, 'The print file could not be saved. Your order was not placed. Please try again.')
    }
  }

  try {
    return await placeOrder(userId, {
      row: {
        id: orderId,
        user_id: userId,
        profile_snapshot: snapshot,
        design_config: designConfig,
        qr_type: qrType,
        quantity: data.quantity,
        notes: data.notes,
        status: 'PENDING',
        print_file_url: printFileUrl,
        payment_method: paymentMethod,
        delivery_zone: data.delivery_zone || null,
        // A city is only asked for outside the valley.
        delivery_city: data.delivery_zone === 'OUTSIDE_VALLEY' ? data.delivery_city || null : null,
        delivery_landmark: data.delivery_landmark || null,
        buyer_company: data.buyer_company || null,
        buyer_pan: data.buyer_pan || null,
        reorder_of: source ? source.order.id : null,
      },
      quoteInput,
      couponCode: data.coupon_code,
      useCredit: data.use_credit === true,
      expectedTotal: data.expected_total,
    })
  } catch (err) {
    // No order, so no file either.
    if (printFileUrl) await deleteFile(printFileUrl).catch(() => {})
    throw err
  }
}

/* ── Team orders ─────────────────────────────────────────────────────────── */

const TEAM_ORDER_NOTE = 'Team order: artwork prepared by QRCard from the member list. Each card carries that member\'s own name, job title and QR code, in the team\'s branding.'

/**
 * Checks a team order's member lines and works out what is being bought. Only the team's
 * owner may order; members must be joined or invited; each quantity must be one of the
 * allowed steps. Resolves { team, lines, quoteInput }.
 */
async function planTeamOrder(userId, data) {
  const team = await prisma.team.findFirst({ where: { id: data.team_id, owner_id: userId } })
  if (!team) throw fail(404, 'Team workspace not found', 'TEAM_NOT_FOUND')

  const product = data.product_type || 'PAPER_PACK'
  const steps = teamQuantitySteps(product)
  const members = await prisma.teamMember.findMany({
    where: { team_id: team.id, id: { in: data.members.map((line) => line.member_id) }, status: { in: ['ACTIVE', 'INVITED'] } },
    include: { user: { select: { username: true } } },
  })
  const byId = new Map(members.map((member) => [member.id, member]))

  const lines = data.members.map((line) => {
    const member = byId.get(line.member_id)
    if (!member) throw fail(409, 'A chosen member is no longer in the team. Refresh the page and choose again.', 'TEAM_MEMBER_GONE')
    if (!steps.includes(line.quantity)) {
      throw fail(400, `Each member can be given ${steps.join(', ')} cards`, 'TEAM_QUANTITY_STEP')
    }
    return {
      member_id: member.id,
      name: member.name,
      job_title: member.job_title || '',
      // The address the card's QR opens: their own username once joined, the company card before that.
      card_slug: member.user?.username || member.card_slug || '',
      quantity: line.quantity,
    }
  })

  const quantity = lines.reduce((sum, line) => sum + line.quantity, 0)
  return { team, lines, quoteInput: { product_type: product, quantity, delivery_zone: data.delivery_zone } }
}

/** The price of a team order, with each member's share of the cards subtotal. */
async function quoteTeamOrder(userId, data) {
  const { lines, quoteInput } = await planTeamOrder(userId, data)
  const price = await quoteWithDiscounts(userId, quoteInput, data)
  return { ...price, lines: lines.map((line) => ({ ...line, amount: line.quantity * price.unit_price })) }
}

/**
 * One order for several members of the caller's own team. There is no print file: the
 * cards are made by QRCard from the member list saved on the order, which is how the
 * admin order view presents it.
 */
async function createTeamOrder(userId, data) {
  const { team, lines, quoteInput } = await planTeamOrder(userId, data)
  quoteOrder(quoteInput)
  const paymentMethod = paymentMethodFor(data.payment_method)
  const config = require('../teams/team.public').readTeamConfig(team)
  const isNfc = quoteInput.product_type !== 'PAPER_PACK'
  const paper = isNfc ? ({ NFC_PVC: 'Matte PVC', NFC_BAMBOO: 'Eco Bamboo', NFC_METAL: 'Brushed Metal' })[quoteInput.product_type] : data.paper_type || 'Standard'

  return placeOrder(userId, {
    row: {
      id: crypto.randomUUID(),
      user_id: userId,
      // No snapshot: these cards are not the owner's own card, so they never count as
      // the owner's "printed card" for the outdated-card notice.
      design_config: {
        template: 'Team Brand',
        team_order: true,
        team_name: team.name,
        company: team.name,
        theme_id: config.themeId,
        primary_color: team.brand_color,
        secondary_color: '#ffffff',
        logo_url: team.logo_url || null,
        custom: false,
        paper_type: paper,
        product_type: quoteInput.product_type,
        payment_method: String(data.payment_method || 'cod').toLowerCase(),
        note: TEAM_ORDER_NOTE,
      },
      qr_type: 'ONLINE',
      quantity: quoteInput.quantity,
      // The same shape the checkout packs, so the order pages and the receipt read it alike.
      notes: `Product: Team Order (${lines.length} ${lines.length === 1 ? 'member' : 'members'}), ${isNfc ? `${paper} NFC + QR` : `${paper} Paper Pack`}. Name: ${data.delivery_name}. Address: ${data.delivery_address}. Phone: ${data.delivery_phone}. Notes: ${data.delivery_notes || 'None'}`,
      status: 'PENDING',
      print_file_url: null,
      payment_method: paymentMethod,
      delivery_zone: data.delivery_zone,
      delivery_city: data.delivery_zone === 'OUTSIDE_VALLEY' ? data.delivery_city || null : null,
      delivery_landmark: data.delivery_landmark || null,
      buyer_company: data.buyer_company || team.name,
      buyer_pan: data.buyer_pan || null,
      team_id: team.id,
      team_members: lines,
    },
    quoteInput,
    couponCode: data.coupon_code,
    useCredit: data.use_credit === true,
    expectedTotal: data.expected_total,
  })
}

/** A print file for a design that has not been ordered: validated and built the same way. */
function previewPrintFile(data) {
  return buildPrintFile(data.print_front, data.print_back, { corner: data.corner })
}

/** The stored print file of one of the user's own orders. 404 when it is not theirs or has none. */
async function getUserPrintFile(userId, orderId) {
  const order = await getUserOrder(userId, orderId)
  if (!order.print_file_url) throw fail(404, 'This order has no print file')
  const buffer = await readFile(order.print_file_url)
  if (!buffer) throw fail(404, 'The print file for this order could not be found')
  return { buffer, order }
}

/* ── Bank transfer proof ─────────────────────────────────────────────────── */

/**
 * Saves the photo of a bank transfer slip for one of the user's own orders, replacing
 * an earlier one. Allowed while the order is an unpaid bank transfer order that has not
 * been cancelled. `file` is a multer memory file; its real type is read from its bytes.
 */
async function savePaymentProof(userId, orderId, file) {
  if (!file?.buffer?.length) throw fail(400, 'Choose a photo or screenshot of your transfer slip')
  const type = sniffType(file.buffer)
  if (!IMAGE_TYPES.includes(type)) throw fail(400, 'The file is not a JPEG, PNG or WebP image')

  const order = await getUserOrder(userId, orderId)
  if (order.payment_method !== 'BANK_TRANSFER') throw fail(409, 'This order is not paid by bank transfer')
  if (order.status === 'CANCELLED') throw fail(409, 'This order was cancelled')
  if (order.payment_status === 'PAID') throw fail(409, 'This order is already paid, so its proof can no longer be changed')

  let stored
  try {
    stored = await uploadFile('payment-proofs', userId, { buffer: file.buffer, mimetype: type }, { unguessable: true })
  } catch (cause) {
    console.error('Payment proof could not be stored:', cause)
    throw fail(500, 'The file could not be saved. Please try again.')
  }

  // Only while still unpaid: a proof must not change under an order an admin has just checked.
  const saved = await prisma.$transaction(async (tx) => {
    const gate = await tx.printingOrder.updateMany({
      where: { id: orderId, user_id: userId, payment_method: 'BANK_TRANSFER', payment_status: 'UNPAID', status: { not: 'CANCELLED' } },
      data: { payment_proof_url: stored.url, payment_proof_at: new Date() },
    })
    if (gate.count === 1) {
      await orderEvents.recordOrderEvent(tx, { orderId, code: 'PROOF_UPLOADED', detail: { replaced: Boolean(order.payment_proof_url) }, actor: orderEvents.customer(userId) })
    }
    return gate
  })
  if (saved.count !== 1) {
    await deleteFile(stored.url).catch(() => {})
    throw fail(409, 'This order can no longer take a payment proof')
  }
  if (order.payment_proof_url) await deleteFile(order.payment_proof_url).catch(() => {})
  // The admins are told about the first slip only: a replaced one is still the same check waiting.
  else require('../admin/admin.alerts').events.orderProofUploaded(order)
  return getUserOrder(userId, orderId)
}

/** The bytes and type of an order's stored proof. 404 when there is none or it has gone. */
async function readPaymentProof(order) {
  if (!order.payment_proof_url) throw fail(404, 'This order has no payment proof')
  const buffer = await readFile(order.payment_proof_url)
  const type = buffer ? sniffType(buffer) : null
  if (!buffer || !IMAGE_TYPES.includes(type)) throw fail(404, 'The payment proof for this order could not be found')
  return { buffer, type }
}

const getUserPaymentProof = async (userId, orderId) => readPaymentProof(await getUserOrder(userId, orderId))
const getPaymentProof = async (orderId) => readPaymentProof(await getOrderById(orderId))

async function listUserOrders(userId, query) {
  const { page, limit, skip } = parsePagination(query, 10, 50)
  const where = { user_id: userId }

  if (query.status) where.status = query.status

  const [orders, total] = await Promise.all([
    prisma.printingOrder.findMany({
      where,
      skip,
      take: limit,
      orderBy: { created_at: 'desc' },
      include: { payments: PAYMENTS_INCLUDE },
    }),
    prisma.printingOrder.count({ where }),
  ])

  return { orders, meta: paginationMeta(total, page, limit) }
}

async function getUserOrder(userId, orderId) {
  const order = await prisma.printingOrder.findFirst({
    where: { id: orderId, user_id: userId },
    include: { payments: PAYMENTS_INCLUDE },
  })

  if (!order) {
    const err = new Error('Order not found')
    err.status = 404
    throw err
  }

  return order
}

/**
 * Cancels an order and, in the same transaction, gives back what it was holding: its
 * coupon use (so the code can be used again) and the referral credit spent on it.
 * `where` is the gate: only the request that actually flips the order cancels and releases,
 * so a double click or two admins cancel once. Every cancel path goes through here.
 * Money already paid is not touched: a refund is arranged by hand.
 */
async function cancelAndRelease(order, where, actor = orderEvents.SYSTEM) {
  await prisma.$transaction(async (tx) => {
    const gate = await tx.printingOrder.updateMany({ where: { ...where, id: order.id, status: { not: 'CANCELLED' } }, data: { status: 'CANCELLED' } })
    if (gate.count !== 1) throw fail(409, 'This order changed while it was being cancelled. Refresh and check it again.')
    await orderEvents.recordOrderEvent(tx, { orderId: order.id, code: 'ORDER_CANCELLED', status: 'CANCELLED', detail: { from: order.status }, actor })
    await coupons.releaseRedemption(tx, order.id)
    await rewards.refundCredit(tx, order)
  }, { timeout: 15000 })
}

async function cancelOrder(userId, orderId) {
  const order = await getUserOrder(userId, orderId)

  if (order.status !== 'PENDING') {
    const err = new Error('Only pending orders can be cancelled')
    err.status = 422
    throw err
  }

  // Money has been taken, so stopping the order means a refund: that is done by hand.
  if (order.payment_status === 'PAID') {
    throw fail(422, 'This order is already paid. Contact support to cancel it and arrange a refund.')
  }

  await cancelAndRelease(order, { user_id: userId, status: 'PENDING', payment_status: 'UNPAID' }, orderEvents.customer(userId))
  return getUserOrder(userId, orderId)
}

async function listAllOrders(query) {
  const { page, limit, skip } = parsePagination(query, 20, 50)
  const where = {}

  if (query.status) where.status = query.status
  if (query.vendor_id) where.vendor_id = query.vendor_id

  const [orders, total] = await Promise.all([
    prisma.printingOrder.findMany({
      where,
      skip,
      take: limit,
      orderBy: { created_at: 'desc' },
      include: {
        user: { select: { id: true, username: true, email: true, phone: true } },
        vendor: true,
        payments: PAYMENTS_INCLUDE,
      },
    }),
    prisma.printingOrder.count({ where }),
  ])

  return { orders, meta: paginationMeta(total, page, limit) }
}

async function getOrderById(orderId) {
  const order = await prisma.printingOrder.findUnique({
    where: { id: orderId },
    include: {
      user: {
        select: {
          id: true,
          username: true,
          email: true,
          phone: true,
          profile: { omit: { draft: true, draft_updated_at: true } },
        },
      },
      vendor: true,
      payments: PAYMENTS_INCLUDE,
    },
  })

  if (!order) {
    const err = new Error('Order not found')
    err.status = 404
    throw err
  }

  return order
}

async function updateOrderStatus(orderId, newStatus, adminId = null) {
  const order = await prisma.printingOrder.findUnique({
    where: { id: orderId },
    include: {
      user: { include: { profile: { omit: { draft: true, draft_updated_at: true } } } },
    },
  })

  if (!order) {
    const err = new Error('Order not found')
    err.status = 404
    throw err
  }

  if (!canTransition(order.status, newStatus)) {
    const err = new Error(`Cannot transition from ${order.status} to ${newStatus}`)
    err.status = 422
    throw err
  }

  const include = {
    user: { select: { id: true, username: true, email: true, phone: true } },
    vendor: true,
  }
  let updated
  if (newStatus === 'CANCELLED') {
    // An admin's cancel releases the coupon and the credit exactly as the customer's does.
    await cancelAndRelease(order, { status: order.status }, orderEvents.admin(adminId))
    updated = await prisma.printingOrder.findUnique({ where: { id: orderId }, include })
  } else {
    // Only from the status that was read, and with its history line: two admins moving the
    // same order at once write one change and one line, not two.
    updated = await prisma.$transaction(async (tx) => {
      const gate = await tx.printingOrder.updateMany({ where: { id: orderId, status: order.status }, data: { status: newStatus } })
      if (gate.count !== 1) throw fail(409, 'This order changed while its status was being updated. Refresh and check it again.')
      await orderEvents.recordOrderEvent(tx, { orderId, code: 'STATUS_CHANGED', status: newStatus, detail: { from: order.status }, actor: orderEvents.admin(adminId) })
      return tx.printingOrder.findUnique({ where: { id: orderId }, include })
    })
  }

  return { order: updated, previousStatus: order.status, userWithProfile: order.user }
}

module.exports = {
  quoteWithDiscounts,
  getReorderTemplate,
  quoteTeamOrder,
  createTeamOrder,
  cancelAndRelease,
  createOrder,
  previewPrintFile,
  getUserPrintFile,
  savePaymentProof,
  getUserPaymentProof,
  getPaymentProof,
  PAYMENTS_INCLUDE,
  presentOrder,
  listUserOrders,
  getUserOrder,
  cancelOrder,
  listAllOrders,
  getOrderById,
  updateOrderStatus,
  canTransition,
  parseNotes,
}
