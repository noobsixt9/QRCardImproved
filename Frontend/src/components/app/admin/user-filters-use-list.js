import { useCallback, useEffect, useState } from "react"
import { adminUserListApi } from "@/services/saasApi"
import { apiFilters, requestKey } from "./user-filters-rules"

/**
 * What the admin Users page shows: one page of accounts for the filters in the address, and
 * the Audience counts for the same filters. Both are asked from the server again whenever
 * the filters change or `reload()` is called; nothing is worked out from the loaded rows.
 */
export function useUserList(filters) {
  const [round, setRound] = useState(0)
  const request = requestKey(filters)
  const key = `${round}:${request}`
  const facetRequest = JSON.stringify(apiFilters(filters))
  const facetKey = `${round}:${facetRequest}`

  const [page, setPage] = useState({ key: "", users: [], meta: null, error: "" })
  const [audience, setAudience] = useState({ key: "", data: null, error: "" })

  useEffect(() => {
    let live = true
    adminUserListApi
      .list(JSON.parse(key.slice(key.indexOf(":") + 1)))
      .then((json) => { if (live) setPage({ key, users: Array.isArray(json.data) ? json.data : [], meta: json.meta || null, error: "" }) })
      .catch((err) => { if (live) setPage((current) => ({ ...current, key, error: err.message || "Users did not load." })) })
    return () => { live = false }
  }, [key])

  useEffect(() => {
    let live = true
    adminUserListApi
      .facets(JSON.parse(facetKey.slice(facetKey.indexOf(":") + 1)))
      .then((data) => { if (live) setAudience({ key: facetKey, data, error: "" }) })
      .catch((err) => { if (live) setAudience((current) => ({ ...current, key: facetKey, error: err.message || "The audience summary did not load." })) })
    return () => { live = false }
  }, [facetKey])

  const reload = useCallback(() => setRound((current) => current + 1), [])

  /** Puts an account the server just returned ({ id, role, is_active }) in place of the loaded one, until the next load. */
  const applyAccount = useCallback((account) => {
    if (!account?.id) return
    setPage((current) => ({
      ...current,
      users: current.users.map((user) => (user.id === account.id ? { ...user, role: account.role, is_active: account.is_active } : user)),
    }))
  }, [])

  return {
    users: page.users,
    meta: page.meta,
    error: page.error,
    // True until the first answer, and again while a different page or filter is on its way.
    loading: page.key !== key,
    loadedOnce: page.key !== "",
    facets: audience.data,
    // The counts on screen belong to the filters on screen.
    facetsCurrent: audience.key === facetKey && !audience.error,
    facetsError: audience.error,
    reload,
    applyAccount,
  }
}
