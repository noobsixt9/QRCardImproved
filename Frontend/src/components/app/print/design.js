/* Turns the design object Card Design hands to the order page into CardPreview props. */
export function previewPropsFromDesign(design) {
  const name = design.profile_name || ""
  return {
    accent: design.theme_color,
    fontFamily: design.font_style === "classic" ? "Georgia, serif" : design.font_style === "mono" ? "'Courier New', monospace" : "inherit",
    cornerRadius: design.corner_style === "sharp" ? "4px" : "16px",
    layout: design.layout || "standard",
    showLogo: design.show_logo !== false,
    initials: (name || "US").split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase(),
    name,
    role: [design.profile_title, design.profile_company].filter(Boolean).join(" · "),
    phone: design.profile_phone,
    email: design.profile_email,
    website: design.profile_website,
    username: design.profile_username,
    frontQrUrl: design.front_qr_url || undefined,
    backQrUrl: design.card_qr_type === "BOTH" ? design.back_qr_url || undefined : undefined,
  }
}
