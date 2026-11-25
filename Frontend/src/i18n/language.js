import { createContext } from "react"

/*
 * The language layer. A page picks a namespace of dictionaries (public.en.js / public.ne.js
 * today; the landing page and the signed-in app can add their own later) and reads text
 * through `t(key, vars)`. Nothing here knows about any one page.
 */

export const LANG_EN = "en"
export const LANG_NE = "ne"
export const DEFAULT_LANG = LANG_EN
export const LANGUAGES = [LANG_EN, LANG_NE]
export const LANG_STORAGE_KEY = "qrcard.lang"

const isLanguage = (value) => LANGUAGES.includes(value)

/** The stored choice; on a first visit Nepali for a Nepali browser, otherwise English. */
export function readLanguage() {
  try {
    const stored = localStorage.getItem(LANG_STORAGE_KEY)
    if (isLanguage(stored)) return stored
  } catch { /* storage is blocked: fall through to the browser language */ }
  try {
    if (String(navigator.language || "").toLowerCase().startsWith("ne")) return LANG_NE
  } catch { /* no navigator */ }
  return DEFAULT_LANG
}

export function storeLanguage(lang) {
  if (!isLanguage(lang)) return
  try { localStorage.setItem(LANG_STORAGE_KEY, lang) } catch { /* private mode: the choice lasts for this page only */ }
}

/**
 * Looks `key` up in `dictionaries[lang]`, falling back to English and then to the key
 * itself. `{name}` placeholders are filled from `vars`; unknown ones are left as written.
 */
export function translate(dictionaries, lang, key, vars) {
  const template = dictionaries?.[lang]?.[key] || dictionaries?.[DEFAULT_LANG]?.[key] || key
  if (!vars) return template
  return template.replace(/\{(\w+)\}/g, (match, name) => (vars[name] === undefined || vars[name] === null ? match : String(vars[name])))
}

/* Latin letters and digits stay in the app's own face; Devanagari falls through to the Nepali faces. */
const NE_FONT_STACK = '"Geist Variable", "Noto Sans Devanagari Variable", "Mukta", ui-sans-serif, system-ui, sans-serif'

/** Font for a single piece of Nepali interface text. */
export const NE_FONT_STYLE = { fontFamily: NE_FONT_STACK }

/**
 * Applied to a container while Nepali is selected: the Devanagari face, and a little more
 * line height for the small text sizes so matras above and below the line have room.
 */
export const NE_CONTAINER_STYLE = {
  fontFamily: NE_FONT_STACK,
  "--font-sans": NE_FONT_STACK,
  "--font-heading": NE_FONT_STACK,
  "--text-xs--line-height": "1.5",
  "--text-sm--line-height": "1.6",
  "--text-base--line-height": "1.6",
}

/** `lang` and `style` props for a container holding interface text. English adds nothing. */
export function languageProps(lang, style) {
  if (lang !== LANG_NE) return style ? { style } : {}
  return { lang: LANG_NE, style: { ...style, ...NE_CONTAINER_STYLE } }
}

/** Null outside a provider; `useLanguage` then answers in English. */
export const LanguageContext = createContext(null)
