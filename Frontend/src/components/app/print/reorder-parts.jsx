import { Link } from "react-router-dom"
import { ArrowRight, PenTool, RotateCcw, TriangleAlert } from "lucide-react"
import { AppShell } from "@/components/app/app-shell"
import { PageBody, PageHeader } from "@/components/app/page"
import { formatDate, shortId } from "@/components/app/print/order-status"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { usePrintText } from "@/i18n/use-print-text"

/** The checkout page while a reorder is loading, or when the order cannot be repeated. */
export function ReorderUnavailable({ status, template, orderId }) {
  const { t } = usePrintText()
  const id = shortId(template?.order_id || orderId || "")
  const reason = status === "blocked" ? template?.reason : "NOT_FOUND"
  const team = reason === "REORDER_TEAM_ORDER"
  const fileMissing = reason === "REORDER_FILE_MISSING"

  return (
    <AppShell title={t("checkout.title")}>
      <PageBody>
        <PageHeader title={t("checkout.title")} />
        {status === "loading" ? (
          <div className="grid items-start gap-4 lg:grid-cols-[1fr_23rem]" role="status" aria-label={t("reorder.loading")}>
            <div className="flex flex-col gap-4">
              <Skeleton className="h-64 rounded-2xl" />
              <Skeleton className="h-96 rounded-2xl" />
            </div>
            <Skeleton className="h-96 rounded-2xl" />
          </div>
        ) : (
          <Empty className="border py-12">
            <EmptyHeader>
              <EmptyMedia variant="icon"><TriangleAlert aria-hidden="true" /></EmptyMedia>
              <EmptyTitle>{t(fileMissing ? "reorder.fileMissing.title" : team ? "reorder.team.title" : "reorder.notFound.title")}</EmptyTitle>
              <EmptyDescription>
                {fileMissing ? t("reorder.fileMissing.body", { id }) : team ? t("reorder.team.body", { id }) : t("reorder.notFound.body")}
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent className="flex-row flex-wrap justify-center gap-2">
              {fileMissing && (
                <Button className="h-9 rounded-full px-4" asChild>
                  <Link to="/card-design">
                    <PenTool data-icon="inline-start" />
                    {t("reorder.openDesign")}
                  </Link>
                </Button>
              )}
              {team && (
                <Button className="h-9 rounded-full px-4" asChild>
                  <Link to="/team">{t("reorder.openTeams")}</Link>
                </Button>
              )}
              <Button variant="outline" className="h-9 rounded-full px-4" asChild>
                <Link to="/orders">{t("reorder.back")}</Link>
              </Button>
            </EmptyContent>
          </Empty>
        )}
      </PageBody>
    </AppShell>
  )
}

/** "Reordering order #…", and that the prices are today's. */
export function ReorderBanner({ template }) {
  const { t } = usePrintText()
  return (
    <Alert>
      <RotateCcw aria-hidden="true" />
      <AlertTitle>{t("reorder.banner.title", { id: shortId(template.order_id) })}</AlertTitle>
      <AlertDescription className="flex flex-col gap-1">
        <span>{t("reorder.banner.body", { date: formatDate(template.ordered_at) })}</span>
        <span className="font-medium text-foreground">{t("reorder.banner.prices")}</span>
      </AlertDescription>
    </Alert>
  )
}

/**
 * The profile has changed since the order being repeated. A custom design is printed as it
 * was, so the buyer chooses: reorder it with the old details, or update the design first.
 * A template design is printed from today's profile, so that is only said.
 */
export function ReorderOutdated({ template, acknowledged, onAcknowledge }) {
  const { t } = usePrintText()
  if (!template?.outdated || !Array.isArray(template.changed) || template.changed.length === 0) return null
  const custom = Boolean(template.custom)
  const known = ["full_name", "job_title", "company", "phone", "public_email", "website", "full_name_ne", "job_title_ne", "company_ne"]

  return (
    <Alert variant={custom && !acknowledged ? "destructive" : "default"}>
      <TriangleAlert aria-hidden="true" />
      <AlertTitle>{t("reorder.outdated.title")}</AlertTitle>
      <AlertDescription className="flex min-w-0 flex-col items-start gap-3 text-pretty">
        <span>{t(custom ? "reorder.outdated.custom" : "reorder.outdated.template")}</span>
        <ul className="flex w-full min-w-0 flex-col gap-1.5">
          {template.changed.map((item) => (
            <li key={item.field} className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span className="font-medium text-foreground">{known.includes(item.field) ? t(`reorder.field.${item.field}`) : item.field}:</span>
              <span className="sr-only">{t("reorder.outdated.onCard")}</span>
              <span className="min-w-0 break-words">{item.printed || t("reorder.outdated.blank")}</span>
              <ArrowRight className="size-3 shrink-0" aria-hidden="true" />
              <span className="sr-only">{t("reorder.outdated.now")}</span>
              <span className="min-w-0 break-words text-foreground">{item.current || t("reorder.outdated.blank")}</span>
            </li>
          ))}
        </ul>
        {custom && (acknowledged ? (
          <span className="font-medium text-foreground">{t("reorder.outdated.kept")}</span>
        ) : (
          <span className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={onAcknowledge}>{t("reorder.outdated.keep")}</Button>
            <Button size="sm" asChild>
              <Link to="/card-design" className="no-underline!">
                <PenTool data-icon="inline-start" />
                {t("reorder.outdated.update")}
              </Link>
            </Button>
          </span>
        ))}
      </AlertDescription>
    </Alert>
  )
}
