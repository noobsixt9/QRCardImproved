// Run with: node --test src/lib/offline-card.test.js
import test from "node:test"
import assert from "node:assert/strict"
import {
  SNAPSHOT_CACHE, SNAPSHOT_URL, SNAPSHOT_FIELDS, buildSnapshot, saveOfflineCard, readOfflineCard, removeOfflineCard, forgetOfflineData, offlineCardSupported,
} from "./offline-card.js"

const PNG = "data:image/png;base64,iVBORw0KGgo="
const NOW = new Date("2026-11-23T10:00:00Z")
// A public profile answer, with fields the offline page has no use for.
const profile = () => ({
  username: "asha", full_name: "Asha Rai", job_title: "Engineer", company: "Himal Tech", phone: null, phone_access: "request",
  public_email: "asha@himal.example", website: "https://himal.example", bio: "Bio", links: [{ id: "1", url: "https://x.example" }],
  business: { hours: [] }, verification: {}, staff_check: { code: "ABCDE12345" }, token: "should-never-be-here", email: "private@x.example",
})
const codes = () => ({ url: "https://qrcard.dev/u/asha", online: { qr_data_url: PNG }, offline: { qr_data_url: PNG, vcard_content: "BEGIN:VCARD\nVERSION:3.0\nFN:Asha Rai\nEND:VCARD" } })

/** Cache Storage, enough of it for these tests. */
function fakeCaches(initial = {}) {
  const stores = new Map(Object.entries(initial).map(([name, entries]) => [name, new Map(Object.entries(entries))]))
  return {
    stores,
    open: async (name) => {
      if (!stores.has(name)) stores.set(name, new Map())
      const store = stores.get(name)
      return { put: async (url, response) => { store.set(url, response) }, match: async (url) => store.get(url) }
    },
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
  }
}

test("the snapshot holds a fixed list of public fields and nothing else", () => {
  const snapshot = buildSnapshot({ profile: profile(), codes: codes(), avatar: PNG, lang: "ne", now: NOW })
  assert.deepEqual(Object.keys(snapshot).sort(), ["avatar", "card", "lang", "qr", "saved_at", "url", "v", "vcard"])
  assert.deepEqual(Object.keys(snapshot.card), SNAPSHOT_FIELDS)
  assert.deepEqual(snapshot.card, { username: "asha", full_name: "Asha Rai", job_title: "Engineer", company: "Himal Tech", phone: null, public_email: "asha@himal.example", website: "https://himal.example" })
  assert.deepEqual([snapshot.v, snapshot.saved_at, snapshot.lang, snapshot.url], [1, "2026-11-23T10:00:00.000Z", "ne", "https://qrcard.dev/u/asha"])
  const stored = JSON.stringify(snapshot)
  for (const never of ["should-never-be-here", "private@x.example", "ABCDE12345", "x.example\"", "Bearer", "token"]) assert.equal(stored.includes(never), false, never)
})

test("only saved images are kept, and a card with no code is not a snapshot", () => {
  const bad = buildSnapshot({ profile: profile(), codes: { ...codes(), online: { qr_data_url: "https://evil.example/q.png" } }, avatar: "javascript:alert(1)", now: NOW })
  assert.deepEqual([bad.qr.online, bad.avatar], [null, null])
  assert.equal(buildSnapshot({ profile: profile(), codes: { online: {}, offline: {} }, now: NOW }), null)
  assert.equal(buildSnapshot({ profile: { full_name: "No Username" }, codes: codes() }), null)
  assert.equal(buildSnapshot({ profile: null, codes: codes() }), null)
  assert.equal(buildSnapshot(), null)
  assert.equal(buildSnapshot({ profile: profile(), codes: { ...codes(), offline: { qr_data_url: PNG, vcard_content: "<html>" } }, now: NOW }).vcard, null)
  assert.equal(buildSnapshot({ profile: profile(), codes: codes(), lang: "fr", now: NOW }).lang, "en")
  assert.equal(buildSnapshot({ profile: { ...profile(), full_name: "x".repeat(900) }, codes: codes(), now: NOW }).card.full_name.length, 300)
})

test("saved, read back, switched off", async () => {
  const caches = fakeCaches()
  const snapshot = buildSnapshot({ profile: profile(), codes: codes(), now: NOW })
  assert.equal(await saveOfflineCard(snapshot, { caches }), true)
  assert.deepEqual([...caches.stores.keys()], [SNAPSHOT_CACHE])
  assert.deepEqual([...caches.stores.get(SNAPSHOT_CACHE).keys()], [SNAPSHOT_URL])
  assert.deepEqual(await readOfflineCard({ caches }), snapshot)
  assert.equal(await removeOfflineCard({ caches }), true)
  assert.equal(await readOfflineCard({ caches }), null)
  // Nothing that is not a snapshot is ever written.
  assert.equal(await saveOfflineCard({ token: "x" }, { caches }), false)
  assert.equal(await saveOfflineCard(null, { caches }), false)
  assert.equal(offlineCardSupported(caches), true)
})

test("signing out deletes the saved card and every cache of this product, and tells the worker", async () => {
  const caches = fakeCaches({ [SNAPSHOT_CACHE]: { [SNAPSHOT_URL]: new Response("{}") }, "qrcard-shell-v1": { "/offline-card.html": new Response("x") }, "someone-elses-cache": { "/x": new Response("x") } })
  const messages = []
  await forgetOfflineData({ caches, serviceWorker: { controller: { postMessage: (message) => messages.push(message) } } })
  assert.deepEqual([...caches.stores.keys()], ["someone-elses-cache"])
  assert.deepEqual(messages, [{ type: "QRCARD_SW_SIGNED_OUT" }])
  // No storage, no worker, a storage that throws: never an error.
  await forgetOfflineData({ caches: null, serviceWorker: null })
  await forgetOfflineData({ caches: { keys: async () => { throw new Error("blocked") } }, serviceWorker: { controller: { postMessage: () => { throw new Error("gone") } } } })
  assert.equal(await readOfflineCard({ caches: { open: async () => { throw new Error("blocked") } } }), null)
})
