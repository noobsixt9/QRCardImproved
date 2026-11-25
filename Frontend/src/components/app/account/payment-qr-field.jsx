import { ImageUp, QrCode, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { useProfileText } from "@/i18n/use-profile-text"
import { profileSaasApi } from "@/services/saasApi"
import { assetUrl, PAYMENT_QR_FILE } from "./profile-extras"
import { useFileUpload } from "./use-file-upload"

/** The owner's own wallet or bank QR image, plus the label shown above it. */
export function PaymentQrField({ url, onUrlChange, label, onLabelChange }) {
  const { t } = useProfileText()
  const { inputRef, busy, choose, onPick, clear } = useFileUpload({
    rule: PAYMENT_QR_FILE,
    field: "payment_qr_url",
    upload: profileSaasApi.uploadPaymentQr,
    remove: profileSaasApi.removePaymentQr,
    onChange: onUrlChange,
    messages: { uploaded: t("payment.uploaded"), removed: t("payment.removed") },
  })

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-medium">{t("payment.title")}</h3>
        <p className="text-sm text-pretty text-muted-foreground">{t("payment.help")}</p>
      </div>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <div className="flex size-36 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-muted/40">
          {url ? (
            <img src={assetUrl(url)} alt={t("payment.alt")} className="size-full object-contain" />
          ) : (
            <QrCode className="size-8 text-muted-foreground" aria-hidden="true" />
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="h-9 rounded-full px-4" onClick={choose} disabled={Boolean(busy)}>
              {busy === "upload" ? <Spinner data-icon="inline-start" /> : <ImageUp data-icon="inline-start" />}
              {busy === "upload" ? t("upload.uploading") : url ? t("payment.replace") : t("payment.upload")}
            </Button>
            {url && (
              <Button type="button" variant="ghost" className="h-9 rounded-full px-4" onClick={clear} disabled={Boolean(busy)}>
                {busy === "remove" ? <Spinner data-icon="inline-start" /> : <Trash2 data-icon="inline-start" />}
                {busy === "remove" ? t("upload.removing") : t("upload.remove")}
              </Button>
            )}
            <input
              ref={inputRef}
              type="file"
              accept={PAYMENT_QR_FILE.rule.accept}
              className="sr-only"
              tabIndex={-1}
              aria-label={t("payment.fileAria")}
              onChange={onPick}
            />
          </div>
          <p className="text-sm text-pretty text-muted-foreground">
            {t("payment.fileHelp")}
          </p>

          <Field>
            <FieldLabel htmlFor="dp-payment-label">{t("payment.label")}</FieldLabel>
            <Input
              id="dp-payment-label"
              type="text"
              className="h-10"
              value={label}
              onChange={(e) => onLabelChange(e.target.value)}
              placeholder="Fonepay"
              maxLength={40}
            />
            <FieldDescription>{t("payment.labelHelp")}</FieldDescription>
          </Field>
        </div>
      </div>
    </div>
  )
}
