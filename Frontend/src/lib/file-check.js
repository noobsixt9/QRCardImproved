/* One checker for every file a person picks in the app.

   The server decides what is really stored; these checks exist so a wrong file is
   refused at once, with a sentence that says why, and as a second line of defence.
   Nothing here touches React or the DOM: a "file" is anything with `name`, `size`,
   `type` and `slice(start, end).arrayBuffer()`, so the functions also run in Node. */

const MB = 1024 * 1024

/** The longest file name that is accepted. */
export const MAX_NAME_LENGTH = 200

/** How much of the start of a file is read to find out what it really is. */
export const SNIFF_BYTES = 64

const JPEG = "image/jpeg"
const PNG = "image/png"
const WEBP = "image/webp"
const PDF = "application/pdf"
const SVG = "image/svg+xml"

/** What sniffType() answers for a file that starts like SVG, HTML or XML. */
export const MARKUP = "markup"

/* The extensions each real type may be named with. */
const EXTENSIONS_OF = {
  [JPEG]: ["jpg", "jpeg"],
  [PNG]: ["png"],
  [WEBP]: ["webp"],
  [PDF]: ["pdf"],
  [SVG]: ["svg"],
}

/* Short names for the real types, for messages ("it is really a PNG file"). */
const TYPE_LABELS = { [JPEG]: "JPEG", [PNG]: "PNG", [WEBP]: "WebP", [PDF]: "PDF", [SVG]: "SVG" }

/** "PNG" for "image/png"; "" for a type the app has no name for. */
export const typeLabel = (type) => TYPE_LABELS[type] || ""

/**
 * The kinds of file the app accepts. The size cap is not part of a rule: each upload
 * control passes its own `maxBytes` to checkFile().
 * - `kind` picks the wording of the messages (see i18n/use-upload-text.js)
 * - `types` are the MIME types a browser may declare, `extensions` the allowed endings
 * - `accept` is the matching value for the `accept` attribute of the file input
 * - `text: true` marks a rule whose files are read as plain text, never as anything else
 */
export const FILE_RULES = {
  image: {
    kind: "image",
    types: [JPEG, PNG, WEBP],
    extensions: ["jpg", "jpeg", "png", "webp"],
    accept: "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp",
  },
  pdf: {
    kind: "pdf",
    types: [PDF],
    extensions: ["pdf"],
    accept: "application/pdf,.pdf",
  },
  /* The card designer only: the picture never leaves the browser as a file, and is
     only ever drawn through an <img> onto a canvas, where an SVG cannot run scripts. */
  designImage: {
    kind: "design",
    types: [JPEG, PNG, WEBP, SVG],
    extensions: ["jpg", "jpeg", "png", "webp", "svg"],
    accept: "image/png,image/jpeg,image/webp,image/svg+xml,.png,.jpg,.jpeg,.webp,.svg",
  },
  /* A list of people as text. Windows names the type of a .csv after Excel. */
  list: {
    kind: "list",
    text: true,
    types: ["text/csv", "text/tab-separated-values", "text/plain", "application/csv", "application/vnd.ms-excel"],
    extensions: ["csv", "tsv", "txt"],
    accept: ".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain",
  },
}

/* Types a web server, a browser or an operating system may run or render as a page.
   A name such as photo.php.jpg is refused: a server set up carelessly runs it as PHP. */
const ACTIVE_SEGMENT = new RegExp("^(?:" + [
  "php\\d?", "phtml", "pht", "phar", "asp", "aspx", "jsp", "jspx", "cgi", "pl", "py", "rb", "sh", "bash",
  "exe", "dll", "bat", "cmd", "msi", "scr", "js", "mjs", "vbs", "wsf", "hta",
  "html", "htm", "xhtml", "shtml", "svg", "svgz", "xml", "xsl", "swf", "jar", "apk", "htaccess",
].join("|") + ")$")

/* NUL and the other control characters (C0, DEL, C1). */
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/
/* Control characters and path separators written percent-encoded (%00, %2f, %5c ...). */
const ENCODED_UNSAFE = /%(?:[01][0-9a-f]|2f|5c|7f)/i
/* Characters that change the direction of text, used to make "gpj.exe" read as "exe.jpg".
   The joiners U+200C and U+200D are not in this list: Nepali spelling needs them. */
const BIDI_CONTROLS = /[؜‎‏‪-‮⁦-⁩]/

