// Run with: node --test src/components/app/share/pdf-image.test.js
import { Buffer } from "node:buffer"
import assert from "node:assert/strict"
import { test } from "node:test"
import { imagePdf, imagesPdf, jpegInfo, mmToPoints } from "./pdf-image.js"

/** The smallest byte run that reads as a JPEG header: start, an APP0 block, a frame header, end. */
function fakeJpeg(width, height, channels = 3) {
  return new Uint8Array([
    0xff, 0xd8,
    0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46,
    0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, channels,
    0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
    // Bytes that would break a text-based writer: high bytes, a newline, "endstream".
    0xff, 0x00, 0x80, 0x0a, 0x0d, 0x65, 0x6e, 0x64, 0x73, 0x74, 0x72, 0x65, 0x61, 0x6d,
    0xff, 0xd9,
  ])
}

const latin1 = (bytes) => Buffer.from(bytes).toString("latin1")

test("reads the size and channels of a JPEG", () => {
  assert.deepEqual(jpegInfo(fakeJpeg(1748, 2480)), { width: 1748, height: 2480, channels: 3, bitsPerChannel: 8 })
  assert.throws(() => jpegInfo(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), /Not a JPEG/)
  assert.throws(() => jpegInfo(new Uint8Array([0xff, 0xd8, 0xff, 0xd9])), /Damaged/)
})

test("millimetres become points", () => {
  assert.equal(mmToPoints(148), 419.528)
  assert.equal(mmToPoints(210), 595.276)
  assert.equal(mmToPoints(105), 297.638)
})

for (const [name, widthMm, heightMm, box, px] of [
  ["A5", 148, 210, "[0 0 419.528 595.276]", [1748, 2480]],
  ["A6", 105, 148, "[0 0 297.638 419.528]", [1240, 1748]],
]) {
  test(`${name}: header, objects, xref offsets, trailer`, () => {
    const jpeg = fakeJpeg(px[0], px[1])
    const pdf = imagePdf({ jpeg, widthMm, heightMm, title: "Himalayan Café · हिमालयन" })
    assert.ok(pdf instanceof Uint8Array)
    const text = latin1(pdf)

    assert.ok(text.startsWith("%PDF-1.4\n%"))
    assert.ok(pdf[10] > 127 && pdf[11] > 127 && pdf[12] > 127 && pdf[13] > 127, "binary marker line")
    assert.ok(text.endsWith("%%EOF\n"))
    assert.ok(text.includes(`/MediaBox ${box}`))
    assert.ok(text.includes(`/Width ${px[0]} /Height ${px[1]} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`))
    assert.ok(text.includes(`q ${box.slice(5, -1).replace(" ", " 0 0 ")} 0 0 cm /Im0 Do Q`))

    // startxref points at the word "xref".
    const xrefAt = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)[1])
    assert.equal(text.slice(xrefAt, xrefAt + 5), "xref\n")

    // The table: a head line, the free entry, then six 20-byte entries.
    const table = text.slice(xrefAt)
    assert.ok(table.startsWith("xref\n0 7\n0000000000 65535 f \n"))
    const entries = [...table.matchAll(/(\d{10}) (\d{5}) n \n/g)]
    assert.equal(entries.length, 6)
    entries.forEach((entry, index) => {
      assert.equal(entry[0].length, 20)
      const offset = Number(entry[1])
      const head = `${index + 1} 0 obj\n`
      assert.equal(text.slice(offset, offset + head.length), head, `object ${index + 1} is at its offset`)
    })
    assert.ok(table.includes("trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>"))

    // The JPEG is inside byte for byte, right after "stream\n" and before "\nendstream".
    const imageObj = Number(entries[3][1])
    const start = text.indexOf("stream\n", imageObj) + 7
    assert.deepEqual(pdf.slice(start, start + jpeg.length), jpeg)
    assert.equal(text.slice(start + jpeg.length, start + jpeg.length + 17), "\nendstream\nendobj")

    // The content stream's /Length is its real length.
    const contentObj = text.slice(Number(entries[4][1]))
    const length = Number(/\/Length (\d+)/.exec(contentObj)[1])
    const body = contentObj.slice(contentObj.indexOf("stream\n") + 7)
    assert.equal(body.slice(length, length + 10), "\nendstream")

    // The title is a UTF-16BE hex string, so no byte of it is outside ASCII.
    assert.ok(/\/Title <FEFF[0-9A-F]+>/.test(text))
  })
}

test("refuses a page without a size", () => {
  assert.throws(() => imagePdf({ jpeg: fakeJpeg(10, 10), widthMm: 0, heightMm: 148 }))
})

/* ── Several pages ───────────────────────────────────────────────────────── */

