/*
 * Run with: node --test src/components/app/admin/order-next-step.test.js
 * The next step of an order, branch by branch, and its agreement with the server's own
 * queue rules and status moves (read from the Backend folder beside this project).
 */
import test from "node:test"
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { allowedStatuses, moreActions, orderActions, orderNextStep, STATUS_ACTIONS, STATUS_TRANSITIONS } from "./order-next-step.js"

const order = (changes = {}) => ({
  id: "3f2a9c1b-0000-4000-8000-000000000001",
  status: "PENDING",
  payment_method: "COD",
  payment_status: "UNPAID",
  total_amount: 90000,
  has_print_file: true,
  has_payment_proof: false,
  is_team_order: false,
  vendor: null,
  tracking_number: null,
  refunded_at: null,
  ...changes,
})
const VENDOR = { id: "v1", name: "Press", is_active: true }
const next = (changes) => orderNextStep(order(changes)).id
const ids = (changes) => orderActions(order(changes)).map((action) => action.id)

test("pending: a waiting bank slip comes first, otherwise confirm", () => {
  assert.equal(next({ payment_method: "BANK_TRANSFER", has_payment_proof: true }), "check_proof")
  assert.equal(orderNextStep(order({ payment_method: "BANK_TRANSFER", has_payment_proof: true })).label, "Check Payment Proof")
  assert.equal(next({}), "confirm")
  assert.equal(orderNextStep(order()).label, "Confirm Order")
  // A bank transfer with no slip yet, an online order, and a slip on an order already paid.
  assert.equal(next({ payment_method: "BANK_TRANSFER" }), "confirm")
  assert.equal(next({ payment_method: "ESEWA" }), "confirm")
  assert.equal(next({ payment_method: "BANK_TRANSFER", has_payment_proof: true, payment_status: "PAID" }), "confirm")
  // A team order still has to be confirmed first; its artwork comes after.
  assert.equal(next({ is_team_order: true, has_print_file: false }), "confirm")
})

test("a waiting slip is checked first at any open status", () => {
  for (const status of ["CONFIRMED", "PROCESSING", "DELIVERED", "COMPLETED"]) {
    assert.equal(next({ status, payment_method: "BANK_TRANSFER", has_payment_proof: true, vendor: VENDOR }), "check_proof", status)
  }
  assert.notEqual(next({ status: "CANCELLED", payment_method: "BANK_TRANSFER", has_payment_proof: true }), "check_proof")
})

test("confirmed: artwork, then a vendor, then processing", () => {
  assert.equal(next({ status: "CONFIRMED", is_team_order: true, has_print_file: false }), "upload_artwork")
  assert.equal(orderNextStep(order({ status: "CONFIRMED", is_team_order: true, has_print_file: false })).label, "Upload Artwork")
  assert.equal(next({ status: "CONFIRMED", is_team_order: true, has_print_file: true }), "send_to_vendor")
  assert.equal(next({ status: "CONFIRMED" }), "send_to_vendor")
  assert.equal(orderNextStep(order({ status: "CONFIRMED" })).label, "Send to a Vendor")
  // An ordinary order without a stored file is still printable: the layout is drawn when it is sent.
  assert.equal(next({ status: "CONFIRMED", has_print_file: false }), "send_to_vendor")
  assert.equal(next({ status: "CONFIRMED", vendor: VENDOR }), "start_processing")
  assert.equal(next({ status: "CONFIRMED", vendor_id: "v1" }), "start_processing", "the database's own field names work too")
})

