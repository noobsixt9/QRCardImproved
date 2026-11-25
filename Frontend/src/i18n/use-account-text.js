import en from "./account.en"
import ne from "./account.ne"
import { useTranslation } from "./use-language"

const ACCOUNT_TEXT = { en, ne }

/** Interface text for account security: two-step sign-in, email, username, data download (the `account` namespace). */
export function useAccountText() {
  return useTranslation(ACCOUNT_TEXT)
}