/** Every object of a PDF by number, read through its xref table, plus the trailer. */
function readPdf(pdf) {
  const text = latin1(pdf)
  const xrefAt = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)[1])
  assert.equal(text.slice(xrefAt, xrefAt + 5), "xref\n")
  const table = text.slice(xrefAt)
  const count = Number(/^xref\n0 (\d+)\n/.exec(table)[1])
  const entries = [...table.matchAll(/(\d{10}) (\d{5}) n \n/g)]
  assert.equal(entries.length, count - 1, "one xref line per object")
  const objects = entries.map((entry, index) => {
    assert.equal(entry[0].length, 20)
    const offset = Number(entry[1])
    const head = `${index + 1} 0 obj\n`
    assert.equal(text.slice(offset, offset + head.length), head, `object ${index + 1} is at its offset`)
    const end = index + 1 < entries.length ? Number(entries[index + 1][1]) : xrefAt
    return { number: index + 1, offset, text: text.slice(offset, end) }
  })
  // Offsets rise and every object closes before the next one opens.
  objects.forEach((object, index) => {
    if (index > 0) assert.ok(object.offset > objects[index - 1].offset)
    assert.ok(object.text.endsWith("\nendobj\n"), `object ${object.number} is closed`)
  })
  return { text, objects, trailer: /trailer\n<< (.*) >>\n/.exec(table)[1], count }
}

test("one page written through imagesPdf is the same file imagePdf writes", () => {
  const jpeg = fakeJpeg(1748, 2480)
  const one = imagePdf({ jpeg, widthMm: 148, heightMm: 210, title: "Stand" })
  const many = imagesPdf({ pages: [{ jpeg, widthMm: 148, heightMm: 210 }], title: "Stand" })
  assert.deepEqual(one, many)
})

test("several pages: page tree, xref offsets and a MediaBox per page", () => {
  // Three A4 sheets and, to prove sizes are per page, one A5.
  const pages = [
    { jpeg: fakeJpeg(2480, 3508), widthMm: 210, heightMm: 297 },
    { jpeg: fakeJpeg(2481, 3508), widthMm: 210, heightMm: 297 },
    { jpeg: fakeJpeg(2482, 3508, 1), widthMm: 210, heightMm: 297 },
    { jpeg: fakeJpeg(1748, 2480), widthMm: 148, heightMm: 210 },
  ]
  const pdf = imagesPdf({ pages, title: "Tech Meetup Badges · ब्याज" })
  const { text, objects, trailer, count } = readPdf(pdf)

  assert.ok(text.startsWith("%PDF-1.4\n%"))
  assert.ok(text.endsWith("%%EOF\n"))
  // Catalog, page tree, three objects per page, Info.
  assert.equal(objects.length, 2 + pages.length * 3 + 1)
  assert.equal(count, objects.length + 1)
  assert.equal(trailer, `/Size ${objects.length + 1} /Root 1 0 R /Info ${objects.length} 0 R`)

  assert.ok(objects[0].text.includes("<< /Type /Catalog /Pages 2 0 R >>"))
  assert.ok(objects[1].text.includes("<< /Type /Pages /Kids [3 0 R 6 0 R 9 0 R 12 0 R] /Count 4 >>"))
  assert.ok(/\/Title <FEFF[0-9A-F]+> \/Producer <FEFF[0-9A-F]+>/.test(objects.at(-1).text))

  pages.forEach((page, index) => {
    const [pageObj, imageObj, contentObj] = objects.slice(2 + index * 3, 5 + index * 3)
    const w = mmToPoints(page.widthMm)
    const h = mmToPoints(page.heightMm)
    // The page names its own image and content stream, and carries its own size.
    assert.ok(pageObj.text.includes(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${imageObj.number} 0 R >> >> /Contents ${contentObj.number} 0 R >>`,
    ), `page ${index + 1}`)

    const info = jpegInfo(page.jpeg)
    const space = info.channels === 1 ? "/DeviceGray" : "/DeviceRGB"
    assert.ok(imageObj.text.includes(`/Width ${info.width} /Height ${info.height} /ColorSpace ${space} /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>`))
    // The JPEG is inside byte for byte.
    const start = imageObj.offset + imageObj.text.indexOf("stream\n") + 7
    assert.deepEqual(pdf.slice(start, start + page.jpeg.length), page.jpeg)
    assert.equal(text.slice(start + page.jpeg.length, start + page.jpeg.length + 17), "\nendstream\nendobj")

    const body = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`
    assert.ok(contentObj.text.includes(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`))
  })
  assert.equal((text.match(/\/MediaBox \[0 0 595\.276 841\.89\]/g) || []).length, 3)
  assert.equal((text.match(/\/MediaBox \[0 0 419\.528 595\.276\]/g) || []).length, 1)
})

test("a long document keeps every offset right", () => {
  const pages = Array.from({ length: 25 }, (_, index) => ({ jpeg: fakeJpeg(2480, 3000 + index), widthMm: 210, heightMm: 297 }))
  const { objects } = readPdf(imagesPdf({ pages }))
  assert.equal(objects.length, 78)
  assert.ok(objects[1].text.includes("/Count 25"))
  assert.equal((objects[1].text.match(/ 0 R/g) || []).length, 25)
})

test("refuses no pages, a page without a size, and a page that is not a JPEG", () => {
  assert.throws(() => imagesPdf({ pages: [] }), /at least one page/)
  assert.throws(() => imagesPdf({ pages: [{ jpeg: fakeJpeg(10, 10), widthMm: 210, heightMm: 0 }] }), /needs a size/)
  assert.throws(() => imagesPdf({ pages: [{ jpeg: new Uint8Array([1, 2, 3, 4]), widthMm: 210, heightMm: 297 }] }), /Not a JPEG/)
})
