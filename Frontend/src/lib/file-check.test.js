// Run with: node --test src/lib/file-check.test.js
import assert from "node:assert/strict"
import { test } from "node:test"
import en from "../i18n/upload.en.js"
import ne from "../i18n/upload.ne.js"
import {
  FILE_RULES, MARKUP, MAX_NAME_LENGTH, checkFile, extensionOf, nameProblem, problemText, sizeLabel, sniffType,
} from "./file-check.js"

const MB = 1024 * 1024
const { image, pdf, designImage, list } = FILE_RULES

/* Real starts of real files, padded so there is something after the signature. */
const text = (value) => new TextEncoder().encode(value)
const padded = (start, length = 64) => { const out = new Uint8Array(length); out.set(start); return out }
const JPEG = padded([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01])
const PNG = padded([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52])
const WEBP = padded([...text("RIFF"), 0x24, 0x00, 0x00, 0x00, ...text("WEBPVP8 ")])
const PDF = text("%PDF-1.7\n%âãÏÓ\n1 0 obj\n<< /Type /Catalog >>\nendobj\n")
const PHP = text("<?php system($_GET['c']); ?>\n")
const SVG = text('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
const HTML = text("<!DOCTYPE html><html><body><script>alert(1)</script></body></html>")

/* The few parts of a browser File that checkFile() reads. */
function fakeFile(name, bytes, type = "", size = bytes.length) {
  return {
    name,
    size,
    type,
    slice: (start, end) => ({ arrayBuffer: async () => bytes.slice(start, end).buffer }),
  }
}

test("nameProblem: ordinary names pass, also with several dots and in any letter case", () => {
  for (const name of ["photo.jpg", "photo.JPG", "Photo.JpEg", "IMG_2024.01.05.jpg", "logo v2 (final).png", "मेरो फोटो.webp", "py.jpg", "v1.2.png"]) {
    assert.equal(nameProblem(name, image), null, name)
  }
  for (const name of ["aarav.shrestha.cv.pdf", "CV.PDF", "Menu 2083.pdf"]) assert.equal(nameProblem(name, pdf), null, name)
  // Devanagari joiners are part of normal spelling and are not direction overrides.
  assert.equal(nameProblem("श्र‍ी.jpg", image), null)
})

test("nameProblem: empty names, control characters, separators and '..' are refused", () => {
  const bad = [
    "", "a\u0000.jpg", "a.php\u0000.jpg", "a\n.jpg", "a\u007f.jpg", "a\u0085.jpg", "a%00.jpg", "a.php%00.jpg", "a%2Fb.jpg",
    "dir/a.jpg", "dir\\a.jpg", "../a.jpg", "a..jpg", "..jpg", ".jpg",
  ]
  for (const name of bad) assert.equal(nameProblem(name, image), "name_invalid", JSON.stringify(name))
  assert.equal(nameProblem(undefined, image), "name_invalid")
  assert.equal(nameProblem(null, image), "name_invalid")
})

test("nameProblem: a trailing dot or space is refused", () => {
  for (const name of ["a.jpg.", "a.jpg ", " a.jpg", "a.php."]) assert.equal(nameProblem(name, image), "name_invalid", JSON.stringify(name))
})

test("nameProblem: text direction overrides are refused", () => {
  for (const mark of ["‮", "‭", "‪", "‫", "‬", "⁦", "⁧", "⁨", "⁩", "‎", "‏", "؜"]) {
    assert.equal(nameProblem(`photo${mark}gpj.exe.jpg`, image), "name_invalid")
    assert.equal(nameProblem(`cv${mark}.pdf`, pdf), "name_invalid")
  }
})

test("nameProblem: names over the length limit are refused", () => {
  assert.equal(nameProblem(`${"a".repeat(MAX_NAME_LENGTH - 4)}.jpg`, image), null)
  assert.equal(nameProblem(`${"a".repeat(MAX_NAME_LENGTH - 3)}.jpg`, image), "name_too_long")
})

test("nameProblem: the final extension must be one of the rule's", () => {
  for (const name of ["photo", "photo.gif", "photo.svg", "photo.php", "photo.pdf", "photo.jpg2", "photo. jpg"]) {
    assert.equal(nameProblem(name, image), "extension", name)
  }
  assert.equal(nameProblem("cv.docx", pdf), "extension")
  assert.equal(nameProblem("cv.jpg", pdf), "extension")
  assert.equal(nameProblem("logo.svg", designImage), null)
  assert.equal(nameProblem("people.csv", list), null)
  assert.equal(nameProblem("people.xlsx", list), "extension")
})

test("nameProblem: double extensions with a type that can run are refused", () => {
  const active = [
    "php", "phtml", "php3", "php4", "php5", "phar", "asp", "aspx", "jsp", "jspx", "cgi", "pl", "py", "rb", "sh", "bash",
    "exe", "dll", "bat", "cmd", "msi", "scr", "js", "mjs", "vbs", "wsf", "hta", "html", "htm", "xhtml", "shtml",
    "svg", "svgz", "xml", "xsl", "swf", "jar", "apk", "htaccess",
  ]
  for (const segment of active) {
    assert.equal(nameProblem(`photo.${segment}.jpg`, image), "double_extension", segment)
    assert.equal(nameProblem(`photo.${segment.toUpperCase()}.jpg`, image), "double_extension", segment)
  }
  assert.equal(nameProblem("cv.html.pdf", pdf), "double_extension")
  assert.equal(nameProblem("logo.svg.png", image), "double_extension")
  assert.equal(nameProblem("a.b.php.c.jpg", image), "double_extension")
  assert.equal(nameProblem("a.php .jpg", image), "double_extension")
  assert.equal(nameProblem(".htaccess.jpg", image), "double_extension")
  assert.equal(nameProblem("people.js.csv", list), "double_extension")
  // Refused whatever the last extension is: the dangerous part is reported first.
  assert.equal(nameProblem("shell.php.gif", image), "double_extension")
})

test("extensionOf", () => {
  assert.equal(extensionOf("photo.JPG"), "jpg")
  assert.equal(extensionOf("a.b.Pdf"), "pdf")
  assert.equal(extensionOf("photo"), "")
  assert.equal(extensionOf(undefined), "")
})

test("sniffType: the real type from the first bytes", () => {
  assert.equal(sniffType(JPEG), "image/jpeg")
  assert.equal(sniffType(PNG), "image/png")
  assert.equal(sniffType(WEBP), "image/webp")
  assert.equal(sniffType(PDF), "application/pdf")
  assert.equal(sniffType(JPEG.slice(0, 16)), "image/jpeg")
  assert.equal(sniffType(WEBP.slice(0, 12)), "image/webp")
})

test("sniffType: SVG, HTML and XML are named as markup", () => {
  for (const start of ["<svg ", "<SVG>", "<?xml version='1.0'?>", "<!DOCTYPE html>", "<!doctype svg", "<html lang='en'>", "<!-- note --><svg>", "  \r\n\t<svg>", "﻿<svg>", "﻿ \n<?xml"]) {
    assert.equal(sniffType(text(start)), MARKUP, JSON.stringify(start))
  }
})

test("sniffType: anything else is unknown", () => {
  assert.equal(sniffType(PHP), null)
  assert.equal(sniffType(text("GIF89a")), null)
  assert.equal(sniffType(text("name,title\nAarav,Engineer")), null)
  assert.equal(sniffType(new Uint8Array(0)), null)
  assert.equal(sniffType(undefined), null)
  // Cut-off or near-miss signatures are not enough.
  assert.equal(sniffType(new Uint8Array([0xff, 0xd8])), null)
  assert.equal(sniffType(PNG.slice(0, 7)), null)
  assert.equal(sniffType(padded([...text("RIFF"), 0, 0, 0, 0, ...text("WAVE")])), null)
  assert.equal(sniffType(text("RIFF")), null)
  assert.equal(sniffType(text(" %PDF-1.7")), null)
})

test("checkFile: real files under their own names pass", async () => {
  assert.deepEqual(await checkFile(fakeFile("photo.jpg", JPEG, "image/jpeg"), { rule: image, maxBytes: MB }), { ok: true, type: "image/jpeg" })
  assert.deepEqual(await checkFile(fakeFile("photo.JPG", JPEG, "image/jpeg"), { rule: image, maxBytes: MB }), { ok: true, type: "image/jpeg" })
  assert.deepEqual(await checkFile(fakeFile("photo.jpeg", JPEG, "IMAGE/JPEG"), { rule: image, maxBytes: MB }), { ok: true, type: "image/jpeg" })
  assert.deepEqual(await checkFile(fakeFile("logo.png", PNG, "image/png"), { rule: image, maxBytes: MB }), { ok: true, type: "image/png" })
  assert.deepEqual(await checkFile(fakeFile("shop.webp", WEBP, "image/webp"), { rule: image, maxBytes: MB }), { ok: true, type: "image/webp" })
  assert.deepEqual(await checkFile(fakeFile("aarav.shrestha.cv.pdf", PDF, "application/pdf"), { rule: pdf, maxBytes: MB }), { ok: true, type: "application/pdf" })
  // No size cap given: only the other checks apply.
  assert.equal((await checkFile(fakeFile("big.jpg", JPEG, "image/jpeg", 80 * MB), { rule: image })).ok, true)
})

test("checkFile: a file with no declared type is judged by its contents", async () => {
  assert.deepEqual(await checkFile(fakeFile("photo.jpg", JPEG, ""), { rule: image, maxBytes: MB }), { ok: true, type: "image/jpeg" })
  assert.deepEqual(await checkFile(fakeFile("cv.pdf", PDF, ""), { rule: pdf, maxBytes: MB }), { ok: true, type: "application/pdf" })
  const refused = await checkFile(fakeFile("photo.jpg", PHP, ""), { rule: image, maxBytes: MB })
  assert.equal(refused.code, "content_mismatch")
})

test("checkFile: no file, a bad name, an empty file, a file over the cap", async () => {
  assert.equal((await checkFile(null, { rule: image, maxBytes: MB })).code, "missing")
  assert.equal((await checkFile(fakeFile("photo.php.jpg", JPEG, "image/jpeg"), { rule: image, maxBytes: MB })).code, "double_extension")
  assert.equal((await checkFile(fakeFile("../photo.jpg", JPEG, "image/jpeg"), { rule: image, maxBytes: MB })).code, "name_invalid")
  assert.equal((await checkFile(fakeFile("photo.gif", JPEG, "image/jpeg"), { rule: image, maxBytes: MB })).code, "extension")
  assert.equal((await checkFile(fakeFile(`${"a".repeat(300)}.jpg`, JPEG, "image/jpeg"), { rule: image, maxBytes: MB })).code, "name_too_long")
  assert.equal((await checkFile(fakeFile("photo.jpg", new Uint8Array(0), "image/jpeg"), { rule: image, maxBytes: MB })).code, "empty")
  const large = await checkFile(fakeFile("photo.jpg", JPEG, "image/jpeg", 2 * MB + 1), { rule: image, maxBytes: 2 * MB })
  assert.deepEqual(large, { ok: false, code: "too_large", kind: "image", maxBytes: 2 * MB, size: 2 * MB + 1 })
  assert.equal((await checkFile(fakeFile("photo.jpg", JPEG, "image/jpeg", 2 * MB), { rule: image, maxBytes: 2 * MB })).ok, true)
})

test("checkFile: the name is checked before anything is read", async () => {
  const unreadable = { name: "x.php.jpg", size: 10, type: "image/jpeg", slice: () => { throw new Error("must not be read") } }
  assert.equal((await checkFile(unreadable, { rule: image, maxBytes: MB })).code, "double_extension")
  assert.equal((await checkFile({ ...unreadable, name: "x.jpg", size: 9 * MB }, { rule: image, maxBytes: MB })).code, "too_large")
  assert.equal((await checkFile({ ...unreadable, name: "x.jpg", type: "image/gif" }, { rule: image, maxBytes: MB })).code, "type")
  assert.equal((await checkFile({ ...unreadable, name: "x.jpg" }, { rule: image, maxBytes: MB })).code, "not_readable")
})

test("checkFile: a declared type outside the rule is refused", async () => {
  assert.deepEqual(await checkFile(fakeFile("photo.jpg", JPEG, "image/gif"), { rule: image, maxBytes: MB }), { ok: false, code: "type", kind: "image", declared: "image/gif" })
  assert.equal((await checkFile(fakeFile("photo.png", SVG, "image/svg+xml"), { rule: image, maxBytes: MB })).code, "type")
  assert.equal((await checkFile(fakeFile("cv.pdf", PDF, "application/msword"), { rule: pdf, maxBytes: MB })).code, "type")
})

test("checkFile: a PHP script named x.jpg is refused", async () => {
  const result = await checkFile(fakeFile("x.jpg", PHP, "image/jpeg"), { rule: image, maxBytes: MB })
  assert.deepEqual(result, { ok: false, code: "content_mismatch", kind: "image", actual: null, declared: "image/jpeg", extension: "jpg" })
})

test("checkFile: an SVG renamed .png is refused and named as markup", async () => {
  const result = await checkFile(fakeFile("logo.png", SVG, "image/png"), { rule: image, maxBytes: MB })
  assert.deepEqual(result, { ok: false, code: "content_mismatch", kind: "image", actual: MARKUP, declared: "image/png", extension: "png" })
})

test("checkFile: an HTML file sent as image/png is refused", async () => {
  const result = await checkFile(fakeFile("page.png", HTML, "image/png"), { rule: image, maxBytes: MB })
  assert.equal(result.code, "content_mismatch")
  assert.equal(result.actual, MARKUP)
  assert.equal((await checkFile(fakeFile("cv.pdf", HTML, "application/pdf"), { rule: pdf, maxBytes: MB })).actual, MARKUP)
})

test("checkFile: a PNG with a .pdf extension is refused", async () => {
  const result = await checkFile(fakeFile("cv.pdf", PNG, "application/pdf"), { rule: pdf, maxBytes: MB })
  assert.deepEqual(result, { ok: false, code: "content_mismatch", kind: "pdf", actual: "image/png", declared: "application/pdf", extension: "pdf" })
  assert.equal((await checkFile(fakeFile("photo.jpg", PDF, "image/jpeg"), { rule: image, maxBytes: MB })).code, "content_mismatch")
})

test("checkFile: contents, declared type and extension must all agree", async () => {
  // A PNG named .jpg: the browser declares image/jpeg from the name.
  const renamed = await checkFile(fakeFile("photo.jpg", PNG, "image/jpeg"), { rule: image, maxBytes: MB })
  assert.deepEqual(renamed, { ok: false, code: "content_mismatch", kind: "image", actual: "image/png", declared: "image/jpeg", extension: "jpg" })
  // The same with no declared type, and with a type that fits the contents but not the name.
  assert.equal((await checkFile(fakeFile("photo.jpg", PNG, ""), { rule: image, maxBytes: MB })).code, "content_mismatch")
  assert.equal((await checkFile(fakeFile("photo.jpg", PNG, "image/png"), { rule: image, maxBytes: MB })).code, "content_mismatch")
  assert.equal((await checkFile(fakeFile("photo.png", PNG, "image/webp"), { rule: image, maxBytes: MB })).code, "content_mismatch")
})

test("checkFile: the designer's rule takes an SVG named as one, and nothing dressed up as one", async () => {
  assert.deepEqual(await checkFile(fakeFile("logo.svg", SVG, "image/svg+xml"), { rule: designImage, maxBytes: MB }), { ok: true, type: "image/svg+xml" })
  assert.equal((await checkFile(fakeFile("logo.png", PNG, "image/png"), { rule: designImage, maxBytes: MB })).ok, true)
  assert.equal((await checkFile(fakeFile("logo.png", SVG, "image/png"), { rule: designImage, maxBytes: MB })).code, "content_mismatch")
  assert.equal((await checkFile(fakeFile("logo.svg", PNG, "image/svg+xml"), { rule: designImage, maxBytes: MB })).code, "content_mismatch")
  assert.equal((await checkFile(fakeFile("logo.svg", PHP, "image/svg+xml"), { rule: designImage, maxBytes: MB })).code, "content_mismatch")
  assert.equal((await checkFile(fakeFile("logo.html.svg", SVG, "image/svg+xml"), { rule: designImage, maxBytes: MB })).code, "double_extension")
})

test("checkFile: a list of people is read as text and nothing else", async () => {
  const csv = "﻿name,title\nआरव श्रेष्ठ,Engineer\r\nSita\tRai\n"
  const passed = await checkFile(fakeFile("people.csv", text(csv), "text/csv"), { rule: list, maxBytes: 200 * 1024 })
  assert.deepEqual(passed, { ok: true, type: "text/plain", text: "name,title\nआरव श्रेष्ठ,Engineer\r\nSita\tRai\n" })
  // Windows calls a .csv an Excel file; some systems send no type at all.
  assert.equal((await checkFile(fakeFile("people.csv", text(csv), "application/vnd.ms-excel"), { rule: list, maxBytes: MB })).ok, true)
  assert.equal((await checkFile(fakeFile("people.tsv", text(csv), ""), { rule: list, maxBytes: MB })).ok, true)
  // Markup in a text file is only text: it is handed back as a string.
  assert.equal((await checkFile(fakeFile("people.txt", HTML, "text/plain"), { rule: list, maxBytes: MB })).text.startsWith("<!DOCTYPE"), true)

  assert.equal((await checkFile(fakeFile("people.csv", text("a,b\u0000c"), "text/csv"), { rule: list, maxBytes: MB })).code, "binary")
  assert.equal((await checkFile(fakeFile("people.csv", new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]), "text/csv"), { rule: list, maxBytes: MB })).code, "binary")
  assert.equal((await checkFile(fakeFile("people.csv", PNG, "text/csv"), { rule: list, maxBytes: MB })).code, "content_mismatch")
  assert.equal((await checkFile(fakeFile("people.csv", PDF, "text/csv"), { rule: list, maxBytes: MB })).code, "content_mismatch")
  assert.equal((await checkFile(fakeFile("people.xlsx", text(csv), ""), { rule: list, maxBytes: MB })).code, "extension")
  assert.equal((await checkFile(fakeFile("people.csv", text(csv), "application/json"), { rule: list, maxBytes: MB })).code, "type")
  assert.equal((await checkFile(fakeFile("people.csv", text(csv), "text/csv", 300 * 1024), { rule: list, maxBytes: 200 * 1024 })).code, "too_large")
  assert.equal((await checkFile(fakeFile("people.php.csv", text(csv), "text/csv"), { rule: list, maxBytes: MB })).code, "double_extension")
})

