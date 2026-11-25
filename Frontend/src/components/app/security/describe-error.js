import { accountErrorKey, waitMinutes } from "@/lib/account-security"

/**
 * The sentence for a refused request: the dictionary's when the code is known, else the
 * server's own words, else a plain fallback. `t` is the `account` namespace's.
 */
export function describeAccountError(error, t) {
  const key = accountErrorKey(error)
  if (key) return t(key, { minutes: waitMinutes(error) })
  return error?.message || t("error.generic")
}

/** Saves text or a Blob as a file with a fixed name. */
export function saveFile(content, filename, type = "text/plain;charset=utf-8") {
  const blob = content instanceof Blob ? content : new Blob([content], { type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
