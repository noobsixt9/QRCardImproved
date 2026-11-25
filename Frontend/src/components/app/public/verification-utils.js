/*
 * Reading the `verification` part of a public profile: `{ work?, student? }`. Each is
 *   { method: "EMAIL", domain, at, organisation }   the owner confirmed an email address at that domain
 *   { method: "ADMIN", checked, at, organisation }  QRCard looked at a document the owner provided
 * An entry without a method is an email one.
 */

/** A domain as the server sends it: a plain lower-case host name. Anything else is not shown. */
const DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/

const text = (value) => (typeof value === "string" ? value.trim() : "")

/** The kinds of document QRCard may say it looked at. Anything else is shown as "a document". */
const CHECKED = ["PAN", "REGISTRATION", "STUDENT_ID", "OTHER"]

/**
 * The verifications to list, workplace first:
 * `[{ kind: "work" | "student", method: "EMAIL" | "ADMIN", organisation, domain?, checked?, at }]`.
 * The server only sends ones that still match the profile; an entry that is not usable is skipped.
 */
export function activeVerifications(verification) {
  if (!verification || typeof verification !== "object") return []
  return ["work", "student"]
    .map((kind) => {
      const entry = verification[kind]
      const organisation = text(entry?.organisation)
      if (!organisation) return null
      if (entry.method === "ADMIN") {
        return { kind, method: "ADMIN", organisation, checked: CHECKED.includes(entry.checked) ? entry.checked : "OTHER", at: text(entry.at) || null }
      }
      const domain = text(entry.domain)
      if ((entry.method !== undefined && entry.method !== "EMAIL") || !DOMAIN.test(domain)) return null
      return { kind, method: "EMAIL", organisation, domain, at: text(entry.at) || null }
    })
    .filter(Boolean)
}

/**
 * "March 2026" for an ISO date, worded by the `t` of useVerifyText(); "" when there is no usable date.
 * Month and year only: the day adds nothing a visitor needs. The year stays in Latin digits.
 */
export function monthYear(iso, t) {
  const date = iso ? new Date(iso) : null
  if (!date || Number.isNaN(date.getTime())) return ""
  return t("date.monthYear", { month: t(`month.${date.getMonth()}`), year: date.getFullYear() })
}
