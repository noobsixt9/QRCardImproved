/*
 * The admin panel's notification switches, in the order Settings shows them. `key` is the
 * server's name for the kind (Backend admin.alerts.js KINDS). English only, like the panel.
 */
export const ADMIN_NOTIFICATION_KINDS = [
  { key: "order", title: "New Print Orders" },
  { key: "payment", title: "Payments to Check", description: "Slips uploaded, online payments, duplicate charges." },
  { key: "plan_purchase", title: "Plan Purchases" },
  { key: "message", title: "Contact Messages" },
]

/** What the switches show until the saved choices arrive: the server's own defaults (everything on). */
export const DEFAULT_ADMIN_NOTIFICATION_PREFERENCES = Object.fromEntries(ADMIN_NOTIFICATION_KINDS.map((kind) => [kind.key, true]))

/** The saved choices with every kind present; anything that is not true or false keeps its default. */
export function readAdminNotificationPreferences(saved) {
  const preferences = { ...DEFAULT_ADMIN_NOTIFICATION_PREFERENCES }
  if (saved && typeof saved === "object" && !Array.isArray(saved)) {
    for (const kind of ADMIN_NOTIFICATION_KINDS) {
      if (typeof saved[kind.key] === "boolean") preferences[kind.key] = saved[kind.key]
    }
  }
  return preferences
}
