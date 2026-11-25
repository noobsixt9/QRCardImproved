/*
 * A PDF in which every page shows one JPEG image filling the whole page, written by hand so
 * the app needs no PDF library. Nothing here touches the DOM, so it also runs in Node.
 * `imagePdf` writes one page (the counter stand), `imagesPdf` any number (the badge sheets).
 *
 * The file, top to bottom, for N pages:
 *
 *   %PDF-1.4                      header, then a comment line of four bytes above 127 so
 *   %<4 high bytes>               tools treat the file as binary
 *   1 0 obj  Catalog              -> points at the page tree (2)
 *   2 0 obj  Pages                /Kids lists every page object in order, /Count is N
 *   then three objects per page; for page k (counting from 0) they are 3+3k, 4+3k and 5+3k:
 *     Page                        /Parent 2, MediaBox = that page's paper size in points
 *                                 (1 pt = 1/72 inch), Resources name its image "Im0",
 *                                 Contents is its content stream
 *     Image XObject               the JPEG bytes exactly as they are, Filter /DCTDecode
 *     Content stream              "q W 0 0 H 0 0 cm /Im0 Do Q": an image is 1 x 1 unit, so the
 *                                 matrix stretches it to the page width W and height H
 *   last obj Info                 title and producer
 *   xref                          one 20-byte line per object: the byte offset of "N 0 obj"
 *                                 from the start of the file, as 10 digits
 *   trailer                       /Size (objects + 1), /Root, /Info
 *   startxref                     the byte offset of the word "xref"
 *   %%EOF
 *
 * With one page that is the six objects 1 Catalog, 2 Pages, 3 Page, 4 Image, 5 Content, 6 Info.
 *
 * The offsets are counted in bytes, not characters, which is why every part is turned
 * into bytes first and the JPEG is never passed through a string.
 */

const POINTS_PER_MM = 72 / 25.4

/** Millimetres as PDF points, to 3 decimals: enough for a viewer to name the paper size. */
export function mmToPoints(mm) {
  return Math.round(mm * POINTS_PER_MM * 1000) / 1000
}

/**
 * Reads the pixel size and the number of colour channels from a JPEG's frame header.
 * Throws when the bytes are not a JPEG this writer can embed.
 */
export function jpegInfo(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new Error("Not a JPEG image.")
  }
  let at = 2
  while (at + 9 < bytes.length) {
    if (bytes[at] !== 0xff) throw new Error("Damaged JPEG image.")
    const marker = bytes[at + 1]
    // Fill bytes before a marker.
    if (marker === 0xff) { at += 1; continue }
    // Markers that stand alone, with no length after them.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { at += 2; continue }
    const length = (bytes[at + 2] << 8) | bytes[at + 3]
    // SOF0 to SOF15 carry the frame size; C4, C8 and CC in that range are other things.
    const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
    if (isFrame) {
      const height = (bytes[at + 5] << 8) | bytes[at + 6]
      const width = (bytes[at + 7] << 8) | bytes[at + 8]
      const channels = bytes[at + 9]
      if (!width || !height || ![1, 3, 4].includes(channels)) throw new Error("Unsupported JPEG image.")
      return { width, height, channels, bitsPerChannel: bytes[at + 4] }
    }
    if (length < 2) throw new Error("Damaged JPEG image.")
    at += 2 + length
  }
  throw new Error("Damaged JPEG image.")
}

const COLOR_SPACES = { 1: "/DeviceGray", 3: "/DeviceRGB", 4: "/DeviceCMYK" }

/** Plain ASCII as bytes. Everything this writer puts in the file as text is ASCII. */
function ascii(text) {
  const out = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0x7f
  return out
}

/** Any text as a PDF hex string in UTF-16BE with a byte-order mark, so no escaping is needed. */
function hexText(text) {
  let hex = "FEFF"
  for (let i = 0; i < text.length; i++) hex += text.charCodeAt(i).toString(16).padStart(4, "0").toUpperCase()
  return `<${hex}>`
}

/**
 * The bytes of a PDF with one page per entry of `pages`: each is { jpeg, widthMm, heightMm },
 * and its JPEG covers its page. Pages may differ in size. Printed at 100% every image comes
 * out at exactly its page's size.
 */
export function imagesPdf({ pages, title = "" }) {
  if (!Array.isArray(pages) || pages.length === 0) throw new Error("The PDF needs at least one page.")

  // Each entry is one object's body; an array mixes text with raw bytes.
  const pageObjects = pages.flatMap(({ jpeg, widthMm, heightMm }, index) => {
    const info = jpegInfo(jpeg)
    if (!(widthMm > 0) || !(heightMm > 0)) throw new Error("The page needs a size.")
    const pageW = mmToPoints(widthMm)
    const pageH = mmToPoints(heightMm)
    const content = `q ${pageW} 0 0 ${pageH} 0 0 cm /Im0 Do Q`
    const first = 3 + index * 3
    return [
      [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 ${first + 1} 0 R >> >> /Contents ${first + 2} 0 R >>`],
      [
        `<< /Type /XObject /Subtype /Image /Width ${info.width} /Height ${info.height} /ColorSpace ${COLOR_SPACES[info.channels]}`
          + ` /BitsPerComponent ${info.bitsPerChannel} /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
        jpeg,
        "\nendstream",
      ],
      [`<< /Length ${content.length} >>\nstream\n${content}\nendstream`],
    ]
  })
  const kids = pages.map((_, index) => `${3 + index * 3} 0 R`).join(" ")
  const infoNumber = 3 + pages.length * 3
  const objects = [
    ["<< /Type /Catalog /Pages 2 0 R >>"],
    [`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`],
    ...pageObjects,
    [`<< /Title ${hexText(title)} /Producer ${hexText("QRCard")} >>`],
  ]

  const parts = []
  let size = 0
  const push = (part) => {
    const bytes = typeof part === "string" ? ascii(part) : part
    parts.push(bytes)
    size += bytes.length
  }

  push("%PDF-1.4\n")
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]))

  const offsets = []
  objects.forEach((body, index) => {
    offsets.push(size)
    push(`${index + 1} 0 obj\n`)
    body.forEach(push)
    push("\nendobj\n")
  })

  const xrefAt = size
  // Every xref line is exactly 20 bytes: 10 digits, space, 5 digits, space, a letter, space, newline.
  push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`)
  offsets.forEach((offset) => push(`${String(offset).padStart(10, "0")} 00000 n \n`))
  push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${infoNumber} 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`)

  const out = new Uint8Array(size)
  let at = 0
  for (const bytes of parts) {
    out.set(bytes, at)
    at += bytes.length
  }
  return out
}

/**
 * The bytes of a one-page PDF, `widthMm` by `heightMm`, with the JPEG covering the page.
 * Printed at 100% the image comes out at exactly that size.
 */
export function imagePdf({ jpeg, widthMm, heightMm, title = "" }) {
  return imagesPdf({ pages: [{ jpeg, widthMm, heightMm }], title })
}
