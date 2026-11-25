import {
  BadgeCheck, Ban, Check, CircleAlert, CircleCheck, Image as ImageIcon, PackageCheck, PackageX, Printer, Send, Truck, Undo2, Upload,
} from "lucide-react"
import { OrderDetailSections } from "@/components/app/admin/order-detail-sections"
import { nepalDateTime, progressSteps } from "@/components/app/admin/order-detail-view"
import { moreActions, orderNextStep } from "@/components/app/admin/order-next-step"
import { useLastValue } from "@/components/app/admin/people-use-last-value"
import { ORDER_STATUS, shortId } from "@/components/app/admin/print-status"
import { PaymentStatusBadge, TestModeBadge } from "@/components/app/print/payment-parts"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

const ACTION_ICONS = {
  confirm: Check,
  check_proof: ImageIcon,
  mark_paid: BadgeCheck,
  upload_artwork: Upload,
  send_to_vendor: Send,
  start_processing: Printer,
  add_tracking: Truck,
  mark_delivered: PackageCheck,
  complete: CircleCheck,
  refund: Undo2,
  refund_details: Undo2,
  cancel: Ban,
}

/* The five steps as one compact line. A cancelled order shows no step: its History section has them. */
function Progress({ status }) {
  if (status === "CANCELLED") {
    return <p className="text-xs text-muted-foreground">Cancelled</p>
  }
  return (
    <ol className="flex gap-1" aria-label="Order progress">
      {progressSteps(status).map((step) => (
        <li key={step.status} className="flex min-w-0 flex-1 flex-col gap-1" aria-current={step.state === "current" ? "step" : undefined}>
          <span aria-hidden="true" className={cn("h-1 rounded-full", step.state === "todo" ? "bg-muted" : "bg-signal")} />
          <span className={cn("truncate text-[0.6875rem] leading-tight", step.state === "current" ? "font-semibold text-foreground" : "text-muted-foreground")}>
            {step.label}
            <span className="sr-only">{step.state === "done" ? " (done)" : step.state === "current" ? " (current)" : " (not yet)"}</span>
          </span>
        </li>
      ))}
    </ol>
  )
}

/* The one thing to do now, prominent, with everything else that is allowed under it. */
function NextStep({ order, onAction, isBusy }) {
  const next = orderNextStep(order)
  const more = moreActions(order)
  const Icon = ACTION_ICONS[next.id]
  return (
    <section className="flex flex-col gap-3 rounded-2xl border bg-muted/40 p-4" aria-labelledby="order-next-step">
      <h3 id="order-next-step" className="font-sans text-sm font-semibold tracking-tight">Next Step</h3>
      {next.id === "none" ? (
        <p className="text-base font-medium">Nothing to Do</p>
      ) : (
        <Button type="button" className="h-11 w-full rounded-full px-5 sm:w-fit" disabled={isBusy(next.id)} onClick={() => onAction(next.id)}>
          {Icon && <Icon data-icon="inline-start" />}
          {next.label}
        </Button>
      )}
      {next.reason && <p className="text-sm text-pretty text-muted-foreground">{next.reason}</p>}
      {more.length > 0 && (
        <div className="flex flex-col gap-2 border-t pt-3">
          <h4 className="text-xs font-medium text-muted-foreground">More Actions</h4>
          <div className="flex flex-wrap gap-2">
            {more.map((action) => {
              const ActionIcon = ACTION_ICONS[action.id]
              return (
                <Button
                  key={action.id}
                  type="button"
                  size="sm"
                  variant={action.destructive ? "ghost" : "outline"}
                  className={cn("rounded-full", action.destructive && "text-destructive")}
                  disabled={isBusy(action.id)}
                  onClick={() => onAction(action.id)}
                >
                  {ActionIcon && <ActionIcon data-icon="inline-start" />}
                  {action.label}
                </Button>
              )
            })}
          </div>
        </div>
      )}
    </section>
  )
}

