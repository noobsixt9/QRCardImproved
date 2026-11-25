import { useState } from "react"
import { ChevronDown, MapPin, Phone, Store } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { useBizinfoText } from "@/i18n/use-bizinfo-text"
import { usePublicText } from "@/i18n/use-public-text"
import { cn } from "@/lib/utils"
import { nepalNow, normalizeHours, openState } from "./business-days"
import { addressLink, clean, hoursLabel } from "./helpers"
import { SectionHeading } from "./section-heading"

const COLLAPSED_BRANCHES = 3
const PANEL = "flex flex-col divide-y overflow-hidden rounded-2xl border bg-background"

/** A dialable tel: address, or null when the text does not read as a phone number. */
function telHref(phone) {
  const value = clean(phone)
  const digits = value.replace(/\D/g, "")
  if (!/^\+?[\d\s().-]+$/.test(value) || digits.length < 7 || digits.length > 15) return null
  return `tel:${value.startsWith("+") ? "+" : ""}${digits}`
}

function Branch({ branch, closures, now, tone }) {
  const { t, isNepali } = useBizinfoText()
  const { t: publicT } = usePublicText()
  const tel = telHref(branch.phone)
  // The same rules as the main address: the branch's own pin, a map link pasted as the address, else a search.
  const directions = addressLink(
    { address: branch.address, profile_type: "BUSINESS", business: { map_url: branch.map_url } },
    publicT("business.directions"),
  )
  // A branch says open or closed only when it keeps hours of its own.
  const rows = normalizeHours(branch.hours)
  const state = rows.length > 0 ? openState(rows, closures, now) : null
  const todayRows = state && !state.closure ? rows.filter((row) => row.day === nepalNow(now).day) : []
  const badgeClass = cn("rounded-full", isNepali && "h-auto min-h-5")

  return (
    <li className="flex flex-col gap-3 px-4 py-3.5" style={tone.line}>
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="min-w-0 text-sm font-medium break-words">{branch.name}</h3>
          {state?.open === true && <Badge className={badgeClass} style={tone.accentBadge}>{t("branch.open")}</Badge>}
          {state?.open === false && <Badge variant="outline" className={badgeClass} style={tone.badge}>{t("branch.closed")}</Badge>}
        </div>
        {directions && directions.text !== publicT("business.directions") && (
          <p className="text-sm break-words text-muted-foreground" style={tone.muted}>{directions.text}</p>
        )}
        {todayRows.length > 0 && (
          <p className="text-xs text-muted-foreground tabular-nums" style={tone.muted}>
            {t("branch.today", { hours: todayRows.map((row) => hoursLabel(row, publicT)).join(", ") })}
          </p>
        )}
      </div>
      {(tel || directions) && (
        <div className="flex flex-wrap gap-2">
          {tel && (
            <Button variant="secondary" className="h-10 min-w-32 flex-1 rounded-full" style={tone.secondaryButton} asChild>
              <a href={tel} aria-label={t("branch.callAria", { name: branch.name })}>
                <Phone data-icon="inline-start" />
                <span className="truncate">{branch.phone}</span>
              </a>
            </Button>
          )}
          {directions && (
            <Button variant="secondary" className="h-10 min-w-32 flex-1 rounded-full" style={tone.secondaryButton} asChild>
              <a href={directions.href} target="_blank" rel="noreferrer noopener" aria-label={t("branch.directionsAria", { name: branch.name })}>
                <MapPin data-icon="inline-start" />
                {t("branch.directions")}
              </a>
            </Button>
          )}
        </div>
      )}
    </li>
  )
}

/**
 * The business's other locations, each with tap-to-call and directions. The first
 * three are shown; a toggle reveals the rest.
 */
export function Branches({ business, now, tone }) {
  const { t } = useBizinfoText()
  const [showAll, setShowAll] = useState(false)
  const branches = (Array.isArray(business.branches) ? business.branches : [])
    .map((b) => ({ id: clean(b?.id), name: clean(b?.name), address: clean(b?.address), phone: clean(b?.phone), map_url: clean(b?.map_url), hours: b?.hours }))
    .filter((b) => b.name)
  if (branches.length === 0) return null
  const visible = showAll ? branches : branches.slice(0, COLLAPSED_BRANCHES)
  return (
    <section className="flex flex-col gap-3" aria-label={t("branches.title")}>
      <SectionHeading icon={Store} title={t("branches.title")} tone={tone} />
      <ul className={PANEL} style={tone.panel}>
        {visible.map((branch, index) => (
          <Branch key={branch.id || index} branch={branch} closures={business.closures} now={now} tone={tone} />
        ))}
      </ul>
      {branches.length > COLLAPSED_BRANCHES && (
        <Button
          type="button"
          variant="secondary"
          className="h-9 self-center rounded-full px-4"
          style={tone.secondaryButton}
          aria-expanded={showAll}
          onClick={() => setShowAll((current) => !current)}
        >
          {showAll ? t("branch.showLess") : t("branch.showAll", { count: branches.length })}
          <ChevronDown data-icon="inline-end" className={cn("transition-transform", showAll && "rotate-180")} />
        </Button>
      )}
    </section>
  )
}
