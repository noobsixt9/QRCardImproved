import { ChevronLeft, ChevronRight, ImagePlus, Images, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { useBizmediaText } from "@/i18n/use-bizmedia-text"
import { businessMediaApi } from "@/services/saasApi"
import { GALLERY_FILE, MAX_CAPTION, MAX_GALLERY, moveEntry } from "./business-media"
import { assetUrl } from "./profile-extras"
import { useMediaUpload } from "./use-media-upload"

/**
 * The photo gallery of a business: thumbnails with a caption each, arrows to change the
 * order and a button to remove. `photos` is [{ url, caption }]; `onChange` receives the new list.
 */
export function GalleryEditor({ photos, onChange }) {
  const { t } = useBizmediaText()
  const full = photos.length >= MAX_GALLERY
  const { inputRef, busy, choose, onPick } = useMediaUpload({
    rule: GALLERY_FILE,
    upload: businessMediaApi.uploadGalleryPhoto,
    onUploaded: (url) => onChange([...photos, { url, caption: "" }]),
    message: t("gallery.added"),
  })
  const setCaption = (index, caption) => onChange(photos.map((photo, i) => (i === index ? { ...photo, caption } : photo)))
  const remove = (index) => {
    // A photo that was never saved is deleted at once; one the draft or the live page still uses is kept by the server.
    businessMediaApi.releaseGalleryPhoto(photos[index].url).catch(() => {})
    onChange(photos.filter((_, i) => i !== index))
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-medium">{t("gallery.title")}</h3>
        <p className="text-sm text-pretty text-muted-foreground">{t("gallery.help")}</p>
      </div>

      {photos.length === 0 ? (
        <Empty className="rounded-xl border border-dashed py-8">
          <EmptyHeader>
            <EmptyMedia variant="icon"><Images /></EmptyMedia>
            <EmptyTitle>{t("gallery.emptyTitle")}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map((photo, index) => {
            const n = index + 1
            return (
              <li key={photo.url} className="flex min-w-0 flex-col gap-2 rounded-xl border p-2">
                <img
                  src={assetUrl(photo.url)}
                  alt={photo.caption.trim() || t("gallery.alt", { n })}
                  loading="lazy"
                  className="aspect-square w-full rounded-lg bg-muted object-cover"
                />
                <Input
                  type="text"
                  className="h-9"
                  value={photo.caption}
                  onChange={(e) => setCaption(index, e.target.value)}
                  placeholder={t("gallery.captionPlaceholder")}
                  maxLength={MAX_CAPTION}
                  aria-label={t("gallery.captionAria", { n })}
                />
                <div className="flex items-center justify-between gap-1">
                  <div className="flex gap-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="size-9"
                      onClick={() => onChange(moveEntry(photos, index, -1))}
                      disabled={index === 0}
                      aria-label={t("gallery.moveEarlier", { n })}
                    >
                      <ChevronLeft />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="size-9"
                      onClick={() => onChange(moveEntry(photos, index, 1))}
                      disabled={index === photos.length - 1}
                      aria-label={t("gallery.moveLater", { n })}
                    >
                      <ChevronRight />
                    </Button>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-9"
                    onClick={() => remove(index)}
                    aria-label={t("gallery.removeAria", { n })}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" className="h-9 rounded-full px-4" onClick={choose} disabled={full || busy}>
          {busy ? <Spinner data-icon="inline-start" /> : <ImagePlus data-icon="inline-start" />}
          {busy ? t("upload.uploading") : t("gallery.add")}
        </Button>
        <p className="text-sm text-muted-foreground tabular-nums">
          {t(full ? "gallery.countFull" : "gallery.count", { count: photos.length, max: MAX_GALLERY })}
        </p>
        <input
          ref={inputRef}
          type="file"
          accept={GALLERY_FILE.rule.accept}
          className="sr-only"
          tabIndex={-1}
          aria-label={t("gallery.fileAria")}
          onChange={onPick}
        />
      </div>
    </div>
  )
}
