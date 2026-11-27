/* Run with: node --test src/components/app/teams/team-dashboard-utils.test.js */
import assert from "node:assert/strict"
import test from "node:test"
import { dashboardCsv, joinedOthers, rankMembers } from "./team-dashboard-utils.js"

const member = (name, over = {}) => ({ id: name, name, role: "MEMBER", status: "ACTIVE", joined: true, visits: 0, unique: 0, contacts: 0, clicks: 0, last_activity: null, ...over })
const invited = (name) => member(name, { status: "INVITED", joined: false, visits: null, unique: null, contacts: null, clicks: null })

test("members are ranked by visits, then contacts, clicks and name; equal rows share a rank", () => {
  const { ranked, waiting } = rankMembers([
    member("Bina", { visits: 4, unique: 3 }),
    invited("Chandra"),
    member("Aarav", { visits: 9, unique: 5, role: "OWNER" }),
    member("Dipa", { visits: 4, unique: 3 }),
    member("Esha", { visits: 4, unique: 3, contacts: 1 }),
    member("Fulmaya"),
  ])
  assert.deepEqual(ranked.map((m) => [m.name, m.rank]), [["Aarav", 1], ["Esha", 2], ["Bina", 3], ["Dipa", 3], ["Fulmaya", 5]])
  assert.deepEqual(waiting.map((m) => m.name), ["Chandra"])
})

test("the dashboard is empty until someone other than the owner has joined", () => {
  assert.equal(joinedOthers([member("Aarav", { role: "OWNER" }), invited("Bina")]), 0)
  assert.equal(joinedOthers([member("Aarav", { role: "OWNER" }), member("Bina")]), 1)
  assert.equal(joinedOthers(), 0)
})

test("the CSV lists zeros as zeros and people who have not joined with no numbers", () => {
  const labels = {
    rank: "Rank", name: "Name", jobTitle: "Job Title", role: "Role", status: "Status", visits: "Visits",
    unique: "Estimated Unique Visitors", contacts: "Contacts Saved", clicks: "Link Clicks", last: "Last Activity",
    roleOf: (m) => m.role, statusOf: (m) => m.status,
  }
  const { columns, rows } = dashboardCsv([
    member("Aarav", { visits: 2, unique: 1, last_activity: "2026-11-20T08:00:00.000Z" }),
    member("Bina"),
    invited("Chandra"),
  ], labels)
  assert.equal(columns.length, 10)
  assert.deepEqual(rows[0], { name: "Aarav", job_title: "", role: "MEMBER", status: "ACTIVE", rank: 1, visits: 2, unique: 1, contacts: 0, clicks: 0, last: "2026-11-20" })
  assert.deepEqual([rows[1].visits, rows[1].unique, rows[1].contacts, rows[1].clicks, rows[1].last], [0, 0, 0, 0, ""])
  assert.deepEqual([rows[2].rank, rows[2].visits, rows[2].clicks], ["", "", ""])
})
