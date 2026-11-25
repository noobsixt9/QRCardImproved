// Usage: node scripts/find-english.mjs [--skip <path-part>[,<path-part>…]] [--only <path-part>] [--summary] [--with-intentional] [--strict]
//
// Lists English that is written straight into customer-facing source instead of coming from a
// dictionary (src/i18n/<namespace>.en.js + .ne.js through t("key")). What it reports:
//
//   text     words between JSX tags, and string literals rendered as JSX children
//            ({loading ? "Saving" : "Save"})
//   prop     string values of the props a person reads or hears: title, placeholder,
//            aria-label, alt, label, description, …
//   toast    the message (and `description`) of a toast(...) call
//   message  a sentence handed to setError / setNotice / setSuccess / new Error in a component
//   table    label / title / description / … values in an object literal (menus, option lists),
//            unless the same object names their dictionary key ({ label, labelKey: "nav.orders" })
//
// Never scanned: the admin panel (English by design), tests, the dictionaries themselves,
// sample data and the shadcn primitives' own file names. `--skip` leaves out more files for
// one run (a file someone else is editing): each value is matched as a part of the path.
// `--only` scans just the files whose path contains the value.
//
// It reads the code with Babel (the project's own @babel/core), so it sees real JSX text and
// real props, not lines that happen to look like them. It is a report, not a gate: it exits 0
// unless --strict is given. Brand and technical words (QRCard, QR, NFC, …) and things that are
// not prose (an example email address, a file name) are not reported. English that is meant to
// stay is marked in the source with a comment, `english-ok: <why>`, on its line or the line above
// (or `english-ok-file: <why>` once, for a whole file of English defaults).
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { parseSync, traverse } from "@babel/core"

const ROOT = join(process.cwd(), "src")

/* ── What is never customer-facing, or never prose ───────────────────────── */

// Path parts (as written with "/"): a file whose path contains one is not scanned.
const NEVER = [
  "Pages/Admin/", "components/app/admin/", "components/surface/admin", "print/admin-order-parts", // the admin panel: English by design
  "/i18n/",                                                          // the dictionaries
  ".test.js", ".test.jsx",                                           // tests
  "data/sample",                                                     // demo data, not interface text
]

// Words that stay Latin in Nepali too. A text made only of these (and digits, punctuation) is fine.
const KEPT = new Set([
  "qrcard", "qr", "nfc", "sms", "otp", "pdf", "csv", "url", "cv", "ai", "id", "api", "ip", "vcard", "vcf", "png", "svg", "jpg", "jpeg", "webp",
  "google", "whatsapp", "viber", "facebook", "instagram", "linkedin", "tiktok", "youtube", "github", "telegram", "messenger", "x",
  "esewa", "khalti", "fonepay", "recaptcha", "groq", "iphone", "android", "ios", "en", "ne", "ad", "bs", "npr", "rs", "pan", "vat",
  "kb", "mb", "px", "mm", "cm", "am", "pm", "ok", "vs", "utm", "http", "https", "www", "com", "dev", "np",
])

// Props whose value a person reads or hears.
const TEXT_PROPS = new Set([
  "title", "placeholder", "aria-label", "aria-description", "aria-placeholder", "aria-valuetext", "alt", "label", "description",
  "helperText", "hint", "tooltip", "caption", "heading", "subtitle", "emptyText", "emptyTitle", "emptyDescription",
  "confirmLabel", "cancelLabel", "submitLabel", "actionLabel", "buttonLabel", "showLabel", "hideLabel", "srLabel", "message", "error", "success",
])

// Object keys whose value is interface text when it sits in a table of options.
const TABLE_KEYS = new Set(["label", "title", "description", "placeholder", "hint", "note", "heading", "body", "caption", "tooltip", "short", "helper", "empty", "cta", "subtitle"])

// Calls that put a sentence in front of the reader.
const MESSAGE_CALLS = new Set(["setError", "setSuccess", "setNotice", "setMessage", "setWarning", "setFieldError"])

/* ── Is this string English prose? ───────────────────────────────────────── */

