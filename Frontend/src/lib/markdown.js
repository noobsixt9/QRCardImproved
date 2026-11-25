/*
 * A small Markdown parser for blog articles. Pure: text in, a tree (AST) out. It never makes
 * HTML: components/blog/markdown-view.jsx turns the tree into React elements, so nothing an
 * author types can become markup, an attribute or a script.
 *
 * The subset, and nothing else:
 *   ## Heading, ### Smaller heading          (the post's title is the page's h1)
 *   paragraphs, **bold**, *italic* / _italic_, `inline code`
 *   ``` fenced code blocks ```
 *   - or * unordered lists, 1. ordered lists  (one level)
 *   > block quotes                            (one level)
 *   --- horizontal rule
 *   [text](url)      http(s) addresses and in-site paths ("/register") only
 *   ![alt](url)      only an image the blog's own upload returned (see `imagePrefixes`)
 *   \* a backslash before a punctuation mark shows the mark itself
 * Everything else is shown exactly as typed: raw HTML tags, "# Heading", tables, a link whose
 * address is not allowed (javascript:, data:, mailto:, anything with a space or a quote in it),
 * an image from anywhere else, an unclosed ** or [.
 *
 * Time: one pass over the text plus one over the tokens. Every "find the closing mark" search
 * moves forward only and is remembered, and emphasis is matched with stacks, so a hostile
 * text (200 KB of "*", "[", "](" or backticks) costs the same as an ordinary one. No pattern
 * here has a nested repetition.
 *
 * Script: nothing assumes ASCII. "Is this a letter" asks Unicode (letters, marks and digits
 * of any script), so Nepali words with their matras behave as English words do.
 *
 * The tree:
 *   blocks   { type: "heading", level: 2 | 3, children }
 *            { type: "paragraph", children }
 *            { type: "code", lang, text }
 *            { type: "list", ordered, start, items: [children, …] }
 *            { type: "quote", paragraphs: [children, …] }
 *            { type: "rule" }
 *   inline   { type: "text", value }
 *            { type: "strong", children } / { type: "em", children }
 *            { type: "code", value }
 *            { type: "link", href, external, children }
 *            { type: "image", src, alt }
 */

export const MAX_URL_LENGTH = 2048
/** Emphasis and links nested deeper than this are shown as typed. */
export const MAX_INLINE_DEPTH = 12
/** Words a minute used for the reading time, in both languages (the server uses the same). */
export const WORDS_PER_MINUTE = 200

/* ── Characters ───────────────────────────────────────────────────────────────────────────── */

const UNICODE_WORD = /[\p{L}\p{M}\p{N}]/u
const UNICODE_SPACE = /\s/

/** A letter, a combining mark or a digit of any script. `undefined` (the edge of the text) is not one. */
function isWordChar(ch) {
  if (ch === undefined) return false
  const code = ch.charCodeAt(0)
  if (code < 128) return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122)
  return UNICODE_WORD.test(ch)
}

/** Whitespace, or the edge of the text. */
function isSpace(ch) {
  if (ch === undefined) return true
  const code = ch.charCodeAt(0)
  if (code < 128) return code === 32 || (code >= 9 && code <= 13)
  return UNICODE_SPACE.test(ch)
}

const ESCAPABLE = "\\`*_{}[]()#+-.!>~|\"'<&"

/* ── Addresses ────────────────────────────────────────────────────────────────────────────── */

// Never part of an address here: whitespace, quotes, angle brackets, a backslash, a backtick,
// an opening parenthesis and control characters. An address holding one is not a link at all.
function isAddressBreaker(ch) {
  const code = ch.charCodeAt(0)
  if (code <= 32 || code === 127) return true
  if (code < 128) return ch === '"' || ch === "'" || ch === "<" || ch === ">" || ch === "\\" || ch === "`" || ch === "("
  // Unicode spaces and the invisible direction marks.
  return UNICODE_SPACE.test(ch) || (code >= 0x200b && code <= 0x200f) || (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069) || code === 0xfeff
}

