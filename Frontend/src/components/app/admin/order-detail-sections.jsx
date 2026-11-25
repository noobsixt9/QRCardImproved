import { Link } from "react-router-dom"
import { ArrowUpRight, Download, Eye, ReceiptText, Send, Truck, Users } from "lucide-react"
import { orderDetailPath, userDetailPath, vendorDetailPath } from "@/components/app/admin/admin-links"
import { DesignSides } from "@/components/app/admin/order-design-dialog"
import { OrderHistorySection } from "@/components/app/admin/order-history-section"
import {
  ATTEMPT_STATUS, deliveryOf, itemRows, nepalDateTime, priceBreakdown, recordedRows, telHref,
} from "@/components/app/admin/order-detail-view"
import { canSendToVendor, isRefunded, refundNeeded } from "@/components/app/admin/orders-desk"
import { shortId } from "@/components/app/admin/print-status"
import { Detail, Line, Section } from "@/components/app/admin/sheet-parts"
import { PaymentProofImage, TrackingLine } from "@/components/app/print/bank-parts"
import { zoneLine } from "@/components/app/print/delivery"
import { formatPaisa, methodLabel, paidByDiscounts } from "@/components/app/print/payment"
import { PaymentStatusBadge, TestModeBadge } from "@/components/app/print/payment-parts"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"

/* The sections of the order detail panel, below its header and Next Step. English only. */

const LINK = "underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
const NONE = <span className="font-normal text-muted-foreground">Not Recorded</span>

function CustomerDelivery({ order, onAction }) {
  const customer = order.customer || order.user || null
  const delivery = deliveryOf(order)
  const phone = telHref(delivery.phone)
  const cancelled = order.status === "CANCELLED"

  return (
    <Section title="Customer & Delivery">
      <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
        <Detail label="Account">
          {customer ? (
            <Link to={userDetailPath(customer.id)} className={LINK}>
              {customer.full_name ? `${customer.full_name} (@${customer.username})` : `@${customer.username}`}
            </Link>
          ) : "Account Not Found"}
        </Detail>
        <Detail label={!customer?.email && customer?.phone ? "Account Mobile" : "Account Email"}>
          {customer?.email ? <a href={`mailto:${customer.email}`} className={LINK}>{customer.email}</a> : customer?.phone ? <a href={`tel:${customer.phone}`} className={LINK}>{customer.phone}</a> : NONE}
        </Detail>
        <Detail label="Deliver To">{delivery.name || NONE}</Detail>
        <Detail label="Phone">
          {delivery.phone
            ? phone ? <a href={phone} className={`${LINK} tabular-nums`}>{delivery.phone}</a> : delivery.phone
            : NONE}
        </Detail>
        <Detail label="Address" className="sm:col-span-2">{delivery.address || NONE}</Detail>
        <Detail label="Delivery Zone">{zoneLine(order) || NONE}</Detail>
        {order.delivery_landmark && <Detail label="Nearby Landmark">{order.delivery_landmark}</Detail>}
        {order.buyer_company && <Detail label="Buyer Company">{order.buyer_company}</Detail>}
        {order.buyer_pan && <Detail label="PAN / VAT Number"><span className="font-mono tabular-nums">{order.buyer_pan}</span></Detail>}
        <Detail label="Courier & Tracking" className="sm:col-span-2">
          <span className="flex flex-wrap items-center gap-2">
            {order.tracking_number
              ? <TrackingLine order={order} className="text-sm" />
              : <span className="font-normal text-muted-foreground">{order.courier_name ? `${order.courier_name}, no tracking number yet` : "Not Added Yet"}</span>}
            {!cancelled && (
              <Button type="button" size="xs" variant="outline" className="rounded-full" onClick={() => onAction("add_tracking")}>
                <Truck data-icon="inline-start" />
                {order.tracking_number ? "Edit Tracking" : "Add Tracking"}
              </Button>
            )}
          </span>
        </Detail>
      </dl>
    </Section>
  )
}

function ItemsPrice({ order }) {
  const price = priceBreakdown(order)
  return (
    <Section title="Items & Price">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
        {itemRows(order).map((row) => (
          <Detail key={row.label} label={row.label} className={row.label === "Product" ? "col-span-2" : undefined}>{row.value}</Detail>
        ))}
        {order.reorder_of && (
          <Detail label="Reorder Of" className="col-span-2">
            <Link to={orderDetailPath(order.reorder_of)} className={`${LINK} font-mono`}>{shortId(order.reorder_of)}</Link>
          </Detail>
        )}
      </dl>
      <dl className="flex flex-col divide-y rounded-xl bg-muted/50 px-4 py-1">
        {price.lines.map((line) => (
          <Line key={line.label} label={line.label}>
            {line.amount === null ? "—" : `${line.minus ? "− " : ""}${formatPaisa(line.amount)}`}
          </Line>
        ))}
        <Line label="Total" strong>{price.recorded ? formatPaisa(price.total) : "Not Recorded"}</Line>
      </dl>
      {!price.recorded && (
        <p className="text-xs text-pretty text-muted-foreground">
          No price recorded. It is set when marked paid.
        </p>
      )}
    </Section>
  )
}

