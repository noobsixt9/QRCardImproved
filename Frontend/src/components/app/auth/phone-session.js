/* Keeps the remembered session (localStorage "user") in step when the account's number changes. */

/** Writes `phone` (or removes it, for null) on the stored user. Never throws. */
export function rememberAccountPhone(phone) {
  try {
    const user = JSON.parse(localStorage.getItem("user") || "null")
    if (!user || typeof user !== "object") return
    if (phone) user.phone = phone
    else delete user.phone
    localStorage.setItem("user", JSON.stringify(user))
  } catch { /* storage unavailable: the next sign-in brings the right value */ }
}
