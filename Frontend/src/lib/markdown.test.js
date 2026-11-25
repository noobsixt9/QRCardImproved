// Run with: node --test src/lib/markdown.test.js
import test from "node:test"
import assert from "node:assert/strict"
import {
  parseMarkdown, parseInline, safeLinkTarget, safeImageSource, countWords, readingMinutes, MAX_INLINE_DEPTH, MAX_URL_LENGTH,
} from "./markdown.js"

const PREFIXES = ["https://files.qrcard.example/blog/", "http://localhost:5001/uploads/blog/"]
const IMAGE = "https://files.qrcard.example/blog/0b3f2c1a-1111-4222-8333-444455556666-1763888888888-0123456789ab.webp"

const text = (value) => ({ type: "text", value })
const inline = (source) => parseInline(source, { imagePrefixes: PREFIXES })
const blocks = (source) => parseMarkdown(source, { imagePrefixes: PREFIXES })

/** Every node of a tree, blocks and inline alike. */
function walk(nodes, visit) {
  for (const node of nodes) {
    if (Array.isArray(node)) { walk(node, visit); continue }
    visit(node)
    for (const key of ["children", "items", "paragraphs"]) if (node[key]) walk(node[key], visit)
  }
}
const typesIn = (nodes) => { const seen = new Set(); walk(nodes, (node) => seen.add(node.type)); return seen }
/** All the text a reader would see, in order. */
function shown(nodes) {
  let out = ""
  walk(nodes, (node) => { if (node.type === "text" || (node.type === "code" && "value" in node)) out += node.value; else if (node.type === "code") out += node.text })
  return out
}
function depthOf(nodes) {
  let deepest = 0
  const go = (list, depth) => {
    for (const node of list) {
      if (node.children) { deepest = Math.max(deepest, depth + 1); go(node.children, depth + 1) }
    }
  }
  go(nodes, 0)
  return deepest
}

/* ── Blocks ───────────────────────────────────────────────────────────────────────────────── */

test("headings: ## and ### only; # and #### stay text", () => {
  assert.deepEqual(blocks("## Getting Started"), [{ type: "heading", level: 2, children: [text("Getting Started")] }])
  assert.deepEqual(blocks("### A *small* one"), [{ type: "heading", level: 3, children: [text("A "), { type: "em", children: [text("small")] }, text(" one")] }])
  assert.deepEqual(blocks("# Title"), [{ type: "paragraph", children: [text("# Title")] }])
  assert.deepEqual(blocks("#### Deep"), [{ type: "paragraph", children: [text("#### Deep")] }])
  assert.deepEqual(blocks("##NoSpace"), [{ type: "paragraph", children: [text("##NoSpace")] }])
})

test("paragraphs: blank lines separate them, single line breaks stay inside one", () => {
  assert.deepEqual(blocks("one\ntwo\n\n\nthree\r\nfour"), [
    { type: "paragraph", children: [text("one\ntwo")] },
    { type: "paragraph", children: [text("three\nfour")] },
  ])
  assert.deepEqual(blocks(""), [])
  assert.deepEqual(blocks("   \n\t\n"), [])
  assert.deepEqual(blocks(null), [])
  assert.deepEqual(blocks(undefined), [])
  assert.deepEqual(blocks(42), [])
})

test("fenced code: kept exactly, nothing inside is parsed; an unclosed fence runs to the end", () => {
  assert.deepEqual(blocks("```js\nconst a = **1**\n<b>x</b>\n```\nafter"), [
    { type: "code", lang: "js", text: "const a = **1**\n<b>x</b>" },
    { type: "paragraph", children: [text("after")] },
  ])
  assert.deepEqual(blocks("```\nopen\n## still code"), [{ type: "code", lang: "", text: "open\n## still code" }])
  // A language name is letters and digits only; anything else is dropped.
  assert.equal(blocks('```"><script>\nx\n```')[0].lang, "")
  assert.equal(blocks("```JS\nx\n```")[0].lang, "js")
})

