import { FileText, FileUp, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { useProfileText } from "@/i18n/use-profile-text"
import { profileSaasApi } from "@/services/saasApi"
import { assetUrl, CV_FILE, fileNameFromUrl } from "./profile-extras"
import { useFileUpload } from "./use-file-upload"

/** The CV visitors can download from a student profile. */
export function CvField({ url, onUrlChange }) {
  const { t } = useProfileText()
  const { inputRef, busy, choose, onPick, clear } = useFileUpload({
    rule: CV_FILE,
    field: "cv_url",
    upload: profileSaasApi.uploadCv,
    remove: profileSaasApi.removeCv,
    onChange: onUrlChange,
    messages: { uploaded: t("cv.uploaded"), removed: t("cv.removed") },
  })

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-medium">CV</h3>
        <p className="text-sm text-pretty text-muted-foreground">
          {t("cv.help")}
        </p>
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
            {fileNameFromUrl(url, t("cv.fallbackName"))}
          </a>
        </div>
      ) : (
        <p className="rounded-xl border border-dashed px-3 py-2.5 text-sm text-muted-foreground">{t("cv.none")}</p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="h-9 rounded-full px-4" onClick={choose} disabled={Boolean(busy)}>
          {busy === "upload" ? <Spinner data-icon="inline-start" /> : <FileUp data-icon="inline-start" />}
          {busy === "upload" ? t("upload.uploading") : url ? t("cv.replace") : t("cv.upload")}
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
          aria-label={t("cv.fileAria")}
          onChange={onPick}
        />
      </div>
    </div>
  )
}
