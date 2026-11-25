import { surfaces } from "../../../config/surfaces.js"

/** The signed-in person's details as the share tools print them. Empty strings where the profile has nothing. */
export function sharePerson(profile, username) {
  const handle = username || "you"
  // Public profiles live on the site address, whichever address this page is open on.
  const origin = surfaces.urls.site
  const role = profile?.job_title || ""
  const company = profile?.company || ""
  return {
    handle,
    origin,
    host: origin.replace(/^https?:\/\//, ""),
    name: profile?.full_name || handle,
    role,
    company,
    tagline: [role, company].filter(Boolean).join(" · "),
    email: profile?.public_email || "",
    phone: profile?.phone || "",
    website: profile?.website || "",
    // The plain profile address, for links people tap.
    profileUrl: `${origin}/u/${handle}`,
    // The short scan address, for codes people scan with a camera. Counted as "Printed Card QR".
    scanUrl: `${origin}/s/${handle}`,
  }
}
