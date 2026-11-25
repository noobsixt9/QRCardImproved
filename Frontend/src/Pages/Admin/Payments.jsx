import { adminPath } from "@/config/surface-routes"
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight, BadgeCheck, Banknote, CircleAlert, CreditCard, Download, FilterX,
  Image as ImageIcon, Landmark, Layers, ReceiptText, RefreshCw, RotateCcw, Search, Undo2, Wallet, X,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { orderDetailPath } from "@/components/app/admin/admin-links";
import { MoneySummary } from "@/components/app/admin/dashboard-parts";
import { canMarkRefunded, isRefunded, refundNeeded, saveBlob } from "@/components/app/admin/orders-desk";
import { OrdersPager } from "@/components/app/admin/orders-toolbar";
import { PeopleStat, PersonCell } from "@/components/app/admin/people-parts";
import { PrintOrderStatus, PrintPageSkeleton } from "@/components/app/admin/print-parts";
import { shortId } from "@/components/app/admin/print-status";
import { RefundDialog } from "@/components/app/admin/refund-dialog";
import { initialsOf } from "@/components/app/admin/users-admin";
import { PageBody, PageHeader, PANEL } from "@/components/app/page";
import { MarkPaidConfirm, ProofDialog } from "@/components/app/print/admin-order-parts";
import { downloadReceipt } from "@/components/app/print/order-files";
import { formatDate, formatDateTime } from "@/components/app/print/order-status";
import { canMarkPaid, formatPaisa, methodLabel } from "@/components/app/print/payment";
import { PaymentStatusBadge, TestModeBadge } from "@/components/app/print/payment-parts";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { adminOrderDeskApi, adminOrdersApi, adminPaymentsApi } from "@/services/saasApi";

const METHOD_META = [
  { key: "ESEWA", param: "esewa", label: "eSewa", icon: Wallet },
  { key: "KHALTI", param: "khalti", label: "Khalti", icon: CreditCard },
  { key: "BANK_TRANSFER", param: "bank_transfer", label: "Bank Transfer / Fonepay", icon: Landmark },
  { key: "COD", param: "cod", label: "Cash on Delivery", icon: Banknote },
];

const ATTEMPT_STATUS_BADGE = {
  PAID: { label: "Paid", variant: "default" },
  INITIATED: { label: "Initiated", variant: "secondary" },
  EXPIRED: { label: "Expired", variant: "outline" },
  CANCELLED: { label: "Cancelled", variant: "outline" },
  FAILED: { label: "Failed", variant: "destructive" },
};

const SETTLEMENT_QUEUES = [
  { id: "proofs", label: "Proofs to Verify", note: "Bank transfers with a slip uploaded, waiting for review" },
  { id: "refunds", label: "Refunds Needed", note: "Cancelled paid orders that need a manual refund recorded" },
  { id: "unpaid_cod", label: "Unpaid COD", note: "Accepted cash-on-delivery orders not yet marked paid" },
  { id: "refunded", label: "Refunded", note: "Cancelled orders where a refund has been recorded" },
];

