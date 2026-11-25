// Run with: node --test src/components/app/public/queue-utils.test.js
import assert from "node:assert/strict"
import { test } from "node:test"
import {
  POLL_MAX_MS, POLL_MS, formatEstimate, isOptionalPhone, isTicketToken, pollDelay, readQueue, readQueues, readTicket,
  ticketEnded, ticketLink, waitingText, wasJustCalled,
} from "./queue-utils.js"

const t = (key, vars = {}) => `${key}${Object.keys(vars).length ? `|${Object.entries(vars).map(([k, v]) => `${k}=${v}`).join(",")}` : ""}`

test("the estimate is always worded as a range or an upper bound", () => {
  assert.equal(formatEstimate({ min: 20, max: 30 }, t), "estimate.minutes|min=20,max=30")
  assert.equal(formatEstimate({ min: 0, max: 10 }, t), "estimate.under|max=10")
  assert.equal(formatEstimate({ min: 70, max: 90 }, t), "estimate.minutes|min=70,max=90")
  // Past an hour and a half it is said in hours, rounded outward to half hours.
  assert.equal(formatEstimate({ min: 80, max: 120 }, t), "estimate.hours|min=1,max=2")
  assert.equal(formatEstimate({ min: 100, max: 155 }, t), "estimate.hours|min=1.5,max=3")
  assert.equal(formatEstimate(null, t), "")
})

test("waiting counts", () => {
  assert.equal(waitingText(0, t), "public.waiting.none")
  assert.equal(waitingText(1, t), "public.waiting.one|n=1")
  assert.equal(waitingText(7, t), "public.waiting.other|n=7")
})

test("polling backs off on failures and never past two minutes", () => {
  assert.equal(pollDelay(0), POLL_MS)
  assert.equal(pollDelay(1), POLL_MS * 2)
  assert.equal(pollDelay(2), POLL_MS * 4)
  assert.equal(pollDelay(50), POLL_MAX_MS)
  assert.equal(pollDelay(-3), POLL_MS)
  assert.equal(pollDelay("x"), POLL_MS)
  assert.ok(POLL_MS >= 10000 && POLL_MS <= 15000, "a visible page asks every 10 to 15 seconds")
  for (let n = 0; n < 12; n += 1) assert.ok(pollDelay(n + 1) >= pollDelay(n))
})

test("only a real ticket token is ever stored or sent", () => {
  assert.equal(isTicketToken("a".repeat(48)), true)
  assert.equal(isTicketToken("A".repeat(48)), false)
  assert.equal(isTicketToken("abc"), false)
  assert.equal(isTicketToken("../../etc"), false)
  assert.equal(isTicketToken(null), false)
  assert.equal(ticketLink("https://qrcard.dev/u/clinic", "ab12"), "https://qrcard.dev/u/clinic?ticket=ab12")
})

test("an optional phone", () => {
  for (const ok of ["", "  ", "9841000000", "+977 984-1000000", "01-4411223"]) assert.equal(isOptionalPhone(ok), true, ok)
  for (const bad of ["12", "call me", "98410000001234567", "984x100000"]) assert.equal(isOptionalPhone(bad), false, bad)
})

test("the server's answers are read defensively", () => {
  const queue = { id: "q", name: "OPD", note: "Bring card", is_open: true, now_serving: 4, next: [5, 6, 7, 8], waiting: 6, full: false, estimate: { min: 25, max: 40 } }
  assert.deepEqual(readQueue(queue), { id: "q", name: "OPD", note: "Bring card", isOpen: true, nowServing: 4, next: [5, 6, 7], waiting: 6, full: false, estimate: { min: 25, max: 40 } })
  assert.equal(readQueue({ name: "x" }), null)
  assert.deepEqual(readQueues({ queues: [queue, null, { id: 1 }] }).map((q) => q.id), ["q"])
  assert.deepEqual(readQueues(null), [])

  const ticket = readTicket({ status: "waiting", number: 9, ahead: 3, estimate: { min: 10, max: 20 }, called_at: null, username: "clinic", queue, name: "Me" })
  assert.deepEqual([ticket.status, ticket.number, ticket.ahead, ticket.estimate, ticket.username, ticket.queue.nowServing], ["WAITING", 9, 3, { min: 10, max: 20 }, "clinic", 4])
  assert.equal(readTicket({ status: "FLYING", number: 1 }), null)
  assert.equal(readTicket({ status: "WAITING" }), null)
  assert.equal(readTicket(null), null)
  assert.equal(readTicket({ status: "CALLED", number: 2, estimate: { min: 5, max: 0 } }).estimate, null)
})

test("when to alert the visitor, and when a ticket is over", () => {
  const waiting = { status: "WAITING", calledAt: null }
  const called = { status: "CALLED", calledAt: "2026-11-23T05:00:00.000Z" }
  const recalled = { status: "CALLED", calledAt: "2026-11-23T05:02:00.000Z" }
  assert.equal(wasJustCalled(waiting, called), true)
  assert.equal(wasJustCalled(null, called), true, "a page opened while already called")
  assert.equal(wasJustCalled(called, called), false, "the same call is not repeated on every poll")
  assert.equal(wasJustCalled(called, recalled), true, "Recall alerts again")
  assert.equal(wasJustCalled(called, waiting), false)
  assert.equal(wasJustCalled(waiting, null), false)
  assert.deepEqual(["WAITING", "CALLED", "SKIPPED", "SERVED", "CANCELLED", "EXPIRED"].map((status) => ticketEnded({ status })), [false, false, false, true, true, true])
  assert.equal(ticketEnded(null), false)
})
