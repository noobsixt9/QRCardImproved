import en from "./shell.en"
import ne from "./shell.ne"
import { DEFAULT_LANG, translate } from "./language"
import { useErrorText } from "./use-common-text"
import { useTranslation } from "./use-language"

const SHELL_TEXT = { en, ne }

/**
 * Interface text for the signed-in app's frame and the dashboard home (the `shell` namespace).
 * Adds `errorText(err, key)` for a failed request: English shows the server's message and falls
 * back to `key`; Nepali shows the app's own wording for `key`, because the server speaks English.
 */
export function useShellText() {
  const text = useTranslation(SHELL_TEXT)
  const commonError = useErrorText()
  const errorText = (err, key) => {
    if (!text.isNepali) return err?.message || text.t(key)
    return err?.status === 429 ? commonError(err) : text.t(key)
  }
  return { ...text, errorText }
}

/** English `shell` text whatever language is chosen, for helpers called without a `t`. */
export const shellEnglish = (key, vars) => translate(SHELL_TEXT, DEFAULT_LANG, key, vars)
