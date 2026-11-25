/* Run with: node --test src/middleware/uploadGuard.test.js */
const test = require('node:test')
const assert = require('node:assert/strict')
const sharp = require('sharp')
const guard = require('./uploadGuard')

const solid = (format, extra = {}) => sharp({ create: { width: 64, height: 48, channels: 3, background: '#1f7a55' } })[format](extra).toBuffer()
const file = (buffer, originalname, mimetype) => ({ buffer, originalname, mimetype, size: buffer.length, fieldname: 'file' })
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\ntrailer\n<< /Root 1 0 R >>\nstartxref\n9\n%%EOF\n')

async function refused(promiseOrFn, code) {
  await assert.rejects(typeof promiseOrFn === 'function' ? promiseOrFn() : promiseOrFn, (err) => {
    assert.equal(err.status, 400)
    if (code) assert.equal(err.code, code, err.message)
    return true
  })
}

test('ordinary names pass, including names with several dots', () => {
  for (const [name, type] of [
    ['photo.jpg', 'image/jpeg'], ['photo.JPEG', 'image/jpeg'], ['IMG_2024.01.05.jpg', 'image/jpeg'],
    ['aarav.shrestha.cv.pdf', 'application/pdf'], ['लोगो.png', 'image/png'], ['my photo (2).webp', 'image/webp'],
  ]) assert.equal(guard.nameProblem(name, type), null, name)
})

test('double extensions are refused', () => {
  for (const name of ['photo.php.jpg', 'cv.html.pdf', 'logo.svg.png', 'x.PHP.JPG', 'a.phtml.png', 'shell.jsp.jpg', '.htaccess.png', 'run.exe.pdf', 'a.js.webp']) {
    assert.equal(guard.nameProblem(name, name.toLowerCase().endsWith('pdf') ? 'application/pdf' : null)?.code, 'double_extension', name)
  }
})

test('null bytes, control characters, paths and disguised endings are refused', () => {
  for (const name of [
    'shell.php\u0000.jpg', 'shell.php%00.jpg', 'a\r\nb.jpg', 'a\tb.png', '../../etc/passwd.jpg', '..\\..\\x.png', 'dir/x.jpg',
    'photo.jpg.', 'photo.jpg ', 'photo.php .jpg', 'photo‮gpj.php', 'a‏b.png', '', '   ', 'x'.repeat(201) + '.jpg',
  ]) assert.equal(guard.nameProblem(name, null)?.code, 'name_invalid', JSON.stringify(name))
})

test('the extension must exist, be harmless and match the content', () => {
  assert.equal(guard.nameProblem('noextension', 'image/png')?.code, 'extension')
  for (const name of ['page.html', 'drawing.svg', 'script.js', 'shell.php', 'run.exe']) assert.equal(guard.nameProblem(name, null)?.code, 'extension', name)
  assert.equal(guard.nameProblem('photo.png', 'image/jpeg')?.code, 'extension')
  assert.equal(guard.nameProblem('cv.jpg', 'application/pdf')?.code, 'extension')
})

test('the type comes from the bytes', async () => {
  assert.equal(guard.sniffType(await solid('jpeg')), 'image/jpeg')
  assert.equal(guard.sniffType(await solid('png')), 'image/png')
  assert.equal(guard.sniffType(await solid('webp')), 'image/webp')
  assert.equal(guard.sniffType(PDF), 'application/pdf')
  for (const text of ['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', '<?php system($_GET["c"]); ?>', '<html><body>x</body></html>', 'GIF89a' + 'x'.repeat(20), 'MZ' + 'x'.repeat(20)]) {
    assert.equal(guard.sniffType(Buffer.from(text)), null, text.slice(0, 12))
  }
})

test('a clean image is accepted, re-encoded and given a harmless name', async () => {
  for (const [format, type, ext] of [['jpeg', 'image/jpeg', 'jpg'], ['png', 'image/png', 'png'], ['webp', 'image/webp', 'webp']]) {
    const out = await guard.guardFile(file(await solid(format), `My Photo.${ext}`, type), 'image')
    assert.equal(out.mimetype, type)
    assert.equal(out.originalname, `upload.${ext}`)
    assert.equal(out.size, out.buffer.length)
    assert.equal(guard.sniffType(out.buffer), type)
  }
})

test('metadata and anything hidden in an image are removed', async () => {
  const withExif = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#888' } })
    .withExif({ IFD0: { Copyright: '<script>alert(1)</script>', Artist: 'SECRET-OWNER' }, IFD3: { GPSLatitudeRef: 'N' } })
    .jpeg().toBuffer()
  assert.ok(withExif.includes('SECRET-OWNER'), 'fixture should carry EXIF')
  // A polyglot: a real JPEG with a PHP shell and an HTML page appended after the image data.
  const payload = Buffer.from('<?php system($_GET["c"]); ?><html><script>alert(document.domain)</script></html>')
  const polyglot = Buffer.concat([withExif, payload])

  const out = await guard.guardFile(file(polyglot, 'holiday.jpg', 'image/jpeg'), 'image')
  const text = out.buffer.toString('latin1')
  for (const marker of ['SECRET-OWNER', '<script', '<?php', 'system(', '<html']) assert.ok(!text.includes(marker), `"${marker}" survived`)
  const meta = await sharp(out.buffer).metadata()
  assert.equal(meta.exif, undefined)
  assert.equal(meta.format, 'jpeg')
})