function parseHttpUrl(value) {
  if (typeof value !== "string" || value.length > MAX_URL_LENGTH) return null
  const lower = value.slice(0, 8).toLowerCase()
  if (!lower.startsWith("http://") && !lower.startsWith("https://")) return null
  try {
    const url = new URL(value)
    if (url.protocol !== "http:" && url.protocol !== "https:") return null
    if (!url.hostname || url.username || url.password) return null
    return url
  } catch {
    return null
  }
}

/**
 * Where a link may point: an http(s) address, or a path on this site ("/blog/x").
 * Returns { href, external } or null. javascript:, data:, mailto:, "//host", a relative
 * "page.html" and anything with whitespace or a quote in it are all null.
 */
export function safeLinkTarget(value) {
  if (typeof value !== "string" || !value || value.length > MAX_URL_LENGTH) return null
  for (let i = 0; i < value.length; i += 1) if (isAddressBreaker(value[i])) return null
  if (value[0] === "/") return value[1] === "/" ? null : { href: value, external: false }
  const url = parseHttpUrl(value)
  return url ? { href: url.href, external: true } : null
}

const IMAGE_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}\.(?:jpe?g|png|webp)$/i

/**
 * The address of a picture the article may show, or null. Only a file directly inside one of
 * `prefixes` (the blog's own upload folder, as the API reports it, each ending in "/"):
 * "https://files.example/blog/" + "name.webp". No other host, folder, query or path.
 */
export function safeImageSource(value, prefixes) {
  if (typeof value !== "string" || !Array.isArray(prefixes) || !parseHttpUrl(value)) return null
  for (let i = 0; i < value.length; i += 1) if (isAddressBreaker(value[i])) return null
  for (const prefix of prefixes) {
    if (typeof prefix !== "string" || !prefix.endsWith("/") || !parseHttpUrl(prefix)) continue
    if (value.startsWith(prefix) && IMAGE_FILE.test(value.slice(prefix.length))) return value
  }
  return null
}

/* ── Inline text ──────────────────────────────────────────────────────────────────────────── */

const TEXT = 0
const CODE = 1
const DELIM = 2
const OPEN = 3
const CLOSE = 4

const STACKS = { "**": 0, "*": 1, _: 2 }

/**
 * Remembers the answer to "where is the next X at or after i" for queries that only move
 * forward, so all of them together read each character once.
 */
function forwardFinder(length, matches) {
  let from = -1
  let found = -1
  return (index) => {
    if (from !== -1 && index >= from && (found === -1 || found >= index)) return found
    let at = index
    while (at < length && !matches(at)) at += 1
    from = index
    found = at < length ? at : -1
    return found
  }
}

