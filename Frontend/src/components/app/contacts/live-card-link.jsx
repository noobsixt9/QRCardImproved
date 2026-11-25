import { ExternalLink } from "lucide-react"
import { SurfaceLink } from "@/components/surface/surface-link"
import { Button } from "@/components/ui/button"
import { useQueueText } from "@/i18n/use-queue-text"

/**
 * "View Live Card" for a contact that was saved with "Save to My QRCard": opens that person's
 * public profile as it is today. Renders nothing for any other contact, or when the card's
 * account is gone. `compact` is the small form used inside the contacts table.
 */
export function LiveCardLink({ contact, compact = false, className }) {
  const { t } = useQueueText()
  if (!contact?.savedCard || !contact.savedUsername) return null
  return (
    <Button variant={compact ? "link" : "outline"} size="sm" className={compact ? `h-auto p-0 text-xs ${className || ""}` : className} asChild>
      <SurfaceLink
        surface="site"
        to={`/u/${encodeURIComponent(contact.savedUsername)}`}
        target="_blank"
        rel="noreferrer"
        aria-label={t("save.viewLiveAria", { name: contact.name })}
        onClick={(event) => event.stopPropagation()}
      >
        <ExternalLink data-icon="inline-start" />
        {t("save.viewLive")}
      </SurfaceLink>
    </Button>
  )
}
