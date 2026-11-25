import { useEffect, useState } from "react"
import { toast } from "sonner"
import { SettingRow } from "@/components/app/account/setting-row"
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { FieldGroup } from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { usePhoneText } from "@/i18n/use-phone-text"
import { phoneAuthApi, sessionApi } from "@/services/saasApi"
import { PhoneCodeStep } from "./phone-code-step"
import { describeError, formatPhone, maskPhone } from "./phone-format"
import { PhoneNumberField } from "./phone-number-field"
import { rememberAccountPhone } from "./phone-session"
import { usePhoneCodeFlow } from "./use-phone-code-flow"

/** The dialog that adds or changes the number: the new number, then the code sent to it. */
function NumberDialog({ changing, onClose, onSaved }) {
  const { t, containerProps, toastOptions } = usePhoneText()
  const flow = usePhoneCodeFlow({
    request: (phone) => phoneAuthApi.requestLink(phone),
    verify: (phone, code) => phoneAuthApi.verifyLink(phone, code),
    onDone: (data) => {
      toast.success(t(data?.change === "changed" ? "dialog.changed" : "dialog.added"), toastOptions)
      onSaved(data?.phone || null)
    },
  })

  const onSubmit = (e) => {
    e.preventDefault()
    // This dialog is opened from inside the settings page's own form: keep the submit here.
    e.stopPropagation()
    if (flow.step === "number") flow.sendCode()
    else flow.submitCode()
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !flow.busy) onClose() }}>
      <DialogContent className="font-sans sm:max-w-md" {...containerProps()}>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{t(changing ? "dialog.changeTitle" : "dialog.addTitle")}</DialogTitle>
            <DialogDescription>{t("dialog.numberDescription")}</DialogDescription>
          </DialogHeader>
          <FieldGroup>
            {flow.step === "number" ? (
              <>
                <PhoneNumberField
                  id="settings-phone"
                  autoFocus
                  value={flow.national}
                  onChange={flow.setNational}
                  error={flow.numberError}
                  disabled={flow.busy}
                />
                {flow.formError && (
                  <Alert variant="destructive" aria-live="polite">
                    <AlertDescription>{flow.formError}</AlertDescription>
                  </Alert>
                )}
              </>
            ) : (
              <PhoneCodeStep
                id="settings-phone-code"
                phone={flow.phone}
                value={flow.code}
                onChange={flow.setCode}
                error={flow.codeError}
                notice={flow.notice}
                busy={flow.busy}
                resending={flow.resending}
                resendIn={flow.resendIn}
                onResend={flow.resend}
                onChangeNumber={flow.changeNumber}
                devNote={flow.devNote}
                submitLabel={t("dialog.verify")}
                busyLabel={t("dialog.verifying")}
              />
            )}
          </FieldGroup>
          {flow.step === "number" && (
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose} disabled={flow.busy}>{t("dialog.cancel")}</Button>
              <Button type="submit" disabled={flow.busy}>
                {flow.busy && <Spinner data-icon="inline-start" />}
                {flow.busy ? t("dialog.sending") : t("dialog.send")}
              </Button>
            </DialogFooter>
          )}
        </form>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Settings → Account: the "Mobile Number" row. Shows the verified number with its middle
 * hidden, and adds, changes or removes it. Removing is not offered to an account whose
 * number is its only way to sign in (no email address): the server refuses that too.
 */
export function MobileNumberRow() {
  const { t, containerProps, toastOptions } = usePhoneText()
  const [account, setAccount] = useState(null) // null: loading · false: could not be loaded
  const [dialog, setDialog] = useState(null) // null | "number" | "remove"
  const [removing, setRemoving] = useState(false)
  const [removeError, setRemoveError] = useState("")

  useEffect(() => {
    let live = true
    sessionApi.me()
      .then((me) => { if (live) setAccount({ phone: me?.phone || null, hasEmail: Boolean(me?.email) }) })
      .catch(() => { if (live) setAccount(false) })
    return () => { live = false }
  }, [])

  const saved = (phone) => {
    rememberAccountPhone(phone)
    setAccount((current) => ({ ...(current || { hasEmail: false }), phone }))
    setDialog(null)
  }

  const remove = async (e) => {
    e.preventDefault()
    e.stopPropagation()
    setRemoveError("")
    setRemoving(true)
    try {
      await phoneAuthApi.remove()
      toast.success(t("remove.done"), toastOptions)
      saved(null)
    } catch (error) {
      const described = describeError(error)
      setRemoveError(described.key ? t(described.key, described.vars) : described.message)
    } finally {
      setRemoving(false)
    }
  }

  const phone = account ? account.phone : null
  const canRemove = Boolean(account && account.phone && account.hasEmail)

  return (
    // One child of the settings list: the list draws the line above it, this keeps the row's own spacing.
    <div {...containerProps()} className="py-4">
      <SettingRow
        className="py-0"
        title={t("settings.title")}
        description={account === false ? t("settings.loadFailed") : phone ? undefined : t("settings.descriptionNone")}
        badge={phone ? <Badge variant="secondary">{t("settings.verified")}</Badge> : undefined}
      >
        {account === null ? (
          <Skeleton className="h-9 w-40" />
        ) : account === false ? null : (
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm tabular-nums" title={phone ? formatPhone(phone) : undefined}>
              {phone ? maskPhone(phone) : <span className="font-sans text-muted-foreground">{t("settings.none")}</span>}
            </span>
            <Button type="button" variant="outline" className="h-9 rounded-full px-4" onClick={() => setDialog("number")}>
              {t(phone ? "settings.change" : "settings.add")}
            </Button>
            {phone && (canRemove ? (
              <Button type="button" variant="ghost" className="h-9 rounded-full px-4 text-destructive" onClick={() => { setRemoveError(""); setDialog("remove") }}>
                {t("settings.remove")}
              </Button>
            ) : (
              <Tooltip>
                <TooltipTrigger asChild>
                  {/* aria-disabled, not disabled: a disabled button cannot show why. */}
                  <Button type="button" variant="ghost" className="h-9 rounded-full px-4 text-muted-foreground" aria-disabled="true" onClick={(e) => e.preventDefault()}>
                    {t("settings.remove")}
                  </Button>
                </TooltipTrigger>
                <TooltipContent className="max-w-60 text-pretty">{t("remove.blockedTooltip")}</TooltipContent>
              </Tooltip>
            ))}
          </div>
        )}
      </SettingRow>

      {dialog === "number" && <NumberDialog changing={Boolean(phone)} onClose={() => setDialog(null)} onSaved={saved} />}

      <AlertDialog open={dialog === "remove"} onOpenChange={(open) => { if (!open && !removing) setDialog(null) }}>
        <AlertDialogContent className="font-sans" {...containerProps()}>
          <form onSubmit={remove} className="flex flex-col gap-4" noValidate>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("remove.title")}</AlertDialogTitle>
              <AlertDialogDescription>{t("remove.description", { phone: maskPhone(phone) })}</AlertDialogDescription>
            </AlertDialogHeader>
            {removeError && (
              <Alert variant="destructive" aria-live="polite">
                <AlertDescription>{removeError}</AlertDescription>
              </Alert>
            )}
            <AlertDialogFooter>
              <AlertDialogCancel type="button" disabled={removing}>{t("dialog.cancel")}</AlertDialogCancel>
              <Button type="submit" variant="destructive" disabled={removing}>
                {removing && <Spinner data-icon="inline-start" />}
                {removing ? t("remove.removing") : t("remove.confirm")}
              </Button>
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