test('a PNG carrying script in a text chunk comes out without it', async () => {
  const png = await solid('png')
  // Insert a tEXt chunk before IEND (CRC is not checked by the marker search below, and
  // sharp either drops the chunk or refuses the file: both are acceptable outcomes).
  const iend = png.lastIndexOf(Buffer.from('IEND')) - 4
  const data = Buffer.from('Comment\0<script>alert(1)</script>')
  const chunk = Buffer.alloc(12 + data.length)
  chunk.writeUInt32BE(data.length, 0); chunk.write('tEXt', 4, 'latin1'); data.copy(chunk, 8)
  const crc = require('zlib').crc32 ? require('zlib').crc32(chunk.subarray(4, 8 + data.length)) : 0
  chunk.writeUInt32BE(crc >>> 0, 8 + data.length)
  const tampered = Buffer.concat([png.subarray(0, iend), chunk, png.subarray(iend)])
  try {
    const out = await guard.guardFile(file(tampered, 'logo.png', 'image/png'), 'image')
    assert.ok(!out.buffer.toString('latin1').includes('<script'))
  } catch (err) {
    assert.equal(err.status, 400)
  }
})

test('files that only pretend to be images are refused', async () => {
  const php = Buffer.from('<?php system($_GET["c"]); ?>' + ' '.repeat(40))
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script></svg>')
  const html = Buffer.from('<!DOCTYPE html><html><script>alert(1)</script></html>')
  // The right first bytes, then rubbish: passes a magic-byte check, fails decoding.
  const fakeJpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('<?php echo 1; ?>'.repeat(20))])
  const fakePng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('not really a png'.repeat(10))])

  await refused(guard.guardFile(file(php, 'x.jpg', 'image/jpeg'), 'image'), 'type')
  await refused(guard.guardFile(file(svg, 'logo.png', 'image/png'), 'image'), 'type')
  await refused(guard.guardFile(file(svg, 'logo.svg', 'image/svg+xml'), 'image'), 'type')
  await refused(guard.guardFile(file(html, 'page.png', 'image/png'), 'image'), 'type')
  await refused(guard.guardFile(file(fakeJpeg, 'x.jpg', 'image/jpeg'), 'image'), 'not_readable')
  await refused(guard.guardFile(file(fakePng, 'x.png', 'image/png'), 'image'), 'not_readable')
  await refused(guard.guardFile(file(Buffer.alloc(0), 'x.png', 'image/png'), 'image'), 'empty')
})

test('name, declared type and content must all agree', async () => {
  const jpeg = await solid('jpeg')
  const png = await solid('png')
  await refused(guard.guardFile(file(jpeg, 'photo.png', 'image/jpeg'), 'image'), 'extension')
  await refused(guard.guardFile(file(png, 'photo.png', 'image/jpeg'), 'image'), 'content_mismatch')
  await refused(guard.guardFile(file(jpeg, 'photo.php.jpg', 'image/jpeg'), 'image'), 'double_extension')
  await refused(guard.guardFile(file(jpeg, 'photo.php\u0000.jpg', 'image/jpeg'), 'image'), 'name_invalid')
  await refused(guard.guardFile(file(PDF, 'cv.pdf', 'application/pdf'), 'image'), 'type')
  await refused(guard.guardFile(file(jpeg, 'cv.pdf', 'application/pdf'), 'pdf'), 'type')
  // No declared type (some phones): the content decides.
  assert.equal((await guard.guardFile(file(jpeg, 'photo.jpg', ''), 'image')).mimetype, 'image/jpeg')
})

test('an image that would expand into something enormous is refused', async () => {
  const huge = await sharp({ create: { width: 9000, height: 9000, channels: 3, background: '#fff' } }).png({ compressionLevel: 9 }).toBuffer()
  assert.ok(huge.length < 2 * 1024 * 1024, 'the bomb fits under the upload size limit')
  await refused(guard.guardFile(file(huge, 'big.png', 'image/png'), 'image'), 'not_readable')
})

test('large photos are stored no larger than the app needs', async () => {
  const big = await sharp({ create: { width: 6000, height: 3000, channels: 3, background: '#333' } }).jpeg().toBuffer()
  const out = await guard.guardFile(file(big, 'pano.jpg', 'image/jpeg'), 'image')
  const meta = await sharp(out.buffer).metadata()
  assert.equal(meta.width, guard.MAX_SIDE)
  assert.equal(meta.height, guard.MAX_SIDE / 2)
})

test('a plain PDF passes and a damaged one does not', async () => {
  const out = await guard.guardFile(file(PDF, 'cv.pdf', 'application/pdf'), 'pdf')
  assert.equal(out.mimetype, 'application/pdf')
  assert.equal(out.originalname, 'upload.pdf')
  assert.equal(guard.pdfProblem(PDF.subarray(0, PDF.length - 8))?.code, 'not_readable')
  assert.equal(guard.pdfProblem(Buffer.from('%PDF-1.4 tiny'))?.code, 'not_readable')
})

test('PDFs with active content are refused, however the names are written', () => {
  const withBody = (body) => Buffer.concat([PDF.subarray(0, PDF.indexOf('trailer')), Buffer.from(body + '\n'), PDF.subarray(PDF.indexOf('trailer'))])
  for (const body of [
    '3 0 obj << /S /JavaScript /JS (app.alert(1)) >> endobj',
    '3 0 obj << /S /J#61vaScript /J#53 (app.alert(1)) >> endobj',
    '3 0 obj << /S /Launch /F (cmd.exe) >> endobj',
    '3 0 obj << /Type /EmbeddedFile /Length 4 >> stream\nMZ..\nendstream endobj',
    '3 0 obj << /XFA [ (template) 4 0 R ] >> endobj',
    '3 0 obj << /S /SubmitForm /F (https://evil.example) >> endobj',
  ]) assert.equal(guard.pdfProblem(withBody(body))?.code, 'active_content', body)
})
