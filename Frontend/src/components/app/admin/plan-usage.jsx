import { useState } from "react"
import { CircleAlert, Sparkles } from "lucide-react"
import { accountName, periodLabel, recentPeriods } from "@/components/app/admin/plan-admin"
import { useAdminResource } from "@/components/app/admin/use-admin-resource"
import { PANEL } from "@/components/app/page"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { cn } from "@/lib/utils"
import { adminPlansApi } from "@/services/saasApi"

/**
 * Who is using the AI budget: totals per feature and the 20 accounts that used the most,
 * for the current month or a past one. `currentPeriod` is the server's month (Nepal time).
 */
export function PlanUsage({ currentPeriod }) {
  const [period, setPeriod] = useState(currentPeriod)
  const { data, error, loading, reload } = useAdminResource(adminPlansApi.usage, period, { keepPrevious: true })
  const isCurrent = period === currentPeriod
  const periods = recentPeriods(currentPeriod)

  return (
    <Card className={PANEL}>
      <CardHeader>
        <CardTitle className="text-xl tracking-tight">{isCurrent ? "This Month's AI Use" : `AI Use in ${periodLabel(period)}`}</CardTitle>
        <CardDescription>Monthly usage of AI bio writing, AI follow-ups, and paper card scanning across all accounts.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5 sm:max-w-56">
          <label htmlFor="plan-usage-month" className="text-xs text-muted-foreground">Month</label>
          <Select value={period} onValueChange={setPeriod}>
            <SelectTrigger id="plan-usage-month" className="h-10 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {periods.map((value) => <SelectItem key={value} value={value}>{periodLabel(value)}</SelectItem>)}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>

        {error && (
          <Alert variant="destructive">
            <CircleAlert aria-hidden="true" />
            <AlertTitle>The Usage Report Did Not Load</AlertTitle>
            <AlertDescription>
              <p>{error}</p>
              <Button type="button" variant="outline" size="sm" className="mt-3 rounded-full" onClick={reload}>Try Again</Button>
            </AlertDescription>
          </Alert>
        )}

        {!data && loading && (
          <div className="flex flex-col gap-3" role="status" aria-label="Loading the usage report">
            <Skeleton className="h-20 rounded-xl" />
            <Skeleton className="h-40 rounded-xl" />
          </div>
        )}

        {data && (
          <div className={cn("flex flex-col gap-5", loading && "opacity-60")} aria-busy={loading}>
            <div className="grid gap-3 sm:grid-cols-3">
              {data.features.map((feature) => (
                <div key={feature.key} className="flex min-w-0 flex-col gap-1 rounded-xl bg-muted/50 px-4 py-3">
                  <span className="text-xs text-muted-foreground">{feature.label}</span>
                  <span className="font-sans text-2xl font-semibold tracking-tight tabular-nums">{feature.total.toLocaleString("en-US")}</span>
                  <span className="text-xs text-muted-foreground">{feature.unit.replace(" per month", "")} in {periodLabel(data.period)}</span>
                </div>
              ))}
            </div>

            {data.top_users.length === 0 ? (
              <Empty className="border">
                <EmptyHeader>
                  <EmptyMedia variant="icon"><Sparkles aria-hidden="true" /></EmptyMedia>
                  <EmptyTitle>No AI Use in {periodLabel(data.period)}</EmptyTitle>
                </EmptyHeader>
              </Empty>
            ) : (
              <div className="flex flex-col gap-2">
                <h4 className="font-sans text-sm font-semibold tracking-tight">Top Accounts</h4>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Account</TableHead>
                      <TableHead className="hidden md:table-cell">Plan Today</TableHead>
                      {data.features.map((feature) => (
                        <TableHead key={feature.key} className="hidden text-right sm:table-cell">{feature.label}</TableHead>
                      ))}
                      <TableHead className="text-right">Total</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.top_users.map((user) => (
                      <TableRow key={user.id}>
                        <TableCell className="max-w-44 sm:max-w-64">
                          <div className="flex min-w-0 flex-col">
                            <span className="flex min-w-0 items-center gap-2">
                              <span className="truncate font-medium">{accountName(user)}</span>
                              {user.role === "ADMIN" && <Badge variant="outline">Admin</Badge>}
                            </span>
                            <span className="truncate text-xs text-muted-foreground">{user.email || "—"}</span>
                            {/* On a phone the split sits under the name, so the row fits. */}
                            <span className="text-xs text-muted-foreground tabular-nums sm:hidden">
                              {data.features.map((feature) => `${feature.label} ${user.used[feature.key] || 0}`).join(" · ")}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="hidden text-sm text-muted-foreground md:table-cell">{user.plan_name || "—"}</TableCell>
                        {data.features.map((feature) => (
                          <TableCell key={feature.key} className="hidden text-right tabular-nums sm:table-cell">{user.used[feature.key] || 0}</TableCell>
                        ))}
                        <TableCell className="text-right font-medium tabular-nums">{user.total}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