test("processing: artwork, a vendor, tracking, then delivered", () => {
  assert.equal(next({ status: "PROCESSING", is_team_order: true, has_print_file: false }), "upload_artwork")
  assert.equal(next({ status: "PROCESSING" }), "send_to_vendor")
  assert.equal(next({ status: "PROCESSING", vendor: VENDOR }), "add_tracking")
  assert.equal(orderNextStep(order({ status: "PROCESSING", vendor: VENDOR })).label, "Add Tracking")
  assert.equal(next({ status: "PROCESSING", vendor: VENDOR, tracking_number: "PT-1" }), "mark_delivered")
  assert.equal(orderNextStep(order({ status: "PROCESSING", vendor: VENDOR, tracking_number: "PT-1" })).label, "Mark Delivered")
  // Without a tracking number the order can still be marked delivered, from More Actions.
  assert.ok(moreActions(order({ status: "PROCESSING", vendor: VENDOR })).some((action) => action.id === "mark_delivered"))
})

test("delivered and completed: collect the cash, then close", () => {
  assert.equal(next({ status: "DELIVERED" }), "mark_paid")
  assert.equal(orderNextStep(order({ status: "DELIVERED" })).label, "Mark Paid")
  assert.equal(next({ status: "DELIVERED", payment_status: "PAID" }), "complete")
  assert.equal(orderNextStep(order({ status: "DELIVERED", payment_status: "PAID" })).label, "Mark Completed")
  assert.equal(next({ status: "DELIVERED", payment_method: "ESEWA", payment_status: "PAID" }), "complete")
  // An unpaid bank transfer with no slip is not chased here: completing stays the step, Mark Paid is offered beside it.
  assert.equal(next({ status: "DELIVERED", payment_method: "BANK_TRANSFER" }), "complete")
  assert.ok(ids({ status: "DELIVERED", payment_method: "BANK_TRANSFER" }).includes("mark_paid"))
  assert.equal(next({ status: "COMPLETED" }), "mark_paid")
  assert.equal(next({ status: "COMPLETED", payment_status: "PAID" }), "none")
  assert.equal(orderNextStep(order({ status: "COMPLETED", payment_status: "PAID" })).label, "Nothing to Do")
  assert.equal(next({ status: "COMPLETED", payment_method: "KHALTI" }), "none")
})

test("cancelled: record the refund when money was taken", () => {
  assert.equal(next({ status: "CANCELLED", payment_status: "PAID" }), "refund")
  assert.equal(orderNextStep(order({ status: "CANCELLED", payment_status: "PAID" })).label, "Record Refund")
  assert.equal(next({ status: "CANCELLED", payment_status: "PAID", refunded_at: "2026-03-05T04:00:00Z" }), "none")
  assert.equal(next({ status: "CANCELLED" }), "none", "never paid")
  assert.equal(next({ status: "CANCELLED", payment_status: "PAID", total_amount: 0 }), "none", "paid for by its discounts: nothing was collected")
  // Paid with no amount on record: it is in the Refunds queue, but the server cannot record a refund against it.
  const unpriced = orderNextStep(order({ status: "CANCELLED", payment_status: "PAID", total_amount: null }))
  assert.equal(unpriced.id, "none")
  assert.match(unpriced.reason, /no amount on record/i)
  // A cancelled order is never offered Mark Paid, even cash on delivery.
  assert.ok(!ids({ status: "CANCELLED" }).includes("mark_paid"))
})

test("an empty or unknown order has nothing to do", () => {
  assert.equal(orderNextStep(null).id, "none")
  assert.equal(orderNextStep({}).id, "none")
  assert.equal(orderNextStep({ status: "ARCHIVED" }).id, "none")
  assert.deepEqual(orderActions(null), [])
  assert.deepEqual(allowedStatuses({ status: "ARCHIVED" }), [])
})

test("every step comes with a label", () => {
  for (const status of Object.keys(STATUS_TRANSITIONS)) {
    const found = orderNextStep(order({ status }))
    assert.ok(found.label)
  }
})

