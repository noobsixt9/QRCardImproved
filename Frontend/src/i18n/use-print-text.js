import { LANG_EN, translate } from "./language"
import en from "./print.en"
import ne from "./print.ne"
import { useCommonText } from "./use-common-text"
import { useTranslation } from "./use-language"

const PRINT_TEXT = { en, ne }

const englishText = (key, vars) => translate(PRINT_TEXT, LANG_EN, key, vars)

/**
 * Interface text for ordering printed cards (the `print` namespace): the checkout, the
 * customer's orders page and the payment return page.
 *
 * Some components here are also drawn on the admin order pages, which stay English.
 * Those components take a `localized` prop and pass it on: with `localized: false` the
 * text is English whatever language is selected.
 */
export function usePrintText({ localized = true } = {}) {
  const text = useTranslation(PRINT_TEXT)
  if (localized) return text
  return {
    ...text,
    lang: LANG_EN,
    isNepali: false,
    t: englishText,
    containerProps: (style) => (style ? { style } : {}),
    fontStyle: undefined,
    toastOptions: undefined,
  }
}

/**
 * The message for a failed request, with this namespace's own wording: English shows the
 * message that came with the error (or the text of `key`), Nepali shows the text of `key`.
 */
export function usePrintErrorText({ localized = true } = {}) {
  const { t, isNepali } = usePrintText({ localized })
  const { t: common } = useCommonText()
  return (err, key) => {
    if (isNepali) return err?.status === 429 ? common("error.tooManyRequests") : t(key)
    return err?.message || t(key)
  }
}
