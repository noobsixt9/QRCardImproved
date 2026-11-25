/* `nameKey` is the colour's name in the share text, for the picker. */
export const ACCENTS = [
  { name: "Emerald", nameKey: "signature.accent.emerald", hex: "#2e8b65" },
  { name: "Indigo", nameKey: "signature.accent.indigo", hex: "#4f46e5" },
  { name: "Slate", nameKey: "signature.accent.slate", hex: "#0f172a" },
  { name: "Amber", nameKey: "signature.accent.amber", hex: "#d97706" },
  { name: "Rose", nameKey: "signature.accent.rose", hex: "#e11d48" },
]

function escapeHtml(s = "") {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

/**
 * The email signature as table-based HTML with inline styles, which is what mail apps accept.
 * Its text is the same in every interface language: it is what the person's recipients read.
 */
export function buildSignatureHtml({ name, role, company, email, phone, website, profileUrl, qrDataUrl, layout, accent: givenAccent, showQr, showPhone, showWebsite }) {
  // The colour goes into style attributes as it is, so only a plain hex colour is let through:
  // anything else (a quote, a semicolon, a url()) could break out of the attribute.
  const accent = /^#[0-9a-f]{3,8}$/i.test(String(givenAccent || "")) ? givenAccent : "#111827"
  const safeName = escapeHtml(name)
  const safeSub = escapeHtml([role, company].filter(Boolean).join(" · "))
  const cleanHost = profileUrl.replace(/^https?:\/\//, "")
  const borderLeft = layout === "executive" ? `border-left:3px solid ${accent};padding-left:14px;` : ""

  const rows = [
    email ? `<a href="mailto:${escapeHtml(email)}" style="color:#4b5563;text-decoration:none;">${escapeHtml(email)}</a>` : "",
    showPhone && phone ? `<a href="tel:${escapeHtml(phone)}" style="color:#4b5563;text-decoration:none;">${escapeHtml(phone)}</a>` : "",
    showWebsite && website && /^https?:\/\//i.test(website.trim()) ? `<a href="${escapeHtml(website.trim())}" style="color:${accent};text-decoration:none;">${escapeHtml(website.replace(/^https?:\/\//, ""))}</a>` : "",
  ].filter(Boolean)

  return `<table cellpadding="0" cellspacing="0" border="0" style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111827;line-height:1.45;max-width:480px;">
  <tr>
    ${showQr && qrDataUrl ? `<td style="padding-right:16px;vertical-align:middle;">
      <a href="${escapeHtml(profileUrl)}" style="display:inline-block;padding:6px;border:1px solid #e5e7eb;border-radius:10px;background:#ffffff;">
        <img src="${qrDataUrl}" width="${layout === "compact" ? 64 : 80}" height="${layout === "compact" ? 64 : 80}" alt="QRCard" style="display:block;" />
      </a>
    </td>` : ""}
    <td style="vertical-align:middle;${borderLeft}">
      <div style="font-size:${layout === "compact" ? "15px" : "17px"};font-weight:700;color:#111827;letter-spacing:-0.01em;">${safeName}</div>
      ${safeSub ? `<div style="font-size:13px;color:#6b7280;margin-top:2px;">${safeSub}</div>` : ""}
      ${rows.length ? `<div style="font-size:12px;color:#4b5563;margin-top:8px;">${rows.join(" &nbsp;·&nbsp; ")}</div>` : ""}
      <div style="margin-top:8px;">
        <a href="${escapeHtml(profileUrl)}" style="display:inline-block;font-size:12px;font-weight:600;color:${accent};text-decoration:none;">
          Save my digital card (${escapeHtml(cleanHost)}) →
        </a>
      </div>
    </td>
  </tr>
</table>`
}
