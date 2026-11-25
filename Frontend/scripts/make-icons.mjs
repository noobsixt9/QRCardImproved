// Usage (from Frontend/): node scripts/make-icons.mjs
// Draws the installable app's PNG icons from public/favicon.svg into public/icons/.
// It uses the `sharp` already installed for the backend (Backend/node_modules), so the
// frontend needs no new dependency; run it again only when the logo changes.
import { readFileSync, mkdirSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"

const root = process.cwd()
const sharp = createRequire(join(root, "../Backend/package.json"))("sharp")
const svg = readFileSync(join(root, "public/favicon.svg"), "utf8")
const out = join(root, "public/icons")
mkdirSync(out, { recursive: true })

// The logo's own drawing, without its rounded background square.
const glyph = svg.replace(/<rect width="32" height="32"[^>]*\/>/, "")
const BACKGROUND = "#0c1512"

/** The logo as it is: a rounded square on a transparent corner. */
const plain = (size) => sharp(Buffer.from(svg), { density: 72 * (size / 32) }).resize(size, size).png()

/**
 * Maskable: the background fills the whole square and the drawing sits inside the middle
 * 60%, so a launcher that crops to a circle or a squircle never cuts into it.
 */
async function maskable(size) {
  const inner = Math.round(size * 0.6)
  const drawing = await sharp(Buffer.from(glyph), { density: 72 * (inner / 32) }).resize(inner, inner).png().toBuffer()
  return sharp({ create: { width: size, height: size, channels: 4, background: BACKGROUND } })
    .composite([{ input: drawing, gravity: "centre" }])
    .png()
}

await plain(192).toFile(join(out, "icon-192.png"))
await plain(512).toFile(join(out, "icon-512.png"))
await (await maskable(192)).toFile(join(out, "icon-maskable-192.png"))
await (await maskable(512)).toFile(join(out, "icon-maskable-512.png"))
// iOS draws its own rounded corners and shows transparency as black: a full square.
await (await maskable(180)).toFile(join(out, "apple-touch-icon.png"))
console.log("icons written to public/icons")
