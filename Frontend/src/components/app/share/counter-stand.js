import QRCode from "qrcode"
import { clean, normalizeHours, resolveUploadUrl, safeHttpUrl } from "@/components/app/public/helpers"
import { layoutStand, paperById, qrPlacement } from "./counter-stand-layout"
import { imagePdf } from "./pdf-image"
import { styledQrImage } from "./qr-design"
import { BG_THEMES } from "./share-images"

/*
 * The counter stand: a printed A5 or A6 sheet with the profile's QR, for a shop counter or a desk.
 * The words on it are the owner's printed material. They are English with Nepali beneath by
 * design and do not follow the interface language, so they live here and not in the share text.
 */

const FONT = '"Geist Variable", "Noto Sans Devanagari Variable", "Mukta", sans-serif'
const QR_INK = "#0b0f0d"
const JPEG_QUALITY = 0.95

const theme = (id) => BG_THEMES.find((item) => item.id === id)
const PAPER_THEME = theme("paper")
const DARK_THEME = theme("obsidian")

/* The three looks, built from the colours the meeting backgrounds use. `swatch` is for the picker. */
export const STAND_STYLES = [
  {
    id: "light",
    swatch: "#ffffff",
    background: ["#ffffff"],
    ink: PAPER_THEME.ink,
    muted: PAPER_THEME.muted,
    accent: PAPER_THEME.accent,
    badgeFill: `${PAPER_THEME.accent}1f`,
    rule: "rgba(18,26,22,0.16)",
    panelBorder: "rgba(18,26,22,0.16)",
  },
  {
    id: "dark",
    swatch: DARK_THEME.bg1,
    background: [DARK_THEME.bg1, DARK_THEME.bg2],
    ink: DARK_THEME.ink,
    muted: DARK_THEME.muted,
    accent: DARK_THEME.accent,
    badgeFill: `${DARK_THEME.accent}29`,
    rule: "rgba(255,255,255,0.18)",
    panelBorder: null,
  },
  {
    id: "accent",
    swatch: PAPER_THEME.accent,
    background: [PAPER_THEME.accent],
    ink: "#ffffff",
    muted: "rgba(255,255,255,0.86)",
    accent: "#ffffff",
    badgeFill: "rgba(255,255,255,0.18)",
    rule: "rgba(255,255,255,0.3)",
    panelBorder: null,
  },
]

/* The headline under the QR, before the owner edits it. A shop says "our", a person says "my". */
export const DEFAULT_HEADLINES = {
  business: { en: "Scan to Open Our Page", ne: "हाम्रो पेज खोल्न स्क्यान गर्नुहोस्" },
  personal: { en: "Scan to Open My Page", ne: "मेरो पेज खोल्न स्क्यान गर्नुहोस्" },
}

/* Nepali for the three list titles a business can pick in its profile. */
const ITEM_TITLES_NE = { Menu: "मेनु", "Price List": "मूल्य सूची", Services: "सेवाहरू" }

/*
 * Lucide icon outlines on a 24 x 24 grid (clock, map pin, QR code, receipt and message bubble),
 * with their circles and rounded squares written out as paths so one stroke call draws each.
 */
const ICONS = {
  items: [
    "M13 16H8", "M14 8H8", "M16 12H8",
    "M4 3a1 1 0 0 1 1-1 1.3 1.3 0 0 1 .7.2l.933.6a1.3 1.3 0 0 0 1.4 0l.934-.6a1.3 1.3 0 0 1 1.4 0l.933.6a1.3 1.3 0 0 0 1.4 0l.933-.6a1.3 1.3 0 0 1 1.4 0l.934.6a1.3 1.3 0 0 0 1.4 0l.933-.6A1.3 1.3 0 0 1 19 2a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1 1.3 1.3 0 0 1-.7-.2l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.934.6a1.3 1.3 0 0 1-1.4 0l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-1.4 0l-.934-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-.7.2 1 1 0 0 1-1-1z",
  ],
  hours: ["M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0", "M12 6v6l4 2"],
  whatsapp: ["M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719"],
  location: [
    "M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0",
    "M9 10a3 3 0 1 0 6 0a3 3 0 1 0-6 0",
  ],
  pay: [
    "M4 3h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z",
    "M17 3h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z",
    "M4 16h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1z",
    "M21 16h-3a2 2 0 0 0-2 2v3", "M21 21v.01", "M12 7v3a2 2 0 0 1-2 2H7", "M3 12h.01", "M12 3h.01",
    "M12 16v.01", "M16 12h1", "M21 12v.01", "M12 21v-1",
  ],
}

/* The order the badges are printed in. */
export const BADGE_IDS = ["items", "hours", "whatsapp", "location", "pay"]

