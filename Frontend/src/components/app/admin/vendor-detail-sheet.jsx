import { adminPath } from "@/config/surface-routes"
import { Link } from "react-router-dom"
import { ArrowRight, Ban, CircleAlert, CircleCheck, Package, Pencil, Truck } from "lucide-react"
import { orderDetailPath } from "@/components/app/admin/admin-links"
import { telHref } from "@/components/app/admin/order-detail-view"
import { useLastValue } from "@/components/app/admin/people-use-last-value"
import { ORDER_STATUS, shortId } from "@/components/app/admin/print-status"
import { Count, Detail, Section } from "@/components/app/admin/sheet-parts"
import { longDate } from "@/components/app/admin/users-admin"
import { formatDate } from "@/components/app/print/order-status"
import { formatPaisa, PAYMENT_STATE, paymentState } from "@/components/app/print/payment"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"

const LINK = "underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"

/**
 * Everything about one print vendor, in a side panel: how to reach them, whether they can
 * be sent orders, their workload and the orders they hold. One request loads it
 * (GET /admin/vendors/:id); the page owns that load, so it can refresh the panel after an
 * edit or a block.
 *
 *   vendorId   the vendor named in the page address (?vendor=<id>), or ""
 *   row        the vendor's row from the list, shown in the header while the details load
 *   vendor / missing / error / loading / onRetry   that load
 *   onEdit(vendor), onBlock(vendor), onActivate(vendor)   the page's own dialogs and actions,
 *   opened over this panel; `busy` is true while a block or an activation is running
 */
