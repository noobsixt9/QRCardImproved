import { useState } from "react"
import { ChevronDown, MessageCircle, ReceiptText } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import { useBizmediaText } from "@/i18n/use-bizmedia-text"
import { useQueueText } from "@/i18n/use-queue-text"
import { usePublicText } from "@/i18n/use-public-text"
import { cn } from "@/lib/utils"
import { orderLink } from "./business-media"
import { SectionHeading } from "./section-heading"

const COLLAPSED_ITEMS = 6
const PANEL = "flex flex-col divide-y overflow-hidden rounded-2xl border bg-background"

/** One item's photo, large. The item's name is the title; its price and note sit under it. */
function ItemPhotoDialog({ item, onOpenChange }) {
  const { t, isNepali, containerProps } = useBizmediaText()
  const [failed, setFailed] = useState(false)
  const details = [item.price, item.note].filter(Boolean).join(" · ")
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="font-sans sm:max-w-md" {...containerProps()}>
        <DialogHeader className="pr-8">
          <DialogTitle className={cn("break-words", isNepali ? "leading-snug" : "leading-tight")}>{item.name}</DialogTitle>
          <DialogDescription className={cn("break-words", !details && "sr-only")}>
            {details || t("public.photoAlt", { item: item.name })}
          </DialogDescription>
        </DialogHeader>
        {failed ? (
          <p className="py-10 text-center text-sm text-muted-foreground">{t("public.photoFailed")}</p>
        ) : (
          <img
            src={item.photo}
            alt={t("public.photoAlt", { item: item.name })}
            className="max-h-[70dvh] w-full rounded-lg bg-muted object-contain"
            onError={() => setFailed(true)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

/** The small square photo of an item; tapping it opens the large view. Hides itself when the picture cannot load. */
function ItemThumb({ item, onOpen }) {
  const { t } = useBizmediaText()
  const [failed, setFailed] = useState(false)
  if (failed) return null
  return (
    <button
      type="button"
      className="size-14 shrink-0 overflow-hidden rounded-xl border bg-muted outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      onClick={onOpen}
      aria-label={t("public.viewPhoto", { item: item.name })}
    >
      <img
        src={item.photo}
        alt=""
        width={56}
        height={56}
        loading="lazy"
        decoding="async"
        className="size-full object-cover"
        onError={() => setFailed(true)}
      />
    </button>
  )
}

/**
 * The menu, price list or services of a business. An item with a photo shows a thumbnail
 * that opens larger. With `orderTo` (the WhatsApp number, set only while the owner has
 * switched ordering on) each item gets an Order button that opens WhatsApp with a message
 * naming `businessName`, the item and its price; `onOrder` is called when one is followed.
 * `table` ({ id, label }) is the table whose QR code the visitor scanned: the message says so.
 */
export function BusinessItems({ title, items, tone, orderTo, businessName, onOrder, table = null }) {
  const { t } = usePublicText()
  const { t: mt } = useBizmediaText()
  const { t: qt } = useQueueText()
  const tableNote = table ? qt("table.orderNote", { label: table.label }) : ""
  const [showAll, setShowAll] = useState(false)
  const [viewing, setViewing] = useState(null)
  const visible = showAll ? items : items.slice(0, COLLAPSED_ITEMS)
  return (
    <section className="flex flex-col gap-3" aria-label={title}>
      <SectionHeading icon={ReceiptText} title={title} tone={tone} />
      <ul className={PANEL} style={tone.panel}>
        {visible.map((item, index) => {
          const orderHref = orderTo ? orderLink(orderTo, item, businessName, mt, tableNote) : null
          return (
            <li key={index} className="flex items-start gap-3 px-4 py-3 text-sm" style={tone.line}>
              {item.photo && <ItemThumb item={item} onOpen={() => setViewing(item)} />}
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="font-medium break-words">{item.name}</span>
                {item.note && (
                  <span className="text-xs break-words text-muted-foreground" style={tone.muted}>{item.note}</span>
                )}
              </div>
              {(item.price || orderHref) && (
                <div className="flex max-w-[45%] shrink-0 flex-col items-end gap-1.5">
                  {item.price && <span className="text-right break-words tabular-nums">{item.price}</span>}
                  {orderHref && (
                    <Button size="sm" className="h-9 rounded-full px-3.5" style={tone.primaryButton} asChild>
                      <a
                        href={orderHref}
                        target="_blank"
                        rel="noreferrer noopener"
                        aria-label={mt("public.orderAria", { item: item.name })}
                        onClick={onOrder}
                      >
                        <MessageCircle data-icon="inline-start" />
                        {mt("public.order")}
                      </a>
                    </Button>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {items.length > COLLAPSED_ITEMS && (
        <Button
          type="button"
          variant="secondary"
          className="h-9 self-center rounded-full px-4"
          style={tone.secondaryButton}
          aria-expanded={showAll}
          onClick={() => setShowAll((current) => !current)}
        >
          {showAll ? t("business.showLess") : t("business.showAll", { count: items.length })}
          <ChevronDown data-icon="inline-end" className={cn("transition-transform", showAll && "rotate-180")} />
        </Button>
      )}
      {viewing && <ItemPhotoDialog item={viewing} onOpenChange={(open) => { if (!open) setViewing(null) }} />}
    </section>
  )
}
