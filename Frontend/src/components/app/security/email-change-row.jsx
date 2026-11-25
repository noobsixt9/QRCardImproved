import { useEffect, useState } from "react"
import { toast } from "sonner"
import { SettingRow } from "@/components/app/account/setting-row"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { useAccountText } from "@/i18n/use-account-text"
import { isCodeReady } from "@/lib/account-security"
import { accountApi, sessionApi } from "@/services/saasApi"
import { describeAccountError } from "./describe-error"
import { ProofError, ProofFields } from "./proof-fields"

const stop = (e) => { e.preventDefault(); e.stopPropagation() }
const looksLikeEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) && value.trim().length <= 254

function ChangeDialog({ adding, twoStep, onClose, onRequested }) {
  const { t, containerProps, toastOptions } = useAccountText()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [checked, setChecked] = useState(false)
  const invalid = checked && !looksLikeEmail(email)

  const submit = async (e) => {
    stop(e)
    setChecked(true)
    if (busy || !looksLikeEmail(email) || !password || (twoStep && !isCodeReady(code))) return
    setBusy(true); setError("")
    try {
      const data = await accountApi.requestEmailChange({ new_email: email.trim().toLowerCase(), password, ...(twoStep ? { code } : {}) })
      // The same words whether or not the address can be used: nothing is said about other accounts.
      toast.success(t("email.sent"), toastOptions)
      onRequested(data?.pending || null)
      onClose()
    } catch (err) {
      setCode("")
      setError(describeAccountError(err, t))
    } finally { setBusy(false) }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
      <DialogContent className="font-sans sm:max-w-md" {...containerProps()}>
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{t(adding ? "email.dialogTitleAdd" : "email.dialogTitle")}</DialogTitle>
            <DialogDescription>{t("email.dialogBody")}</DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field data-invalid={invalid || undefined}>
              <FieldLabel htmlFor="email-change-new">{t("email.newLabel")}</FieldLabel>
              <Input
                id="email-change-new"
                type="email"
                className="h-10"
                autoComplete="email"
                autoFocus
                lang="en"
                placeholder={t("email.newPlaceholder")}
                value={email}
                disabled={busy}
                maxLength={254}
                aria-invalid={invalid || undefined}
                onChange={(e) => setEmail(e.target.value)}
              />
              {invalid && <FieldDescription className="text-destructive">{t("email.newInvalid")}</FieldDescription>}
            </Field>
            <ProofFields idPrefix="email-change" password={password} onPassword={setPassword} code={code} onCode={setCode} needCode={twoStep} disabled={busy} />
            <p className="text-sm text-pretty text-muted-foreground">{t("email.signOutNote")} {!adding && t("email.googleNote")}</p>
            <ProofError message={error} />
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>{t("proof.cancel")}</Button>
            <Button type="submit" disabled={busy || !email || !password || (twoStep && !isCodeReady(code))}>
              {busy && <Spinner data-icon="inline-start" />}
              {t("email.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Settings → Account: the "Email Address" row. Changing it sends a confirmation link to the
 * new address; until that link is confirmed the pending change is shown here, with Send Again
 * and Cancel.
 */
export function EmailChangeRow({ email }) {
  const { t, containerProps, toastOptions } = useAccountText()
  const [pending, setPending] = useState(null)
  const [twoStep, setTwoStep] = useState(false)
  const [open, setOpen] = useState(false)
  const [working, setWorking] = useState("")

  useEffect(() => {
    let live = true
    accountApi.emailChange().then((data) => { if (live) setPending(data?.pending || null) }).catch(() => {})
    sessionApi.me().then((me) => { if (live) setTwoStep(Boolean(me?.two_step_enabled)) }).catch(() => {})
    return () => { live = false }
  }, [])

  const act = async (name, run, doneKey) => {
    if (working) return
    setWorking(name)
    try {
      const data = await run()
      setPending(data?.pending || null)
      toast.success(t(doneKey), toastOptions)
    } catch (err) {
      toast.error(describeAccountError(err, t), toastOptions)
    } finally { setWorking("") }
  }

  return (
    <div {...containerProps()}>
      <SettingRow title={t("email.title")} description={email ? undefined : t("email.descriptionNone")}>
        {email && <span className="truncate text-sm" lang="en">{email}</span>}
        <Button type="button" variant="outline" className="h-9 rounded-full px-4" onClick={() => setOpen(true)}>
          {t(email ? "email.change" : "email.add")}
        </Button>
      </SettingRow>
      {pending && (
        <Alert className="mt-3">
          <AlertTitle>{t("email.pendingTitle")}</AlertTitle>
          <AlertDescription className="flex flex-col gap-3">
            <span className="[overflow-wrap:anywhere]">{t(pending.expired ? "email.pendingExpired" : "email.pendingBody", { email: pending.new_email })}</span>
            <span className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" disabled={Boolean(working)} onClick={() => act("resend", accountApi.resendEmailChange, "email.resent")}>
                {working === "resend" && <Spinner data-icon="inline-start" />}
                {t("email.resend")}
              </Button>
              <Button type="button" size="sm" variant="ghost" disabled={Boolean(working)} onClick={() => act("cancel", accountApi.cancelEmailChange, "email.cancelled")}>
                {working === "cancel" && <Spinner data-icon="inline-start" />}
                {t("email.cancel")}
              </Button>
            </span>
          </AlertDescription>
        </Alert>
      )}
      {open && <ChangeDialog adding={!email} twoStep={twoStep} onClose={() => setOpen(false)} onRequested={setPending} />}
    </div>
  )
}