test("sizeLabel", () => {
  assert.equal(sizeLabel(2 * MB), "2 MB")
  assert.equal(sizeLabel(1.5 * MB), "1.5 MB")
  assert.equal(sizeLabel(200 * 1024), "200 KB")
})

test("problemText: every failure has a sentence in both languages", async () => {
  const fill = (template, vars = {}) => template.replace(/\{(\w+)\}/g, (match, name) => vars[name] ?? match)
  const cases = [
    [null, image], [fakeFile("", JPEG), image], [fakeFile(`${"a".repeat(300)}.jpg`, JPEG), image], [fakeFile("a.php.jpg", JPEG), image],
    [fakeFile("a.gif", JPEG), image], [fakeFile("a.doc", PDF), pdf], [fakeFile("a.xls", PDF), list], [fakeFile("a.gif", PNG), designImage],
    [fakeFile("a.jpg", new Uint8Array(0)), image],
    [fakeFile("a.jpg", JPEG, "", 9 * MB), image], [fakeFile("a.pdf", PDF, "", 9 * MB), pdf], [fakeFile("a.csv", PDF, "", 9 * MB), list], [fakeFile("a.svg", SVG, "", 9 * MB), designImage],
    [fakeFile("a.jpg", JPEG, "image/gif"), image], [fakeFile("a.pdf", PDF, "text/html"), pdf], [fakeFile("a.csv", PDF, "text/html"), list], [fakeFile("a.png", PNG, "image/gif"), designImage],
    [fakeFile("a.jpg", PHP), image], [fakeFile("a.pdf", PHP), pdf], [fakeFile("a.csv", PNG), list], [fakeFile("a.csv", text("a\u0000")), list],
    [fakeFile("a.png", SVG), image], [fakeFile("a.pdf", HTML), pdf], [fakeFile("a.jpg", PNG), image], [fakeFile("a.pdf", PNG), pdf], [fakeFile("a.png", SVG), designImage],
    [{ name: "a.jpg", size: 5, type: "", slice: () => { throw new Error("gone") } }, image],
  ]
  const keys = new Set()
  for (const [file, rule] of cases) {
    const result = await checkFile(file, { rule, maxBytes: MB })
    assert.equal(result.ok, false)
    const found = problemText(result)
    assert.ok(found.key in en, `${result.code}: ${found.key} is missing from upload.en.js`)
    assert.ok(found.key in ne, `${result.code}: ${found.key} is missing from upload.ne.js`)
    assert.doesNotMatch(fill(en[found.key], found.vars), /[{}]/, found.key)
    assert.doesNotMatch(fill(ne[found.key], found.vars), /[{}]/, found.key)
    keys.add(found.key)
  }
  // Nothing in the dictionary is left without a case above.
  assert.deepEqual(Object.keys(en).filter((key) => !keys.has(key)), [])
  assert.equal(problemText({ ok: true, type: "image/png" }), null)
})

