import { previewPath } from "@/config/surface-routes"
import { useState } from "react"
import { Eye, PencilLine, Send, Undo2 } from "lucide-react"
import { toast } from "sonner"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { discardDraft, publishDraft, useDraft } from "@/data/draft-store"
import { useShellText } from "@/i18n/use-shell-text"
import { describeChanges, formatEdited, printedDetailKeys } from "./draft-changes"
import { PublishDialog } from "./publish-dialog"

function readAccount() {
  try {
    const user = JSON.parse(localStorage.getItem("user") || "null")
    const role = String(user?.role || localStorage.getItem("userRole") || "").toUpperCase()
    return { username: user?.username || "", admin: role === "ADMIN" }
  } catch {
    return { username: "", admin: false }
  }
}

/**
 * Shown under the top bar on every signed-in page while a draft exists.
 * Admin accounts have no public profile to draft, so it never loads for them.
 */
export function DraftBar() {
  const [account] = useState(readAccount)
  if (account.admin) return null
  return <OwnerDraftBar username={account.username} />
}

function OwnerDraftBar({ username }) {
  const { profile, draft, draftUpdatedAt } = useDraft()
  const [publishOpen, setPublishOpen] = useState(false)
  const [discardOpen, setDiscardOpen] = useState(false)
  const [busy, setBusy] = useState("")
  const { t, errorText } = useShellText()

  if (!draft) return null

  const changes = describeChanges(profile, draft)
  const count = changes.length
  const edited = formatEdited(draftUpdatedAt)
  // One whole sentence per case: Nepali puts the count and the date in different places.
  const waitingKey = count === 1
    ? (edited ? "draft.waitingOneEdited" : "draft.waitingOne")
    : (edited ? "draft.waitingManyEdited" : "draft.waitingMany")

  const publish = async () => {
    setBusy("publish")
    try {
      await publishDraft()
      setPublishOpen(false)
      toast.success(t("draft.publishedTitle"))
    } catch (err) {
      toast.error(errorText(err, "draft.publishFailed"))
    } finally {
      setBusy("")
    }
  }

  const discard = async () => {
    setBusy("discard")
    try {
      await discardDraft()
      toast.success(t("draft.discardedTitle"))
    } catch (err) {
      toast.error(errorText(err, "draft.discardFailed"))
    } finally {
      setBusy("")
    }
  }

  return (
    <>
      <section aria-label={t("draft.aria")} className="border-b bg-muted/50 px-4 py-3 sm:px-6 lg:px-10">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-3 md:flex-row md:items-center md:justify-between md:gap-6">
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-signal/15 text-signal" aria-hidden="true">
              <PencilLine className="size-4" />
            </span>
            <div className="flex min-w-0 flex-col gap-0.5">
              <p className="text-sm font-medium">{t("draft.title")}</p>
              <p className="text-sm text-pretty text-muted-foreground tabular-nums">{t(waitingKey, { count, edited })}</p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {username && (
              <Button asChild variant="outline" className="h-9 rounded-full px-4">
                <a href={previewPath(username)} target="_blank" rel="noreferrer">
                  <Eye data-icon="inline-start" />
                  {t("draft.preview")}
                </a>
              </Button>
            )}
            <Button type="button" variant="ghost" className="h-9 rounded-full px-4" onClick={() => setDiscardOpen(true)} disabled={Boolean(busy)}>
              {busy === "discard" ? <Spinner data-icon="inline-start" /> : <Undo2 data-icon="inline-start" />}
              {t("draft.discard")}
            </Button>
            <Button type="button" className="h-9 rounded-full px-4" onClick={() => setPublishOpen(true)} disabled={Boolean(busy)}>
              <Send data-icon="inline-start" />
              {t("draft.publish")}
            </Button>
          </div>
        </div>
      </section>

      <PublishDialog
        open={publishOpen}
        onOpenChange={setPublishOpen}
        changes={changes}
        printed={printedDetailKeys(draft).map((key) => t(key))}
        publishing={busy === "publish"}
        onPublish={publish}
      />

      <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}>
        <AlertDialogContent className="font-sans">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("draft.discardTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {count === 1 ? t("draft.discardBodyOne") : t("draft.discardBodyMany", { count })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("draft.keep")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={discard}>{t("draft.discardConfirm")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
