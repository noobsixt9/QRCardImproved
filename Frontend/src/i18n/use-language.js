import { useContext } from "react"
import {
  DEFAULT_LANG, LANG_NE, LanguageContext, NE_FONT_STYLE, languageProps, translate,
} from "./language"

const OUTSIDE_PROVIDER = { lang: DEFAULT_LANG, setLang: () => {} }

/** The current language and its setter. English, and a setter that does nothing, outside a provider. */
export function useLanguage() {
  return useContext(LanguageContext) || OUTSIDE_PROVIDER
}

/**
 * Text for one namespace: `dictionaries` is `{ en, ne }`.
 * - `t(key, vars)` — the text, with `{name}` placeholders filled in
 * - `containerProps(style)` — `lang` and font for a container of interface text (spread onto it)
 * - `fontStyle` — the Nepali face for an element that sets its own font; undefined in English
 * - `toastOptions` — pass as the second argument of a toast; undefined in English
 */
export function useTranslation(dictionaries) {
  const { lang, setLang } = useLanguage()
  const isNepali = lang === LANG_NE
  const fontStyle = isNepali ? NE_FONT_STYLE : undefined
  return {
    lang,
    setLang,
    isNepali,
    t: (key, vars) => translate(dictionaries, lang, key, vars),
    containerProps: (style) => languageProps(lang, style),
    fontStyle,
    toastOptions: isNepali ? { style: NE_FONT_STYLE } : undefined,
  }
}
