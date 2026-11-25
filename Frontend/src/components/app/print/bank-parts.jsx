import { useEffect, useRef, useState } from "react"
import { Copy, ImageUp, Info, Landmark, Truck, TriangleAlert } from "lucide-react"
import { toast } from "sonner"
import { copyText } from "@/components/app/print/delivery"
import { fetchPaymentProof, PROOF_FILE } from "@/components/app/print/order-files"
import { formatDateTime, shortId } from "@/components/app/print/order-status"
import { formatPaisa } from "@/components/app/print/payment"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { usePrintErrorText, usePrintText } from "@/i18n/use-print-text"
import { useUploadProblemText } from "@/i18n/use-upload-text"
import { checkFile } from "@/lib/file-check"
import { cn } from "@/lib/utils"
import { ordersApi } from "@/services/saasApi"

function DetailRow({ label, children }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="shrink-0 text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right text-sm font-medium break-words">{children}</dd>
    </div>
  )
}

/**
 * The shop's bank account, as the server gives it (`details` of the BANK_TRANSFER
 * payment method), with the Fonepay QR when one is set.
 */
export function BankDetails({ details, className }) {
  const { t } = usePrintText()
  if (!details) return null
  const copyAccount = () =>
    copyText(details.account_number)
      .then(() => toast.success(t("bank.accountCopied")))
      .catch(() => toast.error(t("bank.copyFailed")))

  return (
    <div className={cn("flex flex-col gap-3 rounded-xl bg-muted/50 px-4 py-3", className)}>
      <dl className="flex flex-col divide-y">
        <DetailRow label={t("bank.bank")}>{details.bank_name}</DetailRow>
        {details.account_name && <DetailRow label={t("bank.accountName")}>{details.account_name}</DetailRow>}
        <DetailRow label={t("bank.accountNumber")}>
          <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
            <span className="font-mono tabular-nums">{details.account_number}</span>
            <Button type="button" variant="outline" size="icon-xs" aria-label={t("bank.copyAccount")} onClick={copyAccount}>
              <Copy />
            </Button>
          </span>
        </DetailRow>
        {details.branch && <DetailRow label={t("bank.branch")}>{details.branch}</DetailRow>}
      </dl>
      {details.fonepay_qr_url && (
        <figure className="flex flex-col items-center gap-2">
          <img
            src={details.fonepay_qr_url}
            alt={t("bank.qrAlt")}
            className="size-44 max-w-full rounded-lg border bg-background object-contain p-2"
            referrerPolicy="no-referrer"
          />
          <figcaption className="text-xs text-muted-foreground">{t("bank.qrCaption")}</figcaption>
        </figure>
      )}
    </div>
  )
}

/**
 * The stored transfer slip of one order, loaded through the signed-in API (never a public
 * address). Give it a `key` that changes when the proof is replaced.
 * Also drawn on the admin orders page, which stays English: it follows the language switch
 * only when `localized` is passed.
 */
export function PaymentProofImage({ orderId, admin = false, localized = false, className }) {
  const { t } = usePrintText({ localized })
  const errorText = usePrintErrorText({ localized })
  const [state, setState] = useState({ status: "loading" })

  useEffect(() => {
    let live = true
    let made = null
    fetchPaymentProof(orderId, { admin })
      .then((url) => {
        if (!live) { URL.revokeObjectURL(url); return }
        made = url
        setState({ status: "ready", url })
      })
      .catch((err) => { if (live) setState({ status: "error", error: { message: err.message, status: err.status } }) })
    return () => {
      live = false
      if (made) URL.revokeObjectURL(made)
    }
  }, [orderId, admin])

  if (state.status === "loading") {
    return <Skeleton className={cn("h-56 w-full rounded-lg", className)} role="status" aria-label={t("bank.proofLoading")} />
  }
  if (state.status === "error") {
    return (
      <Alert variant="destructive">
        <TriangleAlert aria-hidden="true" />
        <AlertTitle>{t("bank.proofNotLoaded")}</AlertTitle>
        <AlertDescription>{errorText(state.error, "error.proofLoad")}</AlertDescription>
      </Alert>
    )
  }
  return (
    <img
      src={state.url}
      alt={t("bank.proofAlt")}
      className={cn("max-h-[60vh] w-full rounded-lg border bg-muted/50 object-contain", className)}
    />
  )
}

/**
 * Courier and tracking number with a copy button. Renders nothing for an order without a tracking number.
 * Also drawn on the admin orders page, which stays English: it follows the language switch
 * only when `localized` is passed.
 */
export function TrackingLine({ order, className, localized = false }) {
  const { t } = usePrintText({ localized })
  if (!order?.tracking_number) return null
  const copy = () =>
    copyText(order.tracking_number)
      .then(() => toast.success(t("tracking.copied")))
      .catch(() => toast.error(t("tracking.copyFailed")))

  return (
    <span className={cn("inline-flex max-w-full flex-wrap items-center gap-1.5 text-xs", className)}>
      <Truck className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      {order.courier_name && <span className="text-muted-foreground">{order.courier_name}</span>}
      <span className="font-mono font-medium break-all">{order.tracking_number}</span>
      <Button type="button" variant="outline" size="icon-xs" aria-label={t("tracking.copy", { number: order.tracking_number })} onClick={copy}>
        <Copy />
      </Button>
    </span>
  )
}

