import { useState } from "react"
import { FormMessage } from "@/components/app/auth-layout"
import { readReferral } from "@/components/app/rewards/referral-ref"
import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { useCountdown } from "@/hooks/use-countdown"
import { useConfirmText } from "@/i18n/use-confirm-text"
import { confirmProblem, resendSeconds } from "@/lib/confirm-link"
import { cleanEmailInput } from "@/lib/username-rules"
import { signupApi } from "@/services/saasApi"

/**
 * "Send a New Link": for someone whose confirmation link expired or stopped working. Takes
 * the address they signed up with. The answer is the same whether or not a sign-up is waiting
 * for it, so the page never says which addresses have one.
 */
export function NewLinkForm({ defaultEmail = "" }) {
  const { t } = useConfirmText()
  const [email, setEmail] = useState(defaultEmail)
  const [fieldError, setFieldError] = useState("")
  const [error, setError] = useState("")
  const [sentTo, setSentTo] = useState("")
  const [sending, setSending] = useState(false)
  const [wait, startWait] = useCountdown(0)

  const submit = async (event) => {
    event.preventDefault()
    setError("")
    const address = cleanEmailInput(email)
    if (!address) { setFieldError(t("newLink.empty")); return }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) { setFieldError(t("newLink.invalid")); return }
    setFieldError("")
    setSending(true)
    try {
      const data = await signupApi.resendLink(address, readReferral())
      setSentTo(address)
      startWait(resendSeconds(data?.resend_after))
    } catch (err) {
      setSentTo("")
      const problem = confirmProblem(err)
      if (problem === "invalid") setFieldError(t("newLink.invalid"))
      else setError(t(problem === "limited" ? "check.limited" : "check.failed"))
    } finally {
      setSending(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <FieldGroup>
        <Field data-invalid={fieldError ? true : undefined}>
          <FieldLabel htmlFor="new-link-email">{t("newLink.label")}</FieldLabel>
          <Input id="new-link-email" type="email" autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false}
            placeholder={t("newLink.placeholder")} className="h-10" value={email} aria-invalid={Boolean(fieldError)}
            onChange={(e) => { setEmail(e.target.value); setFieldError(""); setError("") }} />
          {fieldError && <FieldError>{fieldError}</FieldError>}
        </Field>
        <FormMessage error={error} success={!error && sentTo ? t("newLink.sent", { email: sentTo }) : ""} />
        <Button type="submit" size="lg" className="h-11 rounded-full" disabled={sending || wait > 0}>
          {sending && <Spinner data-icon="inline-start" />}
          {sending ? t("newLink.sending") : wait > 0 ? t("newLink.sendIn", { seconds: wait }) : t("newLink.send")}
        </Button>
      </FieldGroup>
    </form>
  )
}
