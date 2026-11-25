// Run with: node --test src/components/app/share/badge-people.test.js
import assert from "node:assert/strict"
import { test } from "node:test"
import { parsePeople, readyPeople, resolveLink, splitRow, teamPeople } from "./badge-people.js"

const ORIGIN = "https://qrcard.com.np"

test("a username becomes the printed-QR address and a full address must be https", () => {
  assert.deepEqual(resolveLink("aarav", ORIGIN), { url: "https://qrcard.com.np/s/aarav", username: "aarav" })
  assert.equal(resolveLink("@sita_gurung", ORIGIN).url, "https://qrcard.com.np/s/sita_gurung")
  // Used exactly as written.
  assert.deepEqual(resolveLink("https://example.com/people/aarav?ref=badge", ORIGIN), { url: "https://example.com/people/aarav?ref=badge" })
  assert.deepEqual(resolveLink("https://qrcard.com.np/u/aarav", ORIGIN), { url: "https://qrcard.com.np/u/aarav" })

  assert.deepEqual(resolveLink("http://example.com/aarav", ORIGIN), { error: "linkNotHttps" })
  assert.deepEqual(resolveLink("", ORIGIN), { error: "linkMissing" })
  assert.deepEqual(resolveLink("   ", ORIGIN), { error: "linkMissing" })
  for (const bad of ["ab", "example.com/aarav", "javascript:alert(1)", "https://", "https://localhost", "https://user:pw@example.com", "aarav shrestha", "ftp://example.com/x", "name-with-dash"]) {
    assert.deepEqual(resolveLink(bad, ORIGIN), { error: "linkInvalid" }, bad)
  }
  assert.deepEqual(resolveLink(`https://example.com/${"x".repeat(500)}`, ORIGIN), { error: "linkTooLong" })
})

test("cells: quotes keep commas, and spaces are tidied", () => {
  assert.deepEqual(splitRow('"Shrestha, Aarav",  Product   Designer ,aarav', ","), ["Shrestha, Aarav", "Product Designer", "aarav"])
  assert.deepEqual(splitRow('"He said ""hi""",x', ","), ['He said "hi"', "x"])
  assert.deepEqual(splitRow("Aarav\tDesigner, Himalaya Tech\taarav", "\t"), ["Aarav", "Designer, Himalaya Tech", "aarav"])
})

test("a pasted list: three columns, two columns, and rows that cannot be printed", () => {
  const rows = parsePeople([
    "Aarav Shrestha, Product Designer, aarav",
    "",
    "सीता गुरुङ, स्वयंसेवक, https://example.org/sita",
    "Pemba Sherpa,, pemba_s",
    "No Link Person, Speaker",
    ", Designer, someone",
    "Old Site, Guest, http://example.com/old",
    "Only Name",
  ].join("\n"), ORIGIN)

  assert.deepEqual(rows.map((row) => [row.id, row.name, row.title, row.url, row.error]), [
    ["line-1", "Aarav Shrestha", "Product Designer", "https://qrcard.com.np/s/aarav", null],
    ["line-3", "सीता गुरुङ", "स्वयंसेवक", "https://example.org/sita", null],
    ["line-4", "Pemba Sherpa", "", "https://qrcard.com.np/s/pemba_s", null],
    // In a three-column list a one-word title is not taken for a username.
    ["line-5", "No Link Person", "Speaker", "", "linkMissing"],
    ["line-6", "", "Designer", "", "nameMissing"],
    ["line-7", "Old Site", "Guest", "", "linkNotHttps"],
    ["line-8", "Only Name", "", "", "linkMissing"],
  ])
  assert.equal(readyPeople(rows).length, 3)

  // A list with no third column anywhere is name and link.
  const two = parsePeople("Aarav Shrestha, aarav\nSita Gurung, https://example.org/sita\nPemba", ORIGIN)
  assert.deepEqual(two.map((row) => [row.name, row.title, row.url, row.error]), [
    ["Aarav Shrestha", "", "https://qrcard.com.np/s/aarav", null],
    ["Sita Gurung", "", "https://example.org/sita", null],
    ["Pemba", "", "", "linkMissing"],
  ])
})

test("a header row is recognised, left out, and may reorder the columns", () => {
  const rows = parsePeople("Username\tName\tOrganisation\naarav\tAarav Shrestha\tHimalaya Tech Labs\n\tSita Gurung\tKU", ORIGIN)
  assert.deepEqual(rows.map((row) => [row.name, row.title, row.url, row.error]), [
    ["Aarav Shrestha", "Himalaya Tech Labs", "https://qrcard.com.np/s/aarav", null],
    ["Sita Gurung", "KU", "", "linkMissing"],
  ])
  // A byte-order mark from a spreadsheet export does not hide the header.
  const csv = parsePeople("\uFEFFName,Title,Link\r\nAarav,Designer,aarav\r\n", ORIGIN)
  assert.equal(csv.length, 1)
  assert.equal(csv[0].url, "https://qrcard.com.np/s/aarav")
  // A person called "Name Surname" is not a header.
  assert.equal(parsePeople("Naam Thapa, Designer, naam", ORIGIN).length, 1)
  assert.deepEqual(parsePeople("", ORIGIN), [])
  assert.deepEqual(parsePeople("  \n\n", ORIGIN), [])
})

test("only the first 200 usable rows are printed", () => {
  const lines = Array.from({ length: 205 }, (_, i) => `Person ${i + 1}, Guest, user_${i + 1}`)
  lines.splice(10, 0, "Broken Row, Guest, http://insecure.example.com")
  const rows = parsePeople(lines.join("\n"), ORIGIN)
  assert.equal(rows.length, 206)
  assert.equal(readyPeople(rows).length, 200)
  assert.equal(rows.filter((row) => row.error === "overLimit").length, 5)
  assert.equal(rows[10].error, "linkNotHttps")
  assert.equal(rows.at(-1).error, "overLimit")
  assert.equal(rows.at(-1).url, "")
})

test("long names and titles are cut to their limits", () => {
  const [row] = parsePeople(`${"N".repeat(120)}, ${"T".repeat(150)}, aarav`, ORIGIN)
  assert.equal(row.name.length, 80)
  assert.equal(row.title.length, 100)
})

test("a team: joined members use their live card, invited ones the company card", () => {
  const team = {
    members: [
      { id: "1", name: "Aarav Shrestha", job_title: "Founder", role: "OWNER", status: "ACTIVE", card_username: "aarav" },
      { id: "2", name: "Sita Gurung", job_title: "", status: "INVITED", card_username: "sita_gurung" },
      { id: "3", name: "Pemba Sherpa", job_title: "Sales", status: "DEACTIVATED", card_username: "pemba" },
      { id: "4", name: "Declined Person", status: "DECLINED", card_username: null },
      { id: "5", name: "Left Person", status: "LEFT", card_username: null },
      { id: "6", name: "No Card", status: "INVITED", card_username: null },
    ],
  }
  const rows = teamPeople(team, ORIGIN)
  assert.deepEqual(rows.map((row) => [row.id, row.name, row.title, row.url, row.error]), [
    ["member-1", "Aarav Shrestha", "Founder", "https://qrcard.com.np/s/aarav", null],
    ["member-2", "Sita Gurung", "", "https://qrcard.com.np/s/sita_gurung", null],
    ["member-3", "Pemba Sherpa", "Sales", "", "cardOff"],
    ["member-6", "No Card", "", "", "linkMissing"],
  ])
  assert.deepEqual(teamPeople(null, ORIGIN), [])
})