test("lists: unordered and ordered, one level, an indented line continues an item", () => {
  assert.deepEqual(blocks("- one\n- two **bold**\n  carries on\n* three"), [{
    type: "list", ordered: false, start: 1,
    items: [[text("one")], [text("two "), { type: "strong", children: [text("bold")] }, text("\ncarries on")], [text("three")]],
  }])
  assert.deepEqual(blocks("3. three\n4) four\n\n5. five"), [{ type: "list", ordered: true, start: 3, items: [[text("three")], [text("four")], [text("five")]] }])
  // Different kinds are different lists; a nested marker is just text of the item.
  const mixed = blocks("- a\n1. b\n  - nested")
  assert.deepEqual(mixed.map((block) => [block.type, block.ordered]), [["list", false], ["list", true]])
  assert.deepEqual(mixed[1].items, [[text("b\n- nested")]])
  // Not a list: no space after the mark, or a number that is too long.
  assert.equal(blocks("-not a list")[0].type, "paragraph")
  assert.equal(blocks("1.5 km")[0].type, "paragraph")
  assert.equal(blocks("1234567890. x")[0].type, "paragraph")
  // A list directly under a paragraph, and text directly under a list.
  assert.deepEqual(blocks("Shops need:\n- a menu\n- hours\nplain again").map((block) => block.type), ["paragraph", "list", "paragraph"])
})

test("block quotes: one level, paragraphs inside, inline marks work", () => {
  assert.deepEqual(blocks("> first *line*\n>second\n>\n> next"), [{
    type: "quote",
    paragraphs: [[text("first "), { type: "em", children: [text("line")] }, text("\nsecond")], [text("next")]],
  }])
  assert.deepEqual(blocks(">"), [])
  assert.deepEqual(blocks("> ## not a heading here")[0].paragraphs, [[text("## not a heading here")]])
})

test("horizontal rule: three or more of -, * or _ alone on a line", () => {
  for (const rule of ["---", "***", "___", "-----", "---  "]) assert.deepEqual(blocks(rule), [{ type: "rule" }], rule)
  for (const not of ["--", "--- x", "-*-", "- - -"]) assert.notEqual(blocks(not)[0]?.type, "rule", not)
  assert.deepEqual(blocks("above\n---\nbelow").map((block) => block.type), ["paragraph", "rule", "paragraph"])
})

/* ── Inline ───────────────────────────────────────────────────────────────────────────────── */

test("bold, italic and inline code, nested properly", () => {
  assert.deepEqual(inline("**bold** and *it* and _also_ and `code`"), [
    { type: "strong", children: [text("bold")] }, text(" and "), { type: "em", children: [text("it")] }, text(" and "),
    { type: "em", children: [text("also")] }, text(" and "), { type: "code", value: "code" },
  ])
  assert.deepEqual(inline("**bold with *italic* inside**"), [{ type: "strong", children: [text("bold with "), { type: "em", children: [text("italic")] }, text(" inside")] }])
  assert.deepEqual(inline("***both***"), [{ type: "strong", children: [{ type: "em", children: [text("both")] }] }])
  // Marks inside code are not marks, and a mark never pairs across a code span.
  assert.deepEqual(inline("`**not bold**`"), [{ type: "code", value: "**not bold**" }])
  assert.deepEqual(inline("*a `*` b*"), [{ type: "em", children: [text("a "), { type: "code", value: "*" }, text(" b")] }])
  // A backslash shows the mark itself.
  assert.deepEqual(inline("\\*not italic\\* \\[x\\](y) 5 \\* 3"), [text("*not italic* [x](y) 5 * 3")])
})

test("unclosed and mismatched marks are shown as typed", () => {
  for (const source of ["**never closed", "*never closed", "_never closed", "closed never**", "`one tick", "a ** b ** c", "2 * 3 * 4", "**bold*", "[no address]", "[half](", "](x)", "![", "****", "__", "a_b_c snake_case", "****x"]) {
    const nodes = inline(source)
    assert.deepEqual(nodes, [text(source)], source)
  }
  // Crossing pairs: the first to close wins, the other stays text.
  assert.deepEqual(inline("*a **b* c**"), [{ type: "em", children: [text("a **b")] }, text(" c**")])
  assert.deepEqual(inline("*a [b* c](https://x.example)"), [{ type: "em", children: [text("a [b")] }, text(" c](https://x.example)")])
  assert.deepEqual(inline("[a *b](https://x.example/) c*"), [{ type: "link", href: "https://x.example/", external: true, children: [text("a *b")] }, text(" c*")])
})

