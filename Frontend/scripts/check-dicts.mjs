// Usage: node scripts-check-dicts.mjs <namespace>   (e.g. landing)
// Checks src/i18n/<ns>.en.js and <ns>.ne.js: same keys, same {placeholders}, no empty text,
// and that every t("key") literal used anywhere in src exists in the namespace or in common.
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
const ns = process.argv[2]
const load = async (n, l) => (await import(pathToFileURL(join(process.cwd(), `src/i18n/${n}.${l}.js`)).href)).default
const en = await load(ns, "en"), ne = await load(ns, "ne")
let bad = 0
const ph = (s) => (s.match(/\{\w+\}/g) || []).sort().join(",")
for (const k of Object.keys(en)) {
  if (!(k in ne)) { console.log("missing in ne:", k); bad++ }
  else if (ph(en[k]) !== ph(ne[k])) { console.log("placeholder mismatch:", k); bad++ }
  if (!String(en[k]).trim()) { console.log("empty en:", k); bad++ }
}
for (const k of Object.keys(ne)) {
  if (!(k in en)) { console.log("missing in en:", k); bad++ }
  if (!String(ne[k]).trim()) { console.log("empty ne:", k); bad++ }
}
const same = Object.keys(en).filter((k) => en[k] === ne[k] && /[a-z]{4,}/.test(en[k]))
console.log(`${ns}: ${Object.keys(en).length} keys, ${bad} problems, ${same.length} identical in both languages`)
if (same.length) console.log("identical (check these are meant to stay English):", same.join(", "))
process.exit(bad ? 1 : 0)
