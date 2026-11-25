import { useState } from "react"
import { FormMessage } from "@/components/app/auth-layout"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { describeAccountError } from "@/components/app/security/describe-error"
import { useAccountText } from "@/i18n/use-account-text"
import { codeKind, digitsOnly } from "@/lib/account-security"
import { accountApi } from "@/services/saasApi"

/**
 * The second step of a sign-in, for an account with two-step sign-in: the password, Google
 * or SMS step answered with a challenge instead of a session, and this asks for the code
 * (or a recovery code). The challenge lives in this component's memory only.
 *
 *   challenge    what the first step returned
 *   onSignedIn   receives { token, user, used_recovery_code?, recovery_codes_left? }
 *   onBack       back to the sign-in form (the challenge is dropped)
 */
export function TwoStepSignIn({ challenge, onSignedIn, onBack }) {
  const { t, containerProps } = useAccountText()
  const [mode, setMode] = useState("app") // app | recovery
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const ready = codeKind(code) === (mode === "app" ? "totp" : "recovery")

  const submit = async (e) => {
    e.preventDefault()
    if (busy || !ready) return
    setBusy(true); setError("")
    try {
      onSignedIn(await accountApi.twoStepVerify(challenge, code))
    } catch (err) {
      setCode("")
      // The challenge ran out or was used: only a fresh sign-in helps.
      if (err?.body?.code === "TWO_STEP_CHALLENGE_INVALID") { onBack(t("error.challengeInvalid")); return }
      setError(describeAccountError(err, t))
    } finally { setBusy(false) }
  }

  const switchMode = () => { setMode(mode === "app" ? "recovery" : "app"); setCode(""); setError("") }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6" {...containerProps()}>
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-medium">{t("signIn.title")}</h2>
        <p className="text-sm text-pretty text-muted-foreground">{t(mode === "app" ? "signIn.body" : "signIn.recoveryBody")}</p>
      </div>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="two-step-code">{t(mode === "app" ? "signIn.codeLabel" : "signIn.recoveryLabel")}</FieldLabel>
          <Input
            key={mode}
            id="two-step-code"
            className={mode === "app" ? "h-12 text-center font-mono text-xl tracking-[0.4em]" : "h-12 text-center font-mono text-lg tracking-widest"}
            inputMode={mode === "app" ? "numeric" : "text"}
            autoComplete="one-time-code"
            autoCapitalize="none"
            spellCheck={false}
            lang="en"
            autoFocus
            value={code}
            disabled={busy}
            maxLength={mode === "app" ? 6 : 24}
            onChange={(e) => setCode(mode === "app" ? digitsOnly(e.target.value) : e.target.value)}
          />
          {mode === "recovery" && <FieldDescription>{t("signIn.lost")}</FieldDescription>}
        </Field>
        <FormMessage error={error} />
      </FieldGroup>
      <div className="flex flex-col gap-2">
        <Button type="submit" size="lg" className="h-11 rounded-full" disabled={busy || !ready}>
          {busy && <Spinner data-icon="inline-start" />}
          {t(busy ? "signIn.submitting" : "signIn.submit")}
        </Button>
        <Button type="button" variant="ghost" className="h-10 rounded-full" disabled={busy} onClick={switchMode}>
          {t(mode === "app" ? "signIn.useRecovery" : "signIn.useApp")}
        </Button>
        <Button type="button" variant="ghost" className="h-10 rounded-full text-muted-foreground" disabled={busy} onClick={() => onBack("")}>
          {t("signIn.back")}
        </Button>
      </div>
    </form>
  )
}