test("only the status moves the server allows are offered", () => {
  assert.deepEqual(ids({}).filter((id) => id in STATUS_ACTIONS), ["confirm", "cancel"])
  assert.deepEqual(ids({ status: "CONFIRMED" }).filter((id) => id in STATUS_ACTIONS), ["start_processing", "cancel"])
  assert.deepEqual(ids({ status: "PROCESSING" }).filter((id) => id in STATUS_ACTIONS), ["mark_delivered"])
  assert.deepEqual(ids({ status: "DELIVERED" }).filter((id) => id in STATUS_ACTIONS), ["complete"])
  assert.deepEqual(ids({ status: "COMPLETED" }).filter((id) => id in STATUS_ACTIONS), [])
  assert.deepEqual(ids({ status: "CANCELLED" }).filter((id) => id in STATUS_ACTIONS), [])
  // The single-order answer names the allowed statuses itself, and that list wins.
  assert.deepEqual(ids({ status: "CONFIRMED", allowed_statuses: ["CANCELLED"] }).filter((id) => id in STATUS_ACTIONS), ["cancel"])
  assert.equal(orderActions(order()).find((action) => action.id === "cancel").destructive, true)
})

test("the other actions follow the order's state", () => {
  assert.deepEqual(ids({}), ["confirm", "mark_paid", "add_tracking", "cancel"])
  assert.deepEqual(ids({ status: "CONFIRMED", payment_method: "ESEWA", payment_status: "PAID" }), ["send_to_vendor", "start_processing", "add_tracking", "cancel"])
  // A team order: artwork while it is open, and no vendor until it has some.
  assert.deepEqual(ids({ status: "CONFIRMED", is_team_order: true, has_print_file: false, payment_status: "PAID" }), ["upload_artwork", "start_processing", "add_tracking", "cancel"])
  const withArt = orderActions(order({ status: "PROCESSING", is_team_order: true, vendor: VENDOR, payment_status: "PAID", tracking_number: "X" }))
  assert.deepEqual(withArt.map((action) => action.label), ["Replace Artwork", "Reassign or Resend to Vendor", "Edit Tracking", "Mark Delivered"])
  assert.ok(!ids({ status: "DELIVERED", is_team_order: true }).includes("upload_artwork"))
  assert.ok(!ids({ status: "DELIVERED", vendor: VENDOR }).includes("send_to_vendor"))
  // A slip that was already accepted can still be looked at.
  assert.equal(orderActions(order({ payment_method: "BANK_TRANSFER", payment_status: "PAID", has_payment_proof: true })).find((action) => action.id === "check_proof").label, "View Payment Proof")
  assert.deepEqual(ids({ status: "CANCELLED", payment_status: "PAID" }), ["refund"])
  assert.deepEqual(ids({ status: "CANCELLED", payment_status: "PAID", refunded_at: "2026-03-05T04:00:00Z" }), ["refund_details"])
  assert.deepEqual(ids({ status: "CANCELLED" }), [])
})

test("More Actions is everything but the next step, and the next step is always something on offer", () => {
  const statuses = Object.keys(STATUS_TRANSITIONS)
  for (const status of statuses) {
    for (const payment_method of ["COD", "BANK_TRANSFER", "ESEWA"]) {
      for (const payment_status of ["UNPAID", "PAID"]) {
        for (const flags of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]) {
          const subject = order({
            status, payment_method, payment_status,
            has_payment_proof: Boolean(flags & 1), is_team_order: Boolean(flags & 2), has_print_file: Boolean(flags & 4), vendor: flags & 8 ? VENDOR : null,
          })
          const step = orderNextStep(subject)
          const all = orderActions(subject).map((action) => action.id)
          if (step.id !== "none") assert.ok(all.includes(step.id), `${step.id} is not on offer for ${JSON.stringify(subject)}`)
          assert.deepEqual(moreActions(subject).map((action) => action.id), all.filter((id) => id !== step.id))
          assert.equal(new Set(all).size, all.length, "no action twice")
        }
      }
    }
  }
})

/* ── Agreement with the server ───────────────────────────────────────────── */

let server = null
try {
  const require = createRequire(import.meta.url)
  server = {
    rules: require("../../../../../Backend/src/modules/admin/admin.orders.rules.js"),
    orders: require("../../../../../Backend/src/modules/orders/order.service.js"),
  }
} catch { /* the Backend folder or its packages are not here: the two tests below are skipped */ }