test("links: http(s) and in-site paths only", () => {
  assert.deepEqual(inline("[QRCard](https://qrcard.example/a?b=1&c=2#d)"), [{ type: "link", href: "https://qrcard.example/a?b=1&c=2#d", external: true, children: [text("QRCard")] }])
  assert.deepEqual(inline("[Sign up](/register)"), [{ type: "link", href: "/register", external: false, children: [text("Sign up")] }])
  assert.deepEqual(inline("[**Bold** link](http://x.example)"), [{ type: "link", href: "http://x.example/", external: true, children: [{ type: "strong", children: [text("Bold")] }, text(" link")] }])
  // No link inside a link: the inner one is made, the outer brackets stay text.
  const nested = inline("[outer [inner](https://in.example) text](https://out.example)")
  assert.deepEqual(nested.filter((node) => node.type === "link").map((node) => node.href), ["https://in.example/"])
  assert.equal(shown(nested), "[outer inner text](https://out.example)")
  // An empty text shows the address.
  assert.deepEqual(inline("[](https://x.example/p)"), [{ type: "link", href: "https://x.example/p", external: true, children: [text("https://x.example/p")] }])
  // A bare address is not turned into a link.
  assert.deepEqual(inline("see https://x.example now"), [text("see https://x.example now")])
})

test("hostile link addresses never become links", () => {
  const hostile = [
    "javascript:alert(1)", "JaVaScRiPt:alert(1)", "java\tscript:alert(1)", " javascript:alert(1)", "\u0001javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>", "data:text/html;base64,PHNjcmlwdD4=", "vbscript:msgbox(1)", "file:///etc/passwd",
    "mailto:a@b.example", "tel:123", "//evil.example/x", "/\\evil.example", "\\\\evil.example", "evil.example", "page.html", "#top", "?q=1",
    "https://ok.example\" onmouseover=\"alert(1)", "https://ok.example' onclick='x", "https://ok.example/<script>", "https://ok.example/a b",
    "https://user:pass@evil.example/", "https://ok.example@evil.example/", "https://", "http://", "https://ok.example/‮gnp.exe",
    `https://ok.example/${"a".repeat(MAX_URL_LENGTH)}`, "ftp://x.example/", "blob:https://x.example/1", "about:blank", "",
  ]
  for (const address of hostile) {
    assert.equal(safeLinkTarget(address), null, JSON.stringify(address))
    const source = `[x](${address})`
    const nodes = inline(source)
    assert.equal(typesIn(nodes).has("link"), false, JSON.stringify(address))
    // Shown exactly as typed (a doubled backslash is the escape for one backslash).
    assert.equal(shown(nodes), source.replace(/\\\\/g, "\\"), JSON.stringify(address))
  }
  // The classic attribute break-out, whole.
  const attack = '[x](https://ok" onmouseover="alert(1))'
  assert.deepEqual(inline(attack), [text(attack)])
  for (const value of [null, undefined, 5, {}, ["https://x.example"]]) assert.equal(safeLinkTarget(value), null)
  assert.deepEqual(safeLinkTarget("https://ok.example/path"), { href: "https://ok.example/path", external: true })
  assert.deepEqual(safeLinkTarget("/blog/qr-tips?x=1#y"), { href: "/blog/qr-tips?x=1#y", external: false })
})

test("images: only from the blog's own upload folder", () => {
  assert.deepEqual(inline(`![A shop counter](${IMAGE})`), [{ type: "image", src: IMAGE, alt: "A shop counter" }])
  assert.deepEqual(blocks(`![**Bold** alt](${IMAGE})`), [{ type: "paragraph", children: [{ type: "image", src: IMAGE, alt: "Bold alt" }] }])
  const name = IMAGE.split("/").pop()
  const refused = [
    `https://evil.example/blog/${name}`, `https://files.qrcard.example.evil.example/blog/${name}`, `https://files.qrcard.example/avatars/${name}`,
    `https://files.qrcard.example/blog/x/${name}`, `https://files.qrcard.example/blog/../avatars/${name}`, `${IMAGE}?x=1`, `${IMAGE}#x`,
    "https://files.qrcard.example/blog/photo.svg", "https://files.qrcard.example/blog/photo.png.html", "https://files.qrcard.example/blog/",
    `data:image/png;base64,iVBORw0KGgo=`, "javascript:alert(1)", `/uploads/blog/${name}`, `//files.qrcard.example/blog/${name}`, "x.png",
  ]
  for (const address of refused) {
    assert.equal(safeImageSource(address, PREFIXES), null, address)
    const source = `![alt](${address})`
    const nodes = inline(source)
    assert.equal(typesIn(nodes).has("image"), false, address)
    // The alt text and the address are both still there to read.
    assert.equal(shown(nodes), source)
  }
  // With no known folder (or a bad one) nothing is an image.
  assert.deepEqual(parseInline(`![a](${IMAGE})`), [text(`![a](${IMAGE})`)])
  for (const prefixes of [null, [], ["https://files.qrcard.example/blog"], ["javascript:"], [""], [5]]) assert.equal(safeImageSource(IMAGE, prefixes), null)
  // An image may be the text of a link.
  assert.deepEqual(inline(`[![logo](${IMAGE})](/blog)`), [{ type: "link", href: "/blog", external: false, children: [{ type: "image", src: IMAGE, alt: "logo" }] }])
})

