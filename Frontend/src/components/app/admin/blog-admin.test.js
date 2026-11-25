// Run with: node --test src/components/app/admin/blog-admin.test.js
import test from "node:test"
import assert from "node:assert/strict"
import {
  EMPTY_FORM, formOf, sameForm, slugify, tidySlugInput, isValidSlug, addTags, formProblems, payloadOf, nepaliState, applyFormat, altFromFileName,
  draftKey, currentAccountId, readDraft, writeDraft, clearDraft, purgeForeignDrafts, DRAFT_PREFIX, formatWhen,
} from "./blog-admin.js"

/** A localStorage stand-in. */
function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    get length() { return map.size },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)) },
    removeItem: (key) => { map.delete(key) },
    keys: () => [...map.keys()],
  }
}

const A = "0b3f2c1a-1111-4222-8333-444455556666"
const B = "9c8d7e6f-aaaa-4bbb-8ccc-ddddeeeeffff"
const POST = "11111111-2222-4333-8444-555555555555"

test("form: a saved post becomes strings and a tag list; equality ignores nothing that is sent", () => {
  const form = formOf({ title: "T", title_ne: null, excerpt: null, body: "B", slug: "t", cover_url: null, tags: ["a", 5, "b"] })
  assert.deepEqual(form, { ...EMPTY_FORM, title: "T", body: "B", slug: "t", tags: ["a", "b"] })
  assert.deepEqual(formOf(null), EMPTY_FORM)
  assert.notEqual(formOf(null).tags, EMPTY_FORM.tags)
  assert.equal(sameForm(form, { ...form }), true)
  assert.equal(sameForm(form, { ...form, body_ne: "x" }), false)
  assert.equal(sameForm(form, { ...form, tags: ["b", "a"] }), false)
  assert.equal(sameForm(form, null), false)
})

test("slugs: the same rules as the server", () => {
  assert.equal(slugify("How to Make a Digital Visiting Card in Nepal (Step by Step)"), "how-to-make-a-digital-visiting-card-in-nepal-step-by-step")
  assert.equal(slugify("नेपालमा डिजिटल कार्ड"), "")
  assert.equal(slugify("Café Menü 2026"), "cafe-menu-2026")
  assert.ok(slugify("word ".repeat(60)).length <= 80)
  assert.equal(tidySlugInput("  QR Tips_for  Shops!! "), "qr-tips-for-shops-")
  assert.equal(tidySlugInput("a--b"), "a-b")
  assert.equal(isValidSlug("qr-tips"), true)
  for (const bad of ["", "-a", "a-", "a--b", "A", "a b", "a".repeat(81)]) assert.equal(isValidSlug(bad), false, bad)
})

test("tags: lowercase, no repeats, at most 8 of at most 24 characters", () => {
  assert.deepEqual(addTags(["qr"], " QR,  Small  Shops ,नेपाल,"), { tags: ["qr", "small shops", "नेपाल"], error: "" })
  assert.match(addTags([], "x".repeat(25)).error, /24/)
  assert.match(addTags([], "<b>").error, /letters/)
  const full = Array.from({ length: 8 }, (_, i) => `t${i}`)
  assert.deepEqual(addTags(full, "one more").tags, full)
  assert.match(addTags(full, "one more").error, /up to 8/)
  assert.deepEqual(addTags(undefined, null), { tags: [], error: "" })
})

test("what is sent: empty optional fields are null; a new post sends no slug unless one was typed", () => {
  const form = { ...EMPTY_FORM, title: "QR Tips", body: "Text", tags: ["qr"] }
  assert.deepEqual(payloadOf(form, { isNew: true }), { title: "QR Tips", title_ne: null, excerpt: null, excerpt_ne: null, body: "Text", body_ne: null, cover_url: null, tags: ["qr"] })
  assert.equal(payloadOf({ ...form, slug: "my-slug" }, { isNew: true }).slug, "my-slug")
  assert.equal(payloadOf({ ...form, slug: "kept" }, { isNew: false }).slug, "kept")
  assert.deepEqual(formProblems(form), {})
  assert.deepEqual(Object.keys(formProblems({ ...EMPTY_FORM, title: " ", slug: "Bad Slug", excerpt: "x".repeat(301), body_ne: "x".repeat(60001) })).sort(), ["body_ne", "excerpt", "slug", "title"])
  assert.match(formProblems({ ...form, title: "x".repeat(121) }).title, /120/)
})

test("the Nepali indicator", () => {
  assert.equal(nepaliState(EMPTY_FORM), "missing")
  assert.equal(nepaliState({ ...EMPTY_FORM, title_ne: "शीर्षक" }), "partial")
  assert.equal(nepaliState({ ...EMPTY_FORM, excerpt_ne: "सार" }), "partial")
  assert.equal(nepaliState({ ...EMPTY_FORM, title_ne: "शीर्षक", body_ne: "पाठ" }), "complete")
  assert.equal(nepaliState({ ...EMPTY_FORM, title_ne: "  ", body_ne: "\n" }), "missing")
})

test("toolbar: bold and italic wrap the selection, or a placeholder ready to type over", () => {
  assert.deepEqual(applyFormat("make this bold", 5, 9, "bold"), { value: "make **this** bold", start: 7, end: 11 })
  assert.deepEqual(applyFormat("नेपाली पाठ", 0, 6, "italic"), { value: "*नेपाली* पाठ", start: 1, end: 7 })
  const empty = applyFormat("ab", 1, 1, "bold")
  assert.equal(empty.value, "a**bold text**b")
  assert.equal(empty.value.slice(empty.start, empty.end), "bold text")
})

