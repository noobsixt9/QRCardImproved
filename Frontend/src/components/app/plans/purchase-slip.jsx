import { useEffect, useRef, useState } from "react"
import { ImageUp, Info, Landmark, TriangleAlert } from "lucide-react"
import { toast } from "sonner"
import { BankDetails } from "@/components/app/print/bank-parts"
import { shortId } from "@/components/app/print/order-status"
import { formatPaisa } from "@/components/app/print/payment"
import { fetchPurchaseSlip, SLIP_FILE } from "@/components/app/plans/purchase-files"
import { planDate } from "@/components/app/plans/use-plan-limit"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { usePlansErrorText, usePlansText } from "@/i18n/use-plans-text"
import { useUploadProblemText } from "@/i18n/use-upload-text"
import { checkFile } from "@/lib/file-check"
import { cn } from "@/lib/utils"
import { planPurchasesApi } from "@/services/saasApi"

/**
 * The stored transfer slip of one purchase, loaded through the signed-in API (never a public
 * address). Give it a `key` that changes when the slip is replaced. `labels` carries the three
 * texts ({ loading, failed, alt }), so the admin panel can pass its own English ones.
 */
export function PurchaseSlipImage({ purchaseId, admin = false, labels, className }) {
  const [state, setState] = useState({ status: "loading" })

  useEffect(() => {
    let live = true
    let made = null
    fetchPurchaseSlip(purchaseId, { admin })
      .then((url) => {
        if (!live) { URL.revokeObjectURL(url); return }
        made = url
        setState({ status: "ready", url })
      })
      .catch((err) => { if (live) setState({ status: "error", message: err.message }) })
    return () => {
      live = false
      if (made) URL.revokeObjectURL(made)
    }
  }, [purchaseId, admin])

  if (state.status === "loading") return <Skeleton className={cn("h-56 w-full rounded-lg", className)} role="status" aria-label={labels.loading} />
  if (state.status === "error") {
    return (
      <Alert variant="destructive">
        <TriangleAlert aria-hidden="true" />
        <AlertTitle>{labels.failed}</AlertTitle>
        {admin && <AlertDescription>{state.message}</AlertDescription>}
      </Alert>
    )
  }
  return <img src={state.url} alt={labels.alt} className={cn("max-h-[60vh] w-full rounded-lg border bg-muted/50 object-contain", className)} />
}