function tokenize(src, imagePrefixes) {
  const length = src.length
  const tokens = []
  // Openers waiting for their closer, as token indexes: **, *, _ and [.
  const emphasis = [[], [], []]
  const brackets = []
  const nextTick = forwardFinder(length, (i) => src[i] === "`")
  const nextParen = forwardFinder(length, (i) => src[i] === ")")
  const nextBreaker = forwardFinder(length, (i) => isAddressBreaker(src[i]))

  let textStart = 0
  const flush = (end) => {
    if (end > textStart) tokens.push({ kind: TEXT, value: src.slice(textStart, end) })
  }
  // A matched pair owns everything between its two marks: openers left inside are plain text.
  const dropAbove = (index) => {
    for (const stack of emphasis) while (stack.length && stack[stack.length - 1] > index) stack.pop()
    while (brackets.length && brackets[brackets.length - 1] > index) brackets.pop()
  }

  let i = 0
  while (i < length) {
    const ch = src[i]

    if (ch === "\\" && i + 1 < length && ESCAPABLE.includes(src[i + 1])) {
      flush(i)
      tokens.push({ kind: TEXT, value: src[i + 1] })
      i += 2
      textStart = i
      continue
    }

    if (ch === "`") {
      const end = nextTick(i + 1)
      if (end !== -1 && end > i + 1) {
        flush(i)
        tokens.push({ kind: CODE, value: src.slice(i + 1, end).replace(/\n/g, " ") })
        i = end + 1
        textStart = i
        continue
      }
      i += 1
      continue
    }

    if (ch === "*" || ch === "_") {
      let end = i + 1
      while (end < length && src[end] === ch) end += 1
      const before = src[i - 1]
      const after = src[end]
      let canOpen = !isSpace(after)
      let canClose = !isSpace(before)
      // An underscore inside a word (snake_case, a_b) is just an underscore.
      if (ch === "_") {
        if (isWordChar(before)) canOpen = false
        if (isWordChar(after)) canClose = false
      }
      flush(i)
      const run = end - i
      if (!canOpen && !canClose) {
        tokens.push({ kind: TEXT, value: src.slice(i, end) })
      } else {
        // "***" is "**" and "*". A closing run gives the single mark first, so that
        // ***both*** closes in the order it opened.
        const marks = []
        const doubles = ch === "*" ? Math.floor(run / 2) : 0
        const singles = run - doubles * 2
        if (canClose) {
          for (let s = 0; s < singles; s += 1) marks.push(ch)
          for (let d = 0; d < doubles; d += 1) marks.push("**")
        } else {
          for (let d = 0; d < doubles; d += 1) marks.push("**")
          for (let s = 0; s < singles; s += 1) marks.push(ch)
        }
        for (const mark of marks) {
          const stack = emphasis[STACKS[mark]]
          const index = tokens.length
          const token = { kind: DELIM, value: mark, match: -1 }
          tokens.push(token)
          if (canClose && stack.length) {
            const opener = stack.pop()
            tokens[opener].match = index
            token.match = opener
            dropAbove(opener)
          } else if (canOpen) {
            stack.push(index)
          }
        }
      }
      i = end
      textStart = i
      continue
    }

    if (ch === "[" || (ch === "!" && src[i + 1] === "[")) {
      const image = ch === "!"
      flush(i)
      brackets.push(tokens.length)
      tokens.push({ kind: OPEN, image, match: -1 })
      i += image ? 2 : 1
      textStart = i
      continue
    }

    if (ch === "]") {
      if (!brackets.length) {
        i += 1
        continue
      }
      flush(i)
      const opener = brackets.pop()
      let made = false
      if (src[i + 1] === "(") {
        const start = i + 2
        const end = nextParen(start)
        const breaker = nextBreaker(start)
        if (end > start && end - start <= MAX_URL_LENGTH && (breaker === -1 || breaker > end)) {
          const address = src.slice(start, end)
          const isImage = tokens[opener].image
          const target = isImage ? safeImageSource(address, imagePrefixes) : safeLinkTarget(address)
          if (target) {
            const index = tokens.length
            tokens[opener].match = index
            tokens.push({ kind: CLOSE, match: opener, target })
            dropAbove(opener)
            // No link inside a link: brackets opened before this one stay plain text.
            if (!isImage) brackets.length = 0
            i = end + 1
            textStart = i
            made = true
          }
        }
      }
      if (!made) {
        tokens.push({ kind: TEXT, value: "]" })
        i += 1
        textStart = i
      }
      continue
    }

    i += 1
  }
  flush(length)
  return tokens
}

function plainText(nodes) {
  let out = ""
  for (const node of nodes) {
    if (node.type === "text" || node.type === "code") out += node.value
    else if (node.type === "image") out += node.alt
    else if (node.children) out += plainText(node.children)
  }
  return out
}