/** The final extension of a name, lower case and without the dot; "" when there is none. */
export function extensionOf(name) {
  const text = typeof name === "string" ? name : ""
  const dot = text.lastIndexOf(".")
  return dot < 0 ? "" : text.slice(dot + 1).toLowerCase()
}

/**
 * Why a file name is not accepted under `rule`, or null when it is fine:
 * - "name_invalid": empty; a control character or NUL (also written %00); a path
 *   separator or ".."; a text direction override; a trailing dot or space; nothing before the dot
 * - "name_too_long": more than MAX_NAME_LENGTH characters
 * - "double_extension": an earlier part of the name is a type that can run, as in photo.php.jpg
 * - "extension": the name does not end in one of the rule's extensions
 * Ordinary names with several dots (aarav.shrestha.cv.pdf, IMG_2024.01.05.jpg) pass.
 */
export function nameProblem(name, rule) {
  if (typeof name !== "string" || name.length === 0) return "name_invalid"
  if (name.length > MAX_NAME_LENGTH) return "name_too_long"
  if (CONTROL_CHARACTERS.test(name) || ENCODED_UNSAFE.test(name) || BIDI_CONTROLS.test(name)) return "name_invalid"
  if (/[/\\]/.test(name) || name.includes("..")) return "name_invalid"
  // Windows drops a trailing dot or space, so "a.php." and "a.php " are stored as "a.php".
  if (name !== name.trim() || name.endsWith(".")) return "name_invalid"

  const segments = name.split(".")
  if (segments.length < 2) return "extension"
  // The first part is the name itself ("py.jpg" is a photo called "py"), unless it is
  // empty, as in ".htaccess.jpg", where every part is an extension.
  const earlier = segments.slice(segments[0].trim() === "" ? 0 : 1, -1)
  if (earlier.some((segment) => ACTIVE_SEGMENT.test(segment.trim().toLowerCase()))) return "double_extension"
  if (segments[0].trim() === "") return "name_invalid"
  if (!rule.extensions.includes(segments[segments.length - 1].toLowerCase())) return "extension"
  return null
}

const ascii = (bytes, start, text) => {
  if (bytes.length < start + text.length) return false
  for (let i = 0; i < text.length; i += 1) if (bytes[start + i] !== text.charCodeAt(i)) return false
  return true
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const MARKUP_STARTS = ["<svg", "<?xml", "<!doctype", "<html", "<!--"]

/**
 * What a file really is, judged by its first bytes (a Uint8Array) and never by its name:
 * "image/jpeg", "image/png", "image/webp", "application/pdf", MARKUP for a file that
 * starts like SVG, HTML or XML (after an optional byte order mark and blank space), or
 * null for anything else.
 */
export function sniffType(bytes) {
  if (!bytes || !bytes.length) return null
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return JPEG
  if (bytes.length >= 8 && PNG_SIGNATURE.every((value, i) => bytes[i] === value)) return PNG
  if (ascii(bytes, 0, "RIFF") && ascii(bytes, 8, "WEBP")) return WEBP
  if (ascii(bytes, 0, "%PDF")) return PDF

  let start = 0
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) start = 3
  while (start < bytes.length && [0x20, 0x09, 0x0a, 0x0d].includes(bytes[start])) start += 1
  let head = ""
  for (let i = start; i < bytes.length && head.length < 12; i += 1) head += String.fromCharCode(bytes[i])
  head = head.toLowerCase()
  return MARKUP_STARTS.some((text) => head.startsWith(text)) ? MARKUP : null
}

/* A byte no text file holds: NUL and the other control codes, except tab, the line
   breaks, form feed and escape. */
const isBinaryByte = (value) => value < 0x09 || (value > 0x0d && value < 0x20 && value !== 0x1b)

async function readBytes(file, length) {
  return new Uint8Array(await file.slice(0, length).arrayBuffer())
}

/**
 * Checks one picked file against a rule from FILE_RULES and the caller's size cap.
 * Resolves `{ ok: true, type }` (and `text` for a text rule), or
 * `{ ok: false, code, kind, ...details }` where `code` is one of:
 *   "missing"           no file
 *   "name_invalid" | "name_too_long" | "double_extension" | "extension"   (see nameProblem)
 *   "empty"             a file of 0 bytes
 *   "too_large"         over `maxBytes`                      { maxBytes, size }
 *   "type"              the browser's type is not in the rule { declared }
 *   "content_mismatch"  the first bytes are not what the name and type promise
 *                       { actual: a MIME type | "markup" | null, declared, extension }
 *   "binary"            a text rule, and the file is not text
 *   "not_readable"      the file could not be read
 * The order is: name, size, declared type, contents. A file with no declared type (some
 * phones send none) is judged by its contents alone. The contents must be allowed by the
 * rule and agree with both the declared type and the extension: a PNG named photo.jpg is
 * refused, with `actual` saying what it is.
 */
