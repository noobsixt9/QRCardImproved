// Run with: node --test src/components/blog/blog-helpers.test.js
import test from "node:test"
import assert from "node:assert/strict"
import { localizedPost, nepalDate, postDate, shareLinks, coverPattern, seedOf } from "./blog-helpers.js"

const card = { title: "QR Tips", title_ne: "QR सुझाव", excerpt: "Short", excerpt_ne: null, reading_minutes: 3, reading_minutes_ne: 4 }
const post = { ...card, body: "English body", body_ne: "नेपाली पाठ" }

test("language: Nepali only when the visitor reads Nepali and the post has it", () => {
  assert.deepEqual(localizedPost(card, false), { title: "QR Tips", excerpt: "Short", body: "", minutes: 3, translated: false })
  assert.deepEqual(localizedPost(card, true), { title: "QR सुझाव", excerpt: "", body: "", minutes: 4, translated: true })
  assert.equal(localizedPost({ ...card, title_ne: " " }, true).translated, false)
  assert.equal(localizedPost({ ...card, reading_minutes_ne: null }, true).translated, false)
  assert.deepEqual(localizedPost(post, true), { title: "QR सुझाव", excerpt: "", body: "नेपाली पाठ", minutes: 4, translated: true })
  // A full post with a Nepali title but no Nepali body is shown in English, whole.
  assert.deepEqual(localizedPost({ ...post, body_ne: null }, true), { title: "QR Tips", excerpt: "Short", body: "English body", minutes: 3, translated: false })
  assert.equal(localizedPost(null, true).title, "")
})

test("dates: the day in Nepal, and Bikram Sambat in Nepali", () => {
  assert.equal(nepalDate("2026-11-23T10:00:00Z"), "2026-11-23")
  // 19:00 UTC is already the next day in Nepal (00:45).
  assert.equal(nepalDate("2026-11-23T19:00:00Z"), "2026-11-24")
  assert.equal(nepalDate("not a date"), "")
  assert.equal(nepalDate(null), "")
  assert.equal(postDate("2026-11-23T10:00:00Z", "en"), "23 November 2026")
  assert.match(postDate("2026-04-14T06:00:00Z", "ne"), /^\S+ 1, 2083 \(14 April 2026\)$/)
  // Outside the BS table: the AD date alone, never a wrong one.
  assert.equal(postDate("1990-01-05T06:00:00Z", "ne"), "5 January 1990")
  assert.equal(postDate("", "ne"), "")
})

test("share addresses carry the article address, encoded", () => {
  const links = shareLinks("https://qrcard.example/blog/qr-tips?a=1&b=2", "QR Tips & Tricks")
  assert.equal(links.whatsapp, "https://wa.me/?text=QR%20Tips%20%26%20Tricks%20https%3A%2F%2Fqrcard.example%2Fblog%2Fqr-tips%3Fa%3D1%26b%3D2")
  assert.equal(links.facebook, "https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fqrcard.example%2Fblog%2Fqr-tips%3Fa%3D1%26b%3D2")
  assert.ok(links.viber.startsWith("viber://forward?text=QR%20Tips"))
})

test("the cover pattern is the same for the same slug and differs between slugs", () => {
  const a = coverPattern("qr-tips")
  assert.deepEqual(a, coverPattern("qr-tips"))
  assert.notDeepEqual(a, coverPattern("networking"))
  assert.equal(a.length, 9)
  assert.ok(a.every((row) => row.length === 9 && row.every((cell) => cell === 0 || cell === 1)))
  assert.equal(typeof seedOf(""), "number")
  assert.equal(coverPattern("", 4).length, 4)
})
