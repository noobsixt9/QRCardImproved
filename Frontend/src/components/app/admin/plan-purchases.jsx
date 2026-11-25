import { useState } from "react"
import { Banknote, CircleAlert, Clock, FlaskConical, ImageIcon, Receipt, Search, TriangleAlert, Undo2 } from "lucide-react"
import { toast } from "sonner"
import { PeopleConfirm } from "@/components/app/admin/people-parts"
import { useLastValue } from "@/components/app/admin/people-use-last-value"
import { nepalDate } from "@/components/app/admin/plan-admin"
import { useAdminResource } from "@/components/app/admin/use-admin-resource"
import { PANEL } from "@/components/app/page"
import { PlanRefundDialog } from "@/components/app/admin/plan-refund-dialog"
import { breakdownRows, canMarkPaid, canRefund, canRejectSlip, PURCHASE_STATE, purchaseState, refundState } from "@/components/app/plans/purchase"
import { PurchaseSlipImage } from "@/components/app/plans/purchase-slip"
import { shortId } from "@/components/app/print/order-status"
import { formatPaisa, methodLabel } from "@/components/app/print/payment"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { cn } from "@/lib/utils"
import { adminPurchasesApi } from "@/services/saasApi"

const FILTERS = [
  { value: "all", label: "All", params: {} },
  { value: "proof", label: "Slips to Check", params: { proof: 1 } },
  { value: "pending", label: "Pending", params: { status: "PENDING" } },
  { value: "paid", label: "Paid", params: { status: "PAID" } },
  { value: "refunded", label: "Refunded", params: { refunded: 1 } },
  { value: "cancelled", label: "Cancelled", params: { status: "CANCELLED" } },
  { value: "expired", label: "Expired", params: { status: "EXPIRED" } },
]
const NOTE_MAX = 200
const SLIP_LABELS = { loading: "Loading the transfer slip", failed: "The Slip Could Not Be Loaded", alt: "The buyer's transfer slip" }

// The list is asked for by one string, so a change of filter, search or page is a new request.
const fetchPurchases = (key) => adminPurchasesApi.list(JSON.parse(key))

const months = (count) => `${count} ${count === 1 ? "Month" : "Months"}`
const term = (purchase) => `${months(purchase.months)}${purchase.billing_period === "YEARLY" ? ", Yearly" : ""}`
const KIND_LABELS = { EXTEND: "Renewal", CHANGE: "Plan Change" }
const ROW_LABELS = { list: "List", change: "Change credit", coupon: "Coupon", credit: "Store credit", refunded: "Refunded" }
/** The lines under an amount: what came off the list price and what was refunded. Empty when neither. */
const amountNotes = (purchase) => breakdownRows(purchase)
  .filter((row) => row.key !== "total" && (row.key !== "list" || purchase.list_amount !== purchase.amount))
  .map((row) => `${ROW_LABELS[row.key]}${row.code ? ` ${row.code}` : ""} ${row.amount < 0 ? `- ${formatPaisa(-row.amount)}` : formatPaisa(row.amount)}`)
/** Method in words; a purchase covered by credit or a coupon had none. */
const methodName = (method) => (method === "NONE" ? "No Payment Needed" : methodLabel(method))
const buyerName = (user) => user?.full_name || user?.username || "Deleted account"

function Figure({ icon: Icon, label, value, note }) {
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-xl border p-3">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-signal"><Icon className="size-4" aria-hidden="true" /></span>
      <div className="flex min-w-0 flex-col">
        <span className="truncate font-sans text-lg font-semibold tracking-tight tabular-nums">{value}</span>
        <span className="truncate text-xs text-muted-foreground" title={note ? `${label} · ${note}` : label}>{label}{note ? ` · ${note}` : ""}</span>
      </div>
    </div>
  )
}

