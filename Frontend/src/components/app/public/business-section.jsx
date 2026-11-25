import { useState } from "react"
import { Check, Clock, Copy, ExternalLink, MapPin, QrCode, Star, Wifi } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import { usePublicText } from "@/i18n/use-public-text"
import { cn } from "@/lib/utils"
import {
  DAY_KEYS, clean, guestWifi, hoursLabel, nepalClock, normalizeHours, resolveUploadUrl, reviewLink,
  safeHttpUrl, visitorIsOnNepalTime,
} from "./helpers"
import { Branches } from "./branches"
import { BrochureButton } from "./brochure-button"
import { hasBusinessInfo, openState } from "./business-days"
import { BusinessGallery } from "./business-gallery"
import { BusinessItems } from "./business-items"
import { businessItems, galleryPhotos, orderNumber } from "./business-media"
import { ClosedNote, ClosuresOnly, UpcomingClosures } from "./hours-notes"
import { NoticesBanner } from "./notices-banner"
import { SectionHeading } from "./section-heading"

const PANEL = "flex flex-col divide-y overflow-hidden rounded-2xl border bg-background"

function OpeningHours({ rows, business, now, tone }) {
  const { t, isNepali } = usePublicText()
  // The badge has a fixed height in English; Nepali text is taller, so it grows to fit.
  const badgeClass = cn("rounded-full", isNepali && "h-auto min-h-5")
  const clock = nepalClock(now)
  // A holiday closure that covers today closes the business whatever the weekly hours say.
  const { open } = openState(rows, business.closures, now)
  return (
    <section className="flex flex-col gap-3" aria-label={t("hours.aria")}>
      <SectionHeading icon={Clock} title={t("hours.title")} tone={tone}>
        {open === true && (
          <Badge className={badgeClass} style={tone.accentBadge}>{t("hours.openNow")}</Badge>
        )}
        {open === false && (
          <Badge variant="outline" className={badgeClass} style={tone.badge}>{t("hours.closedNow")}</Badge>
        )}
      </SectionHeading>
      <ClosedNote rows={rows} business={business} now={now} tone={tone} />
      <ul className={PANEL} style={tone.panel}>
        {rows.map((row, index) => {
          const today = clock?.day === row.day
          return (
            <li
              key={`${row.day}-${index}`}
              aria-current={today ? "date" : undefined}
              className={cn("flex items-center justify-between gap-3 px-4 py-2.5 text-sm", today && "bg-signal/10 font-medium")}
              style={{ ...tone.line, ...(today ? tone.highlight : undefined) }}
            >
              <span className="flex min-w-0 flex-wrap items-center gap-x-2">
                {t(DAY_KEYS[row.day])}
                {today && <span className="text-xs text-signal" style={tone.accentText}>{t("hours.today")}</span>}
              </span>
              <span
                className={cn("shrink-0 text-right tabular-nums", row.closed && "text-muted-foreground")}
                style={row.closed ? tone.muted : undefined}
              >
                {hoursLabel(row, t)}
              </span>
            </li>
          )
        })}
      </ul>
      <UpcomingClosures business={business} now={now} tone={tone} />
      {!visitorIsOnNepalTime() && (
        <p className="text-xs text-muted-foreground" style={tone.muted}>{t("hours.nepalTime")}</p>
      )}
    </section>
  )
}

function PaymentQrDialog({ open, onOpenChange, imageUrl, label, ownerName }) {
  const { t, isNepali, containerProps } = usePublicText()
  const [failed, setFailed] = useState(false)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="font-sans sm:max-w-sm" {...containerProps()}>
        <DialogHeader className="items-center text-center">
          <DialogTitle className={isNepali ? "leading-snug" : undefined}>{t("business.payByQr")}</DialogTitle>
          <DialogDescription>
            {t("business.payDescription", { name: ownerName })}
          </DialogDescription>
        </DialogHeader>
        <div className="mx-auto flex w-full max-w-72 flex-col items-center gap-3 rounded-2xl bg-paper p-4 text-ink shadow-inner ring-1 ring-border">
          {failed ? (
            <p className="py-10 text-center text-sm">{t("business.payFailed")}</p>
          ) : (
            <img
              src={imageUrl}
              alt={label ? t("business.payAltLabelled", { label }) : t("business.payAlt")}
              className="aspect-square w-full rounded-lg object-contain"
              onError={() => setFailed(true)}
            />
          )}
          {label && <p className="text-center text-sm font-medium break-words">{label}</p>}
        </div>
        <p className="text-center text-xs text-pretty text-muted-foreground">
          {t("business.payScreenshot")}
        </p>
      </DialogContent>
    </Dialog>
  )
}

/**
 * The guest network. The password is written out in full, in monospace, so a customer
 * at the counter can read it across to another device as well as copy it.
 */