export function VendorDetailSheet({ vendorId, row, vendor, missing, error, loading, onRetry, onClose, onCloseAutoFocus, onEdit, onBlock, onActivate, busy = false }) {
  const open = Boolean(vendorId)
  // Kept while the panel animates closed, after the address has let go of the vendor.
  const lastVendor = useLastValue(vendor)
  const lastRow = useLastValue(row)
  const view = vendor || (open ? null : lastVendor)
  const head = view || (open ? row : lastRow) || null
  const orders = view?.orders || []
  const phone = telHref(view?.phone)

  return (
    <Sheet open={open} onOpenChange={(next) => { if (!next) onClose() }}>
      <SheetContent className="gap-0 font-sans data-[side=right]:w-full data-[side=right]:sm:max-w-2xl" onCloseAutoFocus={onCloseAutoFocus}>
        <SheetHeader className="gap-2 border-b pr-12">
          <div className="flex flex-wrap items-center gap-2">
            <SheetTitle className="font-sans text-xl font-medium tracking-tight [overflow-wrap:anywhere]">{head?.name || "Vendor"}</SheetTitle>
            {typeof head?.is_active === "boolean" && (
              <Badge variant={head.is_active ? "default" : "destructive"}>{head.is_active ? "Active" : "Blocked"}</Badge>
            )}
          </div>
          <SheetDescription className="[overflow-wrap:anywhere]">
            {missing
              ? "No vendor has this ID."
              : head?.email
                ? `${head.email} · ${head.address || "Address Not Given"}`
                : "Vendor details."}
          </SheetDescription>
        </SheetHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto p-4 pb-8">
          {missing ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon"><Truck aria-hidden="true" /></EmptyMedia>
                <EmptyTitle>Vendor Not Found</EmptyTitle>
                <EmptyDescription>
                  No vendor has the ID <span className="font-mono break-all">{vendorId}</span>.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button type="button" variant="outline" className="rounded-full" onClick={onClose}>Back to Vendors</Button>
              </EmptyContent>
            </Empty>
          ) : !view && loading ? (
            <div className="flex flex-col gap-4" role="status" aria-label="Loading vendor details">
              <Skeleton className="h-28 rounded-xl" />
              <Skeleton className="h-24 rounded-xl" />
              <Skeleton className="h-48 rounded-xl" />
            </div>
          ) : !view ? (
            <Alert variant="destructive">
              <CircleAlert />
              <AlertTitle>Vendor Details Did Not Load</AlertTitle>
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
                  <AlertTitle>The Vendor Could Not Be Refreshed</AlertTitle>
                  <AlertDescription>
                    <p>{error} What is shown may be out of date.</p>
                    <Button type="button" variant="outline" size="sm" className="mt-3 rounded-full" onClick={onRetry}>Try Again</Button>
                  </AlertDescription>
                </Alert>
              )}

              <Section title="Contact">
                <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
                  <Detail label="Email">
                    {view.email ? <a href={`mailto:${view.email}`} className={LINK}>{view.email}</a> : "Not Given"}
                  </Detail>
                  <Detail label="Phone">
                    {view.phone ? phone ? <a href={phone} className={`${LINK} tabular-nums`}>{view.phone}</a> : view.phone : "Not Given"}
                  </Detail>
                  <Detail label="Location">{view.address || "Not Given"}</Detail>
                  <Detail label="Added">{longDate(view.created_at)}</Detail>
                </dl>
              </Section>

              <Section
                title="Status"
                description={view.is_active ? undefined : "Existing orders stay until reassigned."}
              >
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" className="h-9 rounded-full px-4" onClick={() => onEdit(view)}>
                    <Pencil data-icon="inline-start" />
                    Edit Details
                  </Button>
                  {view.is_active ? (
                    <Button type="button" variant="ghost" className="h-9 rounded-full px-4 text-destructive" disabled={busy} onClick={() => onBlock(view)}>
                      <Ban data-icon="inline-start" />
                      Block Vendor
                    </Button>
                  ) : (
                    <Button type="button" className="h-9 rounded-full px-4" disabled={busy} onClick={() => onActivate(view)}>
                      <CircleCheck data-icon="inline-start" />
                      Activate Vendor
                    </Button>
                  )}
                </div>
              </Section>

              <Section title="Workload">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Count label="Open Orders" value={view.open_order_count ?? 0} hint="Confirmed or processing" />
                  <Count label="Total Orders" value={view.order_count ?? 0} />
                  <Count label="Completed" value={view.completed_order_count ?? 0} />
                  <Count label="Cards" value={(view.total_cards_printed ?? 0).toLocaleString("en-US")} />
                </div>
              </Section>

              <Section
                title="Orders"
                description={view.order_count > orders.length ? `Newest ${orders.length} of ${view.order_count}` : undefined}
              >
                {orders.length === 0 ? (
                  <Empty className="border">
                    <EmptyHeader>
                      <EmptyMedia variant="icon"><Truck aria-hidden="true" /></EmptyMedia>
                      <EmptyTitle>No Orders Sent Yet</EmptyTitle>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <>
                    <ul className="flex flex-col divide-y rounded-xl border">
                      {orders.map((order) => {
                        const status = ORDER_STATUS[order.status] || { label: order.status, variant: "outline" }
                        const payment = PAYMENT_STATE[paymentState(order)]
                        return (
                          <li key={order.id}>
                            <Link
                              to={orderDetailPath(order.id)}
                              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 p-3 text-sm no-underline! outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50"
                            >
                              <span className="flex min-w-0 flex-col">
                                <span className="font-mono font-medium">{shortId(order.id)}</span>
                                <span className="text-xs text-muted-foreground tabular-nums [overflow-wrap:anywhere]">
                                  {formatDate(order.created_at)} · @{order.user?.username || "user"} · {order.quantity} cards
                                </span>
                              </span>
                              <span className="flex flex-wrap items-center gap-1.5">
                                <Badge variant={status.variant}>{status.label}</Badge>
                                <Badge variant={payment.variant}>{payment.label}</Badge>
                                <span className="min-w-20 text-right font-medium tabular-nums">{formatPaisa(order.total_amount)}</span>
                              </span>
                            </Link>
                          </li>
                        )
                      })}
                    </ul>
                    <div>
                      <Button variant="outline" className="h-9 rounded-full px-4" asChild>
                        <Link to={adminPath("orders", `?vendor_id=${encodeURIComponent(view.id)}`)} className="no-underline!">
                          <Package data-icon="inline-start" />
                          All Orders of This Vendor
                          <ArrowRight data-icon="inline-end" />
                        </Link>
                      </Button>
                    </div>
                  </>
                )}
              </Section>

              <Section title="Notes">
                {view.notes
                  ? <p className="rounded-xl bg-muted/50 px-4 py-3 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{view.notes}</p>
                  : <p className="text-sm text-muted-foreground">None</p>}
              </Section>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
