import { useEffect } from "react"

/**
 * Sets the tab title and the page's meta description while a page is mounted, and puts back
 * what was there when it unmounts (or when the values change). Nothing happens while `title`
 * is empty, so a page can wait for its data.
 */
export function useDocumentMeta(title, description = "") {
  useEffect(() => {
    if (!title) return undefined
    const previousTitle = document.title
    let meta = document.querySelector('meta[name="description"]')
    const created = !meta && Boolean(description)
    const previousDescription = meta ? meta.getAttribute("content") : null
    if (description) {
      if (!meta) {
        meta = document.createElement("meta")
        meta.setAttribute("name", "description")
        document.head.appendChild(meta)
      }
      meta.setAttribute("content", description)
    }
    document.title = title
    return () => {
      document.title = previousTitle
      if (!description || !meta) return
      if (created) meta.remove()
      else if (previousDescription === null) meta.removeAttribute("content")
      else meta.setAttribute("content", previousDescription)
    }
  }, [title, description])
}
