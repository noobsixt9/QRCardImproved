import { Ban, Check, CreditCard, ImageUp, ReceiptText, RotateCcw } from "lucide-react"
import { TrackingLine } from "@/components/app/print/bank-parts"
import { OrderHistory } from "@/components/app/print/order-history-list"
import { zoneLabelKey } from "@/components/app/print/delivery"
import { ORDER_STATUS, ORDER_STEPS, formatDate, formatDateTime, parseOrderNotes, shortId, statusLabel, statusLabelKey, statusStep } from "@/components/app/print/order-status"
import { canPayNow, canUploadProof, formatPaisa, isConfirming, methodLabelKey, paidByDiscounts, totalBeforeDiscounts } from "@/components/app/print/payment"
import { PaymentStatusBadge, TestModeBadge } from "@/components/app/print/payment-parts"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { usePrintText } from "@/i18n/use-print-text"
import { cn } from "@/lib/utils"

export function OrderStatusBadge({ status }) {
  const { t } = usePrintText()
  const key = statusLabelKey(status)
  return <Badge variant={ORDER_STATUS[status]?.variant || "outline"}>{key ? t(key) : statusLabel(status)}</Badge>
}

/** Five segments, filled up to the step the order has reached. */
export function OrderProgress({ status, className }) {
  const { t } = usePrintText()
  const step = statusStep(status)
  const cancelled = status === "CANCELLED"
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <div className="flex gap-1" aria-hidden="true">
        {ORDER_STEPS.map((item, index) => (
          <span key={item.status} className={cn("h-1.5 flex-1 rounded-full", !cancelled && index < step ? "bg-signal" : "bg-muted")} />
        ))}
      </div>
      <span className="text-xs text-muted-foreground tabular-nums">
        {cancelled ? t("progress.stopped") : t("progress.step", { step, total: ORDER_STEPS.length })}
      </span>
    </div>
  )
}