function Attempts({ attempts }) {
  return (
    <ul className="flex flex-col divide-y rounded-xl border">
      {attempts.map((attempt) => {
        const status = ATTEMPT_STATUS[attempt.status] || { label: attempt.status, variant: "outline" }
        return (
          <li key={attempt.reference} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 p-3 text-sm">
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="font-medium">{methodLabel(attempt.provider)} · <span className="tabular-nums">{formatPaisa(attempt.amount)}</span></span>
              <span className="font-mono text-xs break-all text-muted-foreground">{attempt.reference}</span>
              {attempt.provider_ref && <span className="font-mono text-xs break-all text-muted-foreground">Provider Ref {attempt.provider_ref}</span>}
              <span className="text-xs text-muted-foreground tabular-nums">
                {attempt.paid_at ? `Paid ${nepalDateTime(attempt.paid_at)}` : `Started ${nepalDateTime(attempt.created_at)}`}
              </span>
            </span>
            <span className="flex flex-wrap items-center gap-1.5">
              <Badge variant={status.variant}>{status.label}</Badge>
              {attempt.test_mode && <TestModeBadge />}
              {attempt.duplicate && <Badge variant="destructive">Duplicate</Badge>}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

function Payment({ order, onAction }) {
  const attempts = Array.isArray(order.payments) ? order.payments : []
  const online = order.payment_method === "ESEWA" || order.payment_method === "KHALTI"
  const bank = order.payment_method === "BANK_TRANSFER"
  const refund = order.refund || (isRefunded(order) ? { refunded_at: order.refunded_at, amount: order.refund_amount, note: order.refund_note, by_name: order.refunded_by_name } : null)

  return (
    <Section title="Payment">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
        <Detail label="Method">{paidByDiscounts(order) ? "No Payment Needed" : methodLabel(order.payment_method)}</Detail>
        <Detail label="Status">
          <span className="flex flex-wrap items-center gap-1.5">
            <PaymentStatusBadge order={order} />
            {order.payment?.test_mode && <TestModeBadge />}
            {refundNeeded(order) && <Badge variant="destructive">Refund Needed</Badge>}
            {isRefunded(order) && <Badge variant="outline">Refunded</Badge>}
          </span>
        </Detail>
        {order.payment_status === "PAID" && <Detail label="Paid At (Nepal Time)"><span className="tabular-nums">{nepalDateTime(order.paid_at)}</span></Detail>}
      </dl>

      {order.payment?.duplicate && (
        <Alert variant="destructive">
          <AlertTitle>Duplicate Payment</AlertTitle>
          <AlertDescription>The provider took money for a second attempt on this order. It has to be sent back to the customer by hand.</AlertDescription>
        </Alert>
      )}

      {attempts.length > 0
        ? <Attempts attempts={attempts} />
        : online && Array.isArray(order.payments) && <p className="text-sm text-muted-foreground">No payment was started for this order.</p>}

      {bank && (order.has_payment_proof ? (
        <div className="flex flex-col items-start gap-2">
          <button
            type="button"
            className="block w-full max-w-xs rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            aria-label={`Open the payment proof for order ${shortId(order.id)}`}
            onClick={() => onAction("check_proof")}
          >
            <PaymentProofImage key={`${order.id}:${order.payment_proof_at || ""}`} orderId={order.id} admin className="h-40 max-h-40" />
          </button>
          <span className="text-xs text-muted-foreground tabular-nums">
            Transfer slip{order.payment_proof_at ? `, uploaded ${nepalDateTime(order.payment_proof_at)}` : ""}
          </span>
        </div>
      ) : order.payment_status !== "PAID" && (
        <p className="text-sm text-muted-foreground">The customer has not uploaded a transfer slip.</p>
      ))}

      {refund && (
        <dl className="flex flex-col divide-y rounded-xl bg-muted/50 px-4 py-1">
          <Line label="Refunded">{formatPaisa(refund.amount)}</Line>
          <Line label="Recorded On">{nepalDateTime(refund.refunded_at)}</Line>
          <Line label="Recorded By">{refund.by_name ? `@${refund.by_name}` : "Not Known"}</Line>
          <Line label="Note">{refund.note || "None"}</Line>
        </dl>
      )}
    </Section>
  )
}

function CardDesign({ order, onAction }) {
  if (order.is_team_order) {
    const team = order.team || { name: null, member_count: order.team_members?.length || 0, card_count: null, has_artwork: Boolean(order.has_print_file) }
    return (
      <Section title="Card Design">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
          {team.name && <Detail label="Team" className="col-span-2">{team.name}</Detail>}
          <Detail label="Members"><span className="tabular-nums">{team.member_count}</span></Detail>
          {team.card_count !== null && <Detail label="Cards in the Member List"><span className="tabular-nums">{team.card_count.toLocaleString("en-US")}</span></Detail>}
          <Detail label="Artwork">
            <Badge variant={team.has_artwork ? "secondary" : "destructive"}>{team.has_artwork ? "Attached" : "Needed"}</Badge>
          </Detail>
        </dl>
        <div>
          <Button type="button" variant="outline" className="h-9 rounded-full px-4" onClick={() => onAction("view_team")}>
            <Users data-icon="inline-start" />
            Members &amp; Artwork
          </Button>
        </div>
      </Section>
    )
  }

  return (
    <Section title="Card Design">
      <DesignSides order={order} />
      <div>
        <Button type="button" variant="outline" className="h-9 rounded-full px-4" onClick={() => onAction("view_design")}>
          <Eye data-icon="inline-start" />
          View Full Design
        </Button>
      </div>
    </Section>
  )
}

function PrintVendor({ order, onAction }) {
  const vendor = order.vendor
  const phone = telHref(vendor?.phone)
  return (
    <Section title="Print Vendor">
      {vendor ? (
        <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
          <Detail label="Vendor" className="sm:col-span-2">
            <span className="flex flex-wrap items-center gap-2">
              <Link to={vendorDetailPath(vendor.id)} className={LINK}>
                {vendor.name}
                <ArrowUpRight className="ml-0.5 inline size-3.5" aria-hidden="true" />
              </Link>
              {vendor.is_active === false && <Badge variant="destructive">Blocked</Badge>}
            </span>
          </Detail>
          <Detail label="Phone">
            {vendor.phone ? phone ? <a href={phone} className={`${LINK} tabular-nums`}>{vendor.phone}</a> : vendor.phone : "Not Given"}
          </Detail>
          <Detail label="Email">
            {vendor.email ? <a href={`mailto:${vendor.email}`} className={LINK}>{vendor.email}</a> : "Not Given"}
          </Detail>
        </dl>
      ) : (
        <p className="text-sm font-medium">Not Assigned</p>
      )}
      {canSendToVendor(order) && (
        <div>
          <Button type="button" variant="outline" className="h-9 rounded-full px-4" onClick={() => onAction(order.is_team_order && !order.has_print_file ? "upload_artwork" : "send_to_vendor")}>
            <Send data-icon="inline-start" />
            {order.is_team_order && !order.has_print_file ? "Upload Artwork First" : vendor ? "Reassign or Resend" : "Send to a Vendor"}
          </Button>
        </div>
      )}
    </Section>
  )
}

function Files({ order, onAction, isBusy }) {
  // A team order has no file until its artwork is uploaded; there is no layout to draw in its place.
  const noFile = order.is_team_order && !order.has_print_file
  const printing = isBusy("download_print_file")
  const receipt = isBusy("download_receipt")
  return (
    <Section title="Files" description={noFile
      ? "No print file yet."
      : order.has_print_file
        ? undefined
        : "Legacy layout: no bleed or crop marks."}
    >
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="h-9 rounded-full px-4" disabled={noFile || printing} onClick={() => onAction("download_print_file")}>
          <Download data-icon="inline-start" />
          {printing ? "Downloading…" : "Download Print File"}
        </Button>
        <Button type="button" variant="outline" className="h-9 rounded-full px-4" disabled={receipt} onClick={() => onAction("download_receipt")}>
          <ReceiptText data-icon="inline-start" />
          {receipt ? "Downloading…" : "Download Receipt"}
        </Button>
      </div>
    </Section>
  )
}

function Notes({ order }) {
  const notes = deliveryOf(order).notes
  return (
    <Section title="Customer Notes">
      {notes
        ? <p className="rounded-xl bg-muted/50 px-4 py-3 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{notes}</p>
        : <p className="text-sm text-muted-foreground">None</p>}
    </Section>
  )
}

function Recorded({ order }) {
  const rows = recordedRows(order)
  if (rows.length === 0) return null
  return (
    <Section title="Recorded Dates" description="Nepal time.">
      <dl className="flex flex-col divide-y rounded-xl bg-muted/50 px-4 py-1">
        {rows.map((row) => <Line key={row.label} label={row.label}>{nepalDateTime(row.at)}</Line>)}
      </dl>
      <p className="font-mono text-xs break-all text-muted-foreground">Order ID {order.id}</p>
    </Section>
  )
}

/**
 * Everything about the order below the Next Step. `onAction(id)` runs an action on this
 * order (useOrderActions); `isBusy(id)` says whether one is running.
 */
export function OrderDetailSections({ order, onAction, isBusy }) {
  return (
    <>
      <CustomerDelivery order={order} onAction={onAction} />
      <ItemsPrice order={order} />
      <Payment order={order} onAction={onAction} />
      <CardDesign order={order} onAction={onAction} />
      <PrintVendor order={order} onAction={onAction} />
      <Files order={order} onAction={onAction} isBusy={isBusy} />
      <Notes order={order} />
      <OrderHistorySection order={order} />
      <Recorded order={order} />
    </>
  )
}
