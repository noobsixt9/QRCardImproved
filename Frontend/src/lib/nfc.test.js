// Run with: node --test src/lib/nfc.test.js
import test from "node:test"
import assert from "node:assert/strict"
import { nfcSupport, nfcCardUrl, nfcMessage, nfcErrorKind, writeNfcTag } from "./nfc.js"

const ANDROID_CHROME = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36"
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
const IPHONE_CHROME = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1"
const IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15"
const MAC = IPAD
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
const ANDROID_FIREFOX = "Mozilla/5.0 (Android 14; Mobile; rv:131.0) Gecko/131.0 Firefox/131.0"
function Reader() {}

test("support is said honestly: only Chrome on Android over https", () => {
  assert.deepEqual(nfcSupport({ navigator: { userAgent: ANDROID_CHROME }, isSecureContext: true, NDEFReader: Reader }), { supported: true, reason: null })
  assert.deepEqual(nfcSupport({ navigator: { userAgent: ANDROID_CHROME }, isSecureContext: false, NDEFReader: Reader }), { supported: false, reason: "insecure" })
  assert.deepEqual(nfcSupport({ navigator: { userAgent: ANDROID_CHROME }, isSecureContext: true }), { supported: false, reason: "browser" })
  assert.deepEqual(nfcSupport({ navigator: { userAgent: ANDROID_FIREFOX }, isSecureContext: true }), { supported: false, reason: "browser" })
  for (const userAgent of [IPHONE, IPHONE_CHROME]) assert.deepEqual(nfcSupport({ navigator: { userAgent }, isSecureContext: true, NDEFReader: Reader }), { supported: false, reason: "ios" })
  assert.deepEqual(nfcSupport({ navigator: { userAgent: IPAD, maxTouchPoints: 5 }, isSecureContext: true }), { supported: false, reason: "ios" })
  assert.deepEqual(nfcSupport({ navigator: { userAgent: MAC, maxTouchPoints: 0 }, isSecureContext: true }), { supported: false, reason: "desktop" })
  assert.deepEqual(nfcSupport({ navigator: { userAgent: WINDOWS }, isSecureContext: true, NDEFReader: Reader }), { supported: false, reason: "desktop" })
  assert.deepEqual(nfcSupport({}), { supported: false, reason: "desktop" })
  assert.deepEqual(nfcSupport(), { supported: false, reason: "desktop" })
})

test("the address is the card's own /n/ address on the site, and nothing else can be made", () => {
  assert.equal(nfcCardUrl("https://qrcard.dev", "asha_rai"), "https://qrcard.dev/n/asha_rai")
  assert.equal(nfcCardUrl("https://qrcard.dev/", "Asha"), "https://qrcard.dev/n/asha")
  assert.equal(nfcCardUrl("http://localhost:5173", "asha"), "http://localhost:5173/n/asha")
  for (const username of ["", "ab", "a".repeat(21), "asha rai", "asha/../admin", "asha?x=1", "asha#x", "https://evil.example", "asha\n", "आशा", "a.b", null, undefined, 5, {}]) {
    assert.equal(nfcCardUrl("https://qrcard.dev", username), null, String(username))
  }
  for (const origin of ["", "qrcard.dev", "javascript:alert(1)", "ftp://qrcard.dev", "https://qrcard.dev/path", "https://qrcard.dev/?x=1", "https://user:pw@qrcard.dev", "https://qrcard.dev/#x", null, undefined]) {
    assert.equal(nfcCardUrl(origin, "asha"), null, String(origin))
  }
})

test("the message is one URL record, and only for an address this file built", () => {
  assert.deepEqual(nfcMessage("https://qrcard.dev/n/asha"), { records: [{ recordType: "url", data: "https://qrcard.dev/n/asha" }] })
  for (const url of ["https://evil.example/phish", "https://qrcard.dev/u/asha", "https://qrcard.dev/n/asha?x=1", "https://qrcard.dev/n/asha/extra", "javascript:alert(1)", "https://qrcard.dev/n/ASHA", "", null]) {
    assert.throws(() => nfcMessage(url), TypeError, String(url))
  }
})

test("errors are named by what happened", () => {
  assert.equal(nfcErrorKind({ name: "NotAllowedError" }), "denied")
  assert.equal(nfcErrorKind({ name: "SecurityError" }), "denied")
  assert.equal(nfcErrorKind({ name: "NotSupportedError" }), "unsupported")
  assert.equal(nfcErrorKind({ name: "NotReadableError" }), "unreadable")
  assert.equal(nfcErrorKind({ name: "AbortError" }), "cancelled")
  assert.equal(nfcErrorKind({ name: "AbortError" }, { timedOut: true }), "timeout")
  assert.equal(nfcErrorKind({ name: "NetworkError" }), "failed")
  assert.equal(nfcErrorKind(null), "failed")
})

