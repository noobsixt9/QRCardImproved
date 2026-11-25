/*
 * Pure helpers for the admin Blog page: the editor's form, slugs, what is sent to the server,
 * the Markdown toolbar's edits, and unsaved text kept in this browser. English only.
 * Tested in blog-admin.test.js.
 */

export const TITLE_MAX = 120
export const EXCERPT_MAX = 300
export const BODY_MAX = 60000
export const SLUG_MAX = 80
export const MAX_TAGS = 8
export const TAG_MAX = 24
export const IMAGE_MAX_BYTES = 3 * 1024 * 1024

export const EMPTY_FORM = {
  title: "", title_ne: "", excerpt: "", excerpt_ne: "", body: "", body_ne: "", slug: "", cover_url: "", tags: [],
}

const text = (value) => (typeof value === "string" ? value : "")

/** A saved post → the editor's form (every field a string, tags a list). */
export function formOf(post) {
  if (!post) return { ...EMPTY_FORM, tags: [] }
  return {
    title: text(post.title), title_ne: text(post.title_ne), excerpt: text(post.excerpt), excerpt_ne: text(post.excerpt_ne),
    body: text(post.body), body_ne: text(post.body_ne), slug: text(post.slug), cover_url: text(post.cover_url),
    tags: Array.isArray(post.tags) ? post.tags.filter((tag) => typeof tag === "string") : [],
  }
}

const FIELDS = ["title", "title_ne", "excerpt", "excerpt_ne", "body", "body_ne", "slug", "cover_url"]

/** True when two forms hold the same text and tags. */
export function sameForm(a, b) {
  if (!a || !b) return false
  return FIELDS.every((field) => text(a[field]) === text(b[field])) && (a.tags || []).join("\n") === (b.tags || []).join("\n")
}

/* ── Slugs ────────────────────────────────────────────────────────────────────────────────── */

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const isValidSlug = (value) => typeof value === "string" && value.length > 0 && value.length <= SLUG_MAX && SLUG_PATTERN.test(value)

/** The same slug the server makes from a title: ASCII letters and digits joined by hyphens; "" for a Nepali-only title. */
export function slugify(title) {
  const ascii = text(title).slice(0, 400).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
  let out = ""
  let gap = false
  for (const ch of ascii) {
    if ((ch >= "a" && ch <= "z") || (ch >= "0" && ch <= "9")) {
      if (gap && out) out += "-"
      out += ch
      gap = false
      if (out.length >= SLUG_MAX) break
    } else {
      gap = true
    }
  }
  return out.slice(0, SLUG_MAX).replace(/-+$/, "")
}

/** What a person types in the slug box, tidied as they type: lowercase, spaces to hyphens, nothing else kept. */
export function tidySlugInput(value) {
  return text(value).toLowerCase().replace(/[\s_]+/g, "-").replace(/[^a-z0-9-]/g, "").replace(/-{2,}/g, "-").replace(/^-/, "").slice(0, SLUG_MAX)
}

/* ── Tags ─────────────────────────────────────────────────────────────────────────────────── */

const TAG_PATTERN = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} -]*$/u

/**
 * Adds what was typed in the tags box ("QR Codes, shops") to the list.
 * Returns { tags, error }: `error` is a sentence when something typed was not added.
 */
export function addTags(current, typed) {
  const tags = [...(current || [])]
  let error = ""
  for (const part of text(typed).split(",")) {
    const tag = part.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase()
    if (!tag || tags.includes(tag)) continue
    if (tag.length > TAG_MAX) { error = `A tag can be up to ${TAG_MAX} characters.`; continue }
    if (!TAG_PATTERN.test(tag)) { error = "A tag may only hold letters, digits, spaces and hyphens."; continue }
    if (tags.length >= MAX_TAGS) { error = `A post can have up to ${MAX_TAGS} tags.`; break }
    tags.push(tag)
  }
  return { tags, error }
}

/* ── What is sent ─────────────────────────────────────────────────────────────────────────── */

