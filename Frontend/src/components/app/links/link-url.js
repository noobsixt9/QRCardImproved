import { profileEnglish } from "@/i18n/use-profile-text"

/*
 * Helpers for the URL of a profile link.
 */

const EMAIL = /^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/
const PHONE = /^\+?[\d\s()-]{7,}$/

/**
 * Turns what the user typed into a full URL, or returns an error message.
 * "example.com" gains "https://"; a bare email becomes "mailto:"; a bare
 * phone number becomes "tel:". Returns { url } or { error }.
 * `t` (from useProfileText) puts the error in the chosen language; without it, English.
 */
export function normalizeUrl(input, t = profileEnglish) {
  const raw = (input || "").trim()
  if (!raw) return { error: t("url.empty") }
  if (/\s/.test(raw) && !PHONE.test(raw)) return { error: t("url.spaces") }

  let candidate = raw
  if (EMAIL.test(raw)) candidate = `mailto:${raw}`
  else if (PHONE.test(raw)) candidate = `tel:${raw.replace(/[^\d+]/g, "")}`
  else if (!/^(https?:\/\/|mailto:|tel:)/i.test(raw)) candidate = `https://${raw}`

  let parsed
  try {
    parsed = new URL(candidate)
  } catch {
    return { error: t("url.invalid") }
  }

  if (parsed.protocol === "mailto:") {
    return EMAIL.test(parsed.pathname) ? { url: candidate } : { error: t("url.mailto") }
  }
  if (parsed.protocol === "tel:") {
    return /\d{5,}/.test(parsed.pathname.replace(/\D/g, "")) ? { url: candidate } : { error: t("url.tel") }
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { error: t("url.scheme") }
  }
  if (!parsed.hostname.includes(".") || parsed.hostname.endsWith(".")) {
    return { error: t("url.domain") }
  }
  if (parsed.username || parsed.password) {
    return { error: t("url.credentials") }
  }
  return { url: parsed.href }
}

/** "https://www.example.com/work/" → "example.com/work", for display in a row. */
export function displayUrl(url) {
  return (url || "").replace(/^(https?:\/\/(www\.)?|mailto:|tel:)/i, "").replace(/\/$/, "")
}
