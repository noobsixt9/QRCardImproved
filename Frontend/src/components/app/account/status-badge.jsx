import { Badge } from "@/components/ui/badge"
import { useBizinfoText } from "@/i18n/use-bizinfo-text"

const VARIANT = { active: "default", scheduled: "secondary", ended: "outline" }

/** Active / Scheduled / Ended for a notice or a closure. Nothing while it has no usable dates. */
export function StatusBadge({ status }) {
  const { t, isNepali } = useBizinfoText()
  if (!VARIANT[status]) return null
  return <Badge variant={VARIANT[status]} className={isNepali ? "h-auto min-h-5" : undefined}>{t(`status.${status}`)}</Badge>
}
