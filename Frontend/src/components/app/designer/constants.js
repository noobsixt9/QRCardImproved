/*
 * The card is drawn at print size: 3.5 x 2 inches at 300 dots per inch.
 * Every position and size in a saved design is in these pixels.
 */
export const CARD_W = 1050
export const CARD_H = 600
/** Keep text and codes inside this margin (about 3 mm) so trimming never cuts them. */
export const SAFE = 36
/**
 * Extra image printed past every edge and cut away (3 mm), so a slightly-off cut
 * never leaves an unprinted sliver. A print render is the card plus this on all sides.
 */
export const BLEED = 36
export const PRINT_W = CARD_W + BLEED * 2
export const PRINT_H = CARD_H + BLEED * 2
/** Smallest printed code that still scans reliably: about 0.7 inch. */
export const QR_MIN = 210

/** How round the cut corners are, in print pixels (0, about 3 mm, about 6 mm). */
export const CORNERS = [
  { value: "square", label: "Square", radius: 0 },
  { value: "rounded", label: "Rounded", radius: 36 },
  { value: "round", label: "Extra Round", radius: 72 },
]
export const cornerRadius = (value) => CORNERS.find((item) => item.value === value)?.radius ?? 36

export const STORAGE_KEY = "qrcard.design.v1"

/** Custom fields saved with each object, on top of what Fabric saves itself. */
export const EXTRA_PROPS = ["role", "bind", "qr", "locked", "label", "visible"]

export const FONTS = [
  { value: "Geist Variable", label: "Geist" },
  { value: "Geist Mono Variable", label: "Geist Mono" },
  { value: "Noto Sans Devanagari Variable", label: "Noto Sans Devanagari", devanagari: true },
  { value: "Mukta", label: "Mukta", devanagari: true },
  { value: "Georgia", label: "Georgia" },
  { value: "Times New Roman", label: "Times" },
  { value: "Arial", label: "Arial" },
  { value: "Trebuchet MS", label: "Trebuchet" },
  { value: "Verdana", label: "Verdana" },
  { value: "Courier New", label: "Courier" },
]

/** The face Nepali text gets by default. */
export const DEVANAGARI_FONT = "Noto Sans Devanagari Variable"
/** Asking the browser for a font with this text makes it download the Devanagari part of the file. */
export const DEVANAGARI_SAMPLE = "नेपाली श्रेष्ठ"

export const isDevanagariFont = (family) => FONTS.some((font) => font.devanagari && font.value === family)
export const hasDevanagari = (value) => /[\u0900-\u097F]/.test(value || "")

export const SWATCHES = [
  "#0b0f0d", "#ffffff", "#f4f1ea", "#6b7280",
  "#059669", "#10b981", "#0ea5e9", "#4f46e5",
  "#8b5cf6", "#ec4899", "#ef4444", "#f59e0b",
]

/** Curated print color palettes that recolor a side's background, ink and accent together. */
export const PALETTES = [
  { id: "emerald", name: "Emerald Studio", background: "#ffffff", ink: "#0b0f0d", muted: "#4b5563", accent: "#059669" },
  { id: "obsidian", name: "Obsidian & Gold", background: "#111315", ink: "#f8fafc", muted: "#94a3b8", accent: "#d97706" },
  { id: "crimson", name: "Himalayan Crimson", background: "#fbfaf7", ink: "#1c1917", muted: "#57534e", accent: "#be123c" },
  { id: "ivory", name: "Warm Ivory", background: "#f4f1ea", ink: "#1c1917", muted: "#57534e", accent: "#0f766e" },
  { id: "indigo", name: "Midnight Indigo", background: "#0f172a", ink: "#f8fafc", muted: "#94a3b8", accent: "#38bdf8" },
  { id: "slate", name: "Kathmandu Slate", background: "#18181b", ink: "#f4f4f5", muted: "#a1a1aa", accent: "#10b981" },
]

/** Paper stocks simulated in the 3D Print Preview modal. */
export const PAPER_FINISHES = [
  { id: "matte", label: "Matte Silk", glareOpacity: 0.16, grainOpacity: 0.035, grainSize: "3px 3px" },
  { id: "velvet", label: "Soft-Touch", glareOpacity: 0.08, grainOpacity: 0.02, grainSize: "2px 2px" },
  { id: "linen", label: "Textured Linen", glareOpacity: 0.12, grainOpacity: 0.075, grainSize: "4px 4px" },
  { id: "gloss", label: "Spot Gloss", glareOpacity: 0.32, grainOpacity: 0.015, grainSize: "3px 3px" },
]

/** Profile details a text element can stay linked to. */
export const BINDINGS = [
  { value: "full_name", label: "Name", fallback: "Your Name" },
  { value: "job_title", label: "Job Title", fallback: "Your Job Title" },
  { value: "company", label: "Company", fallback: "Your Company" },
  { value: "full_name_ne", label: "Name (Nepali)", fallback: "तपाईंको नाम", devanagari: true },
  { value: "job_title_ne", label: "Job Title (Nepali)", fallback: "तपाईंको पद", devanagari: true },
  { value: "company_ne", label: "Company (Nepali)", fallback: "तपाईंको कम्पनी", devanagari: true },
  { value: "phone", label: "Phone", fallback: "Your Phone" },
  { value: "whatsapp", label: "WhatsApp", fallback: "+977 9800000000" },
  { value: "public_email", label: "Email", fallback: "your@email" },
  { value: "website", label: "Website", fallback: "your-site.com" },
  { value: "address", label: "Address", fallback: "Kathmandu, Nepal" },
  { value: "url", label: "Profile Link", fallback: "qrcard.dev/u/you" },
  { value: "initials", label: "Initials", fallback: "QR" },
]

export const isDevanagariBinding = (key) => BINDINGS.some((item) => item.devanagari && item.value === key)
export const bindingLabel = (key) => BINDINGS.find((item) => item.value === key)?.label || key

/** The current value of a linked detail, or a placeholder when the profile has none. */
export function bindingValue(key, data) {
  const profile = data?.profile || {}
  if (key === "initials") {
    const letters = (profile.full_name || "").split(/\s+/).filter(Boolean).map((word) => word[0]).join("").slice(0, 2).toUpperCase()
    return letters || "QR"
  }
  if (key === "url") return data?.username ? `qrcard.dev/u/${data.username}` : "qrcard.dev/u/you"
  const raw = key === "website" ? (profile.website || "").replace(/^https?:\/\//, "") : profile[key]
  return raw || BINDINGS.find((item) => item.value === key)?.fallback || ""
}
