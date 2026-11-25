import { useEffect, useState } from "react"
import { blogApi } from "@/services/saasApi"

const EMPTY_INDEX = { key: "", posts: [], page: 0, hasMore: false, total: 0, error: false }

/**
 * The published articles for one topic ("" for all), a page at a time.
 *   posts, total, hasMore   what has been loaded so far
 *   loading                 the first page for this topic has not answered yet
 *   error                   the first page failed (`retry()` asks again)
 *   loadingMore, moreError  the state of the last "Load More"
 */
export function useBlogIndex(tag) {
  const [state, setState] = useState(EMPTY_INDEX)
  const [round, setRound] = useState(0)
  const [more, setMore] = useState({ key: "", busy: false, error: false })
  const key = `${tag}#${round}`

  useEffect(() => {
    let live = true
    blogApi
      .list({ page: 1, tag })
      .then((data) => {
        if (live) setState({ key, posts: Array.isArray(data?.posts) ? data.posts : [], page: 1, hasMore: Boolean(data?.has_more), total: Number(data?.total) || 0, error: false })
      })
      .catch(() => { if (live) setState({ ...EMPTY_INDEX, key, error: true }) })
    return () => { live = false }
  }, [tag, key])

  const current = state.key === key
  const loadMore = async () => {
    if (!current || !state.hasMore || (more.key === key && more.busy)) return
    setMore({ key, busy: true, error: false })
    try {
      const data = await blogApi.list({ page: state.page + 1, tag })
      const fresh = Array.isArray(data?.posts) ? data.posts : []
      // A post published in the meantime shifts the pages: one already shown is not shown twice.
      setState((now) => {
        if (now.key !== key) return now
        const seen = new Set(now.posts.map((post) => post.slug))
        return { ...now, posts: [...now.posts, ...fresh.filter((post) => !seen.has(post.slug))], page: now.page + 1, hasMore: Boolean(data?.has_more), total: Number(data?.total) || now.total }
      })
      setMore({ key, busy: false, error: false })
    } catch {
      setMore({ key, busy: false, error: true })
    }
  }

  return {
    posts: current ? state.posts : [],
    total: current ? state.total : 0,
    hasMore: current && state.hasMore,
    loading: !current,
    error: current && state.error,
    retry: () => setRound((value) => value + 1),
    loadMore,
    loadingMore: more.key === key && more.busy,
    moreError: more.key === key && more.error,
  }
}

/** The topics of published articles with their counts; an empty list while loading or when the request fails. */
export function useBlogTags() {
  const [tags, setTags] = useState([])
  useEffect(() => {
    let live = true
    blogApi.tags().then((data) => { if (live) setTags(Array.isArray(data?.tags) ? data.tags : []) }).catch(() => { /* the page works without the chips */ })
    return () => { live = false }
  }, [])
  return tags
}

/**
 * One published article by its slug.
 *   status   "loading" | "ready" | "notFound" | "error"
 *   data     { post, newer, older, image_prefixes } when ready
 */
export function useBlogPost(slug) {
  const [state, setState] = useState({ key: "", status: "loading", data: null })
  const [round, setRound] = useState(0)
  const key = `${slug}#${round}`

  useEffect(() => {
    let live = true
    blogApi
      .get(slug)
      .then((data) => { if (live) setState({ key, status: data?.post ? "ready" : "notFound", data }) })
      .catch((err) => { if (live) setState({ key, status: err?.status === 404 ? "notFound" : "error", data: null }) })
    return () => { live = false }
  }, [slug, key])

  const current = state.key === key
  return { status: current ? state.status : "loading", data: current ? state.data : null, retry: () => setRound((value) => value + 1) }
}