/** True when `text` holds at least one English word that is not a kept brand or technical term. */
export function isEnglishProse(raw) {
  const text = String(raw ?? "").replace(/&[a-z#0-9]+;/gi, " ").trim()
  if (!text || /[\u0900-\u097f]/.test(text)) return false
  // Not prose: an address, a path, a key, a class list, a format, a colour.
  if (/^[\w.+-]+@[\w.-]+$/.test(text)) return false
  if (/^(https?:\/\/|\/|#|\.\/|@\/)/.test(text)) return false
  if (!/\s/.test(text) && (/[_/=<>{}[\]\\]|\d/.test(text) || /^[a-z]+([.:-][a-zA-Z0-9]+)+$/.test(text))) return false
  if (!/\s/.test(text) && /^[a-z][a-zA-Z0-9]*$/.test(text) && /[A-Z]/.test(text)) return false // camelCase identifier
  // A template whose fixed parts are all key-like (`section.${id}.title`, `/u/${name}`) builds a key or a path.
  if (text.includes("…") && text.split("…").every((part) => /^[\w.:/#?=&\- ]*$/.test(part) && !/[A-Za-z]{2,}\s+[A-Za-z]{2,}/.test(part) && !/^\s*[A-Z][a-z]+\s*$/.test(part))) return false
  const words = text.match(/[A-Za-z][A-Za-z’']*/g) || []
  const real = words.filter((word) => word.length >= 2 && !KEPT.has(word.toLowerCase()))
  if (real.length === 0) return false
  // A single all-lower-case token with no space is far more often a value ("outline", "sm") than a word shown.
  if (real.length === 1 && !/\s/.test(text) && /^[a-z-]+$/.test(text)) return false
  return true
}

/* ── Reading one file ────────────────────────────────────────────────────── */

const short = (text) => String(text).replace(/\s+/g, " ").trim().slice(0, 110)

/** String literals reachable from an expression through ?: && || ?? and template literals (their fixed parts). */
function literalsIn(node, out = []) {
  if (!node) return out
  if (node.type === "StringLiteral") out.push({ node, text: node.value })
  else if (node.type === "TemplateLiteral") {
    const text = node.quasis.map((quasi) => quasi.value.cooked || "").join(" … ")
    out.push({ node, text })
  } else if (node.type === "ConditionalExpression") { literalsIn(node.consequent, out); literalsIn(node.alternate, out) }
  else if (node.type === "LogicalExpression") { literalsIn(node.left, out); literalsIn(node.right, out) }
  else if (node.type === "BinaryExpression" && node.operator === "+") { literalsIn(node.left, out); literalsIn(node.right, out) }
  else if (node.type === "ParenthesizedExpression") literalsIn(node.expression, out)
  return out
}

const calleeName = (callee) => (callee.type === "Identifier" ? callee.name : callee.type === "MemberExpression" && callee.object.type === "Identifier" ? `${callee.object.name}.${callee.property.name || ""}` : "")

/** Every finding in one source text: [{ line, column, kind, text }]. */
export function findEnglish(code, filename = "file.jsx") {
  const ast = parseSync(code, {
    filename, babelrc: false, configFile: false, sourceType: "module",
    parserOpts: { plugins: ["jsx"], errorRecovery: true },
  })
  const found = []
  const seen = new Set()
  // `english-ok: reason` in a comment on the same line or the line above marks English that is
  // meant to stay (artwork on a sample card, an example name, a default for the admin pages).
  const lines = code.split("\n")
  // `english-ok-file: reason` anywhere in a file marks every English text in it.
  const wholeFile = /english-ok-file\b/.test(code)
  const kept = (line) => wholeFile || /english-ok\b/.test(lines[line - 1] || "") || /english-ok\b/.test(lines[line - 2] || "")
  const add = (node, kind, text) => {
    if (!isEnglishProse(text)) return
    const key = `${node.loc.start.line}:${node.loc.start.column}`
    if (seen.has(key)) return
    seen.add(key)
    found.push({ line: node.loc.start.line, column: node.loc.start.column + 1, kind, text: short(text), intentional: kept(node.loc.start.line) })
  }
  const isComponentFile = /\.jsx$/.test(filename)

  traverse(ast, {
    JSXText(path) { add(path.node, "text", path.node.value) },
    JSXExpressionContainer(path) {
      // {cond ? "Saving" : "Save"} as a child, not as a prop (props are handled below).
      if (path.parent.type === "JSXAttribute") return
      for (const literal of literalsIn(path.node.expression)) add(literal.node, "text", literal.text)
    },
    JSXAttribute(path) {
      const name = path.node.name.type === "JSXNamespacedName" ? `${path.node.name.namespace.name}:${path.node.name.name.name}` : path.node.name.name
      if (!TEXT_PROPS.has(name)) return
      const value = path.node.value
      if (!value) return
      if (value.type === "StringLiteral") add(value, "prop", value.value)
      else if (value.type === "JSXExpressionContainer") for (const literal of literalsIn(value.expression)) add(literal.node, "prop", literal.text)
    },
    CallExpression(path) {
      const name = calleeName(path.node.callee)
      const [first, second] = path.node.arguments
      if (name === "toast" || name.startsWith("toast.")) {
        for (const literal of literalsIn(first)) add(literal.node, "toast", literal.text)
        if (second?.type === "ObjectExpression") {
          for (const property of second.properties) {
            if (property.type === "ObjectProperty" && (property.key.name || property.key.value) === "description") {
              for (const literal of literalsIn(property.value)) add(literal.node, "toast", literal.text)
            }
          }
        }
      } else if (MESSAGE_CALLS.has(name) && isComponentFile) {
        for (const literal of literalsIn(first)) add(literal.node, "message", literal.text)
      }
    },
    NewExpression(path) {
      if (!isComponentFile || path.node.callee.name !== "Error") return
      for (const literal of literalsIn(path.node.arguments[0])) add(literal.node, "message", literal.text)
    },
    ObjectProperty(path) {
      const key = path.node.key.name || path.node.key.value
      if (!TABLE_KEYS.has(key)) return
      // { label: "Orders", labelKey: "nav.orders" }: the English is the fallback beside its
      // dictionary key, and the page shows t(labelKey). Not hard-coded text.
      const siblings = path.parent.type === "ObjectExpression" ? path.parent.properties : []
      const hasKey = siblings.some((property) => property.type === "ObjectProperty"
        && /(^k|K)ey$/.test(String(property.key.name || property.key.value || ""))
        && property.value.type === "StringLiteral" && /^[\w-]+(\.[\w-]+)+$/.test(property.value.value))
      if (hasKey) return
      // Only tables of our own: not a prop bag being built for a toast (handled above).
      for (const literal of literalsIn(path.node.value)) {
        // A sentence or Title Case words; a bare lower-case token is a value, not a label.
        if (/\s/.test(literal.text) || /^[A-Z]/.test(literal.text)) add(literal.node, "table", literal.text)
      }
    },
  })
  return found.sort((a, b) => a.line - b.line || a.column - b.column)
}

/* ── Walking the tree ────────────────────────────────────────────────────── */

function filesUnder(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) filesUnder(path, out)
    else if (/\.(jsx|js)$/.test(name)) out.push(path)
  }
  return out
}

function main(argv) {
  const option = (name) => { const index = argv.indexOf(name); return index >= 0 ? argv[index + 1] || "" : "" }
  const skip = option("--skip").split(",").map((part) => part.trim()).filter(Boolean)
  const only = option("--only")
  const summaryOnly = argv.includes("--summary")

  const files = filesUnder(ROOT).map((path) => ({ path, name: relative(ROOT, path).split("\\").join("/") }))
    .filter(({ name }) => !NEVER.some((part) => `/${name}`.includes(part) || name.includes(part)))
    .filter(({ name }) => !only || name.includes(only))
  const skipped = files.filter(({ name }) => skip.some((part) => name.includes(part)))
  const scanned = files.filter(({ name }) => !skip.some((part) => name.includes(part)))

  let total = 0
  let intentional = 0
  const perFile = []
  for (const { path, name } of scanned) {
    let found
    try { found = findEnglish(readFileSync(path, "utf8"), name) } catch (err) { console.error(`could not read ${name}: ${err.message}`); continue }
    intentional += found.filter((item) => item.intentional).length
    if (!argv.includes("--with-intentional")) found = found.filter((item) => !item.intentional)
    if (found.length === 0) continue
    total += found.length
    perFile.push([name, found])
  }
  perFile.sort((a, b) => b[1].length - a[1].length)
  for (const [name, found] of perFile) {
    console.log(`\n${name}  (${found.length})`)
    if (!summaryOnly) for (const item of found) console.log(`  ${String(item.line).padStart(4)}:${String(item.column).padEnd(3)} ${item.kind.padEnd(7)} ${item.text}`)
  }
  console.log(`\n${total} hard-coded English text${total === 1 ? "" : "s"} in ${perFile.length} of ${scanned.length} customer-facing files scanned.`)
  if (intentional) console.log(`${intentional} more ${intentional === 1 ? "is" : "are"} marked "english-ok" (meant to stay English)${argv.includes("--with-intentional") ? ", included above" : "; --with-intentional lists them"}.`)
  if (skipped.length) console.log(`Skipped by --skip (${skipped.length}): ${skipped.map(({ name }) => name).join(", ")}`)
  if (argv.includes("--strict") && total > 0) process.exitCode = 1
}

// Run as a script; importable (findEnglish, isEnglishProse) for its test.
if (process.argv[1] && process.argv[1].endsWith("find-english.mjs")) main(process.argv.slice(2))
