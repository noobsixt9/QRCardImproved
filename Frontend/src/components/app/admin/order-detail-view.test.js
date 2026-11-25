/* Run with: node --test src/components/app/admin/order-detail-view.test.js */
import test from "node:test"
import assert from "node:assert/strict"
import { deliveryOf, itemRows, nepalDateTime, priceBreakdown, progressSteps, recordedRows, telHref } from "./order-detail-view.js"
import { idFromParam, orderDetailPath, ordersSearchPath, userDetailPath, vendorDetailPath } from "./admin-links.js"
import { filtersFromParams, hasFilters, paramsFromFilters, apiFilters } from "./orders-desk.js"

const ID = "3f2a9c1b-0000-4000-8000-000000000001"

test("dates are shown in Nepal time, not the admin's own", () => {
  // 08:20 UTC is 14:05 in Nepal (UTC+5:45).
  assert.match(nepalDateTime("2026-03-01T08:20:00Z"), /^1 Mar 2026, 2:05\s?pm$/i)
  // Late evening UTC is already the next day in Nepal.
  assert.match(nepalDateTime("2026-03-01T19:00:00Z"), /^2 Mar 2026, 12:45\s?am$/i)
  assert.equal(nepalDateTime(null), "—")
  assert.equal(nepalDateTime("not a date"), "—")
})

test("the progress line marks the steps done, current and still to do", () => {
  const states = (status) => progressSteps(status).map((step) => step.state)
  assert.deepEqual(progressSteps("PENDING").map((step) => step.label), ["Pending", "Confirmed", "Processing", "Delivered", "Completed"])
  assert.deepEqual(states("PENDING"), ["current", "todo", "todo", "todo", "todo"])
  assert.deepEqual(states("PROCESSING"), ["done", "done", "current", "todo", "todo"])
  assert.deepEqual(states("COMPLETED"), ["done", "done", "done", "done", "current"])
  // A cancelled order keeps no record of how far it got, so no step is claimed.
  assert.deepEqual(states("CANCELLED"), ["todo", "todo", "todo", "todo", "todo"])
  assert.deepEqual(states("ARCHIVED"), ["todo", "todo", "todo", "todo", "todo"])
})

test("delivery details come from the server's answer, or from the packed notes of a list row", () => {
  assert.deepEqual(
    deliveryOf({ delivery: { name: " Sita Rai ", phone: "9800000001", address: "Baneshwor 10", customer_notes: null }, notes: "ignored" }),
    { name: "Sita Rai", phone: "9800000001", address: "Baneshwor 10", notes: "" },
  )
  assert.deepEqual(
    deliveryOf({ notes: "Product: Paper. Name: Hari. Address: Pokhara 6. Phone: 9841000000. Notes: Ring twice" }),
    { name: "Hari", phone: "9841000000", address: "Pokhara 6", notes: "Ring twice" },
  )
  assert.deepEqual(deliveryOf({ notes: "Product: Paper. Name: Hari. Address: Pokhara 6. Phone: 9841000000. Notes: None" }).notes, "")
  assert.deepEqual(deliveryOf({ notes: "call me first" }), { name: "", phone: "", address: "", notes: "call me first" })
  assert.deepEqual(deliveryOf({}), { name: "", phone: "", address: "", notes: "" })
  assert.deepEqual(deliveryOf(null), { name: "", phone: "", address: "", notes: "" })
})

test("a phone number becomes a tel: link only when it can be dialled", () => {
  assert.equal(telHref("9800000001"), "tel:9800000001")
  assert.equal(telHref("+977 980-000 0001"), "tel:+9779800000001")
  assert.equal(telHref(""), "")
  assert.equal(telHref("ask at the gate"), "")
  assert.equal(telHref(null), "")
})

test("the items list shows what the order recorded and nothing else", () => {
  const rows = (order) => Object.fromEntries(itemRows(order).map((row) => [row.label, row.value]))
  assert.deepEqual(rows({ product: "Printed Paper Visiting Cards - Matte Paper", quantity: 1000, qr_type: "ONLINE", design_config: { product_type: "PAPER_PACK", paper_type: "Matte", corner: "soft", template: "bold" } }), {
    Product: "Printed Paper Visiting Cards - Matte Paper", Quantity: "1,000 Cards", Paper: "Matte", Corners: "Rounded", Design: "Template: bold", "QR Type": "Online",
  })
  assert.deepEqual(rows({ quantity: 1, qr_type: "OFFLINE", design_config: { product_type: "NFC_METAL", custom: true } }), {
    Product: "NFC + QR Smart Card, Brushed Metal", Quantity: "1 Card", Design: "Custom Design", "QR Type": "Offline",
  })
  // A team order has no single design; an order with nothing recorded shows no invented options.
  assert.ok(!("Design" in rows({ is_team_order: true, quantity: 150, design_config: {} })))
  assert.deepEqual(rows({}), { Product: "Printed Paper Visiting Cards", Quantity: "—", Design: "Template: minimal" })
})

