import { useEffect, useState } from "react"
import { MonitorSmartphone } from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { useSessionText } from "@/i18n/use-session-text"
import { usePhoneText } from "@/i18n/use-phone-text"
import { replaceToken } from "@/lib/session"
import { sessionApi } from "@/services/saasApi"

/**
 * "Password last changed: <date>", or why there is no date. `changedAt` overrides what the
 * server said when the page loaded (the password was changed on this page since).
 */
export function PasswordLastChanged({ changedAt, className }) {
  const { t, isNepali, containerProps } = useSessionText()
  const { t: phoneText } = usePhoneText()
  const [account, setAccount] = useState(null)

  useEffect(() => {
    let live = true
    sessionApi.me().then((data) => { if (live) setAccount(data || {}) }).catch(() => { if (live) setAccount({}) })
    return () => { live = false }
  }, [])

  if (!account) return <Skeleton className="h-4 w-56" />
  const when = changedAt || account.password_changed_at
  let text = ""
  // No password: a Google account, or (with no email address) one that signs in with an SMS code.
  if (account.has_password === false) text = account.email === null && account.phone ? phoneText("password.none") : t("password.googleOnly")
  else if (when) {
    const date = new Date(when).toLocaleDateString(isNepali ? "ne-u-nu-latn" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kathmandu" })
    text = t("password.lastChanged", { date })
  } else if (account.has_password) text = t("password.neverChanged")
  if (!text) return null
  return <p {...containerProps()} className={className || "text-sm text-pretty text-muted-foreground"}>{text}</p>
}

/**
 * Settings → Security: signs out every OTHER device of the account. The server ends every
 * session (raises the account's token version) and answers with a replacement token for this
 * device, which is stored before anything else is requested.
 */
export function SignedInDevicesCard() {
  const { t, containerProps, toastOptions } = useSessionText()
  const [confirming, setConfirming] = useState(false)
  const [working, setWorking] = useState(false)

  const signOutOthers = async () => {
    if (working) return
    setWorking(true)
    try {
      const result = await sessionApi.signOutOtherDevices()
      // Without the replacement this device's own session has ended too; the next request
      // says so and the sign-in page opens.
      replaceToken(result?.token)
      setConfirming(false)
      toast.success(t("devices.done"), toastOptions)
    } catch {
      toast.error(t("devices.failed"), toastOptions)
    } finally {
      setWorking(false)
    }
  }

  return (
    <Card className={PANEL} {...containerProps()}>
      <CardHeader>
        <CardTitle className="text-base">{t("devices.title")}</CardTitle>
        <CardDescription>{t("devices.description")}</CardDescription>
      </CardHeader>
      <CardFooter className="justify-end">
        <Button type="button" variant="outline" className="h-9 w-full rounded-full px-4 sm:w-auto" onClick={() => setConfirming(true)}>
          <MonitorSmartphone data-icon="inline-start" />
          {t("devices.signOutOthers")}
        </Button>
      </CardFooter>

      <AlertDialog open={confirming} onOpenChange={(open) => { if (!working) setConfirming(open) }}>
        <AlertDialogContent className="font-sans" {...containerProps()}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("devices.confirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("devices.confirmBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel type="button" disabled={working}>{t("devices.cancel")}</AlertDialogCancel>
            <Button type="button" variant="destructive" disabled={working} onClick={signOutOthers}>
              {working && <Spinner data-icon="inline-start" />}
              {working ? t("devices.working") : t("devices.confirm")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}