/**
 * What the stand prints, read from the PUBLISHED profile (the live columns of the owner's
 * row, never the draft) and held to the same rules as the public page, so a badge is only
 * offered for something a visitor will really find there.
 * `person` is the share page's own summary of the signed-in person.
 */
export function standContent(profile, person) {
  const isBusiness = profile?.profile_type === "BUSINESS"
  const business = isBusiness && profile.business && typeof profile.business === "object" ? profile.business : null

  // A business is known by its shop name; everyone else by their own name.
  const company = isBusiness ? clean(profile.company) : ""
  const name = company || clean(profile?.full_name) || person.handle
  const nameNe = clean(company ? profile.company_ne : profile?.full_name_ne)

  const badges = []
  const hasItems = Array.isArray(business?.items) && business.items.some((item) => clean(item?.name))
  if (hasItems) {
    const title = clean(business.items_title) || "Price List"
    badges.push({ id: "items", label: title, labelNe: ITEM_TITLES_NE[title] || "" })
  }
  if (business && normalizeHours(business.hours).length > 0) {
    badges.push({ id: "hours", label: "Opening Hours", labelNe: "खुल्ने समय" })
  }
  if (clean(profile?.whatsapp)) {
    badges.push({ id: "whatsapp", label: "WhatsApp", labelNe: "" })
  }
  const addressShown = clean(profile?.address) && profile?.privacy?.address !== "hidden"
  if (addressShown || safeHttpUrl(business?.map_url)) {
    badges.push({ id: "location", label: "Location", labelNe: "ठेगाना" })
  }
  if (business && resolveUploadUrl(profile.payment_qr_url)) {
    badges.push({ id: "pay", label: "Pay by QR", labelNe: "QR बाट भुक्तानी" })
  }

  return {
    isBusiness,
    name,
    nameNe,
    badges,
    defaults: isBusiness ? DEFAULT_HEADLINES.business : DEFAULT_HEADLINES.personal,
    // The address a person can read and type. The code itself holds the short scan address.
    address: `${person.host}/u/${person.handle}`,
    scanUrl: person.scanUrl,
  }
}

const fontOf = (size, weight) => `${weight} ${size}px ${FONT}`

/**
 * Waits until the faces the stand is drawn with are ready for exactly this text, so
 * Devanagari is shaped by its real font and widths are measured with the right one.
 * Gives up quietly after a few seconds: the stand is then drawn with whatever is there.
 */
export async function loadFonts(text) {
  if (typeof document === "undefined" || !document.fonts?.load) return
  const faces = ['"Geist Variable"', '"Noto Sans Devanagari Variable"', '"Mukta"']
  const loads = []
  for (const face of faces) {
    for (const weight of [500, 600, 700]) loads.push(document.fonts.load(`${weight} 48px ${face}`, text))
  }
  const timeout = new Promise((resolve) => setTimeout(resolve, 4000))
  await Promise.race([Promise.allSettled(loads), timeout])
}

function drawLines(ctx, block, color) {
  ctx.fillStyle = color
  ctx.font = fontOf(block.size, block.weight)
  block.lines.forEach((line, index) => ctx.fillText(line, block.centerX, block.lineYs[index]))
}

/**
 * Draws the stand onto `canvas` at print resolution, resizing the canvas to the paper.
 *
 * `options`: { paperId, styleId, name, nameNe, headline, headlineNe, badges, address, scanUrl }.
 * Leave a text empty to leave it off. `isStale` returns true when a newer draw has started,
 * so this one stops before touching the canvas.
 */