/** Inline Markdown → inline nodes. */
export function parseInline(source, { imagePrefixes = [] } = {}) {
  const src = typeof source === "string" ? source : ""
  if (!src) return []
  const tokens = tokenize(src, imagePrefixes)

  const frames = [{ children: [], text: [], token: null }]
  const top = () => frames[frames.length - 1]
  const settle = (frame) => {
    if (frame.text.length) {
      frame.children.push({ type: "text", value: frame.text.join("") })
      frame.text = []
    }
  }
  const literal = (token) => (token.kind === OPEN ? (token.image ? "![" : "[") : token.kind === CLOSE ? "]" : token.value)

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (token.kind === TEXT) {
      top().text.push(token.value)
    } else if (token.kind === CODE) {
      const frame = top()
      settle(frame)
      frame.children.push({ type: "code", value: token.value })
    } else if (token.match > index) {
      // An opener with a closer further on. Too deep: both are shown as typed.
      if (frames.length > MAX_INLINE_DEPTH) {
        tokens[token.match].match = -1
        token.match = -1
        top().text.push(literal(token))
      } else {
        frames.push({ children: [], text: [], token })
      }
    } else if (token.match !== -1 && token.match < index) {
      const frame = frames.pop()
      settle(frame)
      const parent = top()
      const opener = frame.token
      if (opener.kind === OPEN) {
        settle(parent)
        if (opener.image) parent.children.push({ type: "image", src: token.target, alt: plainText(frame.children).replace(/\s+/g, " ").trim() })
        else parent.children.push({ type: "link", href: token.target.href, external: token.target.external, children: frame.children.length ? frame.children : [{ type: "text", value: token.target.href }] })
      } else if (!frame.children.length) {
        // "****" or "__": nothing to emphasise.
        parent.text.push(opener.value, token.value)
      } else {
        settle(parent)
        parent.children.push({ type: opener.value === "**" ? "strong" : "em", children: frame.children })
      }
    } else {
      top().text.push(literal(token))
    }
  }
  const root = frames[0]
  settle(root)
  return root.children
}

/* ── Blocks ───────────────────────────────────────────────────────────────────────────────── */

const isBlank = (line) => {
  for (let i = 0; i < line.length; i += 1) if (!isSpace(line[i])) return false
  return true
}

/** 2 or 3 for "## x" / "### x", otherwise 0. */
function headingLevel(line) {
  if (line[0] !== "#" || line[1] !== "#") return 0
  if (line[2] === " ") return 2
  return line[2] === "#" && line[3] === " " ? 3 : 0
}

/** "---", "***" or "___" (three or more of one mark, nothing else on the line). */
function isRule(line) {
  const mark = line[0]
  if (mark !== "-" && mark !== "*" && mark !== "_") return false
  let count = 0
  while (count < line.length && line[count] === mark) count += 1
  return count >= 3 && isBlank(line.slice(count))
}

const isFence = (line) => line[0] === "`" && line[1] === "`" && line[2] === "`"

/** The text after "- " or "* ", or null when the line is not an unordered item. */
function bulletText(line) {
  return (line[0] === "-" || line[0] === "*") && line[1] === " " ? line.slice(2) : null
}

/** { number, text } for "12. text" / "12) text", or null. */
function numberedText(line) {
  let i = 0
  while (i < 9 && line.charCodeAt(i) >= 48 && line.charCodeAt(i) <= 57) i += 1
  if (i === 0 || (line[i] !== "." && line[i] !== ")") || line[i + 1] !== " ") return null
  return { number: Number(line.slice(0, i)), text: line.slice(i + 2) }
}

const startsBlock = (line) =>
  isFence(line) || headingLevel(line) > 0 || line[0] === ">" || isRule(line) || bulletText(line) !== null || numberedText(line) !== null

/**
 * Markdown → blocks. `imagePrefixes` are the only places a picture may come from (the API
 * sends them with a post); with none, every image is shown as the text that was typed.
 */
