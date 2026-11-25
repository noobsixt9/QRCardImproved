import { FILE_RULES } from "@/lib/file-check"
import { PAPER_SOURCE } from "./contact-utils"

/** Scan Paper Card: shrinking the photo before upload, and turning what was read into form values. */

const MAX_SIDE = 1600
const JPEG_QUALITY = 0.85
const MAX_BYTES = 5 * 1024 * 1024
const DIRECT_TYPES = FILE_RULES.image.types

/* What may be picked as the photo of a card, for checkFile() in lib/file-check.js. The cap is
   for the photo as the camera took it: it is shrunk (shrinkPhoto below) before it is sent. */
export const CARD_PHOTO_FILE = { rule: FILE_RULES.image, maxBytes: 25 * 1024 * 1024 }

export const SCAN_FAILED = "Could not read the card. You can type the details instead."
/** The same message as a key in the contacts dictionary, for screens that show it through `t()`. */
export const SCAN_FAILED_KEY = "scan.failed"

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => { URL.revokeObjectURL(url); resolve(img) }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("This image could not be opened.")) }
    img.src = url
  })
}

/**
 * Shrinks a photo so its longest side is about 1600px and re-saves it as a JPEG.
 * Phone photos are several megabytes; the text on a card reads fine at this size.
 * If the browser cannot open the image, a small JPEG, PNG or WebP is sent as it is.
 */
export async function shrinkPhoto(file) {
  try {
    const img = await loadImage(file)
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement("canvas")
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
    const ctx = canvas.getContext("2d")
    // JPEG has no transparency, so a see-through PNG gets a white background, not black.
    ctx.fillStyle = "#fff"
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY))
    if (blob) return blob
  } catch {
    // Falls through to sending the original.
  }
  if (DIRECT_TYPES.includes(file.type) && file.size <= MAX_BYTES) return file
  throw new Error("This image could not be opened.")
}

const DEVANAGARI_DIGITS = /[०-९]/g

/** Phone numbers printed in Devanagari digits become 0-9, which is what the form and phones accept. */
const asciiDigits = (text) => text.replace(DEVANAGARI_DIGITS, (d) => String(d.charCodeAt(0) - 0x0966))

/**
 * What the server read from the card → starting values for the add-contact form.
 * Details the form has no field for (website, address, Nepali spellings, extra
 * numbers) go into the note so they are not lost.
 */
export function cardToContact(card) {
  const text = (value) => (typeof value === "string" ? value.trim() : "")
  const others = Array.isArray(card?.other_phones) ? card.other_phones.map(text).filter(Boolean) : []
  const extras = [
    text(card?.name_ne) && `Name (Nepali): ${text(card?.name_ne)}`,
    text(card?.company_ne) && `Company (Nepali): ${text(card?.company_ne)}`,
    text(card?.website) && `Website: ${text(card?.website)}`,
    text(card?.address) && `Address: ${text(card?.address)}`,
    others.length > 0 && `Other phone: ${others.map(asciiDigits).join(", ")}`,
  ].filter(Boolean)
  return {
    // A card printed only in Nepali still needs something in the name and company fields.
    name: text(card?.name) || text(card?.name_ne),
    role: text(card?.role),
    company: text(card?.company) || text(card?.company_ne),
    email: text(card?.email),
    phone: asciiDigits(text(card?.phone)),
    note: extras.join("\n").slice(0, 500),
    source: PAPER_SOURCE,
  }
}
