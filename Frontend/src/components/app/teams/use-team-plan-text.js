import { usePlansText } from "@/i18n/use-plans-text"
import { useCommonText } from "@/i18n/use-common-text"
import { useTeamsErrorText } from "@/i18n/use-teams-text"
import en from "@/i18n/plans.en"

/**
 * The message for a refused team plan or seat request: `(err, fallbackKey) => string`.
 * The server names its refusals with a short code and sends the figures (used, limit,
 * seat_limit, max) beside it; each code has its own wording in both languages under
 * `teamplan.error.<CODE>`. A seat limit reads differently for a paid plan and the free allowance.
 * Anything else shows the server's message in English and the text of `fallbackKey` in Nepali.
 */
export function useTeamPlanErrorText() {
  const { t, isNepali } = usePlansText()
  const { t: common } = useCommonText()
  return (err, fallbackKey) => {
    const body = err?.body || {}
    const code = body.code === "SEAT_LIMIT" ? `SEAT_LIMIT.${body.source === "plan" ? "plan" : "free"}` : body.code || ""
    const key = `teamplan.error.${code}`
    if (code && key in en) return t(key, { used: body.used ?? "", limit: body.limit ?? "", seats: body.seat_limit ?? "", max: body.max ?? "" })
    if (err?.status === 429) return common("error.tooManyRequests")
    return isNepali ? t(fallbackKey) : err?.message || t(fallbackKey)
  }
}

/** True for the refusal an invitation or a re-activation gets when the team has no free seat. */
export const isSeatLimit = (err) => err?.body?.code === "SEAT_LIMIT"

/**
 * The message for a failed action on the Teams page (inviting, switching a card on): the
 * team wording as before, except a seat limit, which is said with its figures.
 */
export function useTeamActionErrorText() {
  const teamText = useTeamsErrorText()
  const planText = useTeamPlanErrorText()
  return (err, fallbackKey) => (isSeatLimit(err) ? planText(err, "teamplan.error.SEAT_LIMIT.free") : teamText(err, fallbackKey))
}
