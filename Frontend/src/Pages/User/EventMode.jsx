import { useEffect, useState } from "react"
import { CircleAlert, History, RotateCw, X } from "lucide-react"
import { toast } from "sonner"
import { AppShell } from "@/components/app/app-shell"
import { EventContacts } from "@/components/app/event/event-contacts"
import { EventForm } from "@/components/app/event/event-form"
import { EventPreview } from "@/components/app/event/event-preview"
import { EventStatus } from "@/components/app/event/event-status"
import { isActive, readEvent, readUsername } from "@/components/app/event/event-utils"
import { useFormatEnd } from "@/components/app/event/use-format-end"
import { useNow } from "@/components/app/event/use-now"
import { PANEL, PageBody } from "@/components/app/page"
import { ProfileWorkspaceHeader } from "@/components/app/profile/profile-workspace"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { useContacts } from "@/data/store"
import { useProfileErrorText, useProfileText } from "@/i18n/use-profile-text"
import { profileSaasApi } from "@/services/saasApi"

const DAY = 864e5

export default function EventMode() {
  const { t } = useProfileText()
  const errorText = useProfileErrorText()
  const formatEnd = useFormatEnd()
  const [contacts] = useContacts()
  const now = useNow(1000)
  const [load, setLoad] = useState({ status: "loading", profile: null })
  const [attempt, setAttempt] = useState(0)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(null)
  const [saving, setSaving] = useState(null)
  const [confirmEnd, setConfirmEnd] = useState(false)

  useEffect(() => {
    let alive = true
    profileSaasApi.get()
      .then((profile) => { if (alive) setLoad({ status: "ready", profile }) })
      .catch(() => { if (alive) setLoad({ status: "error", profile: null }) })
    return () => { alive = false }
  }, [attempt])

  const retry = () => {
    setLoad({ status: "loading", profile: null })
    setAttempt((n) => n + 1)
  }

  const event = readEvent(load.profile)
  const live = isActive(event, now)
  const ended = Boolean(event) && !live
  const showForm = !live || editing
  const username = readUsername() || load.profile?.username || ""

  /** Stores the event (or null to end it) and keeps the local profile in step. */
  const save = async (action, eventMode, done) => {
    setSaving(action)
    try {
      const updated = await profileSaasApi.update({ event_mode: eventMode })
      // Until the server echoes the field back, trust what was sent.
      const stored = updated && typeof updated === "object" && "event_mode" in updated ? updated.event_mode : eventMode
      setLoad((state) => ({ ...state, profile: { ...state.profile, event_mode: stored } }))
      setEditing(false)
      setDraft(null)
      toast.success(done)
      return true
    } catch (err) {
      toast.error(errorText(err, "event.saveFailed"))
      return false
    } finally {
      setSaving(null)
    }
  }

  const submit = (eventMode) =>
    save("save", eventMode, editing && live ? t("event.updated") : t("event.live", { name: eventMode.name }))

  const extend = () => {
    if (!event) return
    const endsAt = new Date(new Date(event.ends_at).getTime() + DAY).toISOString()
    save("extend", { ...event, ends_at: endsAt }, t("event.extended", { when: formatEnd(endsAt) }))
  }

  const endNow = async () => {
    setConfirmEnd(false)
    await save("end", null, t("event.ended"))
  }

  const dismissEnded = () => save("dismiss", null, t("event.cleared"))

  const cancelEdit = () => { setEditing(false); setDraft(null) }

  // The preview follows the form while it is open, otherwise the stored event.
  const previewEvent = showForm ? (draft || event) : event

  return (
    <AppShell title={t("workspace.title")}>
      <PageBody>
        <ProfileWorkspaceHeader unsaved={draft ? t("leave.event") : undefined} description={t("event.description")} />

        {load.status === "loading" ? (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]" aria-busy="true" aria-label={t("event.loading")}>
            <Skeleton className="h-96 rounded-2xl" />
            <Skeleton className="h-72 rounded-2xl" />
          </div>
        ) : load.status === "error" ? (
          <Empty className="border py-16">
            <EmptyHeader>
              <EmptyMedia variant="icon"><CircleAlert /></EmptyMedia>
              <EmptyTitle>{t("event.loadFailedTitle")}</EmptyTitle>
              <EmptyDescription>{t("event.loadFailedBody")}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" className="h-9 rounded-full px-4" onClick={retry}>
                <RotateCw data-icon="inline-start" />
                {t("event.retry")}
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <div className="flex min-w-0 flex-col gap-6">
              {showForm ? (
                <Card className={PANEL}>
                  <CardHeader>
                    <CardTitle className="text-base">
                      {t(live ? "event.form.editTitle" : ended ? "event.form.againTitle" : "event.form.startTitle")}
                    </CardTitle>
                    <CardDescription>{t(live ? "event.form.editDescription" : "event.form.startDescription")}</CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-5">
                    {ended && (
                      <Alert>
                        <History />
                        <AlertTitle>{t("event.endedTitle", { name: event.name })}</AlertTitle>
                        <AlertDescription className="flex flex-col items-start gap-2.5">
                          <span>{t("event.endedBody", { when: formatEnd(event.ends_at) })}</span>
                          <Button type="button" variant="outline" size="sm" disabled={Boolean(saving)} onClick={dismissEnded}>
                            <X data-icon="inline-start" />
                            {t("event.clearEnded")}
                          </Button>
                        </AlertDescription>
                      </Alert>
                    )}
                    <EventForm
                      // Remounts when the stored event changes, so the fields always start from it.
                      key={`${live ? "edit" : "new"}:${event?.name || ""}:${event?.ends_at || ""}`}
                      event={event}
                      editing={live}
                      saving={saving === "save"}
                      onSubmit={submit}
                      onCancel={live ? cancelEdit : undefined}
                      onDraft={setDraft}
                    />
                  </CardContent>
                </Card>
              ) : (
                <EventStatus
                  event={event}
                  now={now}
                  saving={saving}
                  onEnd={() => setConfirmEnd(true)}
                  onExtend={extend}
                  onEdit={() => setEditing(true)}
                />
              )}

              {event && <EventContacts eventName={event.name} contacts={contacts} live={live} />}
            </div>

            <div className="flex min-w-0 flex-col gap-6">
              <EventPreview event={previewEvent} live={live && !editing} username={username} />
            </div>
          </div>
        )}
      </PageBody>

      <AlertDialog open={confirmEnd} onOpenChange={setConfirmEnd}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("event.endDialog.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("event.endDialog.description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("event.endDialog.keep")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={endNow}>{t("event.endNow")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppShell>
  )
}
