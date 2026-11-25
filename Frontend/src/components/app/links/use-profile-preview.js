import { useEffect, useState } from "react"
import { API_URL, getHeaders } from "@/config/api"
import { cachedFetch, CACHE } from "@/utils/cache"

function storedUsername() {
  try {
    return JSON.parse(localStorage.getItem("user") || "null")?.username || undefined
  } catch {
    return undefined
  }
}

/**
 * The real profile content for the phone preview (name, role, bio, phone,
 * email, photo), fetched the same way the dashboard does, plus the username
 * of the signed-in user. `profile` is null when it could not be loaded.
 */
export function useProfilePreview() {
  const [state, setState] = useState({ profile: null, loading: true })
  const [username] = useState(storedUsername)

  useEffect(() => {
    let cancelled = false
    cachedFetch(CACHE.PROFILE, `${API_URL}/profile`, { headers: getHeaders() }).then((profile) => {
      if (!cancelled) setState({ profile: profile?.profile || profile || null, loading: false })
    })
    return () => { cancelled = true }
  }, [])

  return { ...state, username }
}
