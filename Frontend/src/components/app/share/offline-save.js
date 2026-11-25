import { API_URL } from "@/config/api"
import { resolveUploadUrl } from "@/components/app/public/helpers"
import { buildSnapshot, imageAsDataUrl, saveOfflineCard } from "@/lib/offline-card"
import { cardsApi } from "@/services/saasApi"

/**
 * Saves one of the owner's cards for offline use (lib/offline-card.js says what is kept).
 * The card's details are read from its PUBLIC page, in a request that carries no session,
 * so the copy can only ever hold what anyone may see.
 * Resolves the snapshot, or throws { reason: "off" | "failed" }.
 */
export async function saveCardOffline(card, lang) {
  const fail = (reason) => Object.assign(new Error(reason), { reason })
  let profile
  try {
    // No Authorization header, on purpose.
    const res = await fetch(`${API_URL}/profile/public/${encodeURIComponent(card.username)}`, { headers: { Accept: "application/json" }, credentials: "omit", cache: "no-store" })
    if (res.status === 404 || res.status === 410) throw fail("off")
    if (!res.ok) throw fail("failed")
    profile = (await res.json())?.data
  } catch (err) {
    throw err?.reason ? err : fail("failed")
  }
  // A card its team switched off, or anything that is not a person's card.
  if (!profile || profile.inactive || profile.unclaimed || !profile.username) throw fail("off")

  let codes
  try {
    codes = await cardsApi.qr(card.id)
  } catch {
    throw fail("failed")
  }

  // The photo is optional: where it cannot be fetched (another host without CORS), the copy has none.
  let avatar = null
  const photo = profile.appearance?.showAvatar === false ? null : resolveUploadUrl(profile.avatar_url)
  if (photo) {
    try {
      const res = await fetch(photo, { credentials: "omit" })
      if (res.ok) avatar = await imageAsDataUrl(await res.blob())
    } catch { /* no photo in the copy */ }
  }

  const snapshot = buildSnapshot({ profile, codes, avatar, lang })
  if (!snapshot || !(await saveOfflineCard(snapshot))) throw fail("failed")
  return snapshot
}