/**
 * Everything about one print order, in a side panel: what to do next, who it is for and
 * where it goes, what was bought and for how much, how it was paid, the card, the vendor,
 * the files and the customer's notes. One request loads it (GET /admin/orders/:id).
 *
 *   orderId   the order named in the page address (?order=<id>), or ""
 *   missing   an id the server did not know: the panel says so instead of showing an order
 *   order / error / loading / onRetry   that order's load (useAdminResource)
 *   onAction(actionId)                  runs an action on this order (useOrderActions)
 *   onCloseAutoFocus                    sends the keyboard back to the row that opened the panel
 */
export function OrderDetailSheet({ orderId, missing, order, error, loading, onRetry, onClose, onCloseAutoFocus, onAction, isBusy }) {
  const open = Boolean(orderId || missing)
  // Kept while the panel animates closed, after the address has let go of the order.
  const lastOrder = useLastValue(order)
  const lastId = useLastValue(orderId || missing || null)
  const view = order || (open ? null : lastOrder)
  const id = orderId || missing || lastId || ""
  const status = view ? ORDER_STATUS[view.status] || { label: view.status, variant: "outline" } : null

  return (
    <Sheet open={open} onOpenChange={(next) => { if (!next) onClose() }}>
      <SheetContent className="gap-0 font-sans data-[side=right]:w-full data-[side=right]:sm:max-w-2xl" onCloseAutoFocus={onCloseAutoFocus}>
        <SheetHeader className="gap-2 border-b pr-12">
          <div className="flex flex-wrap items-center gap-2">
            <SheetTitle className="font-sans text-xl font-medium tracking-tight">
              Order {!missing && id && <span className="font-mono">{shortId(id)}</span>}
            </SheetTitle>
            {view && (
              <>
                <Badge variant={status.variant}>{status.label}</Badge>
                <PaymentStatusBadge order={view} />
                {view.payment?.test_mode && <TestModeBadge />}
                {view.is_team_order && <Badge variant="secondary">Team Order</Badge>}
              </>
            )}
          </div>
          <SheetDescription className={cn(!view && "sr-only")}>
            {view
              ? `Placed ${nepalDateTime(view.created_at)}`
              : missing ? "No order has this ID." : "Order details."}
          </SheetDescription>
          {view && <Progress status={view.status} />}
        </SheetHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto p-4 pb-8">
          {missing ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon"><PackageX aria-hidden="true" /></EmptyMedia>
                <EmptyTitle>Order Not Found</EmptyTitle>
                <EmptyDescription>
                  No order has the ID <span className="font-mono break-all">{missing}</span>.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button type="button" variant="outline" className="rounded-full" onClick={onClose}>Back to Orders</Button>
              </EmptyContent>
            </Empty>
          ) : !view && loading ? (
            <div className="flex flex-col gap-4" role="status" aria-label="Loading order details">
              <Skeleton className="h-32 rounded-2xl" />
              <Skeleton className="h-40 rounded-xl" />
              <Skeleton className="h-40 rounded-xl" />
              <Skeleton className="h-28 rounded-xl" />
            </div>
          ) : !view ? (
            <Alert variant="destructive">
              <CircleAlert />
              <AlertTitle>Order Details Did Not Load</AlertTitle>
              <AlertDescription>
                <p>{error || "Something went wrong."}</p>
                <Button type="button" variant="outline" size="sm" className="mt-3 rounded-full" onClick={onRetry}>Try Again</Button>
              </AlertDescription>
            </Alert>
          ) : (
            <>
              {error && (
                <Alert variant="destructive">
                  <CircleAlert />
                  <AlertTitle>The Order Could Not Be Refreshed</AlertTitle>
                  <AlertDescription>
                    <p>{error} What is shown may be out of date.</p>
                    <Button type="button" variant="outline" size="sm" className="mt-3 rounded-full" onClick={onRetry}>Try Again</Button>
                  </AlertDescription>
                </Alert>
              )}
              <NextStep order={view} onAction={onAction} isBusy={isBusy} />
              <OrderDetailSections order={view} onAction={onAction} isBusy={isBusy} />
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
