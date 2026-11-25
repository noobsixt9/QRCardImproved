/* Helpers for the dashboard's "Follow-Ups Due" panel. */

const DAY = 86_400_000

function overdueLabel(iso, now) {
  const due = iso ? new Date(iso).getTime() : NaN
  if (Number.isNaN(due)) return "Due"
  const days = Math.floor((now - due) / DAY)
  if (days <= 0) return "Due Today"
  return days === 1 ? "1 Day Overdue" : `${days} Days Overdue`
}

/** Contacts whose follow-up date has passed, longest overdue first. */
export function dueFollowUps(contacts, now) {
  if (!Array.isArray(contacts)) return []
  return contacts
    .filter((contact) => contact?.followUpDue === true)
    .map((contact) => ({
      id: contact.id,
      name: contact.name || "Unnamed",
      metAt: contact.metAt || "",
      dueAt: contact.followUpAt ? new Date(contact.followUpAt).getTime() || 0 : 0,
      overdue: overdueLabel(contact.followUpAt, now),
    }))
    .sort((a, b) => a.dueAt - b.dueAt)
}

export const contactInitials = (name = "") =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join("") || "?"
