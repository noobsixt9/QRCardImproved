import { BadgeCheck } from "lucide-react"
import { SurfaceLink } from "@/components/surface/surface-link"
import { useIdcheckText } from "@/i18n/use-idcheck-text"
import { normalizeIdCode } from "@/lib/id-code"
import { cn } from "@/lib/utils"

/**
 * "Verified Staff of <Company>" on a member's own public card, linking to the public check of
 * their ID. Shown only when the server sent `staff_check` (the team has the check switched
 * on and the ID is current). The check page says what the words do and do not mean.
 */
export function StaffCheckLine({ staff, tone, className }) {
  const { t, containerProps } = useIdcheckText()
  const code = normalizeIdCode(staff?.code)
  const company = typeof staff?.company === "string" ? staff.company.trim() : ""
  if (!code || !company) return null
  const kind = staff.kind === "SCHOOL" ? "SCHOOL" : "BUSINESS"
  return (
    <p className={cn("flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center text-xs", className)} {...containerProps()}>
      <span className="flex items-center gap-1.5 font-medium">
        <BadgeCheck className="size-4 shrink-0 text-signal" style={tone?.accentText} aria-hidden="true" />
        {t(`line.${kind}`, { company })}
      </span>
      <SurfaceLink surface="site" to={`/verify-id/${code}`} className="underline underline-offset-2 text-muted-foreground" style={tone?.muted}>
        {t("line.check")}
      </SurfaceLink>
    </p>
  )
}
