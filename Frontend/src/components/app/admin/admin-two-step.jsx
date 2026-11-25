import { TwoStepSignIn } from "@/components/app/auth/two-step-sign-in"
import { TwoStepCard } from "@/components/app/security/two-step-card"
import { LanguageContext } from "@/i18n/language"

// The admin panel is English only, whatever language the same browser uses on the app.
const ENGLISH = { lang: "en", setLang: () => {} }

/** Two-step sign-in on the admin panel's Settings page (the same card customers get, in English). */
export function AdminTwoStepCard({ account }) {
  return (
    <LanguageContext.Provider value={ENGLISH}>
      <TwoStepCard account={account} />
    </LanguageContext.Provider>
  )
}

/** The code step of an administrator's sign-in. */
export function AdminTwoStepSignIn(props) {
  return (
    <LanguageContext.Provider value={ENGLISH}>
      <TwoStepSignIn {...props} />
    </LanguageContext.Provider>
  )
}
