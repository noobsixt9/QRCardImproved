import QRCodeStyling from "qr-code-styling"

/*
 * The account-wide QR style, and how it maps onto the qr-code-styling library. The server
 * keeps the same shape and cleans it to a safe subset (Backend/src/modules/qrcode/qr.design.js),
 * so this file and that one must agree on the field names and the allowed values.
 *
 * The style is rendered in the browser for preview and download. The plain black-and-white
 * PNG the server stores (qr_data_url) is left as it is for print and PDF exports.
 */

export const DEFAULT_DESIGN = {
  preset: "classic",
  fg: "#000000",
  bg: "#ffffff",
  gradient: null,
  dotType: "square",
  eyeType: "square",
  logo_url: null,
  logoSize: 0.22,
  margin: 2,
}

/* The one-click styles shown in the gallery. `key` is also its label key: `design.preset.<key>`. */
export const PRESETS = [
  { key: "classic", dotType: "square", eyeType: "square", fg: "#000000", bg: "#ffffff", gradient: null },
  { key: "rounded", dotType: "rounded", eyeType: "extra-rounded", fg: "#111827", bg: "#ffffff", gradient: null },
  { key: "dots", dotType: "dots", eyeType: "dot", fg: "#0f172a", bg: "#ffffff", gradient: null },
  {
    key: "branded",
    dotType: "classy-rounded",
    eyeType: "extra-rounded",
    fg: "#1d4ed8",
    bg: "#ffffff",
    gradient: { type: "linear", from: "#2563eb", to: "#0ea5e9", rotation: 45 },
  },
]

export const DOT_TYPES = ["square", "rounded", "dots", "classy", "classy-rounded", "extra-rounded"]
export const EYE_TYPES = ["square", "rounded", "dot", "extra-rounded"]

/** Applies a preset's look while keeping any logo the account already uploaded. */
export function applyPreset(design, preset) {
  return {
    ...design,
    preset: preset.key,
    fg: preset.fg,
    bg: preset.bg,
    gradient: preset.gradient ? { ...preset.gradient } : null,
    dotType: preset.dotType,
    eyeType: preset.eyeType,
  }
}

/** Whether a design matches a preset exactly (so the gallery can show it as selected). */
export function matchesPreset(design, preset) {
  const sameGradient =
    (!design.gradient && !preset.gradient) ||
    (design.gradient && preset.gradient &&
      design.gradient.type === preset.gradient.type &&
      design.gradient.from === preset.gradient.from &&
      design.gradient.to === preset.gradient.to)
  return (
    design.fg === preset.fg &&
    design.bg === preset.bg &&
    design.dotType === preset.dotType &&
    design.eyeType === preset.eyeType &&
    Boolean(sameGradient)
  )
}

/* The corner "eyes" use two of the library's own options; these map our one choice onto both. */
const CORNER_SQUARE = { square: "square", rounded: "extra-rounded", dot: "dot", "extra-rounded": "extra-rounded" }
const CORNER_DOT = { square: "square", rounded: "square", dot: "dot", "extra-rounded": "square" }

function gradientFor(gradient) {
  if (!gradient) return undefined
  return {
    type: gradient.type === "radial" ? "radial" : "linear",
    rotation: ((Number(gradient.rotation) || 0) * Math.PI) / 180,
    colorStops: [
      { offset: 0, color: gradient.from },
      { offset: 1, color: gradient.to },
    ],
  }
}

/**
 * Turns a design into qr-code-styling options. `value` is the text the code holds, `size` the
 * pixel size, and `image` an optional already-loaded data URL for the centre logo (loading it
 * as a data URL first keeps the canvas clean so the PNG download always works).
 */
export function toStylingOptions(design, { value, size = 320, image = null } = {}) {
  const d = { ...DEFAULT_DESIGN, ...design }
  const gradient = gradientFor(d.gradient)
  const dots = gradient ? { type: d.dotType, gradient } : { type: d.dotType, color: d.fg }
  const cornerColor = d.gradient ? d.gradient.to : d.fg
  return {
    width: size,
    height: size,
    type: "canvas",
    data: value || " ",
    margin: Math.round((Number(d.margin) || 0) * (size / 40)),
    qrOptions: { errorCorrectionLevel: d.logo_url ? "H" : "M" },
    dotsOptions: dots,
    cornersSquareOptions: { type: CORNER_SQUARE[d.eyeType] || "square", color: cornerColor },
    cornersDotOptions: { type: CORNER_DOT[d.eyeType] || "square", color: cornerColor },
    backgroundOptions: { color: d.bg },
    ...(image ? { image } : {}),
    imageOptions: { imageSize: Number(d.logoSize) || 0.22, margin: 4, hideBackgroundDots: true, crossOrigin: "anonymous" },
  }
}

/** Reads a URL as a data URL, so the export canvas stays clean and the PNG always saves. */
async function asDataUrl(url) {
  const res = await fetch(url)
  if (!res.ok) throw new Error("logo")
  const blob = await res.blob()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

/**
 * Saves the styled code as a file the person asked for (PNG or SVG). Builds its own
 * high-resolution instance so the download is crisp whatever the on-screen size.
 */
export async function downloadStyledQr(design, value, { name = "qrcard", extension = "png", size = 1024 } = {}) {
  let image = design?.logo_url || null
  if (image) {
    try { image = await asDataUrl(image) } catch { /* keep the plain URL; the library will try it */ }
  }
  const qr = new QRCodeStyling(toStylingOptions(design, { value, size, image }))
  await qr.download({ name, extension })
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

/**
 * The styled code as a data URL, for embedding in anything that is not a React tree — a canvas
 * composite (counter stand, lock screen), an SVG sheet (table QR, badges) or the card designer's
 * canvas. `type` is "png" (default) or "svg". The same design always gives the same picture.
 */
export async function styledQrDataUrl(design, value, { size = 1024, type = "png" } = {}) {
  let image = design?.logo_url || null
  if (image) {
    try { image = await asDataUrl(image) } catch { /* keep the plain URL; the library will try it */ }
  }
  const qr = new QRCodeStyling(toStylingOptions(design, { value, size, image }))
  const blob = await qr.getRawData(type)
  return blobToDataUrl(blob)
}

/**
 * The styled code as a loaded <img>, ready to draw straight onto a canvas (counter stand, table
 * QR, badges). The image carries its own quiet margin, so it is drawn to fill the code's box.
 */
export async function styledQrImage(design, value, { size = 1024 } = {}) {
  const src = await styledQrDataUrl(design, value, { size })
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}
