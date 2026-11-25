import en from "./plans.en"
import ne from "./plans.ne"
import { useCommonText } from "./use-common-text"
import { useTranslation } from "./use-language"

const PLANS_TEXT = { en, ne }

/**
 * Interface text for an account's plan (the `plans` namespace): the "Your Plan" card, remaining-use
 * hints, limit messages, and the Plans & Billing page (buying a plan, purchases, receipts).
 */
export function usePlansText() {
  return useTranslation(PLANS_TEXT)
}

/**
 * The message for a failed request on the Plans & Billing page: English shows the message that
 * came with the error (or the text of `key`); Nepali shows the text of `key`, because the
 * server answers in English only.
 */
export function usePlansErrorText() {
  const { t, isNepali } = usePlansText()
  const { t: common } = useCommonText()
  return (err, key) => {
    if (isNepali) return err?.status === 429 ? common("error.tooManyRequests") : t(key)
    return err?.message || t(key)
  }
}