/** Problems that stop a save, by field: { title?, slug?, excerpt?, … }. Empty when the form can be sent. */
export function formProblems(form) {
  const problems = {}
  if (!form.title.trim()) problems.title = "Add a title."
  else if (form.title.trim().length > TITLE_MAX) problems.title = `The title can be up to ${TITLE_MAX} characters.`
  if (form.title_ne.trim().length > TITLE_MAX) problems.title_ne = `The title can be up to ${TITLE_MAX} characters.`
  if (form.excerpt.trim().length > EXCERPT_MAX) problems.excerpt = `The excerpt can be up to ${EXCERPT_MAX} characters.`
  if (form.excerpt_ne.trim().length > EXCERPT_MAX) problems.excerpt_ne = `The excerpt can be up to ${EXCERPT_MAX} characters.`
  if (form.body.length > BODY_MAX) problems.body = `The article can be up to ${BODY_MAX.toLocaleString("en-US")} characters.`
  if (form.body_ne.length > BODY_MAX) problems.body_ne = `The article can be up to ${BODY_MAX.toLocaleString("en-US")} characters.`
  if (form.slug && !isValidSlug(form.slug)) problems.slug = "Use lowercase letters, digits and single hyphens, with no hyphen at either end."
  return problems
}

/**
 * The request body for a save. A new post sends its slug only when one was typed: otherwise
 * the server makes it from the title (and adds a number if that one is taken).
 */
export function payloadOf(form, { isNew }) {
  const orNull = (value) => (text(value).trim() ? value : null)
  const payload = {
    title: form.title,
    title_ne: orNull(form.title_ne),
    excerpt: orNull(form.excerpt),
    excerpt_ne: orNull(form.excerpt_ne),
    body: form.body,
    body_ne: orNull(form.body_ne),
    cover_url: orNull(form.cover_url),
    tags: form.tags,
  }
  if (form.slug || !isNew) payload.slug = form.slug
  return payload
}

/** "complete" | "partial" | "missing": how much of the Nepali version is written. */
export function nepaliState(form) {
  const has = [form.title_ne, form.body_ne].map((value) => text(value).trim().length > 0)
  if (has[0] && has[1]) return "complete"
  return has[0] || has[1] || text(form.excerpt_ne).trim() ? "partial" : "missing"
}

/* ── The Markdown toolbar ─────────────────────────────────────────────────────────────────── */

const WRAPS = { bold: ["**", "**", "bold text"], italic: ["*", "*", "italic text"] }
const PREFIXES = { heading: "## ", list: "- ", quote: "> " }

/**
 * One toolbar action on a text and its selection.
 *   kind    "bold" | "italic" | "heading" | "list" | "quote" | "link" | "image"
 *   extra   { url, alt } for "image"
 * Returns { value, start, end }: the new text and the selection to put back (the placeholder
 * or the wrapped words, ready to be typed over).
 */
export function applyFormat(value, start, end, kind, extra = {}) {
  const source = text(value)
  const from = Math.max(0, Math.min(start ?? source.length, source.length))
  const to = Math.max(from, Math.min(end ?? from, source.length))
  const before = source.slice(0, from)
  const selected = source.slice(from, to)
  const after = source.slice(to)

  if (WRAPS[kind]) {
    const [open, close, placeholder] = WRAPS[kind]
    const inner = selected || placeholder
    return { value: `${before}${open}${inner}${close}${after}`, start: from + open.length, end: from + open.length + inner.length }
  }

  if (PREFIXES[kind]) {
    const prefix = PREFIXES[kind]
    // Whole lines: from the start of the first selected line to the end of the last.
    const lineStart = before.lastIndexOf("\n") + 1
    const nextBreak = source.indexOf("\n", to)
    const lineEnd = nextBreak === -1 ? source.length : nextBreak
    const lines = source.slice(lineStart, lineEnd).split("\n")
    const changed = lines.map((line) => (line.startsWith(prefix) ? line : `${prefix}${line}`)).join("\n")
    return { value: `${source.slice(0, lineStart)}${changed}${source.slice(lineEnd)}`, start: lineStart + prefix.length, end: lineStart + changed.length }
  }

  if (kind === "link") {
    const label = selected || "link text"
    const address = "https://"
    const inserted = `[${label}](${address})`
    const addressStart = from + label.length + 3
    return { value: `${before}${inserted}${after}`, start: addressStart, end: addressStart + address.length }
  }

  if (kind === "image") {
    const alt = text(extra.alt).replace(/[[\]\n]/g, " ").trim() || "Describe this image"
    // An image stands on its own line.
    const lead = before && !before.endsWith("\n\n") ? (before.endsWith("\n") ? "\n" : "\n\n") : ""
    const tail = after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n"
    const inserted = `${lead}![${alt}](${text(extra.url)})${tail}`
    const altStart = from + lead.length + 2
    return { value: `${before}${inserted}${after}`, start: altStart, end: altStart + alt.length }
  }

  return { value: source, start: from, end: to }
}

