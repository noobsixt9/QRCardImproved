import { Globe, Link2, Mail, MapPin, Phone } from "lucide-react"
import { getInitials, resolveUploadUrl } from "@/components/app/public/helpers"
import { Spinner } from "@/components/ui/spinner"
import { readableOn, resolveTheme } from "@/data/theme"
import { useCardsText } from "@/i18n/use-cards-text"
import { PUBLIC_HOST } from "./card-utils"

/**
 * A small picture of the card's public page, drawn from the answer of the preview route
 * (the same payload a visitor's page gets). The colours are the card's own theme, so they
 * are set inline. Text only: nothing here is a link.
 */
export function CardPreview({ data, username, loading, failed }) {
  const { t } = useCardsText()

  if (!data) {
    return (
      <div className="flex min-h-48 items-center justify-center rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground" role="status">
        {failed ? t("preview.failed") : <span className="flex items-center gap-2"><Spinner className="size-4" aria-hidden="true" />{t("preview.loading")}</span>}
      </div>
    )
  }

  const theme = resolveTheme(data.appearance)
  const avatar = data.appearance?.showAvatar === false ? null : resolveUploadUrl(data.avatar_url)
  const role = [data.job_title, data.company].filter(Boolean).join(" · ")
  const phone = data.phone || (data.phone_access === "request" ? t("preview.requestPhone") : data.phone_access === "hidden" ? t("preview.hiddenPhone") : "")
  const rows = [
    [Phone, phone],
    [Mail, data.public_email],
    [Globe, data.website],
    [MapPin, data.address],
    [Link2, data.links?.length ? t("preview.links", { count: data.links.length }) : ""],
  ].filter(([, value]) => value)

  return (
    <div className="flex flex-col gap-2" aria-busy={loading}>
      <div
        className="flex flex-col items-center gap-3 rounded-2xl border p-5 text-center transition-opacity"
        style={{ backgroundColor: theme.surface, color: theme.text, borderColor: `${theme.text}18`, opacity: loading ? 0.6 : 1 }}
      >
        {avatar ? (
          <img src={avatar} alt="" className="size-16 rounded-full object-cover" />
        ) : (
          <span className="flex size-16 items-center justify-center rounded-full text-lg font-semibold" style={{ backgroundColor: theme.accent, color: readableOn(theme.accent) }} aria-hidden="true">
            {getInitials(data.full_name)}
          </span>
        )}
        <div className="flex min-w-0 max-w-full flex-col gap-0.5">
          <p className="truncate font-sans text-lg font-semibold tracking-tight">{data.full_name}</p>
          {role && <p className="truncate text-sm" style={{ color: theme.muted }}>{role}</p>}
        </div>
        {data.bio && data.appearance?.showBio !== false && <p className="line-clamp-3 text-sm text-pretty" style={{ color: theme.muted }}>{data.bio}</p>}
        {rows.length > 0 && (
          <ul className="flex w-full flex-col gap-1.5 border-t pt-3 text-left text-sm" style={{ borderColor: `${theme.text}18` }}>
            {rows.map(([Icon, value], index) => (
              <li key={index} className="flex min-w-0 items-center gap-2">
                <Icon className="size-4 shrink-0" style={{ color: theme.accent }} aria-hidden="true" />
                <span className="truncate">{value}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="truncate font-mono text-[11px]" style={{ color: theme.muted }} lang="en">{PUBLIC_HOST}{username || "…"}</p>
      </div>
      {failed && <p className="text-xs text-destructive">{t("preview.failed")}</p>}
    </div>
  )
}