/* The inside of the dialog. Mounted fresh for each purchase and each slip, so its choices start empty. */
function SlipBody({ purchase, bank, onUploaded, onClose }) {
  const { t, isNepali } = usePlansText()
  const errorText = usePlansErrorText()
  const problemText = useUploadProblemText()
  const [file, setFile] = useState(null)
  // "" | { key } for no file | { check } for a file refused here | { error } for a refused upload
  const [found, setFound] = useState("")
  const problem = !found ? "" : found.key ? t(found.key) : found.check ? problemText(found.check) : errorText(found.error, "error.slipUpload")
  // Counts the picks, so a slow check of an earlier file cannot speak for a later one.
  const picks = useRef(0)
  const [uploading, setUploading] = useState(false)
  const [showSlip, setShowSlip] = useState(false)

  const choose = async (event) => {
    const picked = event.target.files?.[0] || null
    picks.current += 1
    const pick = picks.current
    setFile(picked)
    setFound("")
    if (!picked) return
    const check = await checkFile(picked, SLIP_FILE)
    if (pick === picks.current && !check.ok) setFound({ check })
  }

  const send = async () => {
    if (!file) { setFound({ key: "slip.missing" }); return }
    // Checked again here: the name, size, declared type and first bytes, before anything is sent.
    const check = await checkFile(file, SLIP_FILE)
    if (!check.ok) { setFound({ check }); return }
    setUploading(true)
    try {
      const updated = await planPurchasesApi.uploadPaymentProof(purchase.id, file)
      toast.success(t("slip.uploadedToast"))
      onUploaded?.(updated)
      onClose()
    } catch (err) {
      setFound({ error: { message: err.message, status: err.status } })
    } finally {
      setUploading(false)
    }
  }

  // One sentence in either language; the purchase number is set in its own face where {id} stands.
  const [remarksBefore, remarksAfter = ""] = t("slip.remarks").split("{id}")

  return (
    <>
      <div className="flex flex-col gap-4">
        <div className="flex items-baseline justify-between gap-4 rounded-xl bg-muted/50 px-4 py-3">
          <span className="text-sm text-muted-foreground">{t("slip.amount")}</span>
          <span className="font-sans text-2xl font-semibold tracking-tight tabular-nums">{formatPaisa(purchase.amount)}</span>
        </div>

        {bank?.available && bank.details ? (
          <BankDetails details={bank.details} />
        ) : (
          <Alert>
            <Info aria-hidden="true" />
            <AlertTitle>{t("slip.bankNotSetUp.title")}</AlertTitle>
            <AlertDescription>{t("slip.bankNotSetUp.body")}</AlertDescription>
          </Alert>
        )}

        <p className="text-sm text-pretty text-muted-foreground">
          {remarksBefore}<span className="font-mono font-medium text-foreground">{shortId(purchase.id)}</span>{remarksAfter}
        </p>

        {purchase.has_payment_proof && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>{purchase.payment_proof_at ? t("slip.uploadedOn", { date: planDate(purchase.payment_proof_at, isNepali) }) : t("slip.uploaded")}</span>
              <Button type="button" variant="outline" size="sm" onClick={() => setShowSlip((shown) => !shown)}>
                {showSlip ? t("slip.hide") : t("slip.view")}
              </Button>
            </div>
            {showSlip && (
              <PurchaseSlipImage
                key={`${purchase.id}:${purchase.payment_proof_at || ""}`}
                purchaseId={purchase.id}
                labels={{ loading: t("slip.loading"), failed: t("slip.notLoaded"), alt: t("slip.alt") }}
              />
            )}
          </div>
        )}

        <FieldGroup>
          <Field data-invalid={Boolean(problem) || undefined}>
            <FieldLabel htmlFor="plan-slip-file">{purchase.has_payment_proof ? t("slip.replaceLabel") : t("slip.label")}</FieldLabel>
            <Input id="plan-slip-file" type="file" accept={SLIP_FILE.rule.accept} aria-invalid={Boolean(problem) || undefined} disabled={uploading} onChange={choose} />
            {problem ? <FieldError>{problem}</FieldError> : <FieldDescription>{t("slip.help")}</FieldDescription>}
          </Field>
        </FieldGroup>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" disabled={uploading} onClick={onClose}>
          {purchase.has_payment_proof ? t("slip.close") : t("slip.later")}
        </Button>
        <Button type="button" disabled={!file || uploading} onClick={send}>
          {uploading ? <Spinner data-icon="inline-start" /> : <ImageUp data-icon="inline-start" />}
          {uploading ? t("slip.uploading") : purchase.has_payment_proof ? t("slip.replace") : t("slip.upload")}
        </Button>
      </DialogFooter>
    </>
  )
}

/**
 * Pay a plan purchase by bank transfer: the shop's account, then upload (or replace) a photo
 * of the slip. `bank` is the BANK_TRANSFER entry of the payment methods; `purchase` is null
 * while the dialog is closed and `shown` is the last one, kept while it closes.
 */
export function PurchaseSlipDialog({ purchase, shown, bank, onOpenChange, onUploaded }) {
  const { t, containerProps } = usePlansText()
  const drawn = purchase || shown
  return (
    <Dialog open={Boolean(purchase)} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto" {...containerProps()}>
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2 font-sans text-lg font-medium tracking-tight">
            <Landmark className="size-4 text-signal" aria-hidden="true" />
            {t("slip.title")}
          </DialogTitle>
          <DialogDescription>{t("slip.description")}</DialogDescription>
        </DialogHeader>
        {drawn && (
          <SlipBody
            key={`${drawn.id}:${drawn.payment_proof_at || ""}`}
            purchase={drawn}
            bank={bank}
            onUploaded={onUploaded}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