/** A name for the image's description from its file name: "shop-counter_2.png" → "shop counter 2". */
export function altFromFileName(name) {
  return text(name).replace(/\.[A-Za-z0-9]{1,5}$/, "").replace(/[-_.[\]()]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80)
}

/* ── Unsaved text kept in this browser ────────────────────────────────────────────────────── */

/*
 * While an admin types, the form is copied to localStorage under a key that names BOTH the
 * admin's account and the post: "qrcard.blogDraft.<account id>.<post id | new>". It is
 * removed when the post is saved. A draft is only ever read back by the account that wrote
 * it, and purgeForeignDrafts() removes every other account's drafts as soon as someone else
 * opens the Blog page on the same browser (the same promise lib/session.js makes for card
 * designs when a different account signs in).
 */
export const DRAFT_PREFIX = "qrcard.blogDraft."
const safeId = (value) => (typeof value === "string" && /^[A-Za-z0-9-]{1,64}$/.test(value) ? value : "")

export function draftKey(accountId, postId) {
  const account = safeId(accountId)
  const post = safeId(postId)
  return account && post ? `${DRAFT_PREFIX}${account}.${post}` : ""
}

/** The id of the signed-in account as this browser remembers it, or "". */
export function currentAccountId(storage) {
  try {
    const user = JSON.parse(storage.getItem("user") || "null")
    return safeId(user?.id)
  } catch {
    return ""
  }
}

/** The stored draft for this account and post: { form, savedAt, base } or null. */
export function readDraft(storage, accountId, postId) {
  const key = draftKey(accountId, postId)
  if (!key) return null
  try {
    const stored = JSON.parse(storage.getItem(key) || "null")
    if (!stored || typeof stored !== "object" || !stored.form || typeof stored.form !== "object") return null
    return { form: formOf(stored.form), savedAt: Number(stored.savedAt) || 0, base: text(stored.base) }
  } catch {
    return null
  }
}

/** Stores the form. `base` is the post's `updated_at` when the editing started ("" for a new post). */
export function writeDraft(storage, accountId, postId, form, base = "", now = Date.now()) {
  const key = draftKey(accountId, postId)
  if (!key) return false
  try {
    storage.setItem(key, JSON.stringify({ form: formOf(form), savedAt: now, base }))
    return true
  } catch {
    // Storage full or blocked: the editor still works, it just cannot keep unsaved text.
    return false
  }
}

export function clearDraft(storage, accountId, postId) {
  const key = draftKey(accountId, postId)
  if (!key) return
  try { storage.removeItem(key) } catch { /* nothing to remove */ }
}

/** Removes every blog draft that was not written by `accountId` (all of them when it is empty). Returns how many. */
export function purgeForeignDrafts(storage, accountId) {
  const mine = safeId(accountId) ? `${DRAFT_PREFIX}${accountId}.` : null
  const doomed = []
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i)
      if (key && key.startsWith(DRAFT_PREFIX) && !(mine && key.startsWith(mine))) doomed.push(key)
    }
    for (const key of doomed) storage.removeItem(key)
  } catch { /* storage blocked */ }
  return doomed.length
}

/* ── Showing a post in the list ───────────────────────────────────────────────────────────── */

export const STATUS_FILTERS = [
  { value: "", label: "All", count: "all" },
  { value: "PUBLISHED", label: "Published", count: "published" },
  { value: "DRAFT", label: "Drafts", count: "draft" },
]

/** "23 Nov 2026, 14:05" in the admin's own time zone; "" for a bad value. */
export function formatWhen(value) {
  const date = value ? new Date(value) : null
  if (!date || Number.isNaN(date.getTime())) return ""
  return date.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
}
