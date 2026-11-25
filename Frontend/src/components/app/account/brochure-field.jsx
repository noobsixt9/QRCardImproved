import { FileText, FileUp, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { useBizmediaText } from "@/i18n/use-bizmedia-text"
import { businessMediaApi } from "@/services/saasApi"
import { brochureDefaultKey, MAX_BROCHURE_LABEL } from "./business-media"
import { assetUrl, CV_FILE, fileNameFromUrl } from "./profile-extras"
import { useFileUpload } from "./use-file-upload"

/**
 * The brochure or menu PDF of a business, and the word its button uses. Like the CV, the
 * file is live the moment it is uploaded; the label is saved with the Business section.
 * `itemsTitle` picks the suggested word: "Menu" for a menu, otherwise "Brochure".
 */
export function BrochureField({ url, onUrlChange, label, onLabelChange, itemsTitle }) {
  const { t } = useBizmediaText()
  const { inputRef, busy, choose, onPick, clear } = useFileUpload({
    // The same rule as the CV: a PDF of up to 5 MB.
    rule: CV_FILE,
    field: "brochure_url",
    upload: businessMediaApi.uploadBrochure,
    remove: businessMediaApi.removeBrochure,
    onChange: onUrlChange,
    messages: { uploaded: t("brochure.uploaded"), removed: t("brochure.removed") },
  })
  const suggested = t(brochureDefaultKey(itemsTitle))

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-medium">{t("brochure.title")}</h3>
        <p className="text-sm text-pretty text-muted-foreground">{t("brochure.help")}</p>
      </div>

      {url ? (
        <div className="flex min-w-0 items-center gap-3 rounded-xl border bg-muted/40 px-3 py-2.5">
          <FileText className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <a
            href={assetUrl(url)}
            target="_blank"
            rel="noreferrer noopener"
            className="min-w-0 truncate text-sm font-medium underline underline-offset-4"
          >
            {fileNameFromUrl(url, t("brochure.fallbackName"))}
          </a>
        </div>
      ) : (
        <p className="rounded-xl border border-dashed px-3 py-2.5 text-sm text-muted-foreground">{t("brochure.none")}</p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="h-9 rounded-full px-4" onClick={choose} disabled={Boolean(busy)}>
          {busy === "upload" ? <Spinner data-icon="inline-start" /> : <FileUp data-icon="inline-start" />}
          {busy === "upload" ? t("upload.uploading") : url ? t("brochure.replace") : t("brochure.upload")}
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
          accept={CV_FILE.rule.accept}
          className="sr-only"
          tabIndex={-1}
          aria-label={t("brochure.fileAria")}
          onChange={onPick}
        />
      </div>

      <Field>
        <FieldLabel htmlFor="dp-brochure-label">{t("brochure.labelLabel")}</FieldLabel>
        <Input
          id="dp-brochure-label"
          type="text"
          className="h-10"
          value={label}
          onChange={(e) => onLabelChange(e.target.value)}
          placeholder={suggested}
          maxLength={MAX_BROCHURE_LABEL}
        />
        <FieldDescription>{t("brochure.labelHelp", { label: label.trim() || suggested })}</FieldDescription>
      </Field>
    </div>
  )
}