test("raw HTML is text, wherever it appears", () => {
  const sources = [
    "<script>alert(1)</script>", "<img src=x onerror=alert(1)>", "<a href=\"javascript:alert(1)\">x</a>", "<iframe src=//evil.example></iframe>",
    "<style>body{display:none}</style>", "<!-- comment -->", "&lt;b&gt; &amp; &#x3C;", "<svg/onload=alert(1)>", "</p><div>",
    "## <script>alert(1)</script>", "- <b>bold</b>", "> <i>x</i>", "**<u>x</u>**", "[<b>x</b>](https://x.example)",
  ]
  const allowed = new Set(["paragraph", "heading", "list", "quote", "rule", "code", "text", "strong", "em", "link", "image"])
  for (const source of sources) {
    const tree = blocks(source)
    walk(tree, (node) => assert.ok(allowed.has(node.type), `${source}: ${node.type}`))
    // Every angle bracket the author typed is still a character of some text node.
    const count = (value, ch) => value.split(ch).length - 1
    assert.equal(count(shown(tree), "<"), count(source, "<"), source)
    // A node carries only the known fields: nothing like "html" or "attributes".
    walk(tree, (node) => {
      for (const key of Object.keys(node)) assert.ok(["type", "level", "children", "lang", "text", "ordered", "start", "items", "paragraphs", "value", "href", "external", "src", "alt"].includes(key), key)
    })
  }
})

test("Devanagari: marks pair next to Nepali letters and matras, underscores inside words stay", () => {
  assert.deepEqual(inline("यो **महत्त्वपूर्ण** कुरा हो।"), [text("यो "), { type: "strong", children: [text("महत्त्वपूर्ण")] }, text(" कुरा हो।")])
  assert.deepEqual(inline("*नेपालमा* र _काठमाडौँमा_"), [{ type: "em", children: [text("नेपालमा")] }, text(" र "), { type: "em", children: [text("काठमाडौँमा")] }])
  // The last character before the closing mark is a matra (a combining mark, not a "letter").
  assert.deepEqual(inline("**कार्डको**"), [{ type: "strong", children: [text("कार्डको")] }])
  assert.deepEqual(inline("_सुरु_को"), [text("_सुरु_को")])
  assert.deepEqual(inline("नाम_थर"), [text("नाम_थर")])
  assert.deepEqual(inline("[हाम्रो ब्लग](/blog)"), [{ type: "link", href: "/blog", external: false, children: [text("हाम्रो ब्लग")] }])
  assert.deepEqual(blocks("## डिजिटल कार्ड\n\n- पहिलो\n- दोस्रो\n\n१. यो सूची होइन"), [
    { type: "heading", level: 2, children: [text("डिजिटल कार्ड")] },
    { type: "list", ordered: false, start: 1, items: [[text("पहिलो")], [text("दोस्रो")]] },
    { type: "paragraph", children: [text("१. यो सूची होइन")] },
  ])
  // Emoji and other characters outside the basic plane pass through untouched.
  assert.deepEqual(inline("**ठिक छ 👍🏽**"), [{ type: "strong", children: [text("ठिक छ 👍🏽")] }])
})

test("nesting deeper than the limit is shown as typed, never a deeper tree", () => {
  const deep = `${"*_".repeat(40)}x${"_*".repeat(40)}`
  const nodes = inline(deep)
  assert.ok(depthOf(nodes) <= MAX_INLINE_DEPTH, String(depthOf(nodes)))
  assert.equal(shown(nodes).includes("x"), true)
  const links = `${"[".repeat(50)}x${"](/a)".repeat(50)}`
  assert.ok(depthOf(inline(links)) <= MAX_INLINE_DEPTH)
})

