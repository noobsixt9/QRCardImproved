import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CircleAlert, CircleCheck, Clock, Loader, Package, PanelRight, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { PageBody, PageHeader, PANEL } from "@/components/app/page";
import { vendorDetailPath } from "@/components/app/admin/admin-links";
import { OrderDetailSheet } from "@/components/app/admin/order-detail-sheet";
import { OrderDialogs } from "@/components/app/admin/order-dialogs";
import { orderNextStep } from "@/components/app/admin/order-next-step";
import {
  apiFilters, EXPORT_MAX_ROWS, filtersFromParams, hasFilters, initialsOf, isRefunded, ORDER_QUEUES, paramsFromFilters, refundNeeded, saveBlob,
} from "@/components/app/admin/orders-desk";
import { OrdersPager, OrdersToolbar } from "@/components/app/admin/orders-toolbar";
import { PrintCustomer, PrintOrderStatus, PrintPageSkeleton, PrintStat } from "@/components/app/admin/print-parts";
import { shortId } from "@/components/app/admin/print-status";
import { useOrderActions } from "@/components/app/admin/use-order-actions";
import { useOrderDesk } from "@/components/app/admin/use-order-desk";
import { useOrderPanel } from "@/components/app/admin/use-order-panel";
import { TrackingLine } from "@/components/app/print/bank-parts";
import { zoneLine } from "@/components/app/print/delivery";
import { formatDate } from "@/components/app/print/order-status";
import { formatPaisa, methodLabel, paidByDiscounts } from "@/components/app/print/payment";
import { PaymentStatusBadge, TestModeBadge } from "@/components/app/print/payment-parts";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { adminOrderDeskApi } from "@/services/saasApi";

/*
 * The admin's print orders. The server pages, searches and filters them (20 to a page);
 * the number tiles and the queue counts are the server's counts over ALL orders, never a
 * count of the rows on screen. The filters live in the page address, so the dashboard can
 * link straight to a queue: /admin-orders?queue=proofs.
 *
 * A row shows where the order stands and its next step. Everything else about an order,
 * and every other action, is in its detail panel: /admin-orders?order=<id>.
 */
