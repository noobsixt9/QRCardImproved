import { surfaces } from "../../../config/surfaces.js"

/* A team order in the admin panel: its member list as rows and as a CSV file. */

export const TEAM_ORDER_LABEL = "Team Order: Artwork Prepared by QRCard From the Member List"

/** The members saved on the order when it was placed, as plain rows. */
export function teamOrderMembers(order) {
  if (!Array.isArray(order?.team_members)) return []
  return order.team_members.map((member) => ({
    id: String(member?.member_id || ""),
    name: String(member?.name || ""),
    jobTitle: String(member?.job_title || ""),
    cardSlug: String(member?.card_slug || ""),
    quantity: Number(member?.quantity) || 0,
  }))
}

/** One CSV cell. A value a spreadsheet would run as a formula is made plain text. */
function cell(value) {
  let text = String(value ?? "")
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** The member list as CSV text: one row for each member, with the address their QR code opens. */
export function teamOrderCsv(order, siteOrigin) {
  const config = order?.design_config || {}
  const rows = [["Name", "Job Title", "Card Address", "Card Link", "Quantity", "Company", "Brand Colour", "Order"]]
  for (const member of teamOrderMembers(order)) {
    rows.push([
      member.name,
      member.jobTitle,
      member.cardSlug,
      member.cardSlug && siteOrigin ? `${siteOrigin}/u/${member.cardSlug}` : "",
      member.quantity,
      config.company || config.team_name || "",
      config.primary_color || "",
      `#${String(order.id).slice(0, 8).toUpperCase()}`,
    ])
  }
  return rows.map((row) => row.map(cell).join(",")).join("\r\n")
}

/** Saves the member list as a CSV file. The BOM lets Excel read Nepali names. */
export function downloadTeamOrderCsv(order) {
  const csv = teamOrderCsv(order, surfaces.urls.site)
  const url = URL.createObjectURL(new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" }))
  const link = document.createElement("a")
  link.href = url
  link.download = `qrcard-team-order-${String(order.id).slice(0, 8).toUpperCase()}.csv`
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