test("toolbar: heading, list and quote mark whole lines, once", () => {
  assert.deepEqual(applyFormat("one\ntwo\nthree", 5, 5, "heading"), { value: "one\n## two\nthree", start: 7, end: 10 })
  assert.equal(applyFormat("one\ntwo\nthree", 1, 9, "list").value, "- one\n- two\n- three")
  assert.equal(applyFormat("- one\ntwo", 0, 9, "list").value, "- one\n- two")
  assert.equal(applyFormat("said", 0, 0, "quote").value, "> said")
  assert.equal(applyFormat("", 0, 0, "heading").value, "## ")
})

test("toolbar: link selects the address; image goes on its own line with its description selected", () => {
  const link = applyFormat("see our guide now", 4, 13, "link")
  assert.equal(link.value, "see [our guide](https://) now")
  assert.equal(link.value.slice(link.start, link.end), "https://")
  assert.equal(applyFormat("", 0, 0, "link").value, "[link text](https://)")

  const image = applyFormat("Intro text.\nMore.", 11, 11, "image", { url: "https://f.example/blog/a.webp", alt: "Shop [counter]" })
  assert.equal(image.value, "Intro text.\n\n![Shop  counter](https://f.example/blog/a.webp)\n\nMore.")
  assert.equal(image.value.slice(image.start, image.end), "Shop  counter")
  assert.equal(applyFormat("", 0, 0, "image", { url: "u" }).value, "![Describe this image](u)\n\n")
  // Out-of-range selections and unknown actions change nothing dangerous.
  assert.deepEqual(applyFormat("abc", 99, 120, "bold").value, "abc**bold text**")
  assert.deepEqual(applyFormat("abc", 1, 2, "nope"), { value: "abc", start: 1, end: 2 })
  assert.equal(altFromFileName("shop-counter_2.final.PNG"), "shop counter 2 final")
  assert.equal(altFromFileName(""), "")
})

test("unsaved text is kept per account and per post, and never read by another account", () => {
  const storage = memoryStorage({ user: JSON.stringify({ id: A }) })
  assert.equal(currentAccountId(storage), A)
  assert.equal(currentAccountId(memoryStorage({ user: "not json" })), "")
  assert.equal(currentAccountId(memoryStorage()), "")
  assert.equal(draftKey(A, POST), `${DRAFT_PREFIX}${A}.${POST}`)
  assert.equal(draftKey(A, "new"), `${DRAFT_PREFIX}${A}.new`)
  assert.equal(draftKey("", POST), "")
  assert.equal(draftKey(A, "../x"), "")

  const form = { ...EMPTY_FORM, title: "Unsaved", body: "Private words" }
  assert.equal(writeDraft(storage, A, POST, form, "2026-11-23T00:00:00.000Z", 1000), true)
  assert.deepEqual(readDraft(storage, A, POST), { form, savedAt: 1000, base: "2026-11-23T00:00:00.000Z" })
  // Another account, the same post: nothing.
  assert.equal(readDraft(storage, B, POST), null)
  assert.equal(readDraft(storage, A, "new"), null)
  assert.equal(readDraft(storage, "", POST), null)
  // No account: nothing is written at all.
  assert.equal(writeDraft(storage, "", POST, form), false)

  clearDraft(storage, A, POST)
  assert.equal(readDraft(storage, A, POST), null)
  // Damaged entries are ignored.
  storage.setItem(draftKey(A, POST), "{broken")
  assert.equal(readDraft(storage, A, POST), null)
  storage.setItem(draftKey(A, POST), JSON.stringify({ form: "text" }))
  assert.equal(readDraft(storage, A, POST), null)
})

test("another admin opening the Blog page removes everyone else's unsaved text", () => {
  const storage = memoryStorage({ token: "t", "qrcard.design.v1": "{}" })
  writeDraft(storage, A, POST, { ...EMPTY_FORM, title: "A's" })
  writeDraft(storage, A, "new", { ...EMPTY_FORM, title: "A's new" })
  writeDraft(storage, B, POST, { ...EMPTY_FORM, title: "B's" })

  assert.equal(purgeForeignDrafts(storage, B), 2)
  assert.deepEqual(storage.keys().sort(), [`${DRAFT_PREFIX}${B}.${POST}`, "qrcard.design.v1", "token"].sort())
  assert.equal(readDraft(storage, B, POST).form.title, "B's")
  // Run again: nothing more to remove. With no account at all, every blog draft goes.
  assert.equal(purgeForeignDrafts(storage, B), 0)
  assert.equal(purgeForeignDrafts(storage, ""), 1)
  assert.deepEqual(storage.keys().sort(), ["qrcard.design.v1", "token"])
  // A storage that throws is survived.
  const broken = { get length() { throw new Error("blocked") }, key: () => null, removeItem: () => {} }
  assert.equal(purgeForeignDrafts(broken, A), 0)
  assert.equal(writeDraft({ setItem: () => { throw new Error("full") } }, A, POST, EMPTY_FORM), false)
})

test("dates in the list", () => {
  assert.equal(formatWhen(""), "")
  assert.equal(formatWhen("nope"), "")
  assert.match(formatWhen("2026-11-23T08:20:00Z"), /Nov 2026/)
})
