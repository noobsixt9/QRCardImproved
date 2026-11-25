import { useCallback, useEffect, useRef, useState } from "react"
import { useLocation } from "react-router-dom"
import { CircleAlert, RotateCw } from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { adminNotificationsApi } from "@/services/saasApi"
import { ADMIN_NOTIFICATION_KINDS, DEFAULT_ADMIN_NOTIFICATION_PREFERENCES, readAdminNotificationPreferences } from "./admin-notifications"

/** The part of the Settings address the bell's "Notification Settings" link names. */
const SECTION_ID = "notifications"

/**
 * Which kinds of work the admin panel's bell tells this admin about: one switch per kind,
 * saved to their own account as soon as a switch is moved. Other admins keep their own.
 */
export function AdminNotificationsCard() {
  const [status, setStatus] = useState("loading") // loading | ready | error
  const [preferences, setPreferences] = useState(DEFAULT_ADMIN_NOTIFICATION_PREFERENCES)
  const [saving, setSaving] = useState([])
  const card = useRef(null)
  const { hash } = useLocation()

  const load = useCallback(() => adminNotificationsApi.getPreferences()
    .then((data) => {
      setPreferences(readAdminNotificationPreferences(data?.preferences))
      setStatus("ready")
    })
    .catch(() => setStatus("error")), [])

  useEffect(() => {
    load()
  }, [load])

  // Opened from the bell (…/settings#notifications): bring this card into view.
  useEffect(() => {
    if (hash === `#${SECTION_ID}`) card.current?.scrollIntoView({ block: "start" })
  }, [hash])

  const retry = () => {
    setStatus("loading")
    load()
  }

  const toggle = async (kind, next) => {
    if (saving.includes(kind.key)) return
    setSaving((keys) => [...keys, kind.key])
    setPreferences((current) => ({ ...current, [kind.key]: next }))
    try {
      const data = await adminNotificationsApi.updatePreferences({ [kind.key]: next })
      // Only this switch is taken from the answer, so another one still being saved keeps its place.
      const saved = data?.preferences?.[kind.key]
      if (typeof saved === "boolean") setPreferences((current) => ({ ...current, [kind.key]: saved }))
      toast.success(`${kind.title}: notifications turned ${next ? "on" : "off"}.`)
    } catch (err) {
      setPreferences((current) => ({ ...current, [kind.key]: !next }))
      toast.error(err?.message || "The change could not be saved. Try again.")
    } finally {
      setSaving((keys) => keys.filter((key) => key !== kind.key))
    }
  }

  return (
    <Card ref={card} id={SECTION_ID} className={`${PANEL} scroll-mt-20`}>
      <CardHeader>
        <CardTitle className="text-xl tracking-tight">Notifications</CardTitle>
        <CardDescription>Applies to your account only.</CardDescription>
      </CardHeader>
      <CardContent>
        {status === "error" ? (
          <Alert variant="destructive">
            <CircleAlert aria-hidden="true" />
            <AlertTitle>Your Notification Choices Did Not Load</AlertTitle>
            <AlertDescription>
              <p>Nothing was changed. Check your connection and try again.</p>
              <Button type="button" variant="outline" size="sm" className="mt-1 rounded-full" onClick={retry}>
                <RotateCw data-icon="inline-start" />
                Try Again
              </Button>
            </AlertDescription>
          </Alert>
        ) : (
          <FieldGroup aria-busy={status === "loading"}>
            {ADMIN_NOTIFICATION_KINDS.map((kind) => (
              <Field key={kind.key} orientation="horizontal">
                <FieldContent>
                  <FieldLabel htmlFor={`admin-notify-${kind.key}`}>{kind.title}</FieldLabel>
                  {kind.description && <FieldDescription>{kind.description}</FieldDescription>}
                </FieldContent>
                {status === "loading" ? (
                  <Skeleton className="h-5 w-9 shrink-0 rounded-full" />
                ) : (
                  <Switch
                    id={`admin-notify-${kind.key}`}
                    checked={preferences[kind.key] === true}
                    disabled={saving.includes(kind.key)}
                    onCheckedChange={(next) => toggle(kind, next)}
                  />
                )}
              </Field>
            ))}
          </FieldGroup>
        )}
      </CardContent>
    </Card>
  )
}
