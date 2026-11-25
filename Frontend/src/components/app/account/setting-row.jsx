import { MonitorSmartphone } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useProfileText } from "@/i18n/use-profile-text"
import { cn } from "@/lib/utils"

/** A list of setting rows with a hairline between each. */
export function SettingList({ className, children }) {
  return <div className={cn("flex flex-col divide-y", className)}>{children}</div>
}

/**
 * One setting: title and a one-line description on the left, its control on
 * the right. Pass `htmlFor` (the control's id) or `labelId` (for a group that
 * uses aria-labelledby) so the title labels the control.
 */
export function SettingRow({ title, description, htmlFor, labelId, badge, children, className }) {
  const Title = htmlFor ? "label" : "span"
  return (
    <div className={cn("flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6", className)}>
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <Title id={labelId} htmlFor={htmlFor} className="text-sm font-medium">{title}</Title>
          {badge}
        </div>
        {description && <p className="max-w-prose text-sm text-pretty text-muted-foreground">{description}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  )
}

/** Marks a setting that is kept in this browser and never sent to the account. */
export function DeviceOnlyBadge() {
  const { t } = useProfileText()
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge variant="outline" className="cursor-default gap-1.5">
          <MonitorSmartphone data-icon="inline-start" />
          {t("device.badge")}
        </Badge>
      </TooltipTrigger>
      <TooltipContent className="max-w-60 text-pretty">
        {t("device.tooltip")}
      </TooltipContent>
    </Tooltip>
  )
}
