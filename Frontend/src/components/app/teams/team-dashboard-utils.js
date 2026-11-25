/* Ordering and export rows for the owner's team dashboard. Pure: no React, no network. */

export const DASH_RANGES = [7, 30, 90]

const number = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0)

/**
 * Splits the server's rows into the members who have joined, ranked by visits (then contacts
 * saved, link clicks and name), and the people who have not accepted yet. Each ranked row
 * gains `rank`, starting at 1; rows with the same four counts share a rank.
 */
export function rankMembers(members = []) {
  const joined = members.filter((member) => member.joined)
  const waiting = members.filter((member) => !member.joined)
  const ranked = [...joined].sort((a, b) =>
    number(b.visits) - number(a.visits)
    || number(b.contacts) - number(a.contacts)
    || number(b.clicks) - number(a.clicks)
    || String(a.name).localeCompare(String(b.name)))
  const same = (a, b) => ["visits", "unique", "contacts", "clicks"].every((key) => number(a[key]) === number(b[key]))
  let rank = 0
  const out = ranked.map((member, index) => {
    if (index === 0 || !same(member, ranked[index - 1])) rank = index + 1
    return { ...member, rank }
  })
  return { ranked: out, waiting }
}

/** How many joined members are not the owner: the dashboard is empty until there is one. */
export const joinedOthers = (members = []) => members.filter((member) => member.joined && member.role !== "OWNER").length

/**
 * The per-member CSV. `labels` gives the column headings and the words for role, status and
 * a missing date, so the file is in the language the owner is reading. People who have not
 * joined are listed with empty counts, never zeros.
 */
export function dashboardCsv(members, labels) {
  const { ranked, waiting } = rankMembers(members)
  const columns = [
    { key: "rank", label: labels.rank },
    { key: "name", label: labels.name },
    { key: "job_title", label: labels.jobTitle },
    { key: "role", label: labels.role },
    { key: "status", label: labels.status },
    { key: "visits", label: labels.visits },
    { key: "unique", label: labels.unique },
    { key: "contacts", label: labels.contacts },
    { key: "clicks", label: labels.clicks },
    { key: "last", label: labels.last },
  ]
  const base = (member) => ({
    name: member.name,
    job_title: member.job_title || "",
    role: labels.roleOf(member),
    status: labels.statusOf(member),
  })
  const rows = [
    ...ranked.map((member) => ({
      ...base(member),
      rank: member.rank,
      visits: number(member.visits),
      unique: number(member.unique),
      contacts: number(member.contacts),
      clicks: number(member.clicks),
      last: member.last_activity ? String(member.last_activity).slice(0, 10) : "",
    })),
    ...waiting.map((member) => ({ ...base(member), rank: "", visits: "", unique: "", contacts: "", clicks: "", last: "" })),
  ]
  return { columns, rows }
}
