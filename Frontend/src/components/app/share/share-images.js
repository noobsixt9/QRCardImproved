import QRCode from "qrcode"
import { styledQrDataUrl } from "./qr-design"

const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
const MONO = "ui-monospace, SFMono-Regular, Menlo, monospace"
const QR_COLORS = { dark: "#0b0f0d", light: "#ffffff" }

/* `label` is the English name; the picker shows `meeting.theme.<id>` from the share text. */
export const BG_THEMES = [
  { id: "obsidian", label: "Obsidian Grid", bg1: "#0c1310", bg2: "#12221c", ink: "#f4f7f5", muted: "#9fb3a8", accent: "#34d399" },
  { id: "emerald", label: "Emerald Studio", bg1: "#0b241b", bg2: "#164232", ink: "#f4f7f5", muted: "#a7cfc0", accent: "#6ee7b7" },
  { id: "paper", label: "Warm Paper", bg1: "#f6f8f6", bg2: "#e8efe9", ink: "#121a16", muted: "#52635a", accent: "#1f7a55" },
  { id: "midnight", label: "Midnight Slate", bg1: "#0b1120", bg2: "#172554", ink: "#f8fafc", muted: "#94a3b8", accent: "#60a5fa" },
]

/**
 * Loads a QR for `value` as an image, or null when it could not be made. With a `design`, the
 * code is drawn in the account's saved style; without one it is the plain black-and-white code.
 */
async function qrImage(value, width, design = null) {
  try {
    const src = design
      ? await styledQrDataUrl(design, value, { size: width })
      : await QRCode.toDataURL(value, { width, margin: 1, color: QR_COLORS })
    return await new Promise((resolve) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => resolve(null)
      img.src = src
    })
  } catch {
    return null
  }
}

/** Saves a canvas as a PNG file. */
export function downloadCanvas(canvas, filename) {
  const link = document.createElement("a")
  link.download = filename
  link.href = canvas.toDataURL("image/png")
  link.click()
}

/**
 * Draws the 1920x1080 meeting background onto `canvas`.
 * `isStale` returns true when a newer draw has started, so this one stops.
 */
export async function drawMeetingBackground(canvas, { person, themeId, corner, showTagline, design = null }, isStale = () => false) {
  const W = 1920
  const H = 1080
  const theme = BG_THEMES.find((t) => t.id === themeId) || BG_THEMES[0]
  const isRight = corner === "top-right"
  const qrBoxSize = 240
  const pad = 72
  const qrX = isRight ? W - pad - qrBoxSize : pad
  const qrY = pad

  // Made first, so the drawing below happens in one go and draws cannot interleave.
  const qr = await qrImage(person.scanUrl, 400, design)
  if (isStale()) return
  const ctx = canvas.getContext("2d")

  const grad = ctx.createLinearGradient(0, 0, W, H)
  grad.addColorStop(0, theme.bg1)
  grad.addColorStop(1, theme.bg2)
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, W, H)

  // A faint grid.
  ctx.strokeStyle = theme.id === "paper" ? "rgba(18,26,22,0.05)" : "rgba(255,255,255,0.04)"
  ctx.lineWidth = 1
  for (let x = 0; x < W; x += 64) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke()
  }
  for (let y = 0; y < H; y += 64) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke()
  }

  // A soft glow behind the QR corner.
  const glowX = isRight ? W - 240 : 240
  const glow = ctx.createRadialGradient(glowX, 220, 20, glowX, 220, 480)
  glow.addColorStop(0, `${theme.accent}35`)
  glow.addColorStop(1, "transparent")
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, W, H)

  ctx.fillStyle = "#ffffff"
  ctx.beginPath()
  ctx.roundRect(qrX, qrY, qrBoxSize, qrBoxSize, 26)
  ctx.fill()
  if (qr) ctx.drawImage(qr, qrX + 18, qrY + 18, qrBoxSize - 36, qrBoxSize - 36)

  // Name and details beside the QR.
  const textX = isRight ? qrX - 42 : qrX + qrBoxSize + 42
  ctx.textAlign = isRight ? "right" : "left"
  ctx.fillStyle = theme.accent
  ctx.font = `600 22px ${SANS}`
  ctx.fillText("SCAN TO CONNECT", textX, qrY + 46)

  ctx.fillStyle = theme.ink
  ctx.font = `700 54px ${SANS}`
  ctx.fillText(person.name, textX, qrY + 114)

  if (showTagline && person.tagline) {
    ctx.fillStyle = theme.muted
    ctx.font = `400 28px ${SANS}`
    ctx.fillText(person.tagline, textX, qrY + 162)
  }

  ctx.fillStyle = theme.muted
  ctx.font = `500 24px ${MONO}`
  ctx.fillText(`${person.host}/u/${person.handle}`, textX, qrY + 216)

  // Brand mark in the opposite bottom corner.
  ctx.textAlign = isRight ? "left" : "right"
  ctx.fillStyle = theme.muted
  ctx.font = `500 22px ${SANS}`
  ctx.fillText("QRCard", isRight ? pad : W - pad, H - 56)
}

/** Makes the 1170x2532 lock screen wallpaper and returns its canvas. */
export async function renderLockScreenImage(person, design = null) {
  const W = 1170
  const H = 2532
  const canvas = document.createElement("canvas")
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext("2d")

  const grad = ctx.createLinearGradient(0, 0, W, H)
  grad.addColorStop(0, "#0b1411")
  grad.addColorStop(1, "#142921")
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, W, H)

  // The card in the middle, below where the phone draws its clock.
  const cardW = 860
  const cardH = 1120
  const cardX = (W - cardW) / 2
  const cardY = 820

  ctx.fillStyle = "#16241f"
  ctx.strokeStyle = "rgba(255,255,255,0.12)"
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.roundRect(cardX, cardY, cardW, cardH, 56)
  ctx.fill()
  ctx.stroke()

  ctx.textAlign = "center"
  ctx.fillStyle = "#34d399"
  ctx.font = `600 32px ${SANS}`
  ctx.fillText("QRCARD", W / 2, cardY + 100)

  ctx.fillStyle = "#f4f7f5"
  ctx.font = `700 60px ${SANS}`
  ctx.fillText(person.name, W / 2, cardY + 188)

  if (person.tagline) {
    ctx.fillStyle = "#9fb3a8"
    ctx.font = `400 34px ${SANS}`
    ctx.fillText(person.tagline, W / 2, cardY + 244)
  }

  const qrSize = 540
  const qrX = (W - qrSize) / 2
  const qrY = cardY + 320
  ctx.fillStyle = "#ffffff"
  ctx.beginPath()
  ctx.roundRect(qrX, qrY, qrSize, qrSize, 42)
  ctx.fill()

  const qr = await qrImage(person.scanUrl, 600, design)
  if (!qr) throw new Error("Could not make the QR code.")
  ctx.drawImage(qr, qrX + 36, qrY + 36, qrSize - 72, qrSize - 72)

  ctx.fillStyle = "#9fb3a8"
  ctx.font = `500 30px ${MONO}`
  ctx.fillText(`${person.host}/u/${person.handle}`, W / 2, cardY + 950)

  ctx.fillStyle = "#6b7d74"
  ctx.font = `400 26px ${SANS}`
  ctx.fillText("Point a phone camera here to open my card", W / 2, cardY + 1020)

  return canvas
}
