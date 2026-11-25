// Run with: node --test src/lib/owner-mark.test.js
import test from "node:test"
import assert from "node:assert/strict"
import { readOwnerMarker, profileUsernameOf, ownProfileAddress, storeOwnerToken, readOwnerToken, ownerHeaders, adoptOwnerMarker, ownerSettled } from "./owner-mark.js"

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return { getItem: (key) => (map.has(key) ? map.get(key) : null), setItem: (key, value) => { map.set(key, String(value)) }, removeItem: (key) => { map.delete(key) }, keys: () => [...map.keys()] }
}
const MARKER = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl-_"

test("only public profile addresses name a profile", () => {
  assert.equal(profileUsernameOf("/u/asha"), "asha")
  assert.equal(profileUsernameOf("/s/asha/"), "asha")
  assert.equal(profileUsernameOf("/n/asha%20kc"), "asha kc")
  assert.equal(profileUsernameOf("/v/asha"), "asha")
  for (const path of ["/", "/u", "/u/", "/u/asha/extra", "/login", "/dashboard", "/x/asha", "/u/%E0%A4%A", undefined]) assert.equal(profileUsernameOf(path), "", String(path))
})

test("the marker is read from the address and always taken out of it", () => {
  assert.deepEqual(readOwnerMarker("/u/asha", `?own=${MARKER}`), { had: true, username: "asha", marker: MARKER, search: "" })
  assert.deepEqual(readOwnerMarker("/u/asha", `?src=qr&own=${MARKER}&x=1`), { had: true, username: "asha", marker: MARKER, search: "?src=qr&x=1" })
  // Not shaped like a marker, or not on a profile page: dropped, and still removed.
  for (const value of ["", "abc", "a.b", "<script>.x.y", "a.b.c.d", `${"a".repeat(1100)}.b.c`]) {
    const found = readOwnerMarker("/u/asha", `?own=${encodeURIComponent(value)}&keep=1`)
    assert.deepEqual([found.had, found.marker, found.search], [true, "", "?keep=1"], value.slice(0, 20))
  }
  assert.equal(readOwnerMarker("/login", `?own=${MARKER}`).marker, "")
  assert.deepEqual(readOwnerMarker("/u/asha", "?src=qr"), { had: false, username: "asha", marker: "", search: "?src=qr" })
  assert.deepEqual(readOwnerMarker("/u/asha", ""), { had: false, username: "asha", marker: "", search: "" })
})

test("the app's link: the profile address with the marker, or the plain address without one", () => {
  assert.equal(ownProfileAddress("https://qrcard.dev/u/asha", MARKER), `https://qrcard.dev/u/asha?own=${MARKER}`)
  assert.equal(ownProfileAddress("https://qrcard.dev/u/asha", ""), "https://qrcard.dev/u/asha")
  assert.equal(ownProfileAddress("https://qrcard.dev/u/asha", null), "https://qrcard.dev/u/asha")
})

test("the owner token is kept per profile, until its date", () => {
  const storage = fakeStorage()
  assert.equal(storeOwnerToken("Asha", "tok-a", 3600, storage), true)
  assert.deepEqual(storage.keys(), ["qrcard.owner.asha"])
  assert.equal(readOwnerToken("asha", storage), "tok-a")
  assert.equal(readOwnerToken("ASHA", storage), "tok-a")
  assert.deepEqual(ownerHeaders("asha", storage), { "X-Profile-Owner": "tok-a" })
  // Another profile has none.
  assert.equal(readOwnerToken("bikash", storage), "")
  assert.deepEqual(ownerHeaders("bikash", storage), {})
  // Past its date it is removed; junk is nothing.
  storeOwnerToken("old", "tok-old", -10, storage)
  assert.equal(readOwnerToken("old", storage), "")
  assert.ok(!storage.keys().includes("qrcard.owner.old"))
  const junk = fakeStorage({ "qrcard.owner.x": "{not json", "qrcard.owner.y": JSON.stringify({ token: 5, exp: 9e9 }), "qrcard.owner.z": JSON.stringify({ token: "t" }) })
  for (const name of ["x", "y", "z"]) assert.equal(readOwnerToken(name, junk), "")
  assert.equal(storeOwnerToken("", "tok", 10, storage), false)
  assert.equal(storeOwnerToken("asha", "", 10, storage), false)
  // Storage that throws (private mode) is not an error.
  const broken = { getItem() { throw new Error("blocked") }, setItem() { throw new Error("blocked") }, removeItem() {} }
  assert.equal(storeOwnerToken("asha", "tok", 10, broken), false)
  assert.equal(readOwnerToken("asha", broken), "")
})

test("arriving with a marker: removed from the address at once, handed in once, token kept", async () => {
  globalThis.localStorage = fakeStorage()
  const replaced = []
  const calls = []
  const location = { pathname: "/u/asha", search: `?own=${MARKER}&src=qr`, hash: "#links" }
  const history = { state: null, replaceState: (_state, _title, address) => replaced.push(address) }
  const fetcher = async (url, init) => { calls.push([url, init.method, JSON.parse(init.body)]); return { ok: true, json: async () => ({ data: { owner_token: "tok-owner", expires_in: 100 } }) } }
  const done = adoptOwnerMarker({ apiUrl: "/api", enabled: true, location, history, fetcher })
  // Before the server has answered, the address is already clean.
  assert.deepEqual(replaced, ["/u/asha?src=qr#links"])
  assert.equal(ownerSettled(), done)
  await done
  assert.deepEqual(calls, [["/api/profile/public/asha/owner-token", "POST", { marker: MARKER }]])
  assert.equal(readOwnerToken("asha"), "tok-owner")
})

test("a refused or failed hand-in keeps nothing, and nothing is thrown", async () => {
  globalThis.localStorage = fakeStorage()
  const location = { pathname: "/u/bikash", search: `?own=${MARKER}`, hash: "" }
  const history = { state: null, replaceState() {} }
  await adoptOwnerMarker({ apiUrl: "/api", enabled: true, location, history, fetcher: async () => ({ ok: false, json: async () => ({ code: "OWNER_MARKER_INVALID" }) }) })
  assert.equal(readOwnerToken("bikash"), "")
  await adoptOwnerMarker({ apiUrl: "/api", enabled: true, location, history, fetcher: async () => { throw new TypeError("Failed to fetch") } })
  assert.equal(readOwnerToken("bikash"), "")
})

test("nothing happens on one address, without a marker, or off a profile page", async () => {
  globalThis.localStorage = fakeStorage()
  const never = async () => assert.fail("no request expected")
  const history = { state: null, replaceState: () => assert.fail("the address must not be touched") }
  await adoptOwnerMarker({ apiUrl: "/api", enabled: false, location: { pathname: "/u/asha", search: `?own=${MARKER}`, hash: "" }, history, fetcher: never })
  await adoptOwnerMarker({ apiUrl: "/api", enabled: true, location: { pathname: "/u/asha", search: "?src=qr", hash: "" }, history, fetcher: never })
  // A marker on a page that is not a profile, or one that is not shaped like a marker: removed, never sent.
  const cleaned = []
  const tidy = { state: null, replaceState: (_s, _t, address) => cleaned.push(address) }
  await adoptOwnerMarker({ apiUrl: "/api", enabled: true, location: { pathname: "/privacy", search: `?own=${MARKER}`, hash: "" }, history: tidy, fetcher: never })
  await adoptOwnerMarker({ apiUrl: "/api", enabled: true, location: { pathname: "/u/asha", search: "?own=junk", hash: "" }, history: tidy, fetcher: never })
  assert.deepEqual(cleaned, ["/privacy", "/u/asha"])
})
