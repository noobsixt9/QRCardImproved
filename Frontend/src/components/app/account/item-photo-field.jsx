import { ImagePlus, ImageUp, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { useBizmediaText } from "@/i18n/use-bizmedia-text"
import { businessMediaApi } from "@/services/saasApi"
import { ITEM_PHOTO_FILE } from "./business-media"
import { assetUrl } from "./profile-extras"
import { useMediaUpload } from "./use-media-upload"

/**
 * The photo of one item in the price list: a thumbnail with Replace and Remove, or an
 * Add button. `n` is the row number and `name` the item's name, for the labels;
 * `canAdd` is false once the allowed number of items have a photo. `onChange(url | "")`.
 */
export function ItemPhotoField({ url, n, name, canAdd, onChange }) {
  const { t } = useBizmediaText()
  // A photo that was never saved is deleted at once; one the draft or the live page still uses is kept by the server.
  const release = (old) => { if (old) businessMediaApi.releaseItemPhoto(old).catch(() => {}) }
  const { inputRef, busy, choose, onPick } = useMediaUpload({
    rule: ITEM_PHOTO_FILE,
    upload: businessMediaApi.uploadItemPhoto,
    onUploaded: (next) => { release(url); onChange(next) },
    message: t("itemPhoto.added"),
  })
  const remove = () => { release(url); onChange("") }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {url && (
        <img
          src={assetUrl(url)}
          alt={name ? t("itemPhoto.alt", { name }) : t("itemPhoto.altUnnamed", { n })}
          width={56}
          height={56}
          loading="lazy"
          className="size-14 shrink-0 rounded-lg border bg-muted object-cover"
        />
      )}
      {(url || canAdd) && (
        <Button
          type="button"
          variant={url ? "outline" : "ghost"}
          size="sm"
          className="h-9 rounded-full px-3"
          onClick={choose}
          disabled={busy}
          aria-label={url ? t("itemPhoto.replaceAria", { n }) : t("itemPhoto.addAria", { n })}
        >
          {busy ? <Spinner data-icon="inline-start" /> : url ? <ImageUp data-icon="inline-start" /> : <ImagePlus data-icon="inline-start" />}
          {busy ? t("upload.uploading") : url ? t("itemPhoto.replace") : t("itemPhoto.add")}
        </Button>
      )}
      {url && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-9 rounded-full px-3"
          onClick={remove}
          disabled={busy}
          aria-label={t("itemPhoto.removeAria", { n })}
        >
          <Trash2 data-icon="inline-start" />
          {t("itemPhoto.remove")}
        </Button>
      )}
      <input
        ref={inputRef}
        type="file"
        accept={ITEM_PHOTO_FILE.rule.accept}
        className="sr-only"
        tabIndex={-1}
        aria-label={t("itemPhoto.fileAria", { n })}
        onChange={onPick}
      />
    </div>
  )
}
