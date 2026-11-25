import { FILE_RULES } from "@/lib/file-check"

/* Shapes, limits and file rules for a business's pictures and PDF: item photos, the
   Order on WhatsApp switch, the brochure label and the photo gallery. Text keys are in
   the `bizmedia` namespace. */

export const MAX_ITEM_PHOTOS = 8
export const MAX_GALLERY = 8
export const MAX_CAPTION = 80
export const MAX_BROCHURE_LABEL = 40

const MB = 1024 * 1024
const IMAGE_TYPES = FILE_RULES.image.types

/* A rule from lib/file-check.js and the size cap of the stored file, read by checkFile().
   A larger photo is shrunk in the browser first (shrinkImage below). */
export const ITEM_PHOTO_FILE = { rule: FILE_RULES.image, maxBytes: 2 * MB }
export const GALLERY_FILE = { rule: FILE_RULES.image, maxBytes: 3 * MB }

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {})
const str = (v) => (typeof v === "string" ? v : "")

/** The media keys of a stored `business` object, in the shape the editor works with. */
export function readBusinessMedia(raw) {
  const b = obj(raw)
  return {
    order_on_whatsapp: b.order_on_whatsapp === true,
    brochure_label: str(b.brochure_label),
    gallery: (Array.isArray(b.gallery) ? b.gallery : [])
      .filter((photo) => str(photo?.url))
      .slice(0, MAX_GALLERY)
      .map((photo) => ({ url: photo.url, caption: str(photo.caption) })),
  }
}

/** The same keys as they are sent to the server. */
export function cleanBusinessMedia(b) {
  return {
    order_on_whatsapp: b.order_on_whatsapp === true,
    brochure_label: str(b.brochure_label).trim(),
    gallery: (b.gallery || []).map((photo) => ({ url: photo.url, caption: str(photo.caption).trim() })),
  }
}

/** Text key of the word the brochure button uses when the owner wrote no label. */
export const brochureDefaultKey = (itemsTitle) => (itemsTitle === "Menu" ? "brochure.default.menu" : "brochure.default.brochure")

/** Moves the entry at `index` one place earlier (-1) or later (+1). The same list when it cannot move. */
export function moveEntry(list, index, step) {
  const target = index + step
  if (target < 0 || target >= list.length) return list
  const next = [...list]
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}

/**
 * A phone photo is usually larger than the upload limit, so a picture over the limit, or
 * wider than `maxSide`, is redrawn smaller as a JPEG before it is sent. Anything that
 * cannot be redrawn (an old browser, a broken file) is returned as it was, and the
 * usual size check then speaks for itself.
 */
export async function shrinkImage(file, { maxBytes, maxSide = 1600 }) {
  if (!file || !IMAGE_TYPES.includes(file.type) || typeof createImageBitmap !== "function") return file
  let bitmap
  try {
    bitmap = await createImageBitmap(file)
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
    if (scale === 1 && file.size <= maxBytes) return file
    const canvas = document.createElement("canvas")
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext("2d")
    if (!context) return file
    // JPEG has no transparency: a see-through PNG gets a white background, not a black one.
    context.fillStyle = "#ffffff"
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85))
    if (!blob || blob.size >= file.size) return file
    return new File([blob], (file.name || "photo").replace(/\.[^.]*$/, "") + ".jpg", { type: "image/jpeg" })
  } catch {
    return file
  } finally {
    bitmap?.close?.()
  }
}