test("the price is the server's breakdown, line by line", () => {
  const priced = priceBreakdown({ coupon_code: "DASHAIN", price: { subtotal: 100000, coupon_discount: 5000, credit_used: 2000, delivery: 10000, total: 103000 } })
  assert.deepEqual(priced, {
    lines: [
      { label: "Cards", amount: 100000 },
      { label: "Coupon DASHAIN", amount: 5000, minus: true },
      { label: "Store Credit", amount: 2000, minus: true },
      { label: "Delivery", amount: 10000 },
    ],
    total: 103000, recorded: true, split: true,
  })
  const sum = priced.lines.reduce((total, line) => total + (line.minus ? -line.amount : line.amount), 0)
  assert.equal(sum, priced.total)
  assert.deepEqual(priceBreakdown({ price: { subtotal: 90000, coupon_discount: 0, credit_used: 0, delivery: 0, total: 90000 } }).lines, [
    { label: "Cards", amount: 90000 }, { label: "Delivery", amount: 0 },
  ])
})

test("an order with no stored price shows blanks, never a guess", () => {
  const blank = priceBreakdown({ total_amount: null, price: { subtotal: null, coupon_discount: 0, credit_used: 0, delivery: null, total: null } })
  assert.deepEqual(blank, { lines: [{ label: "Cards and Delivery", amount: null }], total: null, recorded: false, split: false })
  // A row from the list, without the server's breakdown.
  assert.equal(priceBreakdown({ total_amount: null }).recorded, false)
  assert.equal(priceBreakdown({ total_amount: 0 }).recorded, false, "a stored 0 with no discount means no price was recorded")
  assert.equal(priceBreakdown({}).total, null)
})

test("a total that today's prices cannot split is shown whole, with its discounts", () => {
  const whole = priceBreakdown({ coupon_code: "X", price: { subtotal: null, coupon_discount: 5000, credit_used: 0, delivery: null, total: 95000 } })
  assert.deepEqual(whole, {
    lines: [{ label: "Cards and Delivery", amount: 100000 }, { label: "Coupon X", amount: 5000, minus: true }],
    total: 95000, recorded: true, split: false,
  })
  // From a list row: the stored figures only.
  assert.deepEqual(priceBreakdown({ total_amount: 0, coupon_discount: 4000, credit_used: 1000 }), {
    lines: [{ label: "Cards and Delivery", amount: 5000 }, { label: "Coupon", amount: 4000, minus: true }, { label: "Store Credit", amount: 1000, minus: true }],
    total: 0, recorded: true, split: false,
  })
})

test("only recorded moments are listed, oldest first", () => {
  assert.deepEqual(recordedRows({ recorded: [
    { event: "PAID", at: "2026-03-02T09:30:00Z" }, { event: "PLACED", at: "2026-03-01T08:00:00Z" }, { event: "SHIPPED", at: "2026-03-03T08:00:00Z" }, { event: "REFUNDED", at: null },
  ] }), [
    { label: "Order Placed", at: "2026-03-01T08:00:00Z" }, { label: "Paid", at: "2026-03-02T09:30:00Z" },
  ])
  // A list row: what its own fields record.
  assert.deepEqual(recordedRows({ created_at: "2026-03-01T08:00:00Z", payment_status: "UNPAID", paid_at: "2026-03-02T09:30:00Z" }).map((row) => row.label), ["Order Placed"])
  assert.deepEqual(recordedRows({ created_at: "2026-03-01T08:00:00Z", payment_status: "PAID", paid_at: "2026-03-02T09:30:00Z", refunded_at: "2026-03-05T00:00:00Z" }).map((row) => row.label), ["Order Placed", "Paid", "Refund Recorded"])
  assert.deepEqual(recordedRows({}), [])
})

test("each panel has an address, and a malformed id in one opens nothing", () => {
  assert.equal(orderDetailPath(ID), `/admin-orders?q=${ID}&order=${ID}`)
  assert.equal(vendorDetailPath(ID), `/admin-vendors?vendor=${ID}`)
  assert.equal(userDetailPath(ID), `/admin-users?user=${ID}`)
  assert.equal(ordersSearchPath("a b@x.np"), "/admin-orders?q=a%20b%40x.np")
  assert.equal(idFromParam(ID.toUpperCase()), ID)
  assert.equal(idFromParam("3f2a9c1b"), "")
  assert.equal(idFromParam("'; drop table"), "")
  assert.equal(idFromParam(null), "")
})

test("the open order is kept in the address beside the filters, and is not a filter", () => {
  const filters = filtersFromParams(new URLSearchParams(`queue=proofs&page=2&order=${ID}`))
  assert.equal(filters.orderId, ID)
  assert.deepEqual(paramsFromFilters(filters), { queue: "proofs", page: "2", order: ID })
  assert.ok(!("order" in apiFilters(filters)) && !("orderId" in apiFilters(filters)))
  assert.equal(hasFilters(filtersFromParams(new URLSearchParams(`order=${ID}`))), false)
  // Closing the panel drops only the order; a mistyped id opens nothing.
  assert.deepEqual(paramsFromFilters({ ...filters, orderId: "" }), { queue: "proofs", page: "2" })
  assert.equal(filtersFromParams(new URLSearchParams("order=nope")).orderId, "")
  // The link other pages use searches the list for the order and opens its panel.
  const linked = filtersFromParams(new URLSearchParams(orderDetailPath(ID).split("?")[1]))
  assert.equal(linked.q, ID)
  assert.equal(linked.orderId, ID)
})
