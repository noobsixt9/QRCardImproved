import { BookmarkPlus } from "lucide-react"
import { SurfaceLink } from "@/components/surface/surface-link"
import { Button } from "@/components/ui/button"
import { useQueueText } from "@/i18n/use-queue-text"

/**
 * "Save to My QRCard" on a public profile. The public page cannot see who is signed in (in
 * split mode it is on another address than the app), so this is only a link: the app's
 * /save-card/<username> page signs the visitor in when needed and does the saving.
 */
export function SaveCardButton({ username, tone = {}, className }) {
  const { t, fontStyle } = useQueueText()
  return (
    <Button variant="secondary" size="lg" className={className} style={{ ...tone.secondaryButton, ...fontStyle }} asChild>
      <SurfaceLink surface="app" to={`/save-card/${encodeURIComponent(username)}`}>
        <BookmarkPlus data-icon="inline-start" />
        {t("save.button")}
      </SurfaceLink>
    </Button>
  )
}
