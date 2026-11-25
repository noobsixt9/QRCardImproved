/*
 * Who gets a badge: read from a pasted list or from the owner's team. Pure, so it runs in
 * Node. Every row comes back with either a `url` (what its QR will hold) or an `error`,
 * which is a key in the share text ("badges.error.<error>"); rows with an error are shown
 * to the organiser and left off the sheet.
 */
import { MAX_BADGES } from "./badge-layout.js"

export const NAME_MAX = 80
export const TITLE_MAX = 100
export const URL_MAX = 500
/** A QRCard username: what sign-up accepts. A leading @ is allowed when pasting. */
const USERNAME = /^[a-zA-Z0-9_]{3,20}$/

const squash = (value) => String(value ?? "").replace(/\s+/g, " ").trim()

/** One line of delimited text as cells. Commas inside double quotes stay in the cell; "" is a quote. */
export function splitRow(line, delimiter) {
  const cells = []
  let cell = ""
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') { cell += '"'; i += 1 }
      else if (char === '"') quoted = false
      else cell += char
    } else if (char === '"' && cell.trim() === "") {
      quoted = true
      cell = ""
    } else if (char === delimiter) {
      cells.push(cell)
      cell = ""
    } else {
      cell += char
    }
  }
  cells.push(cell)
  return cells.map(squash)
}

const HEADERS = {
  name: ["name", "full name", "नाम"],
  title: ["title", "organisation", "organization", "title/organisation", "title/organization", "role", "company", "job title", "designation"],
  link: ["link", "url", "username", "link or username", "profile", "card", "qrcard"],
}

const headerKind = (cell) => Object.keys(HEADERS).find((kind) => HEADERS[kind].includes(cell.toLowerCase())) || null

/**
 * What a row's link turns into. A QRCard username becomes the printed-QR address
 * `<origin>/s/<username>` (scans of it are counted as "Printed Card QR"); a full address
 * must be https and is used exactly as written. Returns { url } or { error }.
 */
export function resolveLink(raw, origin) {
  const value = squash(raw)
  if (!value) return { error: "linkMissing" }
  const handle = value.replace(/^@/, "")
  if (USERNAME.test(handle)) return { url: `${origin}/s/${handle}`, username: handle }
  if (/^http:\/\//i.test(value)) return { error: "linkNotHttps" }
  if (!/^https:\/\//i.test(value) || /\s/.test(value)) return { error: "linkInvalid" }
  if (value.length > URL_MAX) return { error: "linkTooLong" }
  try {
    const url = new URL(value)
    if (url.protocol !== "https:" || !url.hostname.includes(".") || url.username || url.password) return { error: "linkInvalid" }
  } catch {
    return { error: "linkInvalid" }
  }
  return { url: value }
}

/** Marks every usable row after the first `MAX_BADGES` as over the limit. */
function capRows(rows) {
  let ready = 0
  return rows.map((row) => {
    if (row.error) return row
    ready += 1
    return ready > MAX_BADGES ? { ...row, url: "", error: "overLimit" } : row
  })
}

function makeRow(id, name, title, link, origin) {
  const row = { id, name: name.slice(0, NAME_MAX), title: title.slice(0, TITLE_MAX), link, url: "", error: null }
  if (!name) return { ...row, error: "nameMissing" }
  const resolved = resolveLink(link, origin)
  return resolved.error ? { ...row, error: resolved.error } : { ...row, url: resolved.url }
}

/**
 * A pasted list (or the text of a .csv / .tsv file) as badge rows.
 *
 * Columns are split on tabs when the text has any, otherwise on commas. In order they are
 * name, title or organisation, and link or username. Only when no line has a third column is
 * the list read as name and link; otherwise a two-column line is a name and a title with no
 * link, so a one-word title is never mistaken for a username. A first line of column names
 * ("Name, Title, Link") is recognised, left out, and may put the columns in any order.
 * `origin` is the site's own address, for usernames.
 */
export function parsePeople(text, origin) {
  const lines = String(text || "").replace(/^\uFEFF/, "").split(/\r\n|\r|\n/)
  const delimiter = lines.some((line) => line.includes("\t")) ? "\t" : ","
  let rows = lines
    .map((line, index) => ({ line: index + 1, cells: line.trim() ? splitRow(line, delimiter) : null }))
    .filter((row) => row.cells && row.cells.some(Boolean))

  let columns = null
  if (rows.length > 0) {
    const kinds = rows[0].cells.map(headerKind)
    if (kinds[0] !== null && kinds.includes("name")) {
      columns = { name: kinds.indexOf("name"), title: kinds.indexOf("title"), link: kinds.indexOf("link") }
      rows = rows.slice(1)
    }
  }

  const nameAndLink = !columns && rows.every((row) => row.cells.length <= 2)
  const out = rows.map(({ line, cells }) => {
    const at = (index) => (index >= 0 && index < cells.length ? cells[index] : "")
    if (columns) return makeRow(`line-${line}`, at(columns.name), at(columns.title), at(columns.link), origin)
    if (nameAndLink) return makeRow(`line-${line}`, at(0), "", at(1), origin)
    return makeRow(`line-${line}`, at(0), at(1), at(2), origin)
  })
  return capRows(out)
}

/**
 * The owner's team as badge rows: everyone who has joined, with their live card, and everyone
 * still invited, with the company card the team holds for them. A card the owner switched off
 * and a person with no card address are flagged, since their code would open nothing.
 * `team` is what GET /api/teams returns.
 */
export function teamPeople(team, origin) {
  const members = Array.isArray(team?.members) ? team.members : []
  const rows = members
    .filter((member) => ["ACTIVE", "INVITED", "DEACTIVATED"].includes(member.status))
    .map((member) => {
      const username = squash(member.card_username)
      const row = {
        id: `member-${member.id}`,
        name: squash(member.name).slice(0, NAME_MAX),
        title: squash(member.job_title).slice(0, TITLE_MAX),
        link: username,
        url: "",
        error: null,
      }
      if (!row.name) return { ...row, error: "nameMissing" }
      if (member.status === "DEACTIVATED") return { ...row, error: "cardOff" }
      if (!username) return { ...row, error: "linkMissing" }
      return { ...row, url: `${origin}/s/${encodeURIComponent(username)}` }
    })
  return capRows(rows)
}

/** The rows that will be printed. */
export const readyPeople = (rows) => rows.filter((row) => !row.error)
