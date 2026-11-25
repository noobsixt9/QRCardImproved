import { useState } from "react"
import { BadgeCheck, Truck, XCircle } from "lucide-react"
import { toast } from "sonner"
import { PaymentProofImage } from "@/components/app/print/bank-parts"
import { COURIERS, OTHER, zoneLabel } from "@/components/app/print/delivery"
import { formatDateTime, parseOrderNotes, shortId } from "@/components/app/print/order-status"
import { canMarkPaid, formatPaisa, methodLabel } from "@/components/app/print/payment"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { adminOrderDeskApi, adminOrdersApi } from "@/services/saasApi"

/* Parts of the admin Orders page for delivery, tracking and payments checked by hand. */

function Row({ label, children }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="shrink-0 text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right text-sm font-medium break-words">{children}</dd>
    </div>
  )
}

/** Where an order goes, as far as it was recorded. Orders from before zones show what they have. */
function DeliveryDetails({ order }) {
  const details = parseOrderNotes(order.notes)
  return (
    <dl className="flex flex-col divide-y rounded-xl bg-muted/50 px-4 py-1">
      {details ? (
        <>
          <Row label="Name">{details.name || "—"}</Row>
          <Row label="Phone"><span className="tabular-nums">{details.phone || "—"}</span></Row>
          <Row label="Address">{details.address || "—"}</Row>
        </>
      ) : (
        <Row label="Order Notes">{order.notes || "None"}</Row>
      )}
      <Row label="Zone">{zoneLabel(order.delivery_zone) || "Not Recorded"}</Row>
      {order.delivery_city && <Row label="City">{order.delivery_city}</Row>}
      {order.delivery_landmark && <Row label="Nearby Landmark">{order.delivery_landmark}</Row>}
      {details?.extra && <Row label="Customer Notes">{details.extra}</Row>}
      {order.buyer_company && <Row label="Company">{order.buyer_company}</Row>}
      {order.buyer_pan && <Row label="PAN / VAT Number"><span className="font-mono tabular-nums">{order.buyer_pan}</span></Row>}
    </dl>
  )
}

