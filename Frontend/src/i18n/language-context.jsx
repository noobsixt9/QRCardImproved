import { useEffect, useState } from "react"
import { accountApi, hasAuthToken } from "@/services/saasApi"
import { LANGUAGES, LanguageContext, readLanguage, storeLanguage } from "./language"

/**
 * Holds the language choice for the whole app and remembers it for the next visit.
 * The choice is also written to <html data-lang>, which index.css uses to bring in the
 * Devanagari face and roomier line heights, so dialogs and toasts get them too.
 */
export function LanguageProvider({ children }) {
  const [lang, setLangState] = useState(readLanguage)

  useEffect(() => {
    document.documentElement.dataset.lang = lang
  }, [lang])

  const setLang = (next) => {
    storeLanguage(next)
    setLangState(next)
    // Signed in: the account remembers it too, so emails, SMS and receipts come in this language.
    if (hasAuthToken() && LANGUAGES.includes(next)) accountApi.setLanguage(next)
  }

  return <LanguageContext.Provider value={{ lang, setLang }}>{children}</LanguageContext.Provider>
}