export async function drawCounterStand(canvas, options, isStale = () => false) {
  const paper = paperById(options.paperId)
  const style = STAND_STYLES.find((item) => item.id === options.styleId) || STAND_STYLES[0]
  const badges = options.badges || []

  const allText = [
    options.name, options.nameNe, options.headline, options.headlineNe, options.address, "QRCard…",
    ...badges.flatMap((badge) => [badge.label, badge.labelNe]),
  ].filter(Boolean).join(" ")
  await loadFonts(allText)
  // Level Q survives a scuffed or creased print better than the default.
  const { modules } = QRCode.create(options.scanUrl, { errorCorrectionLevel: "Q" })
  // Drawn in the account's saved style when there is one; the plain modules above are the fallback.
  const styledImg = options.design ? await styledQrImage(options.design, options.scanUrl, { size: 600 }).catch(() => null) : null
  if (isStale()) return

  const ctx = canvas.getContext("2d")
  const measure = (text, { size, weight }) => {
    ctx.font = fontOf(size, weight)
    return ctx.measureText(text).width
  }
  const layout = layoutStand({ ...options, paper, badges, measure })

  // Resizing clears the canvas and resets its state, so it happens right before drawing.
  canvas.width = layout.width
  canvas.height = layout.height
  const { width: W, height: H, unit: u } = layout

  if (style.background.length > 1) {
    const grad = ctx.createLinearGradient(0, 0, W, H)
    grad.addColorStop(0, style.background[0])
    grad.addColorStop(1, style.background[1])
    ctx.fillStyle = grad
  } else {
    ctx.fillStyle = style.background[0]
  }
  ctx.fillRect(0, 0, W, H)

  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  drawLines(ctx, layout.name, style.ink)
  if (layout.nameNe) drawLines(ctx, layout.nameNe, style.muted)

  /* The QR on its own white square. The square is the code's quiet zone, so nothing else enters it. */
  const { qr } = layout
  ctx.fillStyle = "#ffffff"
  ctx.beginPath()
  ctx.roundRect(qr.x, qr.y, qr.size, qr.size, qr.radius)
  ctx.fill()
  if (style.panelBorder) {
    ctx.strokeStyle = style.panelBorder
    ctx.lineWidth = Math.max(2, 0.35 * u)
    ctx.stroke()
  }
  if (styledImg) {
    // The styled code carries its own quiet margin, so it fills the white panel.
    ctx.drawImage(styledImg, qr.x, qr.y, qr.size, qr.size)
  } else {
    const place = qrPlacement(qr.size, modules.size)
    ctx.fillStyle = QR_INK
    for (let row = 0; row < modules.size; row++) {
      for (let col = 0; col < modules.size; col++) {
        if (modules.get(row, col)) {
          ctx.fillRect(qr.x + place.offset + col * place.module, qr.y + place.offset + row * place.module, place.module, place.module)
        }
      }
    }
  }

  if (layout.headline) drawLines(ctx, layout.headline, style.ink)
  if (layout.headlineNe) drawLines(ctx, layout.headlineNe, style.muted)

  if (layout.badges) {
    const row = layout.badges
    for (const item of row.items) {
      ctx.fillStyle = style.badgeFill
      ctx.beginPath()
      ctx.arc(item.cx, item.iconY, row.icon / 2, 0, Math.PI * 2)
      ctx.fill()

      const glyph = row.icon * 0.52
      ctx.save()
      ctx.translate(item.cx - glyph / 2, item.iconY - glyph / 2)
      ctx.scale(glyph / 24, glyph / 24)
      ctx.strokeStyle = style.accent
      ctx.lineWidth = 1.9
      ctx.lineCap = "round"
      ctx.lineJoin = "round"
      for (const path of ICONS[item.id] || []) ctx.stroke(new Path2D(path))
      ctx.restore()

      ctx.fillStyle = style.ink
      ctx.font = fontOf(row.labelSize, 600)
      ctx.fillText(item.label, item.cx, item.labelY)
      if (item.labelNe) {
        ctx.fillStyle = style.muted
        ctx.font = fontOf(row.labelNeSize, 500)
        ctx.fillText(item.labelNe, item.cx, item.labelNeY)
      }
    }
  }

  const { footer } = layout
  ctx.strokeStyle = style.rule
  ctx.lineWidth = Math.max(1, 0.2 * u)
  ctx.beginPath()
  ctx.moveTo(footer.left, footer.ruleY)
  ctx.lineTo(footer.right, footer.ruleY)
  ctx.stroke()
  if (footer.address) {
    ctx.textAlign = "left"
    ctx.fillStyle = style.muted
    ctx.font = fontOf(footer.address.size, footer.address.weight)
    ctx.fillText(footer.address.text, footer.left, footer.textY)
  }
  ctx.textAlign = "right"
  ctx.fillStyle = style.accent
  ctx.font = fontOf(footer.mark.size, footer.mark.weight)
  ctx.fillText(footer.mark.text, footer.right, footer.textY)
}

/** Draws the stand on a canvas of its own and returns it, for the downloads. */
export async function renderCounterStand(options) {
  const canvas = document.createElement("canvas")
  await drawCounterStand(canvas, options)
  return canvas
}

export function canvasBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not make the image."))), type, quality)
  })
}

/** The stand as a PNG file. */
export function standPng(canvas) {
  return canvasBlob(canvas, "image/png")
}

/** The stand as a one-page PDF of exactly the paper's size, so it prints at true size. */
export async function standPdf(canvas, paperId, title) {
  const paper = paperById(paperId)
  const image = await canvasBlob(canvas, "image/jpeg", JPEG_QUALITY)
  const jpeg = new Uint8Array(await image.arrayBuffer())
  const pdf = imagePdf({ jpeg, widthMm: paper.widthMm, heightMm: paper.heightMm, title })
  return new Blob([pdf], { type: "application/pdf" })
}

/** Saves a blob as a file. */
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  // Left alive briefly: some browsers start the download a moment after the click.
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}
