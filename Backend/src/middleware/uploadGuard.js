/*
 * What every uploaded file goes through before any route sees it (wired into `singleFile`
 * in middleware/upload.js, so no route can forget it):
 *
 *   1. The NAME is checked: no NUL or control characters, no path parts, no disguised or
 *      double extension (photo.php.jpg), and a final extension that fits the file's kind.
 *      The name is never used to store the file (storage makes its own), so this is
 *      defence in depth: a file that lies about its name is refused outright.
 *   2. The CONTENT decides the type, from its first bytes, never the name or the
 *      Content-Type the browser sent. All three must then agree.
 *   3. Images are DECODED and RE-ENCODED. What is stored is a fresh image made from the
 *      pixels alone: metadata (EXIF, GPS position, comments, colour profiles), anything
 *      appended after the image, and any script or markup hidden in it are gone. A file
 *      that does not decode as the image it claims to be is refused.
 *   4. PDFs cannot be rebuilt without a PDF library, so they are checked instead: a real
 *      header and trailer, and none of the features that make a PDF active (JavaScript,
 *      launch actions, embedded files, forms that run code).
 *
 * SVG, HTML and every other kind of file are refused: nothing in the app needs them.
 */
const path = require('path')
const sharp = require('sharp')

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const PDF_TYPE = 'application/pdf'

const KINDS = {
  image: { types: IMAGE_TYPES, label: 'a JPEG, PNG or WebP image' },
  pdf: { types: [PDF_TYPE], label: 'a PDF' },
}

/** The extensions a file of each real type may carry. */
const EXTENSIONS = {
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/webp': ['webp'],
  [PDF_TYPE]: ['pdf'],
}

/* Extensions that mean "this runs somewhere". One of these anywhere in a name is refused. */
const ACTIVE_EXTENSIONS = new Set([
  'php', 'phtml', 'php3', 'php4', 'php5', 'php7', 'phps', 'phar', 'asp', 'aspx', 'ashx', 'asmx', 'cer', 'jsp', 'jspx',
  'cgi', 'pl', 'py', 'rb', 'sh', 'bash', 'zsh', 'ps1', 'exe', 'dll', 'bat', 'cmd', 'msi', 'scr', 'js', 'mjs',
  'cjs', 'vbs', 'vbe', 'wsf', 'wsh', 'hta', 'html', 'htm', 'xhtml', 'shtml', 'svg', 'svgz', 'xml', 'xsl', 'xslt',
  'swf', 'jar', 'war', 'apk', 'htaccess', 'htpasswd',
  // 'com' is left out on purpose: it would refuse ordinary names such as "booking.com.pdf".
])

// Sharp refuses anything larger than this many pixels: a small file that expands into a
// huge image (a decompression bomb) never gets decoded.
const MAX_PIXELS = 50_000_000
// The longest side an image is stored at. Phone photos are far larger than any place the
// app shows them.
const MAX_SIDE = 4096

function refuse(message, code) {
  const err = new Error(message)
  err.status = 400
  err.code = code
  return err
}

/**
 * Why a file name cannot be accepted for a file whose real type is `type`, or null.
 * Returns { code, message }.
 */
