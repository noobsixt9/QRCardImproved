import { BriefcaseBusiness } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { useCareerText } from "@/i18n/use-career-text"
import { cn } from "@/lib/utils"
import { clean } from "./helpers"
import { SectionHeading } from "./section-heading"

/** Whether the public profile's `career` says the owner is open to work. */
const isOpen = (career) => Boolean(career) && career.open_to_work === true

/**
 * The small "Open to Work" tag. The photo's frame normally says this; the tag stands in
 * for it under the name when the owner has hidden their photo.
 */
export function OpenToWorkTag({ career, tone, className }) {
  const { t } = useCareerText()
  if (!isOpen(career)) return null
  return (
    <Badge
      variant="outline"
      className={cn("h-6 gap-1.5 self-center rounded-full border-signal/40 bg-primary/10 px-2.5 text-signal", className)}
      style={tone.themed ? { ...tone.highlight, ...tone.accentText, borderColor: `${tone.accent}59` } : undefined}
    >
      <BriefcaseBusiness data-icon="inline-start" aria-hidden="true" />
      {t("public.tag")}
    </Badge>
  )
}

/**
 * What the owner is looking for: the roles they listed and their note, as a section of its
 * own lower on the page so the name, role and bio stay uncluttered.
 */
export function OpenToWorkDetails({ career, tone }) {
  const { t } = useCareerText()
  if (!isOpen(career)) return null
  const roles = (Array.isArray(career.roles) ? career.roles : []).map(clean).filter(Boolean)
  const note = clean(career.note)
  if (roles.length === 0 && !note) return null

  return (
    <section className="flex flex-col gap-3" aria-label={t("public.tag")}>
      <SectionHeading icon={BriefcaseBusiness} title={t("public.tag")} tone={tone} />
      <div className="flex flex-col gap-3 rounded-2xl border bg-background p-4" style={tone.panel}>
        {roles.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className="text-xs text-muted-foreground" style={tone.muted}>{t("public.rolesLabel")}</p>
            <ul className="flex flex-wrap gap-1.5">
              {roles.map((role, index) => (
                <li key={`${role}-${index}`} className="max-w-full">
                  <Badge variant="outline" className="h-6 max-w-full rounded-full bg-background px-2.5" style={tone.badge}>
                    <span className="truncate">{role}</span>
                  </Badge>
                </li>
              ))}
            </ul>
          </div>
        )}
        {note && <p className="text-sm leading-relaxed text-pretty break-words">{note}</p>}
      </div>
    </section>
  )
}
