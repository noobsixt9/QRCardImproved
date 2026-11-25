/*
 * Small pure helpers for the public blog pages: which language of a post to show, dates
 * (AD and Bikram Sambat), share addresses and the pattern drawn for a post with no cover.
 * Tested in blog-helpers.test.js.
 */
import { formatBsDate } from "../../lib/bs-date.js"

const hasText = (value) => typeof value === "string" && value.trim().length > 0

/**
 * The text of a post in the visitor's language. Nepali is used when the visitor reads Nepali
 * and the post has it; a missing excerpt alone does not make a post "English only".
 *   card → { title, excerpt, minutes, translated }   (`translated`: Nepali is being shown)
 * A full post also gets `body`, and needs a Nepali body to count as translated.
 */
export function localizedPost(post, isNepali) {
  const full = post && "body" in post
  const translated = Boolean(isNepali && post && hasText(post.title_ne) && (full ? hasText(post.body_ne) : post.reading_minutes_ne != null))
  if (!post) return { title: "", excerpt: "", body: "", minutes: 0, translated: false }
  return {
    title: translated ? post.title_ne : post.title,
    excerpt: (translated ? post.excerpt_ne : post.excerpt) || "",
    body: full ? (translated ? post.body_ne : post.body) || "" : "",
    minutes: (translated ? post.reading_minutes_ne : post.reading_minutes) || 0,
    translated,
  }
}

const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

/** The calendar date in Nepal ("2026-11-23") of a moment, or "" for a bad value. Nepal is UTC+5:45 all year. */
export function nepalDate(value) {
  const time = new Date(value).getTime()
  if (!value || Number.isNaN(time)) return ""
  return new Date(time + (5 * 60 + 45) * 60 * 1000).toISOString().slice(0, 10)
}

/**
 * The date a post was published, as text. English: "23 November 2026". Nepali: the Bikram
 * Sambat date with the AD date after it, "मंसिर 7, 2083 (23 November 2026)", or the AD date
 * alone for a date outside the BS table. Digits stay Latin. "" for a bad value.
 */
export function postDate(value, lang = "en") {
  const iso = nepalDate(value)
  if (!iso) return ""
  const [year, month, day] = iso.split("-").map(Number)
  const ad = `${day} ${MONTHS_EN[month - 1]} ${year}`
  if (lang !== "ne") return ad
  const bs = formatBsDate(iso, "ne", { year: true })
  return bs ? `${bs} (${ad})` : ad
}

/** Plain share addresses: no SDK, no script, nothing loaded from these services until the visitor clicks. */
export function shareLinks(url, title = "") {
  const text = title ? `${title} ${url}` : url
  return {
    whatsapp: `https://wa.me/?text=${encodeURIComponent(text)}`,
    viber: `viber://forward?text=${encodeURIComponent(text)}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`,
  }
}

/** A small stable number from a slug, so a post always gets the same pattern. */
export function seedOf(text) {
  let hash = 2166136261
  const value = String(text || "")
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

/**
 * The cells of the pattern drawn in place of a missing cover: a `size` × `size` grid of
 * 0 / 1, the same for the same slug. It only looks like a QR code; it encodes nothing.
 */
export function coverPattern(slug, size = 9) {
  let state = seedOf(slug) || 1
  const next = () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 4294967296
  }
  return Array.from({ length: size }, () => Array.from({ length: size }, () => (next() > 0.52 ? 1 : 0)))
}