const named = (name) => Object.assign(new Error(name), { name })
/** A fake NDEFReader whose write and lock do what the test says. */
function fakeReader({ write = async () => {}, makeReadOnly = async () => {}, noLock = false } = {}) {
  const calls = []
  function FakeReader() {
    this.write = (message, options) => { calls.push(["write", message, options]); return write(options) }
    if (!noLock) this.makeReadOnly = (options) => { calls.push(["lock", options]); return makeReadOnly(options) }
  }
  return { FakeReader, calls }
}
const URL_OK = "https://qrcard.dev/n/asha"

test("a write: one record, overwrite on, never locked unless asked", async () => {
  const { FakeReader, calls } = fakeReader()
  assert.deepEqual(await writeNfcTag({ NDEFReader: FakeReader, url: URL_OK }), { ok: true, locked: false, lockUnsupported: false })
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0][1], { records: [{ recordType: "url", data: URL_OK }] })
  assert.equal(calls[0][2].overwrite, true)
  assert.ok(calls[0][2].signal instanceof AbortSignal)
})

test("locking happens only when asked, after the write, and says so when the browser cannot", async () => {
  const locked = fakeReader()
  assert.deepEqual(await writeNfcTag({ NDEFReader: locked.FakeReader, url: URL_OK, makeReadOnly: true }), { ok: true, locked: true, lockUnsupported: false })
  assert.deepEqual(locked.calls.map((call) => call[0]), ["write", "lock"])
  const old = fakeReader({ noLock: true })
  assert.deepEqual(await writeNfcTag({ NDEFReader: old.FakeReader, url: URL_OK, makeReadOnly: true }), { ok: true, locked: false, lockUnsupported: true })
  // Written, but the lock failed: the page must say the tag was written and is NOT locked.
  const half = fakeReader({ makeReadOnly: async () => { throw named("NotSupportedError") } })
  assert.deepEqual(await writeNfcTag({ NDEFReader: half.FakeReader, url: URL_OK, makeReadOnly: true }), { ok: false, kind: "unsupported", wrote: true })
})

test("refusals never throw: permission, an unreadable tag, an address that is not ours, no reader", async () => {
  const denied = fakeReader({ write: async () => { throw named("NotAllowedError") } })
  assert.deepEqual(await writeNfcTag({ NDEFReader: denied.FakeReader, url: URL_OK }), { ok: false, kind: "denied", wrote: false })
  const unreadable = fakeReader({ write: async () => { throw named("NotReadableError") } })
  assert.deepEqual(await writeNfcTag({ NDEFReader: unreadable.FakeReader, url: URL_OK }), { ok: false, kind: "unreadable", wrote: false })
  const untouched = fakeReader()
  assert.deepEqual(await writeNfcTag({ NDEFReader: untouched.FakeReader, url: "https://evil.example/x" }), { ok: false, kind: "failed", wrote: false })
  assert.equal(untouched.calls.length, 0, "nothing is written for an address this app did not build")
  assert.deepEqual(await writeNfcTag({ url: URL_OK }), { ok: false, kind: "unsupported", wrote: false })
  function Throws() { throw named("NotSupportedError") }
  assert.deepEqual(await writeNfcTag({ NDEFReader: Throws, url: URL_OK }), { ok: false, kind: "unsupported", wrote: false })
})

/** A write that waits for a tag until it is aborted, as the browser's does. */
const waiting = (options) => new Promise((_resolve, reject) => {
  options.signal.addEventListener("abort", () => reject(named("AbortError")))
})

test("no tag within the time limit is a timeout; Cancel is a cancel; both stop the reader", async () => {
  const slow = fakeReader({ write: waiting })
  assert.deepEqual(await writeNfcTag({ NDEFReader: slow.FakeReader, url: URL_OK, timeoutMs: 10 }), { ok: false, kind: "timeout", wrote: false })

  const cancelled = fakeReader({ write: waiting })
  const controller = new AbortController()
  const pending = writeNfcTag({ NDEFReader: cancelled.FakeReader, url: URL_OK, signal: controller.signal, timeoutMs: 5000 })
  controller.abort()
  assert.deepEqual(await pending, { ok: false, kind: "cancelled", wrote: false })
  assert.equal(cancelled.calls[0][2].signal.aborted, true)

  const already = new AbortController()
  already.abort()
  const never = fakeReader()
  assert.deepEqual(await writeNfcTag({ NDEFReader: never.FakeReader, url: URL_OK, signal: already.signal }), { ok: false, kind: "cancelled", wrote: false })
  assert.equal(never.calls.length, 0)
})

test("the timer is always cleared", async () => {
  const timers = { set: 0, cleared: 0, setTimeout: (fn, ms) => { timers.set += 1; return setTimeout(fn, ms) }, clearTimeout: (id) => { timers.cleared += 1; clearTimeout(id) } }
  await writeNfcTag({ NDEFReader: fakeReader().FakeReader, url: URL_OK, timers })
  await writeNfcTag({ NDEFReader: fakeReader({ write: async () => { throw named("NotAllowedError") } }).FakeReader, url: URL_OK, timers })
  assert.deepEqual([timers.set, timers.cleared], [2, 2])
})