test("problemText: the wording follows the kind of file and what was found", async () => {
  const sentence = async (file, rule, maxBytes = MB) => {
    const found = problemText(await checkFile(file, { rule, maxBytes }))
    return en[found.key].replace(/\{(\w+)\}/g, (match, name) => found.vars?.[name] ?? match)
  }
  assert.equal(await sentence(fakeFile("x.jpg", PHP, "image/jpeg"), image), "This file is named like a photo but is not one. Choose a JPEG, PNG or WebP image.")
  assert.equal(await sentence(fakeFile("photo.php.jpg", JPEG, "image/jpeg"), image), "File names with two extensions, such as photo.php.jpg, are not accepted. Rename the file and try again.")
  assert.equal(await sentence(fakeFile("logo.png", SVG, "image/png"), image), "This is an SVG, HTML or XML file, not a photo. Choose a JPEG, PNG or WebP image.")
  assert.equal(await sentence(fakeFile("photo.jpg", PNG, "image/jpeg"), image), "This file's name ends in .jpg, but it is really a PNG file. Rename it to end in .png and try again.")
  assert.equal(await sentence(fakeFile("cv.pdf", PNG, "application/pdf"), pdf), "This file is named like a PDF but is not one. Choose a real PDF file.")
  assert.equal(await sentence(fakeFile("photo.jpg", JPEG, "image/jpeg", 3 * MB), image, 2 * MB), "That image is larger than 2 MB. Choose a smaller one.")
  assert.equal(await sentence(fakeFile("cv.pdf", PDF, "application/pdf", 6 * MB), pdf, 5 * MB), "That PDF is larger than 5 MB. Choose a smaller one.")
})