/* Mounted fresh for each order, so the form starts from that order's own values. */
function TrackingForm({ order, onSaved, onClose }) {
  const listed = COURIERS.includes(order.courier_name)
  const [courierChoice, setCourierChoice] = useState(listed ? order.courier_name : order.courier_name ? OTHER : "")
  const [courierOther, setCourierOther] = useState(listed ? "" : order.courier_name || "")
  const [tracking, setTracking] = useState(order.tracking_number || "")
  const [problem, setProblem] = useState("")
  const [saving, setSaving] = useState(false)

  const courier = courierChoice === OTHER ? courierOther.trim() : courierChoice
  const number = tracking.trim()
  const cancelled = order.status === "CANCELLED"

  const save = async (event) => {
    event.preventDefault()
    if (number && !courier) { setProblem("Choose the courier for this tracking number."); return }
    setSaving(true)
    setProblem("")
    try {
      const updated = await adminOrdersApi.setTracking(order.id, { courier_name: courier, tracking_number: number })
      toast.success(updated.tracking_number ? "Tracking details saved." : "Tracking details cleared.")
      onSaved?.(updated)
      onClose()
    } catch (err) {
      setProblem(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-4">
      <DeliveryDetails order={order} />

      {cancelled ? (
        <p className="text-sm text-muted-foreground">This order was cancelled, so tracking details cannot be added.</p>
      ) : (
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="tracking-courier">Courier</FieldLabel>
            <Select value={courierChoice} onValueChange={setCourierChoice}>
              <SelectTrigger id="tracking-courier" className="w-full">
                <SelectValue placeholder="Select Courier" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {COURIERS.map((name) => <SelectItem key={name} value={name}>{name}</SelectItem>)}
                  <SelectItem value={OTHER}>Other</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
          {courierChoice === OTHER && (
            <Field>
              <FieldLabel htmlFor="tracking-courier-other">Courier Name</FieldLabel>
              <Input id="tracking-courier-other" type="text" maxLength={60} value={courierOther} onChange={(e) => setCourierOther(e.target.value)} placeholder="e.g. Own Rider" />
            </Field>
          )}
          <Field data-invalid={Boolean(problem) || undefined}>
            <FieldLabel htmlFor="tracking-number">Tracking Number</FieldLabel>
            <Input
              id="tracking-number"
              type="text"
              maxLength={60}
              className="font-mono"
              value={tracking}
              onChange={(e) => setTracking(e.target.value)}
              placeholder="As printed on the courier's slip"
              aria-invalid={Boolean(problem) || undefined}
            />
            {problem
              ? <FieldError>{problem}</FieldError>
              : <FieldDescription>The customer is notified. Leave blank to clear.</FieldDescription>}
          </Field>
        </FieldGroup>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Close</Button>
        {!cancelled && (
          <Button type="submit" disabled={saving || (!number && !order.tracking_number && !courier && !order.courier_name)}>
            {saving ? <Spinner data-icon="inline-start" /> : <Truck data-icon="inline-start" />}
            {saving ? "Saving…" : "Save Tracking"}
          </Button>
        )}
      </DialogFooter>
    </form>
  )
}

/** Delivery details of one order and the form for its courier and tracking number. */
export function TrackingDialog({ order, open, onOpenChange, onSaved }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-sans text-lg font-medium tracking-tight">
            Delivery for Order {order ? shortId(order.id) : ""}
          </DialogTitle>
          <DialogDescription className="sr-only">Delivery and tracking.</DialogDescription>
        </DialogHeader>
        {order && <TrackingForm key={order.id} order={order} onSaved={onSaved} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

/** The customer's bank transfer slip, with Mark as Paid or Request New Slip while the order is still unpaid. */
export function ProofDialog({ order, open, onOpenChange, onMarkPaid, onRejected }) {
  const [rejecting, setRejecting] = useState(false)
  const [note, setNote] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  const close = (nextOpen) => {
    if (!nextOpen) {
      setRejecting(false)
      setNote("")
      setError("")
    }
    onOpenChange(nextOpen)
  }

  const submitReject = async (e) => {
    e.preventDefault()
    const clean = note.trim()
    if (clean.length < 5) {
      setError("Say why a new transfer slip is needed, in at least 5 characters.")
      return
    }
    setBusy(true)
    setError("")
    try {
      const updated = await adminOrderDeskApi.rejectProof(order.id, { note: clean })
      toast.success(`Transfer slip for Order ${shortId(order.id)} rejected. The customer has been notified.`)
      onRejected?.(updated)
      close(false)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="font-sans text-lg font-medium tracking-tight">
            Payment Proof for Order {order ? shortId(order.id) : ""}
          </DialogTitle>
          <DialogDescription>
            {order
              ? `${formatPaisa(order.total_amount)} by ${methodLabel(order.payment_method)}${order.payment_proof_at ? `. Uploaded ${formatDateTime(order.payment_proof_at)}` : ""}`
              : ""}
          </DialogDescription>
        </DialogHeader>
        {order && open && <PaymentProofImage key={`${order.id}:${order.payment_proof_at || ""}`} orderId={order.id} admin />}

        {rejecting && canMarkPaid(order) && (
          <form onSubmit={submitReject} className="flex flex-col gap-3 rounded-xl border p-4">
            <Field data-invalid={Boolean(error) || undefined}>
              <FieldLabel htmlFor="reject-proof-note">Reason for Requesting a New Slip</FieldLabel>
              <Input
                id="reject-proof-note"
                type="text"
                maxLength={200}
                value={note}
                onChange={(e) => { setNote(e.target.value); setError("") }}
                placeholder="e.g. Slip is cropped and reference number is not visible"
                disabled={busy}
                autoFocus
              />
              {error ? <FieldError>{error}</FieldError> : <FieldDescription>Sent to the customer.</FieldDescription>}
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => { setRejecting(false); setError("") }}>
                Cancel
              </Button>
              <Button type="submit" size="sm" variant="destructive" disabled={busy}>
                {busy && <Spinner data-icon="inline-start" />}
                {busy ? "Rejecting…" : "Reject Slip & Notify Customer"}
              </Button>
            </div>
          </form>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => close(false)}>Close</Button>
          {canMarkPaid(order) && order?.payment_method === "BANK_TRANSFER" && !rejecting && (
            <Button type="button" variant="outline" className="text-destructive" onClick={() => setRejecting(true)}>
              <XCircle data-icon="inline-start" />
              Request New Slip
            </Button>
          )}
          {canMarkPaid(order) && !rejecting && (
            <Button type="button" onClick={() => onMarkPaid(order)}>
              <BadgeCheck data-icon="inline-start" />
              Mark as Paid
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Asks before an order is marked paid by hand: it cannot be undone from this page. */
export function MarkPaidConfirm({ order, open, onOpenChange, onConfirm }) {
  const cash = order?.payment_method === "COD"
  // An order from before prices were stored has no amount: the server prices it when it is marked paid.
  const priced = Number.isInteger(order?.total_amount) && order.total_amount > 0
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="font-sans text-lg font-medium tracking-tight">
            Mark Order {order ? shortId(order.id) : ""} as Paid
          </AlertDialogTitle>
          <AlertDialogDescription>
            {order
              ? `Confirm that ${priced ? formatPaisa(order.total_amount) : "the payment"} was received ${cash ? "in cash" : "in the bank account"}. This cannot be undone.`
              : ""}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Not Yet</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>Mark as Paid</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
