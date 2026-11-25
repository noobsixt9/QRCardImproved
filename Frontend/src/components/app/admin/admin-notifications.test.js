/* Run with: node --test src/components/app/admin/admin-notifications.test.js */
import test from "node:test"
import assert from "node:assert/strict"
import { ADMIN_NOTIFICATION_KINDS, DEFAULT_ADMIN_NOTIFICATION_PREFERENCES, readAdminNotificationPreferences } from "./admin-notifications.js"

test("one switch per kind the server knows, all on by default", () => {
  assert.deepEqual(ADMIN_NOTIFICATION_KINDS.map((kind) => kind.key), ["order", "payment", "plan_purchase", "message"])
  assert.deepEqual(DEFAULT_ADMIN_NOTIFICATION_PREFERENCES, { order: true, payment: true, plan_purchase: true, message: true })
})

test("titles are Title Case and descriptions are sentences", () => {
  const small = ["a", "an", "and", "for", "of", "the", "to"]
  for (const kind of ADMIN_NOTIFICATION_KINDS) {
    for (const [index, word] of kind.title.split(" ").entries()) {
      if (index > 0 && small.includes(word)) continue
      assert.match(word, /^[A-Z]/, `${kind.key}: "${kind.title}"`)
    }
    if (kind.description) {
      assert.match(kind.description, /^[A-Z].*\.$/, kind.key)
      assert.ok(kind.description.length <= 160, kind.key)
    }
  }
})

test("only true and false are taken from what was saved", () => {
  assert.deepEqual(readAdminNotificationPreferences({ order: false, payment: "no", message: 0, other: false }), { order: false, payment: true, plan_purchase: true, message: true })
  for (const bad of [null, undefined, "x", 4, [false]]) assert.deepEqual(readAdminNotificationPreferences(bad), DEFAULT_ADMIN_NOTIFICATION_PREFERENCES)
  assert.notEqual(readAdminNotificationPreferences(null), DEFAULT_ADMIN_NOTIFICATION_PREFERENCES, "a copy, never the defaults themselves")
})
