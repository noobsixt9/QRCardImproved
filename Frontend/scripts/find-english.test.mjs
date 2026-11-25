/* Run with: node --test scripts/find-english.test.mjs */
import test from "node:test"
import assert from "node:assert/strict"
import { findEnglish, isEnglishProse } from "./find-english.mjs"

const kinds = (code, name = "x.jsx") => findEnglish(code, name).filter((item) => !item.intentional).map((item) => `${item.kind}:${item.text}`)

test("prose is told from brand names, technical words and values", () => {
  for (const text of ["Save Changes", "Forgot Password?", "Loading", "Enter your full name.", "No Visits Yet", "QR codes for your card"]) assert.equal(isEnglishProse(text), true, text)
  for (const text of ["", "   ", "QRCard", "QR", "NFC · SMS", "eSewa / Khalti", "123", "you@example.com", "https://qrcard.dev/u/x", "/dashboard", "outline", "sm", "nav.orders", "flex-col", "98XXXXXXXX", "aarav_s", "खाता बनाउनुहोस्", "&nbsp;", "·", "onChange", "register.strength. … "]) {
    assert.equal(isEnglishProse(text), false, text)
  }
})

test("JSX text, props, toasts, messages and tables are found", () => {
  const code = `
    const TABS = [{ label: "Orders", icon: X }, { value: "all", label: "all" }]
    function Page() {
      const [error, setError] = useState("")
      const save = () => { toast.success("Saved your card", { description: "It is live now" }); setError("Could not save") }
      return (
        <div title="Card Design" className="flex gap-2" data-state="open">
          <h1>Welcome Back</h1>
          <input placeholder="Your password" aria-label={open ? "Hide password" : "Show password"} type="text" />
          <button>{loading ? "Saving" : "Save"}</button>
          <span>{count}</span>
        </div>
      )
    }`
  assert.deepEqual(kinds(code), [
    "table:Orders", "toast:Saved your card", "toast:It is live now", "message:Could not save",
    "prop:Card Design", "text:Welcome Back", "prop:Your password", "prop:Hide password", "prop:Show password", "text:Saving", "text:Save",
  ])
})

test("translated text, keys and non-text props are not reported", () => {
  const code = `
    const ITEMS = [{ to: "/orders", key: "nav.orders", label: "Orders" }, { labelKey: "status.PENDING", label: "Pending", note: "Waiting" }]
    function Page() {
      return (
        <div className="grid gap-4" role="status" id="main" data-icon="inline-start">
          <h1>{t("page.title")}</h1>
          <input placeholder={t("field.name")} type="email" name="email" autoComplete="email" />
          <p>{t(\`order.\${status}.title\`)}</p>
          <Logo>QRCard</Logo>
          <a href="https://qrcard.dev">qrcard.dev</a>
          <span>खाता बनाउनुहोस्</span>
        </div>
      )
    }`
  assert.deepEqual(kinds(code), [])
})

test("english-ok on the line or the line above marks text that is meant to stay", () => {
  const code = `
    function Card() {
      return (
        <div>
          {/* english-ok: artwork on the sample card */}
          <span>Scan me</span>
          <span>Scan to connect</span>
          <input placeholder="Aarav Shrestha" /* english-ok: an example */ />
        </div>
      )
    }`
  const all = findEnglish(code, "card.jsx")
  assert.deepEqual(all.map((item) => [item.text, item.intentional]), [["Scan me", true], ["Scan to connect", false], ["Aarav Shrestha", true]])
  const whole = findEnglish(`// english-ok-file: admin defaults\nexport const A = [{ label: "Seven Days" }]`, "a.js")
  assert.deepEqual(whole.map((item) => item.intentional), [true])
})

test("a sentence handed to new Error is a message in a component, not in a helper module", () => {
  const code = `export function load() { throw new Error("Failed to load orders") }`
  assert.deepEqual(kinds(code, "orders.jsx"), ["message:Failed to load orders"])
  assert.deepEqual(kinds(code, "orders.js"), [])
})

test("findings carry their place in the file", () => {
  const [first] = findEnglish(`const a = 1\nexport const B = () => <p>Hello there</p>\n`, "b.jsx")
  assert.deepEqual([first.line, first.kind, first.text], [2, "text", "Hello there"])
  assert.ok(first.column > 1)
})