test("the status table is the server's VALID_TRANSITIONS", { skip: !server && "Backend not found beside the Frontend" }, () => {
  const statuses = server.rules.ORDER_STATUSES
  assert.deepEqual(Object.keys(STATUS_TRANSITIONS).sort(), [...statuses].sort())
  for (const from of statuses) {
    assert.deepEqual(STATUS_TRANSITIONS[from], statuses.filter((to) => server.orders.canTransition(from, to)), from)
  }
  for (const [action, status] of Object.entries(STATUS_ACTIONS)) assert.ok(statuses.includes(status), action)
})

test("the next step agrees with the server's action queues", { skip: !server && "Backend not found beside the Frontend" }, () => {
  const { QUEUES, vendorMove, artworkProblem, refundProblem, rejectProofProblem } = server.rules
  let checked = 0
  for (const status of server.rules.ORDER_STATUSES) {
    for (const payment_method of server.rules.PAYMENT_METHODS) {
      for (const payment_status of server.rules.PAYMENT_STATUSES) {
        for (const total_amount of [90000, 0, null]) {
          for (const flags of Array.from({ length: 32 }, (_, n) => n)) {
            // The database's own shape, which is what the server's rules read.
            const row = {
              id: "3f2a9c1b-0000-4000-8000-000000000001", status, payment_method, payment_status, total_amount,
              payment_proof_url: flags & 1 ? "proofs/a.jpg" : null,
              team_id: flags & 2 ? "t1" : null,
              print_file_url: flags & 4 ? "files/a.pdf" : null,
              vendor_id: flags & 8 ? "v1" : null,
              refunded_at: flags & 16 ? new Date("2026-03-05T04:00:00Z") : null,
              tracking_number: null,
            }
            const step = orderNextStep(row).id
            const inQueue = (id) => QUEUES[id].matches(row)
            const all = orderActions(row).map((action) => action.id)
            checked += 1

            // Each action queue is answered by its own action.
            if (inQueue("proofs")) assert.equal(step, "check_proof")
            if (inQueue("refunds")) assert.equal(step, Number.isInteger(total_amount) && total_amount > 0 ? "refund" : "none")
            if (inQueue("to_confirm") && !inQueue("proofs")) assert.equal(step, "confirm")
            if (inQueue("ready_for_vendor") && !inQueue("proofs")) assert.equal(step, "send_to_vendor")
            if (inQueue("team_artwork") && !inQueue("proofs") && !inQueue("to_confirm")) assert.equal(step, "upload_artwork")
            // And the other way round: the step is never offered to an order outside its queue.
            if (step === "check_proof") assert.ok(inQueue("proofs"))
            if (step === "refund") assert.ok(inQueue("refunds"))
            if (step === "confirm") assert.ok(inQueue("to_confirm"))
            if (step === "upload_artwork") assert.ok(inQueue("team_artwork"))
            if (step === "send_to_vendor" && status === "CONFIRMED") assert.ok(inQueue("ready_for_vendor"))
            if (step === "mark_paid") assert.ok(inQueue("cod_to_collect"))

            // Nothing is offered that the server would refuse.
            const vendor = { id: "v2", is_active: true }
            assert.equal(all.includes("send_to_vendor"), vendorMove(row, vendor).ok, JSON.stringify(row))
            assert.equal(all.includes("upload_artwork"), artworkProblem(row) === null)
            assert.equal(all.includes("refund"), Number.isInteger(total_amount) && total_amount > 0 && refundProblem(row, 1) === null)
            if (rejectProofProblem(row) === null) assert.ok(all.includes("check_proof"))
            for (const [action, to] of Object.entries(STATUS_ACTIONS)) {
              assert.equal(all.includes(action), server.orders.canTransition(status, to), `${action} from ${status}`)
            }
          }
        }
      }
    }
  }
  assert.ok(checked > 4000)
})
