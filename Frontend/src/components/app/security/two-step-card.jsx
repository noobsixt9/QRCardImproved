import { useEffect, useState } from "react"
import QRCode from "qrcode"
import { Copy, ShieldAlert, ShieldCheck } from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import { SettingList, SettingRow } from "@/components/app/account/setting-row"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { useAccountText } from "@/i18n/use-account-text"
import { digitsOnly, formatSecret, isCodeReady } from "@/lib/account-security"
import { replaceToken } from "@/lib/session"
import { accountApi } from "@/services/saasApi"
import { describeAccountError } from "./describe-error"
import { ProofError, ProofFields } from "./proof-fields"
import { RecoveryCodes } from "./recovery-codes"

const stop = (e) => { e.preventDefault(); e.stopPropagation() }

/** Password → QR code and key → a code from the app → the recovery codes, once. */
function SetupDialog({ account, onClose, onEnabled }) {
  const { t, containerProps, toastOptions } = useAccountText()
  const [step, setStep] = useState("password") // password | scan | codes
  const [password, setPassword] = useState("")
  const [setup, setSetup] = useState(null) // { secret, otpauth_uri, account } kept in memory only
  const [qr, setQr] = useState("")
  const [code, setCode] = useState("")
  const [recovery, setRecovery] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const start = async (e) => {
    stop(e)
    if (!password || busy) return
    setBusy(true); setError("")
    try {
      const data = await accountApi.twoStepSetup(password)
      // Drawn here, in the page: the secret goes to no image service and into no address.
      setQr(await QRCode.toDataURL(data.otpauth_uri, { margin: 1, width: 220, errorCorrectionLevel: "M" }))
      setSetup(data)
      setPassword("")
      setStep("scan")
    } catch (err) {
      setError(describeAccountError(err, t))
    } finally { setBusy(false) }
  }

  const finish = async (e) => {
    stop(e)
    if (code.length !== 6 || busy) return
    setBusy(true); setError("")
    try {
      const data = await accountApi.twoStepEnable(code)
      // Every other session has just ended; this device carries on with the new token.
      replaceToken(data.token)
      setRecovery(data.recovery_codes || [])
      setSetup(null); setQr("")
      setStep("codes")
      toast.success(t("setup.done"), toastOptions)
      onEnabled()
    } catch (err) {
      setCode("")
      setError(describeAccountError(err, t))
    } finally { setBusy(false) }
  }

  const copyKey = async () => {
    try { await navigator.clipboard.writeText(setup.secret); toast.success(t("setup.keyCopied"), toastOptions) } catch { /* shown on screen */ }
  }

  return (
    // The recovery codes are shown once: the dialog closes only with its own button there.
    <Dialog open onOpenChange={(open) => { if (!open && !busy && step !== "codes") onClose() }}>
      <DialogContent className="font-sans sm:max-w-md" {...containerProps()}>
        {step === "password" && (
          <form onSubmit={start} noValidate className="flex flex-col gap-5">
            <DialogHeader>
              <DialogTitle>{t("setup.title")}</DialogTitle>
              <DialogDescription className="sr-only">{t("setup.passwordStep")}</DialogDescription>
            </DialogHeader>
            <FieldGroup>
              <ProofFields idPrefix="two-step-setup" password={password} onPassword={setPassword} disabled={busy} autoFocus />
              <ProofError message={error} />
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose} disabled={busy}>{t("proof.cancel")}</Button>
              <Button type="submit" disabled={busy || !password}>
                {busy && <Spinner data-icon="inline-start" />}
                {t("setup.continue")}
              </Button>
            </DialogFooter>
          </form>
        )}

        {step === "scan" && setup && (
          <form onSubmit={finish} noValidate className="flex flex-col gap-5">
            <DialogHeader>
              <DialogTitle>{t("setup.scanTitle")}</DialogTitle>
              <DialogDescription>{t("setup.scanBody")}</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col items-center gap-3">
              <img src={qr} alt={t("setup.qrAlt")} width={220} height={220} className="rounded-xl bg-white p-2" />
              <p className="text-center text-sm text-pretty text-muted-foreground">{t("setup.manual")}</p>
              <code className="rounded-lg bg-muted px-3 py-2 text-center font-mono text-sm break-all" lang="en" translate="no">{formatSecret(setup.secret)}</code>
              <Button type="button" variant="ghost" size="sm" onClick={copyKey}>
                <Copy data-icon="inline-start" />
                {t("setup.copyKey")}
              </Button>
            </div>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="two-step-setup-code">{t("setup.codeLabel")}</FieldLabel>
                <Input
                  id="two-step-setup-code"
                  className="h-11 text-center font-mono text-lg tracking-[0.4em]"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  lang="en"
                  autoFocus
                  value={code}
                  disabled={busy}
                  onChange={(e) => setCode(digitsOnly(e.target.value))}
                />
              </Field>
              <ProofError message={error} />
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose} disabled={busy}>{t("proof.cancel")}</Button>
              <Button type="submit" disabled={busy || code.length !== 6}>
                {busy && <Spinner data-icon="inline-start" />}
                {t("setup.finish")}
              </Button>
            </DialogFooter>
          </form>
        )}

        {step === "codes" && (
          <div className="flex flex-col gap-5">
            <DialogHeader>
              <DialogTitle>{t("recovery.title")}</DialogTitle>
              <DialogDescription>{t("recovery.body")}</DialogDescription>
            </DialogHeader>
            <RecoveryCodes codes={recovery} account={account} />
            <DialogFooter>
              <Button type="button" onClick={onClose}>{t("recovery.saved")}</Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** Turning it off, or making new recovery codes: the password and a code. */
function ProofDialog({ mode, account, onClose, onDone }) {
  const { t, containerProps, toastOptions } = useAccountText()
  const [password, setPassword] = useState("")
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [recovery, setRecovery] = useState(null)
  const disabling = mode === "disable"

  const submit = async (e) => {
    stop(e)
    if (busy || !password || !isCodeReady(code)) return
    setBusy(true); setError("")
    try {
      if (disabling) {
        const data = await accountApi.twoStepDisable({ password, code })
        replaceToken(data.token)
        toast.success(t("disable.done"), toastOptions)
        onDone()
        onClose()
      } else {
        const data = await accountApi.recoveryCodes({ password, code })
        setRecovery(data.recovery_codes || [])
        onDone()
      }
    } catch (err) {
      setCode("")
      setError(describeAccountError(err, t))
    } finally { setBusy(false) }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy && !recovery) onClose() }}>
      <DialogContent className="font-sans sm:max-w-md" {...containerProps()}>
        {recovery ? (
          <div className="flex flex-col gap-5">
            <DialogHeader>
              <DialogTitle>{t("recovery.title")}</DialogTitle>
              <DialogDescription>{t("recovery.body")}</DialogDescription>
            </DialogHeader>
            <RecoveryCodes codes={recovery} account={account} />
            <DialogFooter>
              <Button type="button" onClick={onClose}>{t("recovery.saved")}</Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="flex flex-col gap-5">
            <DialogHeader>
              <DialogTitle>{t(disabling ? "disable.title" : "recovery.regenerateTitle")}</DialogTitle>
              <DialogDescription>{t(disabling ? "disable.body" : "recovery.regenerateBody")}</DialogDescription>
            </DialogHeader>
            <FieldGroup>
              <ProofFields idPrefix={`two-step-${mode}`} password={password} onPassword={setPassword} code={code} onCode={setCode} needCode disabled={busy} autoFocus />
              <ProofError message={error} />
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose} disabled={busy}>{t("proof.cancel")}</Button>
              <Button type="submit" variant={disabling ? "destructive" : "default"} disabled={busy || !password || !isCodeReady(code)}>
                {busy && <Spinner data-icon="inline-start" />}
                {t(disabling ? "disable.submit" : "recovery.regenerateSubmit")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

/**
 * Settings → Security: two-step sign-in. Shows whether it is on, turns it on (password, QR
 * code, a code, recovery codes shown once) and off (password and a code), and makes new
 * recovery codes. Used on the customer's Settings page and on the admin panel's.
 */
export function TwoStepCard({ account = "" }) {
  const { t, lang, containerProps } = useAccountText()
  const [status, setStatus] = useState(null) // null: loading · false: could not be loaded
  const [dialog, setDialog] = useState(null) // null | "setup" | "disable" | "regenerate"
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let live = true
    accountApi.twoStep()
      .then((data) => { if (live) setStatus(data) })
      .catch(() => { if (live) setStatus(false) })
    return () => { live = false }
  }, [reload])

  const refresh = () => setReload((n) => n + 1)
  const enabled = Boolean(status && status.enabled)
  const since = enabled && status.enabled_at ? new Date(status.enabled_at).toLocaleDateString(lang === "ne" ? "ne-NP" : "en-GB", { year: "numeric", month: "short", day: "numeric" }) : ""
  const left = status ? status.recovery_codes_left : 0
  const leftText = left === 0 ? t("recovery.leftNone") : left === 1 ? t("recovery.leftOne") : t("recovery.left", { count: left })

  return (
    <Card className={PANEL} {...containerProps()}>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {t("twoStep.title")}
          {status && <Badge variant={enabled ? "secondary" : "outline"}>{t(enabled ? "twoStep.on" : "twoStep.off")}</Badge>}
        </CardTitle>
        <CardDescription>{t("twoStep.description")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {status === null && <Skeleton className="h-16 rounded-xl" />}
        {status === false && <p className="text-sm text-destructive">{t("twoStep.loadFailed")}</p>}

        {status && !enabled && (status.required || status.recommended) && (
          <Alert variant={status.required ? "destructive" : "default"}>
            <ShieldAlert />
            <AlertDescription>{t(status.required ? "twoStep.adminRequired" : "twoStep.adminRecommended")}</AlertDescription>
          </Alert>
        )}

        {status && (
          <SettingList>
            <SettingRow
              title={t("twoStep.title")}
              description={enabled ? t("twoStep.onSince", { date: since }) : status.has_password ? undefined : t("twoStep.noPassword")}
            >
              {enabled ? (
                <Button type="button" variant="outline" className="h-9 rounded-full px-4" onClick={() => setDialog("disable")}>{t("twoStep.turnOff")}</Button>
              ) : (
                <Button type="button" className="h-9 rounded-full px-4" disabled={!status.has_password} onClick={() => setDialog("setup")}>
                  <ShieldCheck data-icon="inline-start" />
                  {t("twoStep.turnOn")}
                </Button>
              )}
            </SettingRow>
            {enabled && (
              <SettingRow title={t("recovery.rowTitle")} description={t("recovery.rowDescription")} badge={<Badge variant={left > 2 ? "outline" : "destructive"}>{leftText}</Badge>}>
                <Button type="button" variant="outline" className="h-9 rounded-full px-4" onClick={() => setDialog("regenerate")}>{t("recovery.regenerate")}</Button>
              </SettingRow>
            )}
          </SettingList>
        )}
      </CardContent>

      {dialog === "setup" && <SetupDialog account={account} onClose={() => setDialog(null)} onEnabled={refresh} />}
      {(dialog === "disable" || dialog === "regenerate") && (
        <ProofDialog mode={dialog} account={account} onClose={() => setDialog(null)} onDone={refresh} />
      )}
    </Card>
  )
}
