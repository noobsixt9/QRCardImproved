import { OwnProfileLink } from "@/components/surface/own-profile-link"
import { CalendarClock, ExternalLink } from "lucide-react"
import { PANEL } from "@/components/app/page"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { useProfileText } from "@/i18n/use-profile-text"
import { usePublicText } from "@/i18n/use-public-text"

/**
 * A rough picture of the event banner at the top of the public profile.
 * `event` is { name, label, url }; any of them may still be empty while typing.
 */
export function EventPreview({ event, username }) {
  const { t } = useProfileText()
  // The default button label is the public page's own text.
  const { t: pt } = usePublicText()
  const name = event?.name?.trim() || t("event.preview.namePlaceholder")
  const label = event?.label?.trim() || pt("event.openLink")
  const hasLink = Boolean(event?.url?.trim())

  return (
    <Card className={PANEL}>
      <CardHeader>
        <CardTitle className="text-base">{t("event.preview.title")}</CardTitle>
      </CardHeader>
      <CardContent>
        {/* A cut-off phone screen: the banner, then placeholder bars for the rest of the profile. */}
        <div className="mx-auto flex w-full max-w-64 flex-col gap-3 rounded-t-3xl border border-b-0 bg-muted/40 px-3 pt-4" aria-hidden="true">
          <div className="flex flex-col gap-2.5 rounded-2xl border bg-card p-3 shadow-xs">
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-signal">
              <CalendarClock className="size-3.5" />
              {t("event.preview.happening")}
            </span>
            <span className="text-sm leading-snug font-semibold break-words">{name}</span>
            {hasLink && (
              <span className="flex h-8 items-center justify-center gap-1.5 rounded-full bg-primary px-3 text-xs font-medium text-primary-foreground">
                <span className="truncate">{label}</span>
                <ExternalLink className="size-3 shrink-0" />
              </span>
            )}
          </div>
          <div className="flex flex-col items-center gap-2 pb-4">
            <span className="size-10 rounded-full bg-muted-foreground/20" />
            <span className="h-2.5 w-24 rounded-full bg-muted-foreground/20" />
            <span className="h-2 w-32 rounded-full bg-muted-foreground/15" />
          </div>
        </div>
        <p className="sr-only">
          {t(hasLink ? "event.preview.srWithButton" : "event.preview.srNoButton", { name, label })}
        </p>
      </CardContent>
      <CardFooter className="flex flex-col items-stretch gap-2">
        {username ? (
          <Button asChild variant="outline" className="h-9 rounded-full px-4">
            <OwnProfileLink username={username}>
              <ExternalLink data-icon="inline-start" />
              {t("event.preview.open")}
            </OwnProfileLink>
          </Button>
        ) : (
          <p className="text-xs text-muted-foreground">{t("event.preview.noUsername")}</p>
        )}
      </CardFooter>
    </Card>
  )
}
