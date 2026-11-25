import { adminPath } from "@/config/surface-routes"
import { Link } from "react-router-dom"
import { ArrowRight, ArrowUpRight, CircleCheck, Info, Package } from "lucide-react"
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts"
import { formatDay } from "@/components/app/analytics/util"
import { PANEL } from "@/components/app/page"
import { formatPaisa } from "@/components/app/print/payment"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart"
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { orderDetailPath } from "./admin-links"
import { ACTION_QUEUES } from "./orders-desk"
import { ORDER_STATUS } from "./print-status"

const number = (value) => (value || 0).toLocaleString("en-US")
const plural = (count, one, many) => `${number(count)} ${count === 1 ? one : many}`

/**
 * What is waiting for an admin, as one row of tiles. Each tile opens that queue on the
 * Orders page. `counts` is the server's `needs_action`. With nothing waiting it collapses
 * to a single calm line, so an empty desk does not take up the top of the page.
 */
export function AttentionStrip({ counts }) {
  const waiting = ACTION_QUEUES.reduce((sum, queue) => sum + (counts?.[queue.id] || 0), 0)

  if (waiting === 0) {
    return (
      <div className="flex items-center gap-3 rounded-2xl border bg-card px-4 py-3 text-sm">
        <CircleCheck className="size-5 shrink-0 text-signal" aria-hidden="true" />
        <p className="min-w-0 font-medium">All caught up.</p>
      </div>
    )
  }

  return (
    <section aria-labelledby="attention-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="attention-title" className="font-sans text-base font-semibold tracking-tight">
          Needs Your Attention
          <Badge className="ml-2 align-middle tabular-nums">{number(waiting)}</Badge>
        </h2>
      </div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {ACTION_QUEUES.map((queue) => {
          const count = counts?.[queue.id] || 0
          const active = count > 0
          return (
            <li key={queue.id} className="min-w-0">
              <Link
                to={adminPath("orders", `?queue=${queue.id}`)}
                aria-label={`${queue.label}: ${count}`}
                className={cn(
                  "group/tile flex h-full flex-col gap-2 rounded-2xl border p-4 no-underline! transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  active ? "border-signal/40 bg-primary/5 hover:bg-primary/10" : "bg-card hover:bg-muted",
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className={cn("font-sans text-3xl font-semibold tracking-tight tabular-nums", !active && "text-muted-foreground")}>
                    {number(count)}
                  </span>
                  <ArrowUpRight
                    className={cn("size-4 shrink-0 transition-transform group-hover/tile:translate-x-0.5 group-hover/tile:-translate-y-0.5", active ? "text-signal" : "text-muted-foreground")}
                    aria-hidden="true"
                  />
                </span>
                <span className={cn("text-sm leading-snug font-medium text-pretty", !active && "text-muted-foreground")}>{queue.short}</span>
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

const CHART_CONFIG = { value: { label: "Value", color: "var(--chart-1)" } }

/**
 * One daily series as an area chart. `data` is rows of { date, value }; `label` names the
 * series in the tooltip; `format` turns a value into the text shown there and on the axis.
 */
export function TrendChart({ data, label, format = number, className }) {
  const config = { value: { ...CHART_CONFIG.value, label } }
  return (
    <ChartContainer config={config} className={cn("aspect-auto h-64 w-full", className)}>
      <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} accessibilityLayer>
        <defs>
          <linearGradient id="admin-trend-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-value)" stopOpacity={0.28} />
            <stop offset="100%" stopColor="var(--color-value)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={10} minTickGap={36} tickFormatter={(value) => formatDay(value)} />
        <YAxis width={44} tickLine={false} axisLine={false} tickMargin={4} tickCount={5} allowDecimals={false} tickFormatter={(value) => format(value)} />
        <ChartTooltip
          cursor={{ strokeDasharray: "3 3" }}
          content={
            <ChartTooltipContent
              indicator="line"
              labelFormatter={(_, payload) => formatDay(payload?.[0]?.payload?.date, true)}
              formatter={(value) => (
                <span className="flex w-full items-center justify-between gap-4">
                  <span className="text-muted-foreground">{label}</span>
                  <span className="font-medium tabular-nums">{format(value)}</span>
                </span>
              )}
            />
          }
        />
        <Area dataKey="value" type="monotone" stroke="var(--color-value)" strokeWidth={2} fill="url(#admin-trend-fill)" dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }} />
      </AreaChart>
    </ChartContainer>
  )
}

const PIPELINE = [
  { key: "pending", label: "Pending" },
  { key: "confirmed", label: "Confirmed" },
  { key: "processing", label: "Processing" },
  { key: "delivered", label: "Delivered" },
  { key: "completed", label: "Completed" },
]

/**
 * Where every order stands, as one bar per stage. `orders` is the server's count by status
 * over all orders. Each row opens the Orders page filtered to that status.
 */
export function OrderPipeline({ orders, className }) {
  const counts = PIPELINE.map((stage) => orders?.[stage.key] || 0)
  const max = Math.max(1, ...counts)
  const cancelled = orders?.cancelled || 0
  const total = orders?.total || 0

  return (
    <Card className={cn(PANEL, className)}>
      <CardHeader>
        <CardTitle className="text-lg tracking-tight">Order Pipeline</CardTitle>
        <CardDescription>{total === 0 ? "No orders yet" : `${plural(total, "order", "orders")} total`}</CardDescription>
        <CardAction>
          <Button variant="ghost" size="sm" className="rounded-full" asChild>
            <Link to={adminPath("orders")}>
              Orders
              <ArrowUpRight data-icon="inline-end" />
            </Link>
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-1">
        <ul className="flex flex-col gap-1">
          {PIPELINE.map((stage, index) => {
            const count = counts[index]
            return (
              <li key={stage.key}>
                <Link
                  to={adminPath("orders", `?status=${stage.key}`)}
                  aria-label={`${stage.label}: ${count}`}
                  className="group/stage -mx-2 flex flex-col gap-1.5 rounded-xl px-2 py-2 no-underline! transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <span className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="flex min-w-0 items-baseline gap-2">
                      <span className="font-medium">{stage.label}</span>
                      <span className="truncate text-xs text-muted-foreground">{stage.note}</span>
                    </span>
                    <span className={cn("font-medium tabular-nums", count === 0 && "text-muted-foreground")}>{number(count)}</span>
                  </span>
                  <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                    <span className="block h-full rounded-full bg-signal transition-[width] duration-500" style={{ width: `${count === 0 ? 0 : Math.max(4, (count / max) * 100)}%` }} />
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
        {cancelled > 0 && (
          <Link
            to={adminPath("orders", "?status=cancelled")}
            className="-mx-2 mt-1 flex items-center justify-between gap-3 rounded-xl px-2 py-2 text-sm text-muted-foreground no-underline! transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <span>Cancelled</span>
            <span className="tabular-nums">{number(cancelled)}</span>
          </Link>
        )}
      </CardContent>
    </Card>
  )
}

/* One figure: its name, the amount and, where it needs one, a short definition one tap away. */
function MoneyRow({ label, value, hint, strong = false }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <dt className="flex min-w-0 items-center gap-1 text-sm text-muted-foreground">
        <span className="truncate">{label}</span>
        {hint && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button type="button" variant="ghost" size="icon-xs" className="shrink-0 rounded-full text-muted-foreground" aria-label={`What ${label} Counts`}>
                <Info />
              </Button>
            </TooltipTrigger>
            <TooltipContent className="max-w-64 text-pretty">{hint}</TooltipContent>
          </Tooltip>
        )}
      </dt>
      <dd className={cn("shrink-0 tabular-nums", strong ? "font-sans text-xl font-semibold tracking-tight" : "text-sm font-medium")}>{value}</dd>
    </div>
  )
}

/**
 * The money figures, each summed by the server over all orders (amounts arrive in paisa).
 * The page shows the numbers; what exactly each one adds up is in its info button, so the
 * definitions stay precise without filling the dashboard with paragraphs.
 */
export function MoneySummary({ money, className }) {
  const paid = money?.paid_revenue || { amount: 0, orders: 0 }
  const recent = money?.paid_revenue_30_days || { amount: 0, orders: 0 }
  const sandbox = money?.sandbox_paid || { amount: 0, orders: 0 }
  const cod = money?.cod_to_collect || { amount: 0, orders: 0, orders_without_price: 0 }
  const refunded = money?.refunded || { amount: 0, orders: 0 }
  return (
    <Card className={cn(PANEL, className)}>
      <CardHeader>
        <CardTitle className="text-lg tracking-tight">Revenue &amp; Settlements</CardTitle>
        <CardAction>
          <Button variant="ghost" size="sm" className="rounded-full" asChild>
            <Link to={adminPath("payments")}>
              Payments
              <ArrowUpRight data-icon="inline-end" />
            </Link>
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <dl className="flex flex-col divide-y">
          <MoneyRow
            strong
            label="Paid Revenue, All Time"
            value={formatPaisa(paid.amount)}
            hint="Paid, non-cancelled orders, after discounts."
          />
          <MoneyRow
            label="Paid in the Last 30 Days"
            value={formatPaisa(recent.amount)}
          />
          <MoneyRow
            label="Cash on Delivery to Collect"
            value={formatPaisa(cod.amount)}
            hint="Unpaid COD orders, confirmed or later."
          />
          <MoneyRow
            label="Discounts Given"
            value={formatPaisa(money?.discounts_given?.amount || 0)}
            hint="Coupons on non-cancelled orders."
          />
          <MoneyRow
            label="Credit Redeemed"
            value={formatPaisa(money?.credit_redeemed?.amount || 0)}
            hint="Credit used on non-cancelled orders."
          />
          <MoneyRow
            label="Refunded"
            value={formatPaisa(refunded.amount)}
            hint="Refunds recorded on cancelled orders."
          />
        </dl>
        {sandbox.orders > 0 && (
          <p className="text-xs text-pretty text-muted-foreground">
            Excludes {plural(sandbox.orders, "test-mode order", "test-mode orders")} ({formatPaisa(sandbox.amount)}).
          </p>
        )}
      </CardContent>
    </Card>
  )
}

/* "5 min ago", "3 h ago", "2 d ago", then the date. */
function timeAgo(iso) {
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return ""
  const minutes = Math.max(0, Math.round((Date.now() - then) / 60000))
  if (minutes < 1) return "Just now"
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  if (days < 14) return `${days} d ago`
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Kathmandu" }).format(then)
}

/** The newest orders as a compact list; each row opens that order on the Orders page. */
export function RecentOrders({ orders, className }) {
  return (
    <Card className={cn(PANEL, className)}>
      <CardHeader>
        <CardTitle className="text-lg tracking-tight">Latest Orders</CardTitle>
        <CardAction>
          <Button variant="ghost" size="sm" className="rounded-full" asChild>
            <Link to={adminPath("orders")}>
              View All
              <ArrowUpRight data-icon="inline-end" />
            </Link>
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        {orders.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon"><Package aria-hidden="true" /></EmptyMedia>
              <EmptyTitle>No Orders Yet</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="flex flex-col divide-y">
            {orders.map((order) => {
              const customer = order.user?.profile?.full_name || order.user?.username || order.user?.email || "Unknown"
              return (
                <li key={order.id}>
                  <Link
                    to={orderDetailPath(order.id)}
                    className="group/order -mx-2 flex items-center gap-3 rounded-xl px-2 py-3 no-underline! transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="flex min-w-0 items-center gap-2 text-sm">
                        <span className="truncate font-medium">{customer}</span>
                        {order.is_team_order && <Badge variant="outline">Team</Badge>}
                      </span>
                      <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                        <span className="font-mono">#{String(order.id).slice(0, 8).toUpperCase()}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{number(order.quantity)} cards</span>
                        <span aria-hidden="true">·</span>
                        <span>{timeAgo(order.created_at)}</span>
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <span className="text-sm font-medium tabular-nums">{order.total_amount > 0 ? formatPaisa(order.total_amount) : "No Price"}</span>
                      <Badge variant={ORDER_STATUS[order.status]?.variant || "outline"}>{ORDER_STATUS[order.status]?.label || "Unknown"}</Badge>
                    </span>
                    <ArrowRight className="hidden size-4 shrink-0 text-muted-foreground transition-transform group-hover/order:translate-x-0.5 sm:block" aria-hidden="true" />
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

/** A short list of platform counts, each a link to where it is managed. `rows` is [{ label, value, note, to }]. */
export function PlatformSnapshot({ rows, className }) {
  return (
    <Card className={cn(PANEL, className)}>
      <CardHeader>
        <CardTitle className="text-lg tracking-tight">Platform Totals</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col divide-y">
          {rows.map((row) => (
            <li key={row.label}>
              <Link
                to={row.to}
                className="group/row -mx-2 flex items-center justify-between gap-3 rounded-xl px-2 py-2.5 no-underline! transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <span className="flex min-w-0 flex-col">
                  <span className="text-sm font-medium">{row.label}</span>
                  {row.note && <span className="truncate text-xs text-muted-foreground">{row.note}</span>}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="font-sans text-lg font-semibold tracking-tight tabular-nums">{row.value}</span>
                  <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover/row:translate-x-0.5" aria-hidden="true" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
