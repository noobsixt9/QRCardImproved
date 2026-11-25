/*
 * Carries a finished design from the editor to the checkout page.
 *
 * The two print renders are several megabytes together: too large for
 * localStorage (about 5 MB, and writing past it throws) and too large to trust
 * to the router's history state. They are kept in memory, which is all a normal
 * move from the editor to checkout needs, and copied to IndexedDB so a reload of
 * the checkout page can still find them. If neither has them, the checkout page
 * says so and sends the user back to the editor.
 *
 * One handoff exists at a time: { id, front, back, doc }. `id` ties it to the
 * small design summary that travels through the router.
 */

const DB_NAME = "qrcard-print"
const STORE = "handoff"
const KEY = "active"
const WAIT = 4000

let memory = null

function valid(handoff, id) {
  return !!handoff && handoff.id === id
    && typeof handoff.front === "string" && handoff.front.startsWith("data:image/png")
    && typeof handoff.back === "string" && handoff.back.startsWith("data:image/png")
    && !!handoff.doc?.front && !!handoff.doc?.back
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error("blocked"))
  })
}

function run(mode, work) {
  // Some browsers never answer in private windows, so nothing here waits forever.
  const timeout = new Promise((_, reject) => { setTimeout(() => reject(new Error("timeout")), WAIT) })
  const job = openDatabase().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode)
    const request = work(tx.objectStore(STORE))
    tx.oncomplete = () => { db.close(); resolve(request.result) }
    tx.onerror = () => { db.close(); reject(tx.error) }
    tx.onabort = () => { db.close(); reject(tx.error) }
  }))
  return Promise.race([job, timeout])
}

export function newHandoffId() {
  try { return crypto.randomUUID() } catch { return `h${Date.now().toString(36)}${Math.random().toString(36).slice(2)}` }
}

/** Keep the print renders and the editable design for the checkout page. Never throws. */
export function savePrintHandoff(handoff) {
  memory = handoff
  // The copy for reloads is written in the background; checkout does not wait for it.
  try { run("readwrite", (store) => store.put(handoff, KEY)).catch(() => {}) } catch { /* memory only */ }
}

/** The handoff if it is already in memory: no waiting. */
export function peekPrintHandoff(id) {
  return valid(memory, id) ? memory : null
}

/** The handoff from memory or, after a reload, from IndexedDB. Null when it is gone. */
export async function loadPrintHandoff(id) {
  if (!id) return null
  if (valid(memory, id)) return memory
  try {
    const stored = await run("readonly", (store) => store.get(KEY))
    if (valid(stored, id)) {
      memory = stored
      return stored
    }
  } catch { /* treated as gone */ }
  return null
}
