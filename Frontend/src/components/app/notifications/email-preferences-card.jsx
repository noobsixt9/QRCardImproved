import { useEffect, useState } from "react"
import { toast } from "sonner"
import { CircleAlert, MailX } from "lucide-react"
import { PANEL } from "@/components/app/page"
import { SettingList, SettingRow } from "@/components/app/account/setting-row"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { useShellText } from "@/i18n/use-shell-text"
import { notificationsApi } from "@/services/saasApi"
import { DEFAULT_EMAIL_PREFERENCES, EMAIL_KINDS } from "./notification-utils"

/**
 * Which notifications are also emailed, one switch per kind, saved to the account as soon
 * as a switch is moved. The bell itself is always on and has no switch.
 */
export function EmailPreferencesCard() {
  const { t, errorText } = useShellText()
  const [status, setStatus] = useState("loading") // loading | ready | error
  const [preferences, setPreferences] = useState(DEFAULT_EMAIL_PREFERENCES)
  const [emailConfigured, setEmailConfigured] = useState(true)
  const [saving, setSaving] = useState([])

  useEffect(() => {
    let alive = true
    notificationsApi.getPreferences()
      .then((data) => {
        if (!alive) return
        setPreferences({ ...DEFAULT_EMAIL_PREFERENCES, ...(data?.preferences || {}) })
        setEmailConfigured(data?.email_configured !== false)
        setStatus("ready")
      })
      .catch(() => { if (alive) setStatus("error") })
    return () => { alive = false }
  }, [])

  const toggle = async (kind, next) => {
    if (saving.includes(kind.key)) return
    setSaving((keys) => [...keys, kind.key])
    setPreferences((current) => ({ ...current, [kind.key]: next }))
    try {
      const data = await notificationsApi.updatePreferences({ [kind.key]: next })
      // Only this switch is taken from the answer, so another one still being saved keeps its place.
      const saved = data?.preferences?.[kind.key]
      if (typeof saved === "boolean") setPreferences((current) => ({ ...current, [kind.key]: saved }))
      toast.success(t(next ? "email.turnedOn" : "email.turnedOff", { kind: t(kind.titleKey) }))
    } catch (err) {
      setPreferences((current) => ({ ...current, [kind.key]: !next }))
      toast.error(errorText(err, "email.saveFailed"))
    } finally {
      setSaving((keys) => keys.filter((key) => key !== kind.key))
    }
  }

  return (
    <Card className={PANEL}>
      <CardHeader>
        <CardTitle className="text-base">{t("email.title")}</CardTitle>
        <CardDescription>{t("email.description")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {status === "ready" && !emailConfigured && (
          <Alert>
            <MailX />
            <AlertTitle>{t("email.offTitle")}</AlertTitle>
            <AlertDescription>{t("email.offBody")}</AlertDescription>
          </Alert>
        )}
        {status === "error" ? (
          <p className="flex items-start gap-2 text-sm text-destructive">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {t("email.loadFailed")}
          </p>
        ) : (
          <SettingList>
            {EMAIL_KINDS.map((kind) => (
              <SettingRow key={kind.key} title={t(kind.titleKey)} htmlFor={`s-email-${kind.key}`} description={kind.descriptionKey ? t(kind.descriptionKey) : undefined}>
                {status === "loading" ? (
                  <Skeleton className="h-5 w-9 rounded-full" />
                ) : (
                  <Switch
                    id={`s-email-${kind.key}`}
                    checked={preferences[kind.key] === true}
                    disabled={saving.includes(kind.key)}
                    onCheckedChange={(next) => toggle(kind, next)}
                  />
                )}
              </SettingRow>
            ))}
          </SettingList>
        )}
      </CardContent>
    </Card>
  )
}
