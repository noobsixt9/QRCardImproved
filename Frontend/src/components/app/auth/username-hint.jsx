import { Check } from "lucide-react"
import { FieldDescription, FieldError } from "@/components/ui/field"
import { Spinner } from "@/components/ui/spinner"
import en from "@/i18n/identity.en"
import { translate } from "@/i18n/language"
import { useIdentityText } from "@/i18n/use-identity-text"

/**
 * The line under a username box: the reason it cannot be used, or the public address it will
 * get with whether it is free.
 *
 *   username   what the box holds (already lower case)
 *   check      useUsernameCheck()'s answer
 *   error      a sentence to show instead (the form's own check on submit, or the server's refusal)
 *   english    the admin panel is English only, whatever language the site is in
 *   permanent  sign-up: also say, in every state, that a username cannot be changed later
 */
export function UsernameHint({ username, check, error, english = false, permanent = false }) {
  const { t: translated, fontStyle } = useIdentityText()
  const style = english ? undefined : fontStyle
  const t = english ? (key, vars) => translate({ en }, "en", key, vars) : translated
  const address = `qrcard.dev/u/${username || "username"}`

  const note = permanent ? <FieldDescription style={style}>{t("username.permanent")}</FieldDescription> : null

  if (error) return <><FieldError style={style}>{error}</FieldError>{note}</>
  if (check.state === "invalid" && !check.quiet) return <><FieldError style={style}>{t(`username.${check.reason}`)}</FieldError>{note}</>
  if (check.state === "unavailable") return <><FieldError style={style}>{t(`username.${check.reason}`)}</FieldError>{note}</>

  return (
    <>
    <FieldDescription className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5" aria-live="polite" style={style}>
      <span className="truncate" lang="en">{address}</span>
      {check.state === "checking" && (
        <span className="flex items-center gap-1"><Spinner className="size-3" aria-hidden="true" />{t("username.checking")}</span>
      )}
      {check.state === "available" && (
        <span className="flex items-center gap-1 text-signal"><Check className="size-3.5 shrink-0" aria-hidden="true" />{t("username.available")}</span>
      )}
      {check.state === "unknown" && <span>{t("username.unchecked")}</span>}
    </FieldDescription>
    {note}
    </>
  )
}
