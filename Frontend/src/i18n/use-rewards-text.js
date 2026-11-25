import en from "./rewards.en"
import ne from "./rewards.ne"
import { useTranslation } from "./use-language"

const REWARDS_TEXT = { en, ne }

/** Interface text for referral credit outside the checkout (the `rewards` namespace): the "Refer & Earn" card. */
export function useRewardsText() {
  return useTranslation(REWARDS_TEXT)
}