function nameProblem(rawName, type) {
  const name = typeof rawName === 'string' ? rawName : ''
  const bad = (code, message) => ({ code, message })

  if (!name.trim()) return bad('name_invalid', 'The file has no name')
  if (name.length > 200) return bad('name_invalid', 'The file name is too long')
  // A NUL cuts a name short in some systems ("shell.php\0.jpg"); "%00" is the same thing
  // still URL-encoded. Control and bidi characters hide or reorder the visible extension.
  if (/[\u0000-\u001f\u007f]/.test(name) || /%00/i.test(name)) return bad('name_invalid', 'The file name contains characters that are not allowed')
  if (/[‎‏‪-‮⁦-⁩]/.test(name)) return bad('name_invalid', 'The file name contains characters that are not allowed')
  if (/[\\/]/.test(name) || name.includes('..')) return bad('name_invalid', 'The file name must not contain a path')
  if (/[.\s]$/.test(name) || /\s\./.test(name)) return bad('name_invalid', 'The file name must not end with a dot or space')

  const parts = name.toLowerCase().split('.')
  if (parts.length < 2 || !parts[parts.length - 1]) return bad('extension', 'The file name needs an extension, such as .jpg or .pdf')
  const extension = parts[parts.length - 1]
  // Every dot-segment after the first is checked, so "photo.php.jpg" and ".htaccess.png" fail
  // while "aarav.shrestha.cv.pdf" passes.
  const hidden = parts.slice(1, -1).find((part) => ACTIVE_EXTENSIONS.has(part.trim()))
  if (hidden) {
    return bad('double_extension', 'File names with two extensions, such as photo.php.jpg, are not accepted. Rename the file and try again')
  }
  if (ACTIVE_EXTENSIONS.has(extension)) return bad('extension', 'This kind of file cannot be uploaded')
  if (type && !(EXTENSIONS[type] || []).includes(extension)) {
    return bad('extension', `The file name ends in .${extension}, which does not match what the file contains`)
  }
  return null
}

/**
 * What the file really is, judged by its first bytes rather than the name or the
 * Content-Type the browser sent. Returns a mimetype, or null for anything else
 * (including SVG, HTML and other text, which are never accepted).
 */
function sniffType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null
  if (buffer.subarray(0, 4).toString('latin1') === '%PDF') return PDF_TYPE
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg'
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp'
  return null
}

/** True when the bytes begin like markup (SVG, HTML, XML), allowing for a BOM and spaces. */
function looksLikeMarkup(buffer) {
  if (!Buffer.isBuffer(buffer)) return false
  const start = buffer.subarray(0, 512).toString('utf8').replace(/^﻿/, '').trimStart().toLowerCase()
  return /^<(\?xml|!doctype|svg|html|script|!--)/.test(start)
}

const SHARP_FORMAT = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' }

/**
 * Decodes an image and writes it out again in the same format, from its pixels alone.
 * Returns { buffer, mimetype, width, height }. Throws a 400 when the bytes do not decode
 * as the image they start like, or the image is unreasonably large.
 */
async function sanitizeImage(buffer, type) {
  const format = SHARP_FORMAT[type]
  if (!format) throw refuse('The file is not a JPEG, PNG or WebP image', 'type')
  try {
    const image = sharp(buffer, { limitInputPixels: MAX_PIXELS, failOn: 'error', animated: false })
    const meta = await image.metadata()
    // The decoder must agree with the first bytes about what this is.
    if (meta.format !== format) throw refuse('The file is not the kind of image it claims to be', 'content_mismatch')
    if (!meta.width || !meta.height) throw refuse('The image could not be read', 'not_readable')

    let pipeline = image
      .rotate() // apply the camera's orientation, since the tag that carried it is dropped
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
    // No .withMetadata(): EXIF, GPS, XMP, comments and colour profiles are all left behind.
    if (format === 'jpeg') pipeline = pipeline.jpeg({ quality: 88, mozjpeg: true })
    else if (format === 'png') pipeline = pipeline.png({ compressionLevel: 9 })
    else pipeline = pipeline.webp({ quality: 88 })

    const { data, info } = await pipeline.toBuffer({ resolveWithObject: true })
    return { buffer: data, mimetype: type, width: info.width, height: info.height }
  } catch (err) {
    if (err.status === 400) throw err
    throw refuse('The image could not be read. It may be damaged or not a real image', 'not_readable')
  }
}

