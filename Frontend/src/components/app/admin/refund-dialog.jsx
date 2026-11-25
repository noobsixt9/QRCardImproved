import { useState } from "react"
import { BadgeCheck, Info } from "lucide-react"
import { toast } from "sonner"
import { shortId } from "@/components/app/admin/print-status"
import { formatDateTime } from "@/components/app/print/order-status"
import { formatPaisa, methodLabel } from "@/components/app/print/payment"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { adminOrderDeskApi } from "@/services/saasApi"
import { buildRefundPayload, isRefunded } from "./orders-desk"

function Row({ label, children }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="shrink-0 text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right text-sm font-medium break-words">{children}</dd>
    </div>
  )
}

/* A refund that is already on record: what, when, how and by whom. Admins only. */
function RefundRecord({ order, onClose }) {
  return (
    <div className="flex flex-col gap-4">
      <dl className="flex flex-col divide-y rounded-xl bg-muted/50 px-4 py-1">
        <Row label="Refunded"><span className="tabular-nums">{formatPaisa(order.refund_amount)}</span></Row>
        <Row label="Customer Paid"><span className="tabular-nums">{formatPaisa(order.total_amount)} by {methodLabel(order.payment_method)}</span></Row>
        <Row label="Recorded On"><span className="tabular-nums">{formatDateTime(order.refunded_at)}</span></Row>
        <Row label="Recorded By">{order.refunded_by_name || "Not Known"}</Row>
        <Row label="Note">{order.refund_note || "None"}</Row>
      </dl>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Close</Button>
      </DialogFooter>
    </div>
  )
}

/* Mounted fresh for each order, so the form starts from that order's own total. */
function RefundForm({ order, onSaved, onClose }) {
  const [rupees, setRupees] = useState(() => String(order.total_amount / 100))
  const [note, setNote] = useState("")
  const [errors, setErrors] = useState({})
  // The checked payload waits here while the admin reads the confirmation.
  const [pending, setPending] = useState(null)
  const [saving, setSaving] = useState(false)

  const review = (event) => {
    event.preventDefault()
    const built = buildRefundPayload({ rupees, note }, order.total_amount)
    setErrors(built.errors || {})
    if (!built.errors) setPending(built.payload)
  }

  const record = async () => {
    if (!pending || saving) return
    setSaving(true)
    try {
      const updated = await adminOrderDeskApi.markRefunded(order.id, pending)
      toast.success(`Refund of ${formatPaisa(updated.refund_amount)} recorded for order ${shortId(order.id)}. The customer has been told in the app.`)
      onSaved?.(updated)
      onClose()
    } catch (err) {
      const field = err.body?.errors?.[0]?.field
      if (field === "amount" || field === "note") setErrors({ [field]: err.message })
      else if (err.status === 400) setErrors({ amount: err.message })
      else toast.error(err.message)
    } finally {
      setSaving(false)
      setPending(null)
    }
  }

  return (
    <form onSubmit={review} className="flex flex-col gap-4" noValidate>
      <Alert>
        <Info />
        <AlertTitle>This Does Not Send Any Money</AlertTitle>
        <AlertDescription>
          Send the money yourself first. This only records it.
        </AlertDescription>
      </Alert>

      <dl className="flex flex-col divide-y rounded-xl bg-muted/50 px-4 py-1">
        <Row label="Customer">{order.user?.username || order.user?.email || "Unknown"}</Row>
        <Row label="Customer Paid"><span className="tabular-nums">{formatPaisa(order.total_amount)} by {methodLabel(order.payment_method)}</span></Row>
        {order.payment?.provider_ref && <Row label="Payment Reference"><span className="font-mono text-xs">{order.payment.provider_ref}</span></Row>}
      </dl>

      <FieldGroup>
        <Field data-invalid={errors.amount ? true : undefined}>
          <FieldLabel htmlFor="refund-amount">Amount Refunded (Rs.)</FieldLabel>
          <Input id="refund-amount" type="text" inputMode="decimal" maxLength={12} className="tabular-nums" value={rupees} onChange={(e) => setRupees(e.target.value)} aria-invalid={errors.amount ? true : undefined} disabled={saving} />
          {errors.amount
            ? <FieldError>{errors.amount}</FieldError>
            : <FieldDescription>Up to {formatPaisa(order.total_amount)}.</FieldDescription>}
        </Field>
        <Field data-invalid={errors.note ? true : undefined}>
          <FieldLabel htmlFor="refund-note">How It Was Sent</FieldLabel>
          <Input id="refund-note" type="text" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. eSewa refund, ref 000ABC" aria-invalid={errors.note ? true : undefined} disabled={saving} />
          {errors.note
            ? <FieldError>{errors.note}</FieldError>
            : <FieldDescription>Admins only.</FieldDescription>}
        </Field>
      </FieldGroup>

      <DialogFooter>
        <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={saving}>
          {saving ? <Spinner data-icon="inline-start" /> : <BadgeCheck data-icon="inline-start" />}
          {saving ? "Recording…" : "Mark Refunded"}
        </Button>
      </DialogFooter>

      <AlertDialog open={Boolean(pending)} onOpenChange={(open) => { if (!open && !saving) setPending(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-sans text-lg font-medium tracking-tight">
              Record a Refund of {pending ? formatPaisa(pending.amount) : ""}
            </AlertDialogTitle>
            <AlertDialogDescription>
              Confirm you have sent {pending ? formatPaisa(pending.amount) : ""} to the customer. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Not Yet</AlertDialogCancel>
            <AlertDialogAction disabled={saving} onClick={(event) => { event.preventDefault(); record() }}>
              {saving ? "Recording…" : "Yes, I Sent It"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  )
}

/**
 * For a cancelled, paid order: records a refund the admin has already sent by hand, or,
 * once one is on record, shows it. No money moves here.
 */
export function RefundDialog({ order, open, onOpenChange, onSaved }) {
  const recorded = isRefunded(order)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-sans text-lg font-medium tracking-tight">
            {recorded ? "Refund for" : "Mark Refunded:"} Order {order ? shortId(order.id) : ""}
          </DialogTitle>
          <DialogDescription className="sr-only">Refund for this order.</DialogDescription>
        </DialogHeader>
        {order && (recorded
          ? <RefundRecord order={order} onClose={() => onOpenChange(false)} />
          : <RefundForm key={order.id} order={order} onSaved={onSaved} onClose={() => onOpenChange(false)} />)}
      </DialogContent>
    </Dialog>
  )
}
