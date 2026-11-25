import { CircleDot } from "lucide-react"
import { PANEL } from "@/components/app/page"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"
import { useProfileText } from "@/i18n/use-profile-text"

/**
 * One independently saved part of an editor: a panel that is also a form.
 * Saving puts the section in the draft; it reaches the public page on publish.
 * `dirty` shows the "Unsaved Changes" marker; it never triggers a save.
 * `pending` marks a section whose saved changes are still waiting to be published.
 * `note` is an optional short line beside the save button. `saveLabel` defaults to "Save Draft".
 */
export function EditorSection({ id, title, description, dirty = false, pending = false, saving = false, saveLabel, note, onSubmit, children }) {
  const { t } = useProfileText()
  return (
    <Card id={id} className={`${PANEL} scroll-mt-20`}>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
        {(dirty || pending) && (
          <CardAction>
            {dirty ? (
              <Badge variant="outline" className="gap-1.5">
                <CircleDot data-icon="inline-start" className="text-signal" />
                {t("section.unsaved")}
              </Badge>
            ) : (
              <Badge variant="secondary">{t("section.inDraft")}</Badge>
            )}
          </CardAction>
        )}
      </CardHeader>
      <form onSubmit={onSubmit} className="flex flex-col gap-5">
        <CardContent>{children}</CardContent>
        <CardFooter className="flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center">
          {note && <p className="text-sm text-pretty text-muted-foreground">{note}</p>}
          <Button type="submit" className="h-9 shrink-0 rounded-full px-4 sm:ml-auto" disabled={saving}>
            {saving && <Spinner data-icon="inline-start" />}
            {saving ? t("section.saving") : saveLabel || t("section.saveDraft")}
          </Button>
        </CardFooter>
      </form>
    </Card>
  )
}
