import { publicProfileUrl, surfaces } from "@/config/surfaces"
import { ownProfileAddress } from "@/lib/owner-mark"
import { profileSaasApi } from "@/services/saasApi"

/**
 * The signed-in owner's link to their own public profile, opened in a new tab.
 *
 * On one address it is a plain link, as it always was: the public page sees the owner's
 * session and does not count the visit. In split mode the public page is on another address
 * and cannot see the session, so the click first asks the server for a one-use marker and
 * opens  <site>/u/<username>?own=<marker>  (lib/owner-mark.js). If the marker cannot be had,
 * the plain address opens and the visit is counted like anyone's.
 */
export function OwnProfileLink({ username, onClick, ...props }) {
  const url = publicProfileUrl(username)

  const open = (event) => {
    onClick?.(event)
    if (!surfaces.split || event.defaultPrevented) return
    // Only a plain click: a modified click (new window, download) keeps the browser's own behaviour.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    // The tab is opened now, inside the click, so the browser does not treat it as a pop-up;
    // it is sent to the profile once the marker has arrived.
    const tab = window.open("", "_blank")
    const go = (address) => {
      if (!tab) { window.location.assign(address); return }
      try { tab.opener = null } catch { /* already detached */ }
      tab.location.replace(address)
    }
    profileSaasApi.ownerMarker()
      .then((data) => go(ownProfileAddress(url, data?.marker)))
      .catch(() => go(url))
  }

  return <a href={url} target="_blank" rel="noreferrer" onClick={open} {...props} />
}