export async function checkFile(file, { rule, maxBytes = Infinity } = {}) {
  const kind = rule?.kind
  const fail = (code, details) => ({ ok: false, code, kind, ...details })
  if (!file) return fail("missing")

  const nameCode = nameProblem(file.name, rule)
  if (nameCode) return fail(nameCode, { extension: extensionOf(file.name) })
  const extension = extensionOf(file.name)

  if (!(file.size > 0)) return fail("empty")
  if (file.size > maxBytes) return fail("too_large", { maxBytes, size: file.size })

  const declared = typeof file.type === "string" ? file.type.toLowerCase() : ""
  if (declared && !rule.types.includes(declared)) return fail("type", { declared })

  let bytes
  try {
    // A text file is read whole (its size was capped above); anything else only at its start.
    bytes = await readBytes(file, rule.text ? file.size : SNIFF_BYTES)
  } catch {
    return fail("not_readable")
  }
  const sniffed = sniffType(bytes)

  if (rule.text) {
    if (sniffed && sniffed !== MARKUP) return fail("content_mismatch", { actual: sniffed, declared, extension })
    if (bytes.some(isBinaryByte)) return fail("binary")
    // Decoded as text and handed back as a string: it is never treated as anything else.
    return { ok: true, type: "text/plain", text: new TextDecoder("utf-8").decode(bytes) }
  }

  // Markup is only ever a real type where the rule allows SVG and the file is named as one.
  const actual = sniffed === MARKUP && rule.types.includes(SVG) && extension === "svg" ? SVG : sniffed
  const agrees = rule.types.includes(actual)
    && (!declared || declared === actual)
    && EXTENSIONS_OF[actual].includes(extension)
  if (!agrees) return fail("content_mismatch", { actual, declared, extension })
  return { ok: true, type: actual }
}

/** "2 MB", "1.5 MB", "200 KB": a size cap as it is written in a message. */
export function sizeLabel(bytes) {
  if (bytes >= MB) return `${Math.round((bytes / MB) * 10) / 10} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

/** The extension a file of this real type should be named with ("jpg" for a JPEG). */
export const usualExtension = (type) => EXTENSIONS_OF[type]?.[0] || ""

/**
 * The sentence for a failed checkFile() result, as a key of the `upload` dictionary
 * (i18n/upload.en.js) and the values for its {placeholders}. Null for a passing result.
 */
export function problemText(result) {
  if (!result || result.ok) return null
  const { code, kind } = result
  const known = ["image", "pdf", "list", "design"].includes(kind) ? kind : "image"
  if (code === "missing") return { key: "problem.missing" }
  if (code === "name_invalid") return { key: "problem.nameInvalid" }
  if (code === "name_too_long") return { key: "problem.nameTooLong", vars: { max: MAX_NAME_LENGTH } }
  if (code === "double_extension") return { key: "problem.doubleExtension" }
  if (code === "extension") return { key: `problem.extension.${known}` }
  if (code === "empty") return { key: "problem.empty" }
  if (code === "too_large") {
    const size = known === "image" || known === "design" ? "image" : known === "pdf" ? "pdf" : "file"
    return { key: `problem.tooLarge.${size}`, vars: { max: sizeLabel(result.maxBytes) } }
  }
  if (code === "type") return { key: `problem.type.${known}` }
  if (code === "binary") return { key: "problem.content.list" }
  if (code === "content_mismatch") {
    if (known === "list") return { key: "problem.content.list" }
    const shape = known === "pdf" ? "pdf" : "image"
    if (result.actual === MARKUP) return { key: `problem.markup.${shape}` }
    // A real file of an accepted type under the wrong name: say what it is and how to fix it.
    const allowed = FILE_RULES[known === "design" ? "designImage" : known].types.includes(result.actual)
    if (allowed && !EXTENSIONS_OF[result.actual].includes(result.extension)) {
      return {
        key: "problem.content.renamed",
        vars: { named: result.extension, actual: typeLabel(result.actual), suggested: usualExtension(result.actual) },
      }
    }
    return { key: `problem.content.${shape}` }
  }
  return { key: "problem.notReadable" }
}