/** The five statuses top to bottom, with the ones already reached ticked. */
function OrderTimeline({ order }) {
  const { t } = usePrintText()
  const step = statusStep(order.status)
  return (
    <ol className="flex flex-col">
      {ORDER_STEPS.map((item, index) => {
        const number = index + 1
        const done = number <= step
        const current = number === step
        const last = index === ORDER_STEPS.length - 1
        return (
          <li key={item.status} className="flex gap-3">
            <div className="flex flex-col items-center">
              <span
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-medium tabular-nums",
                  done ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                  current && "ring-2 ring-signal ring-offset-2 ring-offset-popover",
                )}
              >
                {done ? <Check className="size-3.5" aria-hidden="true" /> : number}
              </span>
              {!last && <span aria-hidden="true" className={cn("my-1.5 w-px flex-1", number < step ? "bg-signal" : "bg-border")} />}
            </div>
            <div className={cn("flex min-w-0 flex-1 flex-col gap-0.5", !last && "pb-5")}>
              <span className={cn("flex items-center gap-2 text-sm font-medium", !done && "text-muted-foreground")}>
                {t(item.labelKey)}
                {current && <Badge variant="secondary">{t("detail.current")}</Badge>}
                <span className="sr-only">{done ? t("detail.reached") : t("detail.notYet")}</span>
              </span>
              {number === 1 && <span className="text-xs text-muted-foreground tabular-nums">{t("detail.placedAt", { when: formatDateTime(order.created_at) })}</span>}
              {number === step && number > 1 && order.updated_at && (
                <span className="text-xs text-muted-foreground tabular-nums">{t("detail.updatedAt", { when: formatDateTime(order.updated_at) })}</span>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

function Row({ label, children }) {
  return (
    <div className="flex items-baseline justify-between gap-6 py-2.5">
      <dt className="shrink-0 text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right text-sm font-medium break-words">{children}</dd>
    </div>
  )
}

function Heading({ children }) {
  return <h3 className="font-sans text-sm font-semibold tracking-tight">{children}</h3>
}

/**
 * The side panel for one order: where it is, what was ordered, how it is paid, where
 * it is going, and the cancel action while it is still pending.
 * `onProof` opens the bank transfer dialog; `onReceipt` downloads the payment receipt;
 * `onReorder` opens the checkout to repeat the order.
 */
export function OrderSheet({ order, open, onOpenChange, onCancel, onPay, onProof, onReceipt, onReorder }) {
  const { t } = usePrintText()
  const details = order ? parseOrderNotes(order.notes) : null
  const methodText = (method) => (methodLabelKey(method) ? t(methodLabelKey(method)) : "—")
  const zoneKey = order ? zoneLabelKey(order.delivery_zone) : ""
  const before = order ? totalBeforeDiscounts(order) : null
  const free = paidByDiscounts(order)
  const teamMembers = order?.is_team_order && Array.isArray(order.team_members) ? order.team_members : []
  // One title in either language; the order number is set in its own face where {id} stands.
  const [titleBefore, titleAfter = ""] = t("detail.title").split("{id}")

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md">
        {order && (
          <>
            <SheetHeader className="border-b pr-12">
              <SheetTitle className="flex flex-wrap items-center gap-2.5">
                <span>{titleBefore}<span className="font-mono">{shortId(order.id)}</span>{titleAfter}</span>
                <OrderStatusBadge status={order.status} />
              </SheetTitle>
              <SheetDescription>
                {t("detail.placedOn", { date: formatDate(order.created_at), count: order.quantity })}
              </SheetDescription>
            </SheetHeader>

            <div className="flex flex-1 flex-col gap-6 overflow-y-auto p-4">
              <section className="flex flex-col gap-4">
                <Heading>{t("detail.progress")}</Heading>
                {order.status === "CANCELLED" ? (
                  <Alert variant="destructive">
                    <Ban aria-hidden="true" />
                    <AlertTitle>{t("detail.cancelledTitle")}</AlertTitle>
                    <AlertDescription>
                      {order.updated_at ? t("detail.cancelledBodyUpdated", { when: formatDateTime(order.updated_at) }) : t("detail.cancelledBody")}
                    </AlertDescription>
                  </Alert>
                ) : (
                  <OrderTimeline order={order} />
                )}
              </section>

              <Separator />

              {/* Everything that happened to the order, in the reader's language (order-history-list.jsx). */}
              {open && <OrderHistory order={order} />}

              <Separator />

              <section className="flex flex-col gap-1.5">
                <Heading>{t("detail.ordered")}</Heading>
                <dl className="flex flex-col divide-y">
                  <Row label={t("detail.quantity")}><span className="tabular-nums">{t("detail.cards", { count: order.quantity })}</span></Row>
                  <Row label={t("detail.qrType")}>{order.qr_type}</Row>
                  <Row label={t("detail.template")}>{order.design_config?.template || "Minimal"}</Row>
                  {(details?.paper || order.design_config?.paper_type) && <Row label={t("detail.paper")}>{details?.paper || order.design_config.paper_type}</Row>}
                  {order.reorder_of && <Row label={t("detail.reorderOf")}><span className="font-mono text-xs">{shortId(order.reorder_of)}</span></Row>}
                </dl>
                {order.can_reorder && onReorder && (
                  <div className="pt-2">
                    <Button type="button" variant="outline" className="h-9 w-full rounded-full px-4" onClick={() => onReorder(order)}>
                      <RotateCcw data-icon="inline-start" />
                      {t("detail.reorder")}
                    </Button>
                  </div>
                )}
              </section>

              {order.is_team_order && (
                <>
                  <Separator />
                  <section className="flex flex-col gap-1.5">
                    <Heading>{t("detail.team")}</Heading>
                    {order.has_print_file && <p className="text-xs font-medium text-pretty">{t("detail.teamArtworkReady")}</p>}
                    {teamMembers.length > 0 && (
                      <ul className="flex flex-col divide-y" aria-label={t("detail.teamMembers")}>
                        {teamMembers.map((member) => (
                          <li key={member.member_id} className="flex items-baseline justify-between gap-4 py-2.5 text-sm">
                            <span className="flex min-w-0 flex-col">
                              <span className="font-medium break-words">{member.name}</span>
                              {member.job_title && <span className="text-xs break-words text-muted-foreground">{member.job_title}</span>}
                            </span>
                            <span className="shrink-0 tabular-nums text-muted-foreground">{t(member.quantity === 1 ? "team.cardsOne" : "detail.memberCards", { count: member.quantity })}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </>
              )}

              <Separator />

              <section className="flex flex-col gap-1.5">
                <Heading>{t("detail.payment")}</Heading>
                <dl className="flex flex-col divide-y">
                  <Row label={t("detail.status")}>
                    <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
                      <PaymentStatusBadge order={order} localized />
                      {order.payment?.test_mode && <TestModeBadge localized />}
                    </span>
                  </Row>
                  <Row label={t("detail.method")}>{free ? t("detail.methodNone") : methodText(order.payment_method)}</Row>
                  {before !== null && <Row label={t("detail.beforeDiscounts")}><span className="tabular-nums">{formatPaisa(before)}</span></Row>}
                  {order.coupon_discount > 0 && (
                    <Row label={order.coupon_code ? t("detail.coupon", { code: order.coupon_code }) : t("detail.couponPlain")}>
                      <span className="tabular-nums text-signal">− {formatPaisa(order.coupon_discount)}</span>
                    </Row>
                  )}
                  {order.credit_used > 0 && (
                    <Row label={t("detail.credit")}><span className="tabular-nums text-signal">− {formatPaisa(order.credit_used)}</span></Row>
                  )}
                  <Row label={before !== null ? t("detail.toPay") : t("detail.total")}><span className="tabular-nums">{order.total_amount || before !== null ? formatPaisa(order.total_amount) : t("detail.notRecorded")}</span></Row>
                  {order.payment_status === "PAID" && order.paid_at && <Row label={t("detail.paidOn")}><span className="tabular-nums">{formatDateTime(order.paid_at)}</span></Row>}
                  {order.refunded_at && (
                    <Row label={t("detail.refunded")}>
                      <span className="tabular-nums">{t("detail.refundedOn", { amount: formatPaisa(order.refund_amount), date: formatDate(order.refunded_at) })}</span>
                    </Row>
                  )}
                  {order.payment_status === "PAID" && order.payment?.provider_ref && (
                    <Row label={t("detail.reference", { provider: methodText(order.payment.provider) })}><span className="font-mono text-xs">{order.payment.provider_ref}</span></Row>
                  )}
                </dl>
                {order.status === "CANCELLED" && order.payment_status === "PAID" && order.total_amount > 0 && !order.refunded_at && (
                  <p className="text-xs text-pretty text-muted-foreground">{t("detail.refundDue")}</p>
                )}
                {canUploadProof(order) && onProof && (
                  <div className="flex flex-col gap-2 pt-2">
                    <Button type="button" className="h-9 rounded-full px-4" onClick={() => onProof(order)}>
                      <ImageUp data-icon="inline-start" />
                      {order.has_payment_proof ? t("detail.viewProof") : t("detail.bankAndProof")}
                    </Button>
                    {order.has_payment_proof && <p className="text-center text-xs text-pretty text-muted-foreground">{t("detail.proofUploaded")}</p>}
                  </div>
                )}
                {onReceipt && (
                  <div className="pt-2">
                    <Button type="button" variant="outline" className="h-9 w-full rounded-full px-4" onClick={() => onReceipt(order)}>
                      <ReceiptText data-icon="inline-start" />
                      {t("detail.receipt")}
                    </Button>
                  </div>
                )}
                {canPayNow(order) && onPay && (
                  <div className="flex flex-col gap-2 pt-2">
                    <Button type="button" className="h-9 rounded-full px-4" onClick={() => onPay(order)}>
                      <CreditCard data-icon="inline-start" />
                      {t("detail.payNow")}
                    </Button>
                    {isConfirming(order) && (
                      <p className="text-center text-xs text-pretty text-muted-foreground">
                        {t("detail.confirming")}
                      </p>
                    )}
                  </div>
                )}
              </section>

              <Separator />

              <section className="flex flex-col gap-1.5">
                <Heading>{t("detail.delivery")}</Heading>
                {order.tracking_number && (
                  <div className="flex flex-col gap-1 rounded-xl bg-muted/50 px-4 py-3">
                    <span className="text-xs text-muted-foreground">{t("detail.tracking")}</span>
                    <TrackingLine order={order} className="text-sm" localized />
                  </div>
                )}
                {details ? (
                  <dl className="flex flex-col divide-y">
                    <Row label={t("detail.name")}>{details.name || "—"}</Row>
                    <Row label={t("detail.phone")}><span className="tabular-nums">{details.phone || "—"}</span></Row>
                    <Row label={t("detail.address")}>{details.address || "—"}</Row>
                    {zoneKey && <Row label={t("detail.zone")}>{t(zoneKey)}</Row>}
                    {order.delivery_city && <Row label={t("detail.city")}>{order.delivery_city}</Row>}
                    {order.delivery_landmark && <Row label={t("detail.landmark")}>{order.delivery_landmark}</Row>}
                    <Row label={t("detail.notes")}>{details.extra || t("detail.none")}</Row>
                  </dl>
                ) : (
                  <p className="text-sm break-words text-muted-foreground">{order.notes || t("detail.noDelivery")}</p>
                )}
                {(order.buyer_company || order.buyer_pan) && (
                  <dl className="flex flex-col divide-y border-t">
                    {order.buyer_company && <Row label={t("detail.company")}>{order.buyer_company}</Row>}
                    {order.buyer_pan && <Row label={t("detail.pan")}><span className="font-mono tabular-nums">{order.buyer_pan}</span></Row>}
                  </dl>
                )}
              </section>
            </div>

            {order.status === "PENDING" && (
              <SheetFooter className="border-t bg-muted/50">
                {order.payment_status === "PAID" ? (
                  <p className="text-center text-xs text-muted-foreground">{t("detail.paidCancel")}</p>
                ) : (
                  <Button type="button" variant="destructive" className="h-9 rounded-full px-4" onClick={() => onCancel(order.id)}>
                    <Ban data-icon="inline-start" />
                    {t("detail.cancel")}
                  </Button>
                )}
              </SheetFooter>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