/* Reject Proof: the note is sent to the buyer, so it is required. Mounted fresh for each purchase. */
function RejectForm({ purchase, onDone, onClose }) {
  const [note, setNote] = useState("")
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    if (note.trim().length < 3) { setError("Say what is wrong with the slip. The buyer reads this."); return }
    setSaving(true)
    setError("")
    try {
      await adminPurchasesApi.rejectProof(purchase.id, { note: note.trim() })
      toast.success("The slip was rejected and the buyer was notified.")
      onDone()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <FieldGroup>
        <Field data-invalid={Boolean(error) || undefined}>
          <FieldLabel htmlFor="purchase-reject-note">Note to the Buyer</FieldLabel>
          <Textarea
            id="purchase-reject-note" rows={3} maxLength={NOTE_MAX} aria-invalid={Boolean(error) || undefined}
            placeholder="e.g. The amount is cut off. Please upload the full slip."
            value={note} onChange={(event) => setNote(event.target.value)}
          />
          {error ? <FieldError>{error}</FieldError> : <FieldDescription>The buyer is asked for a new slip.</FieldDescription>}
        </Field>
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="destructive" disabled={saving}>
          {saving && <Spinner data-icon="inline-start" />}
          Reject Slip
        </Button>
      </DialogFooter>
    </form>
  )
}

/**
 * The Purchases section of the admin's Plans page: accounts buying a plan themselves. A list
 * with filters and search, and for bank transfers the slip, Mark Paid (which activates the
 * plan on the account) and Reject Slip. eSewa and Khalti purchases are settled by the provider
 * only: they are re-checked on the Payments page. English only.
 */
