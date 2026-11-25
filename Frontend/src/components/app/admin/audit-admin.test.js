import test from "node:test"
import assert from "node:assert/strict"
import {
  actionLabel, actionTone, actorName, auditEntryPath, detailView, EMPTY_FILTERS, exportQuery, formatWhen, isFiltered, listQuery, PAGE_SIZE, targetLabel, targetPath, valueText,
} from "./audit-admin.js"

const ID = "2b0f7a52-3c7f-4b0e-9a55-0f6a3d1c9e11"

test("an action code reads as a title, whatever it is", () => {
  assert.equal(actionLabel("USER_ROLE_CHANGED"), "User Role Changed")
  assert.equal(actionLabel("ORDERS_EXPORTED"), "Orders Exported")
  assert.equal(actionLabel("AUDIT_LOG_EXPORTED"), "Audit Log Exported")
  assert.equal(actionLabel("ORDER_MARKED_PAID"), "Order Marked Paid")
  assert.equal(actionLabel("SENT_TO_VENDOR"), "Sent to Vendor")
  assert.equal(actionLabel("TO_BE"), "To Be")
  assert.equal(actionLabel(""), "Unknown Action")
  assert.equal(actionLabel(null), "Unknown Action")
  assert.equal(targetLabel("ORDER"), "Order")
  assert.equal(targetLabel(null), "")
})

test("failed and refused things stand out; power and money are marked; the rest is plain", () => {
  for (const action of ["STEP_UP_FAILED", "STEP_UP_LOCKED", "ADMIN_SIGN_IN_FAILED", "ADMIN_ACTION_UNLISTED"]) assert.equal(actionTone(action), "alert", action)
  for (const action of ["USER_ROLE_CHANGED", "ORDER_REFUNDED", "USER_CREDIT_ADJUSTED", "USERS_EXPORTED", "COUPON_DELETED", "ADMIN_SIGN_IN", "USER_STATUS_CHANGED"]) assert.equal(actionTone(action), "strong", action)
  for (const action of ["BLOG_POST_UPDATED", "ORDER_NOTE_ADDED", "", null]) assert.equal(actionTone(action), "plain", String(action))
})

test("who did it, and when", () => {
  assert.equal(actorName({ actor_email: "boss@example.com", actor_id: ID }), "boss@example.com")
  assert.equal(actorName({ actor_id: ID }), "Deleted admin")
  assert.equal(actorName({}), "Nobody signed in")
  assert.equal(formatWhen(""), "")
  assert.equal(formatWhen("nonsense"), "")
  assert.match(formatWhen("2026-11-23T08:20:09Z"), /2026/)
  assert.match(formatWhen("2026-11-23T08:20:09Z"), /:\d{2}:\d{2}/)
})

test("the list query carries only what is set, in shapes the server accepts", () => {
  assert.deepEqual(listQuery(EMPTY_FILTERS), { limit: PAGE_SIZE })
  assert.deepEqual(listQuery({ ...EMPTY_FILTERS, actor: `  ${ID} `, action: "USER_ROLE_CHANGED", target_type: "USER", q: " role " }, 3), {
    actor: ID, action: "USER_ROLE_CHANGED", target_type: "USER", q: "role", page: 3, limit: PAGE_SIZE,
  })
  // Things the server would refuse never leave the page.
  assert.deepEqual(listQuery({ action: "DROP TABLE;", target_type: "a b", from: "yesterday", to: "2026-13", q: "x".repeat(300) }).q.length, 100)
  assert.equal("action" in listQuery({ action: "DROP TABLE;" }), false)
  assert.equal("from" in listQuery({ from: "yesterday" }), false)
  // A range typed backwards is turned round.
  assert.deepEqual(listQuery({ from: "2026-05-09", to: "2026-05-01" }), { from: "2026-05-01", to: "2026-05-09", limit: PAGE_SIZE })
  assert.equal("page" in listQuery({}, 1), false)
  assert.equal("page" in listQuery({}, 0), false)

  assert.deepEqual(exportQuery({ q: "refund", from: "2026-05-01" }), { from: "2026-05-01", q: "refund" })
  assert.equal(isFiltered(EMPTY_FILTERS), false)
  assert.equal(isFiltered({ ...EMPTY_FILTERS, q: "a" }), true)
})

test("a line links to its target only when there is a page for it", () => {
  assert.match(targetPath({ target_type: "USER", target_id: ID }), new RegExp(`user=${ID}`))
  assert.match(targetPath({ target_type: "ORDER", target_id: ID }), new RegExp(`order=${ID}`))
  assert.match(targetPath({ target_type: "VENDOR", target_id: ID }), new RegExp(`vendor=${ID}`))
  assert.equal(targetPath({ target_type: "COUPON", target_id: ID }), "")
  // An id that is not one never becomes part of an address.
  assert.equal(targetPath({ target_type: "USER", target_id: "javascript:alert(1)" }), "")
  assert.equal(targetPath({ target_type: "USER", target_id: `${ID}&user=other` }), "")
  assert.equal(targetPath({}), "")
  assert.match(auditEntryPath(ID), new RegExp(`audit-log\\?entry=${ID}$`))
})

test("the detail panel: before and after side by side, everything else as facts, always plain text", () => {
  const view = detailView({ username: "bob", before: { role: "USER" }, after: { role: "ADMIN" }, sessions_ended: true, filter: { q: "a", status: "PAID" }, rows: 12, empty: {} })
  assert.deepEqual(view.changes, [{ key: "role", label: "Role", before: "USER", after: "ADMIN" }])
  assert.deepEqual(view.facts, [
    { key: "username", label: "Username", value: "bob" },
    { key: "sessions_ended", label: "Sessions Ended", value: "Yes" },
    { key: "filter.q", label: "Filter: Q", value: "a" },
    { key: "filter.status", label: "Filter: Status", value: "PAID" },
    { key: "rows", label: "Rows", value: "12" },
  ])
  // A key only on one side still shows, with a dash for the missing half.
  assert.deepEqual(detailView({ before: { is_active: true }, after: { is_active: false, note: "x" } }).changes, [
    { key: "is_active", label: "Active", before: "Yes", after: "No" },
    { key: "note", label: "Note", before: "—", after: "x" },
  ])
  assert.deepEqual(detailView({ before: "old", after: 3 }).facts, [{ key: "before", label: "Before", value: "old" }, { key: "after", label: "After", value: "3" }])
  assert.deepEqual(detailView(null), { changes: [], facts: [] })
  assert.deepEqual(detailView([1, 2]), { changes: [], facts: [] })
  assert.equal(valueText(["a", { b: 1 }]), '["a",{"b":1}]')
  assert.equal(valueText("<img src=x onerror=alert(1)>"), "<img src=x onerror=alert(1)>")
  assert.equal(valueText(0), "0")
  assert.equal(valueText(false), "No")
  assert.equal(valueText(""), "—")
})
