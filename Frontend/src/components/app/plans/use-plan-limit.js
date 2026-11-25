import { toast } from "sonner"
import { usePlansText } from "@/i18n/use-plans-text"
import { allowanceOf, isFeatureOff, isPlanLimit, refreshPlan, upgradeOf, usePlan } from "@/components/app/plans/plan-store"
import { allowanceLevel, isPlanRefusal, reportPlanRefusal } from "@/components/app/plans/upgrade-prompt-store"

/** A date as customers read it, in Nepal's calendar day. */
export function planDate(value, isNepali) {
  if (!value) return ""
  return new Date(value).toLocaleDateString(isNepali ? "ne-u-nu-latn" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kathmandu" })
}

/**
 * For a button that uses a monthly allowance (`ai_bio`, `ai_followup`, `card_scan`):
 *   remaining   "3 of 10 left this month", or "" — only while limits are enforced and the plan has a limit
 *   level       "" | "ok" | "low" (one left) | "none": how the hint beside the button should read
 *   isLimit     is this answer (an error's `body`, or a response's data) a used-up allowance?
 *   message     the translated sentence for that answer
 *   report      THE way to tell the user about a used-up allowance: opens the upgrade prompt
 *               (what ran out, when it resets, the plan to upgrade to). Returns true when `info`
 *               was a plan refusal. A request made through services/saasApi.js has already done
 *               this (the thrown error has `planRefusal`), so calling it again changes nothing.
 *   notify      for the soft limit (the feature still answered, with less): one toast with the
 *               sentence and a button that opens the same prompt
 *   refresh     fetch the counts again after a use
 */
export function usePlanLimit(feature) {
  const { t, isNepali, toastOptions } = usePlansText()
  const { data: plan } = usePlan()
  const item = allowanceOf(plan, feature)

  let remaining = ""
  let level = ""
  if (plan?.enforced && !plan.exempt && item && item.limit !== null) {
    level = allowanceLevel(item)
    remaining = level === "none" ? t("remaining.none") : level === "low" ? t("limit.low", { count: item.remaining }) : t("remaining.some", { count: item.remaining, limit: item.limit })
  }

  const message = (info) => {
    const key = `limit.${info?.feature || feature}`
    const text = t(key, { limit: info?.limit ?? item?.limit ?? "", date: planDate(info?.resets_at || plan?.resets_at, isNepali) })
    return text === key ? t("limit.generic", { date: planDate(info?.resets_at || plan?.resets_at, isNepali) }) : text
  }

  const report = (info) => {
    const shown = reportPlanRefusal(info)
    if (shown) refreshPlan()
    return shown
  }

  const notify = (info) => {
    refreshPlan()
    toast.info(message(info), {
      ...toastOptions,
      action: isPlanRefusal(info) ? { label: t("limit.prompt.seePlans"), onClick: () => reportPlanRefusal(info) } : undefined,
    })
  }

  return { remaining, level, upgrade: upgradeOf(plan, feature), isLimit: isPlanLimit, message, report, notify, refresh: refreshPlan, toastOptions }
}

/** Is a plan switch (`contacts_export`, `counter_stand`, …) off for this account? False while limits are not enforced. */
export function usePlanFeatureOff(feature) {
  const { data: plan } = usePlan()
  return isFeatureOff(plan, feature)
}

/**
 * For a button of a feature the app itself gates (`contacts_export`, …): a function that opens
 * the upgrade prompt for it, saying the same as a refusal from the server would.
 */
export function usePlanFeaturePrompt(feature) {
  const { data: plan } = usePlan()
  return () => reportPlanRefusal({ code: "PLAN_FEATURE", feature, kind: "feature", plan: plan?.plan?.name || "", upgrade: upgradeOf(plan, feature) })
}

/** The plan to suggest for a limit or switch of this account ({ key, name, name_ne }), or null. */
export function usePlanUpgrade(feature) {
  const { data: plan } = usePlan()
  return upgradeOf(plan, feature)
}