/* The inside of the dialog. Mounted fresh for each order, so its choices start empty. */
function BankTransferBody({ order, bank, loading, onUploaded, onClose }) {
  const { t } = usePrintText()
  const errorText = usePrintErrorText()
  const [file, setFile] = useState(null)
  const problemText = useUploadProblemText()
  // "" | { key } for no file | { check } for a file refused here | { error } for a refused upload
  const [found, setFound] = useState("")
  const problem = !found ? "" : found.key ? t(found.key) : found.check ? problemText(found.check) : errorText(found.error, "error.proofUpload")
  // Counts the picks, so a slow check of an earlier file cannot speak for a later one.
  const picks = useRef(0)
  const [uploading, setUploading] = useState(false)
  const [showProof, setShowProof] = useState(false)

  const choose = async (event) => {
    const picked = event.target.files?.[0] || null
    picks.current += 1
    const pick = picks.current
    setFile(picked)
    setFound("")
    if (!picked) return
    const check = await checkFile(picked, PROOF_FILE)
    if (pick === picks.current && !check.ok) setFound({ check })
  }

  const send = async () => {
    if (!file) { setFound({ key: "proof.missing" }); return }
    // Checked again here: the name, size, declared type and first bytes, before anything is sent.
    const check = await checkFile(file, PROOF_FILE)
    if (!check.ok) { setFound({ check }); return }
    setUploading(true)
    try {
      const updated = await ordersApi.uploadPaymentProof(order.id, file)
      toast.success(t("bank.uploadedToast"))
      onUploaded?.(updated)
      onClose()
    } catch (err) {
      setFound({ error: { message: err.message, status: err.status } })
    } finally {
      setUploading(false)
    }
  }

  // One sentence in either language; the order number is set in its own face where {id} stands.
  const [remarksBefore, remarksAfter = ""] = t("bank.remarks").split("{id}")

  return (
    <>
      <div className="flex flex-col gap-4">
        <div className="flex items-baseline justify-between gap-4 rounded-xl bg-muted/50 px-4 py-3">
          <span className="text-sm text-muted-foreground">{t("bank.amount")}</span>
          <span className="font-sans text-2xl font-semibold tracking-tight tabular-nums">{formatPaisa(order.total_amount)}</span>
        </div>

        {loading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner /> {t("bank.loading")}</p>
        ) : bank?.available && bank.details ? (
          <BankDetails details={bank.details} />
        ) : (
          <Alert>
            <Info aria-hidden="true" />
            <AlertTitle>{t("bank.notSetUpTitle")}</AlertTitle>
            <AlertDescription>{t("bank.notSetUpBody")}</AlertDescription>
          </Alert>
        )}

        <p className="text-sm text-pretty text-muted-foreground">
          {remarksBefore}<span className="font-mono font-medium text-foreground">{shortId(order.id)}</span>{remarksAfter}
        </p>

        {order.has_payment_proof && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>
                {order.payment_proof_at ? t("bank.proofUploadedAt", { when: formatDateTime(order.payment_proof_at) }) : t("bank.proofUploaded")}
              </span>
              <Button type="button" variant="outline" size="sm" onClick={() => setShowProof((shown) => !shown)}>
                {showProof ? t("bank.hideProof") : t("bank.viewProof")}
              </Button>
            </div>
            {showProof && <PaymentProofImage key={`${order.id}:${order.payment_proof_at || ""}`} orderId={order.id} localized />}
          </div>
        )}

        <FieldGroup>
          <Field data-invalid={Boolean(problem) || undefined}>
            <FieldLabel htmlFor="bank-proof-file">{order.has_payment_proof ? t("bank.replaceSlip") : t("bank.slip")}</FieldLabel>
            <Input
              id="bank-proof-file"
              type="file"
              accept={PROOF_FILE.rule.accept}
              aria-invalid={Boolean(problem) || undefined}
              disabled={uploading}
              onChange={choose}
            />
            {problem
              ? <FieldError>{problem}</FieldError>
              : <FieldDescription>{t("bank.slipHelp")}</FieldDescription>}
          </Field>
        </FieldGroup>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" disabled={uploading} onClick={onClose}>
          {order.has_payment_proof ? t("bank.close") : t("bank.uploadLater")}
        </Button>
        <Button type="button" disabled={!file || uploading} onClick={send}>
          {uploading ? <Spinner data-icon="inline-start" /> : <ImageUp data-icon="inline-start" />}
          {uploading ? t("bank.uploading") : order.has_payment_proof ? t("bank.replaceProof") : t("bank.uploadProof")}
        </Button>
      </DialogFooter>
    </>
  )
}

/**
 * Pay an order by bank transfer: the shop's account, then upload (or replace) a photo of
 * the slip. `bank` is the BANK_TRANSFER entry of the payment methods list; `order` may be
 * null while the dialog is closed.
 */
export function BankTransferDialog({ order, open, onOpenChange, bank, loading = false, onUploaded }) {
  const { t } = usePrintText()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2 font-sans text-lg font-medium tracking-tight">
            <Landmark className="size-4 text-signal" aria-hidden="true" />
            {t("bank.dialogTitle", { id: order ? shortId(order.id) : "" })}
          </DialogTitle>
          <DialogDescription>
            {t("bank.dialogDescription")}
          </DialogDescription>
        </DialogHeader>
        {order && (
          <BankTransferBody
            key={`${order.id}:${order.payment_proof_at || ""}`}
            order={order}
            bank={bank}
            loading={loading}
            onUploaded={onUploaded}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