const AdminPayments = () => {
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [round, setRound] = useState(0);

  // Settlement queues state (orders needing payment action)
  const [queue, setQueue] = useState("proofs");
  const [queuePage, setQueuePage] = useState(1);
  const [queueOrders, setQueueOrders] = useState([]);
  const [queueMeta, setQueueMeta] = useState(null);
  const [queueLoading, setQueueLoading] = useState(false);
  const [queueError, setQueueError] = useState("");

  // Gateway attempts state (eSewa & Khalti transactions)
  const [attemptQuery, setAttemptQuery] = useState("");
  const [attemptSearch, setAttemptSearch] = useState("");
  const [providerFilter, setProviderFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [flagFilter, setFlagFilter] = useState("all");
  const [attemptPage, setAttemptPage] = useState(1);
  const [attempts, setAttempts] = useState([]);
  const [attemptsMeta, setAttemptsMeta] = useState(null);
  const [attemptsLoading, setAttemptsLoading] = useState(false);
  const [recheckingRef, setRecheckingRef] = useState("");

  // Dialog targets for settlement orders
  const [proofId, setProofId] = useState(null);
  const [paidId, setPaidId] = useState(null);
  const [refund, setRefund] = useState({ id: null, open: false });
  const [markingPaid, setMarkingPaid] = useState(false);
  const [receiptFor, setReceiptFor] = useState(null);
  const [exporting, setExporting] = useState(false);

  const reloadAll = useCallback(() => setRound((r) => r + 1), []);

  useEffect(() => {
    let live = true;
    adminPaymentsApi
      .summary()
      .then((res) => {
        if (live) {
          setSummary(res);
          setError("");
        }
      })
      .catch((err) => {
        if (live) setError(err.message || "Could not load payment summary");
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => { live = false; };
  }, [round]);

  // Load settlement queue orders
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        setQueueLoading(true);
        // "Unpaid COD" lists exactly the orders its count is made of: the server's
        // cod_to_collect rule (accepted orders only, never pending or cancelled ones).
        const res = await adminOrderDeskApi.list({ queue: queue === "unpaid_cod" ? "cod_to_collect" : queue, page: queuePage });
        if (live) {
          setQueueOrders(Array.isArray(res.data) ? res.data : []);
          setQueueMeta(res.meta || null);
          setQueueError("");
        }
      } catch (err) {
        // The rows of another queue are never left under this queue's name.
        if (live) {
          setQueueOrders([]);
          setQueueMeta(null);
          setQueueError(err.message || "This queue could not be loaded.");
        }
      } finally {
        if (live) setQueueLoading(false);
      }
    })();
    return () => { live = false; };
  }, [queue, queuePage, round]);

  // Load online gateway attempts
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        setAttemptsLoading(true);
        const res = await adminPaymentsApi.attempts({
          q: attemptSearch || undefined,
          provider: providerFilter === "all" ? undefined : providerFilter,
          status: statusFilter === "all" ? undefined : statusFilter,
          flag: flagFilter === "all" ? undefined : flagFilter,
          page: attemptPage,
        });
        if (live) {
          setAttempts(Array.isArray(res.data) ? res.data : []);
          setAttemptsMeta(res.meta || null);
        }
      } catch (err) {
        if (live) toast.error(err.message);
      } finally {
        if (live) setAttemptsLoading(false);
      }
    })();
    return () => { live = false; };
  }, [attemptSearch, providerFilter, statusFilter, flagFilter, attemptPage, round]);

  const orderById = (id) => queueOrders.find((o) => o.id === id) || null;

  const markPaid = async (id) => {
    if (!id || markingPaid) return;
    setMarkingPaid(true);
    try {
      await adminOrdersApi.markPaid(id);
      toast.success(`Order ${shortId(id)} marked as paid. The customer has been notified.`);
      setProofId(null);
      reloadAll();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setMarkingPaid(false);
      setPaidId(null);
    }
  };

  const getReceipt = async (id) => {
    if (receiptFor) return;
    setReceiptFor(id);
    try {
      await downloadReceipt(id, { admin: true });
      toast.success("Payment receipt downloaded.");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setReceiptFor(null);
    }
  };

  const exportAccountingCsv = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const file = await adminOrderDeskApi.exportCsv({});
      saveBlob(file.blob, file.filename);
      toast.success(`Exported ${file.rows.toLocaleString("en-US")} ${file.rows === 1 ? "order" : "orders"} for accounting.`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setExporting(false);
    }
  };

  const recheckAttempt = async (reference) => {
    if (recheckingRef) return;
    setRecheckingRef(reference);
    try {
      const res = await adminPaymentsApi.recheckAttempt(reference);
      const outcome = res.data?.outcome;
      if (outcome === "PAID") {
        toast.success(res.message || `Payment ${reference} confirmed as Paid.`);
      } else {
        toast.info(res.message || `Provider status checked for ${reference}.`);
      }
      reloadAll();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setRecheckingRef("");
    }
  };

  const money = summary?.money;
  const queues = summary?.queues || {};
  const byMethod = summary?.by_method || {};
  const attemptStats = summary?.attempts || {};
  // Plan purchases are reported apart: every other money figure on this page is print order revenue.
  const planRevenue = summary?.plan_revenue;
  const hasAttemptFilters = Boolean(attemptSearch || providerFilter !== "all" || statusFilter !== "all" || flagFilter !== "all");

  return (
    <AppShell admin title="Payments">
      <PageBody>
        <PageHeader
          eyebrow="Print & Billing"
          title="Payments & Settlements"
          description="Verify bank transfer slips, track COD collections, process refunds, and inspect gateway attempts."
        >
          <Button variant="outline" className="h-10 rounded-full px-4" disabled={exporting} onClick={exportAccountingCsv}>
            {exporting ? <Spinner data-icon="inline-start" /> : <Download data-icon="inline-start" />}
            {exporting ? "Exporting…" : "Accounting CSV"}
          </Button>
          <Button className="h-10 rounded-full px-4" disabled={loading} onClick={() => { setLoading(true); reloadAll(); }}>
            <RefreshCw data-icon="inline-start" />
            Refresh
          </Button>
        </PageHeader>

        {error && (
          <Alert variant="destructive">
            <CircleAlert aria-hidden="true" />
            <AlertTitle>Payments Did Not Load</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {!summary && loading ? (
          <PrintPageSkeleton label="Loading payments" panels={2} />
        ) : !summary ? null : (
          <>
            {/* Top 4 KPIs */}
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <PeopleStat
                icon={Banknote}
                label="Paid Revenue"
                value={formatPaisa(money?.paid_revenue?.amount || 0)}
                note={`${money?.paid_revenue?.orders || 0} settled orders (all time)`}
              />
              <PeopleStat
                icon={Landmark}
                label="Proofs to Verify"
                value={queues.proofs ?? 0}
              />
              <PeopleStat
                icon={Wallet}
                label="COD to Collect"
                value={formatPaisa(money?.cod_to_collect?.amount || 0)}
                note={`${queues.unpaid_cod ?? 0} active COD orders`}
              />
              <PeopleStat
                icon={Undo2}
                label="Refunds Needed"
                value={queues.refunds ?? 0}
                note={`${money?.refunded?.orders || 0} already refunded (${formatPaisa(money?.refunded?.amount || 0)})`}
              />
            </div>

            {/* Plan purchases: their own figure, never added to the print order revenue above. */}
            {planRevenue && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border bg-card px-4 py-3 text-sm">
                <Layers className="size-5 shrink-0 text-signal" aria-hidden="true" />
                <p className="min-w-0 flex-1 text-pretty">
                  <span className="font-medium">Plan revenue: <span className="tabular-nums">{formatPaisa(planRevenue.paid?.amount || 0)}</span></span>{" "}
                  <span className="text-muted-foreground tabular-nums">
                    · {planRevenue.paid?.purchases || 0} {planRevenue.paid?.purchases === 1 ? "purchase" : "purchases"}
                    {planRevenue.proofs > 0 && ` · ${planRevenue.proofs} ${planRevenue.proofs === 1 ? "slip" : "slips"} to check`}
                  </span>
                </p>
                <Button variant="ghost" size="sm" className="rounded-full" asChild>
                  <Link to={adminPath("plans")}>
                    Plan Purchases
                    <ArrowUpRight data-icon="inline-end" />
                  </Link>
                </Button>
              </div>
            )}

            {/* Revenue Breakdown by Payment Method */}
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {METHOD_META.map((item) => {
                const stats = byMethod[item.key] || { paid_amount: 0, paid_orders: 0, unpaid_amount: 0, unpaid_orders: 0 };
                return (
                  <Card key={item.key} className={cn(PANEL, "gap-3")}>
                    <CardHeader>
                      <CardDescription className="flex items-center gap-2">
                        <item.icon className="size-4 text-signal" aria-hidden="true" />
                        {item.label}
                      </CardDescription>
                      <CardAction>
                        <Button variant="ghost" size="sm" className="h-7 rounded-full px-2.5 text-xs" asChild>
                          <Link to={adminPath("orders", `?method=${item.param}`)}>
                            Orders
                            <ArrowUpRight data-icon="inline-end" />
                          </Link>
                        </Button>
                      </CardAction>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-1">
                      <p className="font-sans text-2xl font-semibold tracking-tight tabular-nums">
                        {formatPaisa(stats.paid_amount)}
                      </p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {stats.paid_orders} paid {stats.paid_orders === 1 ? "order" : "orders"}
                        {stats.unpaid_orders > 0 && ` · ${stats.unpaid_orders} unpaid (${formatPaisa(stats.unpaid_amount)})`}
                      </p>
                    </CardContent>
                  </Card>
                );
              })}
            </div>

            {money && <MoneySummary money={money} />}

            {/* Two Tabs: Settlements Queue & Online Gateway Attempts */}
            <Tabs defaultValue="settlements" className="gap-4">
              <TabsList className="w-full sm:w-fit">
                <TabsTrigger value="settlements">
                  Settlement Queues
                  {(queues.proofs + queues.refunds) > 0 && (
                    <Badge variant="default" className="ml-1.5 tabular-nums">{queues.proofs + queues.refunds}</Badge>
                  )}
                </TabsTrigger>
                <TabsTrigger value="gateway">
                  eSewa &amp; Khalti Gateway Ledger
                  <Badge variant="outline" className="ml-1.5 tabular-nums">{attemptStats.total ?? 0}</Badge>
                </TabsTrigger>
              </TabsList>

              {/* Tab 1: Settlement Queues */}
              <TabsContent value="settlements">
                <Card className={PANEL}>
                  <CardHeader>
                    <CardTitle className="text-xl tracking-tight">Order Settlements</CardTitle>
                    <CardDescription>
                      Review transfer slips, unpaid COD deliveries, and cancelled paid orders awaiting refund.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-4">
                    <div className="-mx-1 overflow-x-auto px-1 py-1">
                      <ToggleGroup
                        type="single"
                        variant="outline"
                        aria-label="Settlement queues"
                        value={queue}
                        onValueChange={(val) => {
                          if (val) {
                            setQueue(val);
                            setQueuePage(1);
                          }
                        }}
                      >
                        {SETTLEMENT_QUEUES.map((q) => (
                          <ToggleGroupItem key={q.id} value={q.id} className="rounded-full px-3" title={q.note}>
                            {q.label}
                            <Badge
                              variant={(queues[q.id] || 0) > 0 && q.id !== "refunded" ? "default" : "outline"}
                              className="tabular-nums"
                            >
                              {queues[q.id] ?? 0}
                            </Badge>
                          </ToggleGroupItem>
                        ))}
                      </ToggleGroup>
                    </div>

                    {queueError ? (
                      <Alert variant="destructive">
                        <CircleAlert aria-hidden="true" />
                        <AlertTitle>This Queue Did Not Load</AlertTitle>
                        <AlertDescription>{queueError}</AlertDescription>
                      </Alert>
                    ) : queueOrders.length === 0 ? (
                      <Empty className="border">
                        <EmptyHeader>
                          <EmptyMedia variant="icon"><BadgeCheck aria-hidden="true" /></EmptyMedia>
                          <EmptyTitle>{queueLoading ? "Loading Queue…" : "Nothing Waiting in This Queue"}</EmptyTitle>
                        </EmptyHeader>
                      </Empty>
                    ) : (
                      <div className={cn("transition-opacity", queueLoading && "opacity-60")}>
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Order</TableHead>
                              <TableHead>Customer</TableHead>
                              <TableHead>Method &amp; Amount</TableHead>
                              <TableHead>Billing / PAN</TableHead>
                              <TableHead>Order Status</TableHead>
                              <TableHead>Date</TableHead>
                              <TableHead className="text-right">Action</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {queueOrders.map((order) => (
                              <TableRow key={order.id}>
                                <TableCell className="font-mono text-xs font-medium">
                                  <Link to={orderDetailPath(order.id)} className="underline underline-offset-4">
                                    {shortId(order.id)}
                                  </Link>
                                </TableCell>
                                <TableCell>
                                  <PersonCell
                                    initials={initialsOf(order.user?.username)}
                                    name={order.user?.username || "User"}
                                    note={order.user?.email || order.user?.phone}
                                  />
                                </TableCell>
                                <TableCell>
                                  <div className="flex flex-col items-start gap-1">
                                    <span className="inline-flex flex-wrap items-center gap-1.5">
                                      <PaymentStatusBadge order={order} />
                                      {order.payment?.test_mode && <TestModeBadge />}
                                      {refundNeeded(order) && <Badge variant="destructive">Refund Needed</Badge>}
                                      {isRefunded(order) && <Badge variant="outline">Refunded</Badge>}
                                    </span>
                                    <span className="text-xs text-muted-foreground tabular-nums">
                                      {methodLabel(order.payment_method)} · {order.total_amount ? formatPaisa(order.total_amount) : "Amount Not Recorded"}
                                    </span>
                                    {isRefunded(order) && (
                                      <span className="text-xs text-muted-foreground tabular-nums">
                                        Refunded {formatPaisa(order.refund_amount)} · {order.refund_note}
                                      </span>
                                    )}
                                  </div>
                                </TableCell>
                                <TableCell>
                                  {order.buyer_company || order.buyer_pan ? (
                                    <div className="flex flex-col text-xs">
                                      <span className="font-medium">{order.buyer_company || "—"}</span>
                                      {order.buyer_pan && <span className="font-mono text-muted-foreground">PAN {order.buyer_pan}</span>}
                                    </div>
                                  ) : (
                                    <span className="text-xs text-muted-foreground">—</span>
                                  )}
                                </TableCell>
                                <TableCell>
                                  <PrintOrderStatus status={order.status} />
                                </TableCell>
                                <TableCell className="text-xs text-muted-foreground tabular-nums">
                                  {formatDate(order.created_at)}
                                </TableCell>
                                <TableCell className="text-right">
                                  <div className="flex flex-wrap justify-end gap-1.5">
                                    {order.has_payment_proof && (
                                      <Button size="sm" variant="outline" className="rounded-full" onClick={() => setProofId(order.id)}>
                                        <ImageIcon data-icon="inline-start" />
                                        View Slip
                                      </Button>
                                    )}
                                    {canMarkPaid(order) && (
                                      <Button
                                        size="sm"
                                        variant={order.has_payment_proof ? "default" : "outline"}
                                        className="rounded-full"
                                        disabled={markingPaid}
                                        onClick={() => setPaidId(order.id)}
                                      >
                                        <BadgeCheck data-icon="inline-start" />
                                        Mark Paid
                                      </Button>
                                    )}
                                    {canMarkRefunded(order) && (
                                      <Button size="sm" variant="outline" className="rounded-full" onClick={() => setRefund({ id: order.id, open: true })}>
                                        <Undo2 data-icon="inline-start" />
                                        Mark Refunded
                                      </Button>
                                    )}
                                    {isRefunded(order) && (
                                      <Button size="sm" variant="ghost" className="rounded-full" onClick={() => setRefund({ id: order.id, open: true })}>
                                        Details
                                      </Button>
                                    )}
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="rounded-full"
                                      disabled={receiptFor === order.id}
                                      onClick={() => getReceipt(order.id)}
                                    >
                                      <ReceiptText data-icon="inline-start" />
                                      Receipt
                                    </Button>
                                  </div>
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    )}

                    <OrdersPager meta={queueMeta} loading={queueLoading} onPage={setQueuePage} />
                  </CardContent>
                </Card>
              </TabsContent>

              {/* Tab 2: Online Gateway Attempts (eSewa & Khalti) */}
              <TabsContent value="gateway">
                <Card className={PANEL}>
                  <CardHeader>
                    <CardTitle className="text-xl tracking-tight">Online Gateway Attempts (eSewa &amp; Khalti)</CardTitle>
                    <CardDescription>
                      Recheck asks the provider for the current status.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-4">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          setAttemptSearch(attemptQuery.trim());
                          setAttemptPage(1);
                        }}
                        className="flex w-full gap-2 sm:max-w-md"
                      >
                        <InputGroup className="h-10">
                          <InputGroupAddon><Search /></InputGroupAddon>
                          <InputGroupInput
                            type="text"
                            placeholder="Reference (QRC-…), pidx, order ID, username"
                            value={attemptQuery}
                            onChange={(e) => setAttemptQuery(e.target.value)}
                          />
                          {(attemptQuery || attemptSearch) && (
                            <InputGroupAddon align="inline-end">
                              <InputGroupButton
                                type="button"
                                size="icon-xs"
                                aria-label="Clear search"
                                onClick={() => { setAttemptQuery(""); setAttemptSearch(""); setAttemptPage(1); }}
                              >
                                <X />
                              </InputGroupButton>
                            </InputGroupAddon>
                          )}
                        </InputGroup>
                        <Button type="submit" variant="outline" className="h-10 shrink-0">Search</Button>
                      </form>

                      <div className="flex flex-wrap items-center gap-2">
                        <Select value={providerFilter} onValueChange={(v) => { setProviderFilter(v); setAttemptPage(1); }}>
                          <SelectTrigger className="h-10 w-36" aria-label="Filter by provider"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              <SelectItem value="all">All Providers</SelectItem>
                              <SelectItem value="ESEWA">eSewa</SelectItem>
                              <SelectItem value="KHALTI">Khalti</SelectItem>
                            </SelectGroup>
                          </SelectContent>
                        </Select>

                        <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setAttemptPage(1); }}>
                          <SelectTrigger className="h-10 w-40" aria-label="Filter by attempt status"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              <SelectItem value="all">Any Status</SelectItem>
                              <SelectItem value="PAID">Paid</SelectItem>
                              <SelectItem value="INITIATED">Initiated</SelectItem>
                              <SelectItem value="EXPIRED">Expired</SelectItem>
                              <SelectItem value="CANCELLED">Cancelled</SelectItem>
                              <SelectItem value="FAILED">Failed</SelectItem>
                            </SelectGroup>
                          </SelectContent>
                        </Select>

                        <Select value={flagFilter} onValueChange={(v) => { setFlagFilter(v); setAttemptPage(1); }}>
                          <SelectTrigger className="h-10 w-44" aria-label="Filter by mode"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              <SelectItem value="all">All Attempts</SelectItem>
                              <SelectItem value="duplicate">Duplicate Payments</SelectItem>
                              <SelectItem value="live">Live Mode Only</SelectItem>
                              <SelectItem value="sandbox">Sandbox / Test Mode</SelectItem>
                            </SelectGroup>
                          </SelectContent>
                        </Select>

                        {hasAttemptFilters && (
                          <Button
                            type="button"
                            variant="ghost"
                            className="h-10"
                            onClick={() => {
                              setAttemptQuery("");
                              setAttemptSearch("");
                              setProviderFilter("all");
                              setStatusFilter("all");
                              setFlagFilter("all");
                              setAttemptPage(1);
                            }}
                          >
                            <FilterX data-icon="inline-start" />
                            Clear
                          </Button>
                        )}
                      </div>
                    </div>

                    {attempts.length === 0 ? (
                      <Empty className="border">
                        <EmptyHeader>
                          <EmptyMedia variant="icon"><CreditCard aria-hidden="true" /></EmptyMedia>
                          <EmptyTitle>{attemptsLoading ? "Loading Attempts…" : "No Online Payment Attempts Found"}</EmptyTitle>
                          {hasAttemptFilters && (
                            <EmptyDescription>Try clearing the search or status filters.</EmptyDescription>
                          )}
                        </EmptyHeader>
                      </Empty>
                    ) : (
                      <div className={cn("transition-opacity", attemptsLoading && "opacity-60")}>
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Reference</TableHead>
                              <TableHead>Provider</TableHead>
                              <TableHead>Customer</TableHead>
                              <TableHead>Paid For</TableHead>
                              <TableHead className="text-right">Amount</TableHead>
                              <TableHead>Status</TableHead>
                              <TableHead>Started</TableHead>
                              <TableHead className="text-right">Action</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {attempts.map((item) => {
                              const badge = ATTEMPT_STATUS_BADGE[item.status] || { label: item.status, variant: "outline" };
                              return (
                                <TableRow key={item.id}>
                                  <TableCell>
                                    <div className="flex flex-col gap-0.5">
                                      <span className="font-mono text-xs font-medium">{item.reference}</span>
                                      {item.provider_ref && (
                                        <span className="font-mono text-xs text-muted-foreground">Ref: {item.provider_ref}</span>
                                      )}
                                    </div>
                                  </TableCell>
                                  <TableCell>
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-medium">{methodLabel(item.provider)}</span>
                                      {item.test_mode && <TestModeBadge />}
                                    </div>
                                  </TableCell>
                                  <TableCell>
                                    <PersonCell
                                      initials={initialsOf(item.user?.username)}
                                      name={item.user?.username || "User"}
                                      note={item.user?.email || item.user?.phone}
                                    />
                                  </TableCell>
                                  <TableCell>
                                    {item.target === "PLAN_PURCHASE" ? (
                                      // A plan purchase, not a print order: it is handled on the Plans page.
                                      <div className="flex flex-col items-start gap-0.5">
                                        <Badge variant="outline">Plan Purchase</Badge>
                                        <Link to={adminPath("plans")} className="text-xs font-medium underline underline-offset-4">
                                          {item.plan_purchase ? `${item.plan_purchase.plan_name}, ${item.plan_purchase.months} ${item.plan_purchase.months === 1 ? "month" : "months"}` : shortId(item.plan_purchase_id)}
                                        </Link>
                                      </div>
                                    ) : item.order_id ? (
                                      <Link
                                        to={orderDetailPath(item.order_id)}
                                        className="font-mono text-xs font-medium underline underline-offset-4"
                                      >
                                        {shortId(item.order_id)}
                                      </Link>
                                    ) : (
                                      <span className="text-xs text-muted-foreground">—</span>
                                    )}
                                  </TableCell>
                                  <TableCell className="text-right font-medium tabular-nums">
                                    {formatPaisa(item.amount)}
                                  </TableCell>
                                  <TableCell>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <Badge variant={badge.variant}>{badge.label}</Badge>
                                      {item.duplicate && <Badge variant="destructive">Duplicate Payment</Badge>}
                                    </div>
                                  </TableCell>
                                  <TableCell className="text-xs text-muted-foreground tabular-nums">
                                    <div>{formatDateTime(item.created_at)}</div>
                                    {item.paid_at && <div className="text-foreground">Paid {formatDateTime(item.paid_at)}</div>}
                                  </TableCell>
                                  <TableCell className="text-right">
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="rounded-full"
                                      disabled={recheckingRef === item.reference}
                                      onClick={() => recheckAttempt(item.reference)}
                                    >
                                      {recheckingRef === item.reference ? (
                                        <Spinner data-icon="inline-start" />
                                      ) : (
                                        <RotateCcw data-icon="inline-start" />
                                      )}
                                      {recheckingRef === item.reference ? "Checking…" : "Recheck"}
                                    </Button>
                                  </TableCell>
                                </TableRow>
                              );
                            })}
                          </TableBody>
                        </Table>
                      </div>
                    )}

                    <OrdersPager meta={attemptsMeta} loading={attemptsLoading} onPage={setAttemptPage} />
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          </>
        )}
      </PageBody>

      <ProofDialog
        order={orderById(proofId)}
        open={Boolean(proofId)}
        onOpenChange={(open) => !open && setProofId(null)}
        onMarkPaid={(order) => setPaidId(order.id)}
        onRejected={() => { setProofId(null); reloadAll(); }}
      />

      <MarkPaidConfirm
        order={orderById(paidId)}
        open={Boolean(paidId)}
        onOpenChange={(open) => !open && !markingPaid && setPaidId(null)}
        onConfirm={() => markPaid(paidId)}
      />

      <RefundDialog
        order={orderById(refund.id)}
        open={refund.open}
        onOpenChange={(open) => setRefund((current) => ({ ...current, open }))}
        onSaved={() => reloadAll()}
      />
    </AppShell>
  );
};

export default AdminPayments;