function GuestWifi({ wifi, tone }) {
  const { t, toastOptions } = usePublicText()
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(wifi.password)
      setCopied(true)
      toast.success(t("wifi.passwordCopied"), toastOptions)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      toast.error(t("toast.copyFailed"), toastOptions)
    }
  }

  return (
    <section className="flex flex-col gap-3" aria-label={t("wifi.title")}>
      <SectionHeading icon={Wifi} title={t("wifi.title")} tone={tone} />
      <dl className={PANEL} style={tone.panel}>
        <div className="flex items-baseline justify-between gap-3 px-4 py-3 text-sm" style={tone.line}>
          <dt className="shrink-0 text-muted-foreground" style={tone.muted}>{t("wifi.network")}</dt>
          <dd className="min-w-0 text-right font-medium break-words">{wifi.ssid}</dd>
        </div>
        {wifi.password ? (
          <div className="flex flex-col gap-3 px-4 py-3 text-sm" style={tone.line}>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="shrink-0 text-muted-foreground" style={tone.muted}>{t("wifi.password")}</dt>
              <dd className="min-w-0 text-right font-mono text-base break-all select-all">{wifi.password}</dd>
            </div>
            <Button
              type="button"
              variant="secondary"
              className="h-10 rounded-full"
              style={tone.secondaryButton}
              onClick={copy}
            >
              {copied ? <Check data-icon="inline-start" /> : <Copy data-icon="inline-start" />}
              <span aria-live="polite">{copied ? t("wifi.copied") : t("wifi.copyPassword")}</span>
            </Button>
          </div>
        ) : (
          <div className="px-4 py-3 text-sm" style={tone.line}>
            <dt className="sr-only">{t("wifi.password")}</dt>
            <dd className="text-muted-foreground" style={tone.muted}>{t("wifi.open")}</dd>
          </div>
        )}
      </dl>
    </section>
  )
}

/**
 * Opening hours, directions, review link, guest Wi-Fi, price list and payment QR for a
 * small-business profile. `onReviewClick` is called when the review link is followed.
 * `brochureUrl` is the business's PDF; `whatsapp` is where "Order" messages go and
 * `businessName` the name they greet. `onMediaClick` is called when the brochure or an
 * Order button is followed.
 */
export function BusinessSection({ business, paymentQrUrl, ownerName, now, tone, onReviewClick, brochureUrl, whatsapp, businessName, onMediaClick, table = null }) {
  const { t } = usePublicText()
  const [payOpen, setPayOpen] = useState(false)
  const rows = normalizeHours(business.hours)
  const mapUrl = safeHttpUrl(business.map_url)
  const reviewUrl = reviewLink(business)
  const wifi = guestWifi(business)
  const payUrl = resolveUploadUrl(paymentQrUrl)
  const items = businessItems(business, t)
  const brochure = resolveUploadUrl(brochureUrl)
  const gallery = galleryPhotos(business)

  if (rows.length === 0 && !mapUrl && !reviewUrl && !wifi && !payUrl && items.length === 0 && !brochure && gallery.length === 0 && !hasBusinessInfo(business, now)) return null

  return (
    <div className="flex flex-col gap-6">
      <NoticesBanner business={business} now={now} tone={tone} />
      {(mapUrl || reviewUrl || payUrl || brochure) && (
        <div className="flex flex-wrap gap-2">
          {mapUrl && (
            <Button variant="secondary" size="lg" className="h-11 min-w-36 flex-1 rounded-full" style={tone.secondaryButton} asChild>
              <a href={mapUrl} target="_blank" rel="noreferrer noopener">
                <MapPin data-icon="inline-start" />
                {t("business.directions")}
              </a>
            </Button>
          )}
          {reviewUrl && (
            <Button variant="secondary" size="lg" className="h-11 min-w-36 flex-1 rounded-full" style={tone.secondaryButton} asChild>
              <a href={reviewUrl} target="_blank" rel="noreferrer noopener" title={t("business.reviewHint")} onClick={onReviewClick}>
                <Star data-icon="inline-start" />
                {t("business.review")}
                <ExternalLink data-icon="inline-end" className="opacity-60" aria-hidden="true" />
                <span className="sr-only">{t("business.reviewHint")}</span>
              </a>
            </Button>
          )}
          {payUrl && (
            <Button
              type="button"
              variant="secondary"
              size="lg"
              className="h-11 min-w-36 flex-1 rounded-full"
              style={tone.secondaryButton}
              onClick={() => setPayOpen(true)}
            >
              <QrCode data-icon="inline-start" />
              {t("business.payByQr")}
            </Button>
          )}
          {brochure && <BrochureButton href={brochure} business={business} tone={tone} onClick={onMediaClick} />}
        </div>
      )}
      {wifi && <GuestWifi wifi={wifi} tone={tone} />}
      {rows.length > 0 ? <OpeningHours rows={rows} business={business} now={now} tone={tone} /> : <ClosuresOnly business={business} now={now} tone={tone} />}
      <Branches business={business} now={now} tone={tone} />
      {items.length > 0 && (
        <BusinessItems
          title={clean(business.items_title) || t("business.items")}
          items={items}
          tone={tone}
          orderTo={orderNumber(business, whatsapp)}
          businessName={businessName || ownerName}
          onOrder={onMediaClick}
          table={table}
        />
      )}
      {gallery.length > 0 && <BusinessGallery photos={gallery} tone={tone} />}
      {payUrl && (
        <PaymentQrDialog
          open={payOpen}
          onOpenChange={setPayOpen}
          imageUrl={payUrl}
          label={clean(business.payment_label)}
          ownerName={ownerName}
        />
      )}
    </div>
  )
}