/* ── Time ─────────────────────────────────────────────────────────────────────────────────── */

test("hostile input is parsed in linear time: 200 KB of each pattern within the budget", () => {
  const SIZE = 200 * 1024
  const fill = (unit) => unit.repeat(Math.ceil(SIZE / unit.length)).slice(0, SIZE)
  const cases = {
    "stars": `a${fill("*")}`,
    "double stars with text": fill("**a "),
    "openers never closed": fill("*a "),
    "closers never opened": fill("a* "),
    "underscores": fill("_a"),
    "alternating nest": `${"*_".repeat(SIZE / 4)}x${"_*".repeat(SIZE / 4)}`,
    "open brackets": fill("["),
    "image openers": fill("!["),
    "close brackets": fill("]"),
    "bracket pairs": fill("[]"),
    "link starts": fill("[a]("),
    "link starts, one far paren": `${fill("](")})`,
    "links with a space": fill("[a](b c)"),
    "valid links": fill("[a](/b) "),
    "nested links": `${"[".repeat(SIZE / 8)}x${"](/a)".repeat(SIZE / 8)}`,
    "backticks": `a${fill("`")}`,
    "odd backticks": fill("` a"),
    "backslashes": fill("\\"),
    "angle brackets": fill("<script>"),
    "javascript links": fill("[x](javascript:alert(1))"),
    "one long line of words": fill("word "),
    "one long line, no spaces": fill("x"),
    "devanagari with marks": fill("**कार्ड** _को_ "),
    "mixed marks": fill("**[*`]("),
    "blank lines": fill("\n"),
    "list items": fill("- a\n"),
    "loose list": fill("- a\n\n\n"),
    "numbered items": fill("1. a\n"),
    "quote marks": fill(">\n"),
    "headings": fill("## a\n"),
    "rules": fill("---\n"),
    "fences": fill("```\n"),
    "unclosed fence": `\`\`\`\n${fill("a\n")}`,
    "hashes": fill("#"),
    "digits": fill("9"),
    "address breakers after ](": fill("](\""),
  }
  // Generous for a slow machine; a quadratic parser needs minutes for these, not milliseconds.
  const BUDGET_MS = 1500
  for (const [name, source] of Object.entries(cases)) {
    assert.ok(source.length >= SIZE / 2, name)
    const started = performance.now()
    const tree = parseMarkdown(source, { imagePrefixes: PREFIXES })
    const words = countWords(source)
    const took = performance.now() - started
    assert.ok(Array.isArray(tree) && words >= 0, name)
    assert.ok(took < BUDGET_MS, `${name}: ${Math.round(took)} ms`)
    assert.ok(depthOf(tree) <= MAX_INLINE_DEPTH + 2, name)
  }
  // Twice the text takes about twice the time, not four times (measured on the slowest shape).
  const time = (source) => {
    let best = Infinity
    for (let run = 0; run < 3; run += 1) { const started = performance.now(); parseMarkdown(source); best = Math.min(best, performance.now() - started) }
    return best
  }
  const small = time("**[*`](a ".repeat(40000))
  const large = time("**[*`](a ".repeat(160000))
  assert.ok(large < Math.max(small, 2) * 12, `x4 the text took x${(large / small).toFixed(1)} the time`)
})

/* ── Reading time ─────────────────────────────────────────────────────────────────────────── */

test("word count and reading time: English and Nepali counted the same way", () => {
  assert.equal(countWords(""), 0)
  assert.equal(countWords(null), 0)
  assert.equal(countWords("## A heading\n\nTwo **bold** words."), 5)
  assert.equal(countWords("--- * > ## । ```"), 0)
  assert.equal(countWords("नेपालमा डिजिटल भिजिटिङ कार्ड कसरी बनाउने ।"), 6)
  assert.equal(countWords("See [our guide](https://example.com/a/very/long/address) now"), 4)
  assert.equal(countWords(`![alt text](${IMAGE})`), 2)
  assert.equal(readingMinutes(""), 0)
  assert.equal(readingMinutes("one"), 1)
  assert.equal(readingMinutes("word ".repeat(500)), 3)
  assert.equal(readingMinutes("शब्द ".repeat(900)), 5)
})
