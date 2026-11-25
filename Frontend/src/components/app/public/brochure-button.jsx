import { ExternalLink, FileText } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useBizmediaText } from "@/i18n/use-bizmedia-text"
import { brochureLabel } from "./business-media"

/** "View Menu" / "View Brochure": opens the business's PDF in a new tab. `href` is a loadable address. */
export function BrochureButton({ href, business, tone, onClick }) {
  const { t } = useBizmediaText()
  return (
    <Button variant="secondary" size="lg" className="h-11 min-w-36 flex-1 rounded-full" style={tone.secondaryButton} asChild>
      <a href={href} target="_blank" rel="noreferrer noopener" title={t("public.brochureHint")} onClick={onClick}>
        <FileText data-icon="inline-start" />
        <span className="min-w-0 truncate">{t("public.viewBrochure", { label: brochureLabel(business, t) })}</span>
        <ExternalLink data-icon="inline-end" className="opacity-60" aria-hidden="true" />
        <span className="sr-only">{t("public.brochureHint")}</span>
      </a>
    </Button>
  )
}