export function PlanPurchases() {
  const [filter, setFilter] = useState("all")
  const [typed, setTyped] = useState("")
  const [q, setQ] = useState("")
  const [page, setPage] = useState(1)
  const [slip, setSlip] = useState(null)
  const [reject, setReject] = useState(null)
  const [mark, setMark] = useState(null)
  const [refund, setRefund] = useState(null)
  const [busy, setBusy] = useState(false)
  const [refusal, setRefusal] = useState("")
  const shownSlip = useLastValue(slip)
  const shownReject = useLastValue(reject)
  const shownMark = useLastValue(mark)
  const shownRefund = useLastValue(refund)

  const params = { ...FILTERS.find((item) => item.value === filter).params, ...(q ? { q } : {}), page, limit: 20 }
  const { data: answer, error, loading, reload } = useAdminResource(fetchPurchases, JSON.stringify(params), { keepPrevious: true })
  const purchases = answer?.data || []
  const meta = answer?.meta
  const summary = answer?.summary

  const choose = (value) => { setFilter(value); setPage(1) }
  const search = (event) => { event.preventDefault(); setQ(typed.trim()); setPage(1) }

  const markPaid = async () => {
    const purchase = mark
    setMark(null)
    setBusy(true)
    setRefusal("")
    try {
      await adminPurchasesApi.markPaid(purchase.id)
      toast.success(purchase.team ? `Paid: ${purchase.line}, for the team ${purchase.team.name || ""}.` : `${purchase.plan.name} is now active for ${buyerName(purchase.user)}.`)
    } catch (err) {
      setRefusal(err.message)
    } finally {
      setBusy(false)
      reload()
    }
  }

  return (
    <Card className={PANEL}>
      <CardHeader>
        <CardTitle className="text-xl tracking-tight">Plan Purchases</CardTitle>
        <CardDescription>Verify bank transfer slips, confirm payments, and record refunds for plan purchases.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {answer && !answer.enforced && (
          <Alert>
            <TriangleAlert aria-hidden="true" />
            <AlertTitle>Plans Are on Sale While Limits Are Not Enforced</AlertTitle>
            <AlertDescription>Paid plans unlock nothing yet.</AlertDescription>
          </Alert>
        )}

        {summary && (
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Figure
              icon={Banknote} label="Plan Revenue" value={formatPaisa(summary.paid.amount)}
              note={summary.paid.refunded > 0 ? `${summary.paid.purchases} paid, after ${formatPaisa(summary.paid.refunded)} refunded` : `${summary.paid.purchases} paid`}
            />
            <Figure icon={FlaskConical} label="Sandbox" value={formatPaisa(summary.sandbox.amount)} note={`${summary.sandbox.purchases} test`} />
            <Figure icon={Clock} label="Pending" value={summary.pending.toLocaleString("en-US")} />
            <Figure icon={ImageIcon} label="Slips to Check" value={summary.proofs.toLocaleString("en-US")} />
          </div>
        )}

        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <ToggleGroup type="single" variant="outline" size="sm" spacing={0} value={filter} onValueChange={(value) => value && choose(value)} aria-label="Which purchases to show" className="flex-wrap justify-start">
            {FILTERS.map((item) => <ToggleGroupItem key={item.value} value={item.value} className="px-3">{item.label}</ToggleGroupItem>)}
          </ToggleGroup>
          <form onSubmit={search} className="flex w-full gap-2 lg:max-w-sm" role="search">
            <Input
              type="search" className="h-9" maxLength={100} aria-label="Search purchases by user or plan"
              placeholder="Search by name, username, email or phone" value={typed} onChange={(event) => setTyped(event.target.value)}
            />
            <Button type="submit" variant="secondary" className="h-9 rounded-full px-4">
              <Search data-icon="inline-start" />
              Search
            </Button>
          </form>
        </div>

        {(error || refusal) && (
          <Alert variant="destructive">
            <CircleAlert aria-hidden="true" />
            <AlertTitle>{refusal ? "The Purchase Was Not Marked Paid" : "Purchases Did Not Load"}</AlertTitle>
            <AlertDescription>
              <p>{refusal || error}</p>
              <Button type="button" variant="outline" size="sm" className="mt-3 rounded-full" onClick={() => { setRefusal(""); reload() }}>
                {refusal ? "Dismiss" : "Try Again"}
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {!answer && loading && <Skeleton className="h-40 rounded-xl" role="status" aria-label="Loading purchases" />}

        {answer && purchases.length === 0 && (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon"><Receipt aria-hidden="true" /></EmptyMedia>
              <EmptyTitle>{filter === "all" && !q ? "No Purchases Yet" : "No Purchases Match"}</EmptyTitle>
              {(filter !== "all" || q) && <EmptyDescription>Nothing matches this filter and search.</EmptyDescription>}
            </EmptyHeader>
          </Empty>
        )}

        {answer && purchases.length > 0 && (
          <div className={cn("flex flex-col gap-3", loading && "opacity-60")} aria-busy={loading}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Buyer</TableHead>
                  <TableHead>Plan</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>Method</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Period</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {purchases.map((purchase) => {
                  const state = PURCHASE_STATE[purchaseState(purchase)]
                  return (
                    <TableRow key={purchase.id}>
                      <TableCell>
                        <div className="flex min-w-0 flex-col">
                          <span className="font-medium [overflow-wrap:anywhere]">{buyerName(purchase.user)}</span>
                          <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{purchase.user?.email || purchase.user?.phone || purchase.user?.username || ""}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col">
                          {/* A team plan purchase: the server's own line (seats and period), and the team it is for. */}
                          <span className="[overflow-wrap:anywhere]">{purchase.team ? purchase.line : `${purchase.plan.name} · ${term(purchase)}`}</span>
                          {purchase.team && <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"><Badge variant="secondary">Team</Badge><span className="[overflow-wrap:anywhere]">{purchase.team.name || "Deleted team"}</span></span>}
                          <span className="font-mono text-xs text-muted-foreground">{shortId(purchase.id)}{KIND_LABELS[purchase.kind] ? ` · ${KIND_LABELS[purchase.kind]}` : ""}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        <div className="flex flex-col items-end">
                          <span className="font-medium">{formatPaisa(purchase.amount)}</span>
                          <span className="text-xs text-muted-foreground">{formatPaisa(purchase.unit_price)} / month</span>
                          {amountNotes(purchase).map((line) => <span key={line} className="text-xs text-muted-foreground">{line}</span>)}
                        </div>
                      </TableCell>
                      <TableCell>{methodName(purchase.payment_method)}</TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant={state.variant}>{state.label}</Badge>
                          {purchase.test_mode && <Badge variant="outline" className="border-dashed">Test Mode</Badge>}
                          {refundState(purchase) !== "none" && (
                            <Badge variant="outline" className="border-destructive/40 text-destructive" title={purchase.refund_note ? `${purchase.refund_note}${purchase.refunded_by_name ? ` (recorded by ${purchase.refunded_by_name})` : ""}` : undefined}>
                              {refundState(purchase) === "full" ? "Refunded" : "Part Refunded"}
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {purchase.status === "PAID" && purchase.starts_at
                          ? `${nepalDate(purchase.starts_at)} to ${nepalDate(purchase.ends_at)}`
                          : `Started ${nepalDate(purchase.created_at)}`}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {purchase.has_payment_proof && (
                            <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => setSlip(purchase)}>View Slip</Button>
                          )}
                          {canMarkPaid(purchase) && (
                            <Button type="button" size="sm" className="rounded-full" disabled={busy} onClick={() => setMark(purchase)}>Mark Paid</Button>
                          )}
                          {canRejectSlip(purchase) && (
                            <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={busy} onClick={() => setReject(purchase)}>Reject Slip</Button>
                          )}
                          {canRefund(purchase) && (
                            <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={busy} onClick={() => setRefund(purchase)}>
                              <Undo2 data-icon="inline-start" />
                              Record Refund
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
            {meta && meta.totalPages > 1 && (
              <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
                <span className="tabular-nums">Page {meta.page} of {meta.totalPages} · {meta.total.toLocaleString("en-US")} purchases</span>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={page <= 1 || loading} onClick={() => setPage((current) => current - 1)}>Previous</Button>
                  <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={page >= meta.totalPages || loading} onClick={() => setPage((current) => current + 1)}>Next</Button>
                </div>
              </div>
            )}
          </div>
        )}
      </CardContent>

      <Dialog open={Boolean(slip)} onOpenChange={(open) => { if (!open) setSlip(null) }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto font-sans">
          <DialogHeader>
            <DialogTitle className="font-sans font-medium tracking-tight">Transfer Slip</DialogTitle>
            <DialogDescription>
              {shownSlip ? `${buyerName(shownSlip.user)} · ${shownSlip.plan.name}, ${months(shownSlip.months)} · ${formatPaisa(shownSlip.amount)} · ${shortId(shownSlip.id)}` : ""}
            </DialogDescription>
          </DialogHeader>
          {shownSlip && <PurchaseSlipImage key={`${shownSlip.id}:${shownSlip.payment_proof_at || ""}`} purchaseId={shownSlip.id} admin labels={SLIP_LABELS} />}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(reject)} onOpenChange={(open) => { if (!open) setReject(null) }}>
        <DialogContent className="font-sans">
          <DialogHeader>
            <DialogTitle className="font-sans font-medium tracking-tight">Reject Transfer Slip</DialogTitle>
            <DialogDescription>
              {shownReject ? `${buyerName(shownReject.user)} · ${shownReject.plan.name}, ${months(shownReject.months)} · ${formatPaisa(shownReject.amount)}` : ""}
            </DialogDescription>
          </DialogHeader>
          {shownReject && <RejectForm key={shownReject.id} purchase={shownReject} onClose={() => setReject(null)} onDone={() => { setReject(null); reload() }} />}
        </DialogContent>
      </Dialog>

      <PlanRefundDialog purchase={refund} shown={shownRefund} onClose={() => setRefund(null)} onDone={() => { setRefund(null); reload() }} />

      <PeopleConfirm
        open={Boolean(mark)}
        onClose={() => setMark(null)}
        onConfirm={markPaid}
        title={shownMark ? `Mark ${formatPaisa(shownMark.amount)} Paid` : ""}
        description={shownMark
          ? shownMark.team
            ? `Confirm ${formatPaisa(shownMark.amount)} from ${buyerName(shownMark.user)} has arrived. The plan applies to team ${shownMark.team.name || ""}.`
            : `Confirm ${formatPaisa(shownMark.amount)} from ${buyerName(shownMark.user)} has arrived. ${shownMark.plan.name} starts immediately.`
          : ""}
        confirmText="Mark Paid"
        destructive={false}
      />
    </Card>
  )
}
