import { Link } from "react-router-dom"
import { Eye, PencilLine } from "lucide-react"
import { Button } from "@/components/ui/button"
import { usePublicText } from "@/i18n/use-public-text"

/**
 * Fixed to the top of the owner's draft preview. It sits in the page flow
 * above the profile, so it never covers any of it, and stays in view on scroll.
 */
export function PreviewBanner({ hasDraft }) {
  const { t, containerProps } = usePublicText()
  return (
    <div role="status" className="sticky top-0 z-50 border-b bg-background/95 px-4 py-2.5 font-sans text-foreground backdrop-blur-xl" {...containerProps()}>
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-signal/15 text-signal" aria-hidden="true">
              <Eye className="size-4" />
            </span>
            <p className="min-w-0 text-sm font-medium text-pretty">{t("preview.title")}</p>
          </div>
          <Button asChild variant="outline" size="sm" className="shrink-0 rounded-full px-3">
            <Link to="/digital-profile">
              <PencilLine data-icon="inline-start" />
              {t("preview.back")}
            </Link>
          </Button>
        </div>
        <p className="text-xs text-pretty text-muted-foreground">
          {hasDraft ? t("preview.withDraft") : t("preview.noDraft")}{" "}
          {t("preview.off")}
        </p>
      </div>
    </div>
  )
}
