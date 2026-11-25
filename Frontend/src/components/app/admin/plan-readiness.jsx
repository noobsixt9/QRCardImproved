import { CircleAlert, CircleCheck, CircleDashed, RefreshCw, TriangleAlert } from "lucide-react"
import { useAdminResource } from "@/components/app/admin/use-admin-resource"
import { PANEL } from "@/components/app/page"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { adminPlansApi } from "@/services/saasApi"

const rupees = (paisa) => `Rs. ${((Number(paisa) || 0) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`

/** One line of the checklist: a tick or a dash, what it is, and a short note. */
function Line({ ok, title, children, badge }) {
  const Icon = ok ? CircleCheck : CircleDashed
  return (
    <li className="flex items-start gap-3">
      <Icon className={ok ? "mt-0.5 size-4 shrink-0 text-signal" : "mt-0.5 size-4 shrink-0 text-muted-foreground"} aria-hidden="true" />
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
          {title}
          {badge}
        </p>
        {children && <p className="text-sm text-pretty text-muted-foreground [overflow-wrap:anywhere]">{children}</p>}
      </div>
    </li>
  )
}

const names = (plans) => plans.map((plan) => plan.name).join(", ")

/**
 * "Ready to Sell Plans?": read-only, from GET /api/admin/plans/readiness. Enforcement on or
 * off, each payment method set up or not (and its mode), the plans on sale and those marked
 * Coming Soon, mail, and the configuration warnings the server also prints at start.
 * The server sends yes/no and names only: no key, secret or account number is ever shown here.
 */
export function PlanReadiness() {
  const { data, error, loading, reload } = useAdminResource(adminPlansApi.readiness, "readiness")

  return (
    <Card className={PANEL}>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="text-xl tracking-tight">System Readiness</CardTitle>
          <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={reload} disabled={loading}>
            <RefreshCw data-icon="inline-start" />
            Check Again
          </Button>
        </div>
        <CardDescription>Live checklist of plan enforcement, payment gateways, and email configuration.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {error && (
          <Alert variant="destructive">
            <CircleAlert aria-hidden="true" />
            <AlertTitle>The Readiness Check Did Not Load</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {!data && loading && (
          <div className="flex flex-col gap-3" role="status" aria-label="Loading the readiness check">
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-5 w-3/5" />
          </div>
        )}

        {data && (
          <>
            <ul className="flex flex-col gap-4">
              <Line ok={data.enforced} title="Plan Limits" badge={<Badge variant={data.enforced ? "default" : "secondary"}>{data.enforced ? "Enforced" : "Not Enforced"}</Badge>}>
                {!data.enforced && <>Set <code className="font-mono">{data.enforce_env}=true</code> and restart to enforce.</>}
              </Line>

              {data.payment_methods.map((method) => (
                <Line
                  key={method.id}
                  ok={method.configured}
                  title={method.label}
                  badge={(
                    <>
                      <Badge variant={method.configured ? "default" : "secondary"}>{method.configured ? "Set Up" : "Not Set Up"}</Badge>
                      {method.configured && method.mode !== "manual" && <Badge variant="outline">{method.test_mode ? "Test Mode" : "Live Mode"}</Badge>}
                    </>
                  )}
                >
                  {!method.configured && method.reason}
                </Line>
              ))}

              <Line ok={data.plans_on_sale.length > 0} title="Plans on Sale" badge={<Badge variant="outline">{data.plans_on_sale.length}</Badge>}>
                {data.plans_on_sale.length
                  ? data.plans_on_sale.map((plan) => `${plan.name} (${rupees(plan.price_monthly)} per month)`).join(", ")
                  : "None"}
              </Line>

              <Line ok={data.coming_soon.length === 0} title="Marked Coming Soon" badge={<Badge variant="outline">{data.coming_soon.length}</Badge>}>
                {data.coming_soon.length
                  ? names(data.coming_soon)
                  : "None"}
              </Line>

              <Line ok={Boolean(data.default_plan)} title="Default Plan">
                {data.default_plan
                  ? data.default_plan.name
                  : "None. Accounts without a plan have no limits."}
              </Line>

              <Line ok={data.mail.configured} title={`Mail (${data.mail.provider})`} badge={<Badge variant={data.mail.configured ? "default" : "secondary"}>{data.mail.configured ? "Set Up" : "Not Set Up"}</Badge>}>
                {data.mail.configured
                  ? data.mail.redirected
                    ? "Test inbox only"
                    : !data.mail.sender_set && "Using the built-in sender address"
                  : "No mail key. Emails are not sent."}
              </Line>
            </ul>

            {data.warnings.length > 0 ? (
              <Alert>
                <TriangleAlert aria-hidden="true" />
                <AlertTitle>{data.warnings.length === 1 ? "1 Thing to Check" : `${data.warnings.length} Things to Check`}</AlertTitle>
                <AlertDescription>
                  <ul className="flex list-disc flex-col gap-1 pl-4">
                    {data.warnings.map((warning) => <li key={`${warning.code}:${warning.key || ""}`}>{warning.message}</li>)}
                  </ul>
                </AlertDescription>
              </Alert>
            ) : (
              <p className="text-sm text-muted-foreground">No configuration warnings.</p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
