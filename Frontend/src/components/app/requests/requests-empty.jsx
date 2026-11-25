import { Link } from "react-router-dom"
import { CircleAlert, RotateCw, Store } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { useRequestsText } from "@/i18n/use-requests-text"

/** Where the two switches live: the Business section of My Profile → Details. */
export const SETTINGS_PATH = "/digital-profile#section-business"

export function RequestsLoading({ label }) {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label={label}>
      <Skeleton className="h-28 rounded-2xl" />
      <Skeleton className="h-28 rounded-2xl" />
    </div>
  )
}

export function RequestsError({ onRetry }) {
  const { t } = useRequestsText()
  return (
    <Empty className="border py-12">
      <EmptyHeader>
        <EmptyMedia variant="icon"><CircleAlert /></EmptyMedia>
        <EmptyTitle>{t("state.errorTitle")}</EmptyTitle>
        <EmptyDescription>{t("state.errorBody")}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" className="h-9 rounded-full px-4" onClick={onRetry}>
          <RotateCw data-icon="inline-start" />
          {t("state.retry")}
        </Button>
      </EmptyContent>
    </Empty>
  )
}

/**
 * The empty state of a tab. It says how to switch the feature on when the profile is not a
 * business or the switch is off, and otherwise that nothing has arrived yet.
 * `kind` is "appointments" or "feedback"; `icon` is the icon for the plain "nothing yet" case.
 */
export function RequestsEmpty({ kind, isBusiness, enabled, icon: Icon }) {
  const { t } = useRequestsText()
  const reason = !isBusiness ? "notBusiness" : !enabled ? "off" : "none"
  return (
    <Empty className="border py-12">
      <EmptyHeader>
        <EmptyMedia variant="icon">{reason === "none" ? <Icon /> : <Store />}</EmptyMedia>
        <EmptyTitle>{t(`empty.${kind}.${reason}.title`)}</EmptyTitle>
        {reason !== "none" && <EmptyDescription>{t(`empty.${kind}.${reason}.body`)}</EmptyDescription>}
      </EmptyHeader>
      {reason !== "none" && (
        <EmptyContent>
          <Button asChild variant="outline" className="h-9 rounded-full px-4">
            <Link to={reason === "notBusiness" ? "/digital-profile" : SETTINGS_PATH}>{t("empty.openProfile")}</Link>
          </Button>
        </EmptyContent>
      )}
    </Empty>
  )
}