export function parseMarkdown(source, { imagePrefixes = [] } = {}) {
  const text = typeof source === "string" ? source.replace(/\r\n?/g, "\n") : ""
  const lines = text.split("\n")
  const options = { imagePrefixes }
  const inline = (value) => parseInline(value, options)
  const blocks = []
  let paragraph = []
  const endParagraph = () => {
    if (paragraph.length) {
      blocks.push({ type: "paragraph", children: inline(paragraph.join("\n")) })
      paragraph = []
    }
  }

  let i = 0
  while (i < lines.length) {
    const line = lines[i]

    if (isBlank(line)) {
      endParagraph()
      i += 1
      continue
    }

    if (isFence(line)) {
      endParagraph()
      const lang = /^[A-Za-z0-9_+-]{1,20}$/.test(line.slice(3).trim()) ? line.slice(3).trim().toLowerCase() : ""
      const body = []
      i += 1
      // An unclosed fence runs to the end of the text.
      while (i < lines.length && !(isFence(lines[i]) && isBlank(lines[i].slice(3)))) {
        body.push(lines[i])
        i += 1
      }
      i += 1
      blocks.push({ type: "code", lang, text: body.join("\n") })
      continue
    }

    const level = headingLevel(line)
    if (level) {
      endParagraph()
      blocks.push({ type: "heading", level, children: inline(line.slice(level + 1).trim()) })
      i += 1
      continue
    }

    if (isRule(line)) {
      endParagraph()
      blocks.push({ type: "rule" })
      i += 1
      continue
    }

    if (line[0] === ">") {
      endParagraph()
      const paragraphs = []
      let current = []
      while (i < lines.length && lines[i][0] === ">") {
        const inner = lines[i].slice(lines[i][1] === " " ? 2 : 1)
        if (isBlank(inner)) {
          if (current.length) paragraphs.push(inline(current.join("\n")))
          current = []
        } else {
          current.push(inner)
        }
        i += 1
      }
      if (current.length) paragraphs.push(inline(current.join("\n")))
      if (paragraphs.length) blocks.push({ type: "quote", paragraphs })
      continue
    }

    const bullet = bulletText(line)
    const numbered = bullet === null ? numberedText(line) : null
    if (bullet !== null || numbered) {
      endParagraph()
      const ordered = bullet === null
      const itemOf = (value) => (ordered ? numberedText(value)?.text ?? null : bulletText(value))
      const items = []
      let current = [ordered ? numbered.text : bullet]
      i += 1
      while (i < lines.length) {
        const next = lines[i]
        const item = isBlank(next) ? null : itemOf(next)
        if (item !== null) {
          items.push(inline(current.join("\n")))
          current = [item]
          i += 1
        } else if (!isBlank(next) && (next[0] === " " || next[0] === "\t")) {
          // An indented line carries the item on.
          current.push(next.trim())
          i += 1
        } else if (isBlank(next)) {
          // Blank lines between items keep the list going; anything else ends it.
          let ahead = i + 1
          while (ahead < lines.length && isBlank(lines[ahead])) ahead += 1
          if (ahead < lines.length && itemOf(lines[ahead]) !== null) i = ahead
          else break
        } else {
          break
        }
      }
      items.push(inline(current.join("\n")))
      blocks.push({ type: "list", ordered, start: ordered ? numbered.number : 1, items })
      continue
    }

    paragraph.push(line)
    i += 1
    // A block can start right under a paragraph's last line, without a blank line between.
    if (i < lines.length && !isBlank(lines[i]) && startsBlock(lines[i])) endParagraph()
  }
  endParagraph()
  return blocks
}

/* ── Reading time ─────────────────────────────────────────────────────────────────────────── */

/**
 * Words in a Markdown text. A word is a run of characters between whitespace that holds at
 * least one letter or digit of any script. Nepali is written with spaces between words, so it
 * is counted exactly as English is; "##", "---", "*" or "।" standing alone count as nothing.
 * The address of a link or image is not counted; its text is. (Backend/src/modules/blog/
 * blog.rules.js counts the same way.)
 */
export function countWords(markdown) {
  const source = typeof markdown === "string" ? markdown : ""
  let count = 0
  let inWord = false
  let hasLetter = false
  let skipping = false
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i]
    if (skipping) {
      if (ch === ")" || ch === "\n") skipping = false
      continue
    }
    if (ch === "]" && source[i + 1] === "(") {
      skipping = true
      if (inWord && hasLetter) count += 1
      inWord = false
      hasLetter = false
      i += 1
      continue
    }
    if (ch === " " || ch === "\n" || ch === "\t" || ch === "\u00a0" || ch === "\u3000") {
      if (inWord && hasLetter) count += 1
      inWord = false
      hasLetter = false
    } else {
      inWord = true
      if (!hasLetter && isWordChar(ch) && !isMarkOnly(ch)) hasLetter = true
    }
  }
  if (inWord && hasLetter) count += 1
  return count
}

const MARK = /\p{M}/u
const isMarkOnly = (ch) => ch.charCodeAt(0) > 127 && MARK.test(ch)

/** Whole minutes to read a text: never less than 1 when it has any words, 0 when it has none. */
export function readingMinutes(markdown) {
  const words = countWords(markdown)
  return words > 0 ? Math.max(1, Math.round(words / WORDS_PER_MINUTE)) : 0
}