const AdminOrders = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = filtersFromParams(searchParams);
  const { orders, meta, error, loading, loadedOnce, summary, vendors, reload, applyOrder } = useOrderDesk(filters);

  // Changing a filter goes back to page 1; only the pager moves between pages.
  const changeFilters = (patch) => setSearchParams(paramsFromFilters({ ...filters, page: 1, ...patch }));

  // The detail panel of one order, and the actions a row and the panel share.
  const panel = useOrderPanel(filters);
  const actions = useOrderActions({ orders, applyOrder, reload, detail: panel.detail });

  // The accounting export: every order matching the filters, made by the server.
  const [exporting, setExporting] = useState(false);
  const [exportNote, setExportNote] = useState("");
  const exportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const file = await adminOrderDeskApi.exportCsv(apiFilters(filters));
      saveBlob(file.blob, file.filename);
      if (file.truncated) {
        setExportNote(`Exports hold the newest ${EXPORT_MAX_ROWS.toLocaleString("en-US")} rows.`);
        toast.warning(`Exported ${file.rows.toLocaleString("en-US")} of ${file.total.toLocaleString("en-US")} orders.`);
      } else {
        setExportNote("");
        toast.success(`Exported ${file.rows.toLocaleString("en-US")} ${file.rows === 1 ? "order" : "orders"}.`);
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setExporting(false);
    }
  };

  const counts = summary?.by_status;
  const activeQueue = ORDER_QUEUES.find((queue) => queue.id === filters.queue) || null;
  const filtered = hasFilters(filters);

  return (
    <AppShell admin title="Orders">
      <PageBody>
        <PageHeader
          eyebrow="Print"
          title="Print Orders"
          description="Manage print and NFC card orders, assign vendors, and update fulfilment status."
        >
          <Button className="h-10 rounded-full px-4" disabled={loading} onClick={reload}>
            <RefreshCw data-icon="inline-start" />
            Refresh Orders
          </Button>
        </PageHeader>

        {error && (
          <Alert variant="destructive">
            <CircleAlert />
            <AlertTitle>Orders Could Not Be Loaded</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {!loadedOnce ? (
          <PrintPageSkeleton label="Loading print orders" />
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <PrintStat icon={Package} label="Total Orders" value={counts ? counts.total : "—"} />
              <PrintStat icon={Clock} label="Pending" value={counts ? counts.pending : "—"} />
              <PrintStat icon={Loader} label="In Progress" value={counts ? counts.confirmed + counts.processing + counts.delivered : "—"} />
              <PrintStat icon={CircleCheck} label="Completed" value={counts ? counts.completed : "—"} note={counts ? `${counts.cancelled} cancelled` : undefined} />
            </div>

            <Card className={PANEL}>
              <CardHeader>
                <CardTitle className="text-xl tracking-tight">{activeQueue ? activeQueue.label : "All Printing Orders"}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <OrdersToolbar filters={filters} onChange={changeFilters} queues={summary?.queues} vendors={vendors} exporting={exporting} onExport={exportCsv} />

                {(exportNote || (meta && meta.total > EXPORT_MAX_ROWS)) && (
                  <Alert>
                    <CircleAlert />
                    <AlertTitle>Export Limit</AlertTitle>
                    <AlertDescription>
                      {exportNote || `Exports hold the newest ${EXPORT_MAX_ROWS.toLocaleString("en-US")} rows.`}
                    </AlertDescription>
                  </Alert>
                )}

                {orders.length === 0 ? (
                  <Empty className="border">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <Package />
                      </EmptyMedia>
                      <EmptyTitle>
                        {loading ? "Loading Orders" : meta?.total > 0 ? "No Orders on This Page" : filtered ? "No Orders Match" : "No Print Orders Yet"}
                      </EmptyTitle>
                      {!loading && !(meta?.total > 0) && (
                        activeQueue && !filters.q && filters.status === "all" && filters.payment === "all" && filters.method === "all" ? (
                          <EmptyDescription>Nothing is waiting in this queue.</EmptyDescription>
                        ) : filtered ? (
                          <EmptyDescription>Try a different search term or clear the filters.</EmptyDescription>
                        ) : null
                      )}
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <div className={cn("transition-opacity", loading && "opacity-60")} aria-busy={loading || undefined}>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Order</TableHead>
                        <TableHead>Customer</TableHead>
                        <TableHead>Items</TableHead>
                        <TableHead>Payment</TableHead>
                        <TableHead>Delivery</TableHead>
                        <TableHead>Vendor</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {orders.map((order) => {
                        const next = orderNextStep(order);
                        return (
                        <TableRow key={order.id}>
                          <TableCell>
                            <div className="flex flex-col items-start gap-0.5">
                              <button
                                type="button"
                                className="rounded-sm font-mono text-xs font-medium underline underline-offset-4 outline-none hover:text-signal focus-visible:ring-3 focus-visible:ring-ring/50"
                                aria-label={`Open the details of order ${shortId(order.id)}`}
                                onClick={() => panel.open(order.id)}
                              >
                                {shortId(order.id)}
                              </button>
                              <span className="text-xs text-muted-foreground tabular-nums">{formatDate(order.created_at)}</span>
                            </div>
                          </TableCell>
                          <TableCell>
                            <PrintCustomer
                              initials={initialsOf(order.user?.username)}
                              name={order.user?.username || "User"}
                              email={order.user?.email || order.user?.phone}
                            />
                          </TableCell>
                          <TableCell>
                            <div className="flex max-w-56 flex-col items-start gap-1">
                              <span className="text-sm font-medium tabular-nums">{order.quantity} Cards</span>
                              {order.is_team_order ? (
                                <span className="flex flex-wrap items-center gap-1.5">
                                  <Badge variant="secondary">Team Order</Badge>
                                  <Badge variant={order.has_print_file ? "secondary" : "outline"}>
                                    {order.has_print_file ? "Artwork Attached" : "Artwork Needed"}
                                  </Badge>
                                </span>
                              ) : (
                                <span className="text-xs whitespace-normal text-muted-foreground">
                                  {order.design_config?.paper_type || "Paper Not Set"} · {order.has_print_file ? "Print-Ready File" : "Legacy Layout"}
                                </span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-col items-start gap-1.5">
                              <span className="inline-flex flex-wrap items-center gap-1.5">
                                <PaymentStatusBadge order={order} />
                                {order.payment?.test_mode && <TestModeBadge />}
                              </span>
                              <span className="text-xs text-muted-foreground tabular-nums">
                                {paidByDiscounts(order)
                                  ? "No Payment Needed · Rs. 0"
                                  : `${methodLabel(order.payment_method)} · ${order.total_amount ? formatPaisa(order.total_amount) : "Amount Not Recorded"}`}
                              </span>
                              {refundNeeded(order) && <Badge variant="destructive">Refund Needed</Badge>}
                              {isRefunded(order) && <Badge variant="outline">Refunded {formatPaisa(order.refund_amount)}</Badge>}
                              {order.payment?.duplicate && <Badge variant="destructive">Duplicate Payment</Badge>}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex max-w-56 flex-col items-start gap-1.5">
                              <span className="text-sm whitespace-normal">{zoneLine(order) || <span className="text-muted-foreground">Zone Not Recorded</span>}</span>
                              <TrackingLine order={order} />
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex max-w-48 flex-col items-start gap-1.5">
                              {order.vendor ? (
                                <>
                                  <Link
                                    to={vendorDetailPath(order.vendor.id)}
                                    className="rounded-sm text-sm font-medium whitespace-normal underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                                    aria-label={`Open the details of vendor ${order.vendor.name}`}
                                  >
                                    {order.vendor.name}
                                  </Link>
                                  {order.vendor.is_active === false && <Badge variant="destructive">Blocked</Badge>}
                                </>
                              ) : (
                                <span className="text-sm text-muted-foreground">Not Assigned</span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <PrintOrderStatus status={order.status} />
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              {/* The one thing this order is waiting for; the same step its panel leads with. */}
                              {next.id !== "none" && (
                                <Button
                                  size="sm"
                                  className="rounded-full"
                                  disabled={actions.isBusy(next.id, order.id)}
                                  aria-label={`${next.label}: order ${shortId(order.id)}`}
                                  onClick={() => actions.run(next.id, order.id)}
                                >
                                  {next.label}
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="outline"
                                className="rounded-full"
                                aria-label={`Details of order ${shortId(order.id)}`}
                                onClick={() => panel.open(order.id)}
                              >
                                <PanelRight data-icon="inline-start" />
                                Details
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                  </div>
                )}

                <OrdersPager meta={meta} loading={loading} onPage={(page) => setSearchParams(paramsFromFilters({ ...filters, page }))} />
              </CardContent>
            </Card>
          </>
        )}
      </PageBody>

      <OrderDetailSheet
        orderId={panel.orderId}
        missing={panel.missing}
        order={panel.order}
        error={panel.error}
        loading={panel.loading}
        onRetry={panel.detail.reload}
        onClose={panel.close}
        onCloseAutoFocus={panel.returnFocus}
        onAction={(action) => actions.run(action, panel.orderId)}
        isBusy={(action) => actions.isBusy(action, panel.orderId)}
      />

      <OrderDialogs dialogs={actions.dialogs} vendors={vendors} changed={actions.changed} />
    </AppShell>
  );
};

export default AdminOrders;