/* PDF names can be written with #xx escapes ("/J#61vaScript"); decode before looking. */
const decodePdfNames = (text) => text.replace(/#([0-9a-fA-F]{2})/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))

/** The features that make a PDF do something when opened. */
const PDF_ACTIVE = [
  [/\/JavaScript\b/, 'JavaScript'],
  [/\/JS\b/, 'JavaScript'],
  [/\/Launch\b/, 'a launch action'],
  [/\/EmbeddedFile\b/, 'an embedded file'],
  [/\/RichMedia\b/, 'embedded media'],
  [/\/XFA\b/, 'an interactive form'],
  [/\/SubmitForm\b/, 'a form that sends data'],
  [/\/ImportData\b/, 'a data import action'],
  [/\/GoToE\b/, 'an embedded document link'],
]

/**
 * Why a PDF cannot be accepted, or null. Checks that it is a whole PDF and that it carries
 * no active content. Limit, stated plainly: active content inside compressed object streams
 * is not visible to this scan; the headers the files are served with (see app.js) are the
 * second line of defence.
 */
function pdfProblem(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 64) return { code: 'not_readable', message: 'The PDF is empty or damaged' }
  if (buffer.subarray(0, 5).toString('latin1') !== '%PDF-') return { code: 'type', message: 'The file is not a PDF' }
  const tail = buffer.subarray(Math.max(0, buffer.length - 2048)).toString('latin1')
  if (!tail.includes('%%EOF')) return { code: 'not_readable', message: 'The PDF is incomplete or damaged' }
  const text = decodePdfNames(buffer.toString('latin1'))
  if (/<script[\s>]/i.test(text) && /<html[\s>]/i.test(text)) return { code: 'active_content', message: 'The file is not a plain PDF' }
  const hit = PDF_ACTIVE.find(([pattern]) => pattern.test(text))
  if (hit) return { code: 'active_content', message: `This PDF contains ${hit[1]}, which is not accepted. Export it again as a plain PDF and try once more` }
  return null
}

/**
 * Checks and cleans one multer memory file of the given kind ('image' or 'pdf').
 * Returns a new file object { buffer, mimetype, size, originalname } whose name is a
 * harmless one made here; throws a 400 error with `code` set when the file is refused.
 */
async function guardFile(file, kind) {
  const rule = KINDS[kind]
  if (!rule) throw new Error(`Unknown upload kind: ${kind}`)
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) throw refuse('The file is empty', 'empty')

  const type = sniffType(file.buffer)
  if (!type) {
    if (looksLikeMarkup(file.buffer)) throw refuse(`SVG, HTML and other markup files are not accepted. Choose ${rule.label}`, 'type')
    throw refuse(`The file is not ${rule.label}`, 'type')
  }
  if (!rule.types.includes(type)) throw refuse(`The file is not ${rule.label}`, 'type')

  const named = nameProblem(file.originalname, type)
  if (named) throw refuse(named.message, named.code)

  // What the browser said must match what the file is. Some phones send no type at all.
  const declared = String(file.mimetype || '').toLowerCase().split(';')[0].trim()
  if (declared && declared !== 'application/octet-stream' && declared !== type) {
    throw refuse('The file is not the type it was sent as', 'content_mismatch')
  }

  const safeName = `upload.${EXTENSIONS[type][0]}`
  if (kind === 'image') {
    const clean = await sanitizeImage(file.buffer, type)
    return { ...file, buffer: clean.buffer, mimetype: clean.mimetype, size: clean.buffer.length, originalname: safeName }
  }
  const problem = pdfProblem(file.buffer)
  if (problem) throw refuse(problem.message, problem.code)
  return { ...file, mimetype: type, size: file.buffer.length, originalname: safeName }
}

/** The extension of a stored file's name, lower-cased and without the dot. */
const storedExtension = (name) => path.extname(String(name || '')).slice(1).toLowerCase()

module.exports = {
  IMAGE_TYPES, PDF_TYPE, EXTENSIONS, MAX_PIXELS, MAX_SIDE,
  nameProblem, sniffType, looksLikeMarkup, sanitizeImage, pdfProblem, guardFile, storedExtension,
}
