import { useState } from "react"
import { ChevronLeft, ChevronRight, Images } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import { useBizmediaText } from "@/i18n/use-bizmedia-text"
import { cn } from "@/lib/utils"
import { SectionHeading } from "./section-heading"

/** One photo, large, with its caption and buttons (and arrow keys) to step through the rest. */
function GalleryDialog({ photos, index, onIndexChange, onOpenChange }) {
  const { t, isNepali, containerProps } = useBizmediaText()
  const count = photos.length
  const photo = photos[index]
  const position = { n: index + 1, count }
  const step = (by) => onIndexChange((index + by + count) % count)
  const onKeyDown = (e) => {
    if (count < 2) return
    if (e.key === "ArrowLeft") { e.preventDefault(); step(-1) }
    if (e.key === "ArrowRight") { e.preventDefault(); step(1) }
  }
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="font-sans sm:max-w-lg" onKeyDown={onKeyDown} {...containerProps()}>
        <DialogHeader className="pr-8">
          <DialogTitle className={isNepali ? "leading-snug" : undefined}>{t("public.galleryTitle")}</DialogTitle>
          <DialogDescription className="min-h-5 break-words" aria-live="polite">
            {photo.caption || t("public.galleryNoCaption", position)}
          </DialogDescription>
        </DialogHeader>
        {/* The frame keeps one shape, so the dialog does not jump from photo to photo. */}
        <div className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg bg-muted">
          <img
            key={photo.url}
            src={photo.url}
            alt={photo.caption || t("public.galleryAlt", position)}
            className="size-full object-contain"
          />
        </div>
        {count > 1 && (
          <div className="flex items-center justify-between gap-3">
            <Button type="button" variant="outline" size="icon-lg" className="size-11 rounded-full" onClick={() => step(-1)} aria-label={t("public.galleryPrevious")}>
              <ChevronLeft />
            </Button>
            <span className="text-sm text-muted-foreground tabular-nums">{t("public.galleryPosition", position)}</span>
            <Button type="button" variant="outline" size="icon-lg" className="size-11 rounded-full" onClick={() => step(1)} aria-label={t("public.galleryNext")}>
              <ChevronRight />
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

/**
 * The photo gallery of a business: square thumbnails, three across on a phone (two when
 * there are only two or four), each opening a larger view. `photos` is [{ url, caption }]
 * with loadable addresses. A photo that cannot load is left out.
 */
export function BusinessGallery({ photos, tone }) {
  const { t } = useBizmediaText()
  const [broken, setBroken] = useState([])
  const [openUrl, setOpenUrl] = useState(null)
  const shown = photos.filter((photo) => !broken.includes(photo.url))
  const openIndex = shown.findIndex((photo) => photo.url === openUrl)
  if (shown.length === 0) return null
  const count = shown.length
  return (
    <section className="flex flex-col gap-3" aria-label={t("public.galleryTitle")}>
      <SectionHeading icon={Images} title={t("public.galleryTitle")} tone={tone} />
      <ul className={cn("grid gap-2", count === 2 || count === 4 ? "grid-cols-2" : "grid-cols-3")}>
        {shown.map((photo, index) => (
          <li key={photo.url} className="min-w-0">
            <button
              type="button"
              className="block aspect-square w-full overflow-hidden rounded-xl border bg-muted outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              style={tone.line}
              onClick={() => setOpenUrl(photo.url)}
              aria-label={photo.caption
                ? t("public.galleryOpenCaption", { n: index + 1, count, caption: photo.caption })
                : t("public.galleryOpen", { n: index + 1, count })}
            >
              <img
                src={photo.url}
                alt=""
                loading="lazy"
                decoding="async"
                className="size-full object-cover"
                onError={() => setBroken((list) => (list.includes(photo.url) ? list : [...list, photo.url]))}
              />
            </button>
          </li>
        ))}
      </ul>
      {openIndex !== -1 && (
        <GalleryDialog
          photos={shown}
          index={openIndex}
          onIndexChange={(next) => setOpenUrl(shown[next].url)}
          onOpenChange={(open) => { if (!open) setOpenUrl(null) }}
        />
      )}
    </section>
  )
}
