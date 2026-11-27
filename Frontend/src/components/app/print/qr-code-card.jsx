import { useState } from "react"
import { Check, Copy, Download, ExternalLink, FileText, Link2, QrCode, RefreshCw, TriangleAlert } from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { useCommonText } from "@/i18n/use-common-text"
import { useShareText } from "@/i18n/use-share-text"
import { cn } from "@/lib/utils"
import { downloadStyledQr } from "@/components/app/share/qr-design"
import { StyledQr } from "@/components/app/share/styled-qr"

/* Nepali month names with Latin digits; English keeps the browser's own format. */
const formatDay = (value, isNepali) =>
  value ? new Date(value).toLocaleDateString(isNepali ? "ne-u-nu-latn" : undefined, { year: "numeric", month: "short", day: "numeric" }) : "—"

/* "3 days ago" for a timestamp, or an empty string when there is none. */
function ago(value, t) {
  if (!value) return ""
  const minutes = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 60000))
  if (minutes < 1) return t("ago.justNow")
  if (minutes < 60) return t("ago.minutes", { n: minutes })
  const hours = Math.round(minutes / 60)
  if (hours < 24) return t("ago.hours", { n: hours })
  const days = Math.round(hours / 24)
  if (days < 30) return t(days === 1 ? "ago.day" : "ago.days", { n: days })
  const months = Math.round(days / 30)
  if (months < 12) return t(months === 1 ? "ago.month" : "ago.months", { n: months })
  const years = Math.round(days / 365)
  return t(years === 1 ? "ago.year" : "ago.years", { n: years })
}

/**
 * One QR code as an object: the image, what it does, when it was made, and
 * everything you can do with it. `item` is the kind of code (`type`, `icon`, and
 * `key`, the group of its text: `codes.<key>.title`); `qr` is the code from the
 * API, or null when it has not been generated.
 */
export function QrCodeCard({ item, qr, loading, busy, disabled, stale, profileUrl, copied, design, onGenerate, onDownload, onTest, onCopyLink }) {
  const [vcardOpen, setVcardOpen] = useState(false)
  const { t, isNepali } = useShareText()
  const { t: tc } = useCommonText()
  const online = item.type === "ONLINE"
  const exists = Boolean(qr?.qr_data_url)
  const generatedAt = qr?.updated_at || qr?.created_at
  const title = t(`codes.${item.key}.title`)
  // What the code holds, for drawing it in the account's style. The plain server PNG
  // (qr.qr_data_url) is kept as the fallback and is what print and PDF exports still use.
  const value = online ? profileUrl : qr?.vcard_content
  const styled = Boolean(design && value)
  const downloadPng = () =>
    styled
      ? downloadStyledQr(design, value, { name: `qrcard_${item.type.toLowerCase()}_qr` }).catch(() => onDownload())
      : onDownload()

  return (
    <Card className={PANEL}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2.5 text-base">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-signal">
            <item.icon className="size-4" aria-hidden="true" />
          </span>
          {title}
        </CardTitle>
        <CardDescription>{t(`codes.${item.key}.description`)}</CardDescription>
        <CardAction>
          {loading ? (
            <Skeleton className="h-5 w-20 rounded-full" />
          ) : !exists ? (
            <Badge variant="outline">{t("card.status.notGenerated")}</Badge>
          ) : stale ? (
            <Badge variant="destructive">{t("card.status.outOfDate")}</Badge>
          ) : (
            <Badge variant="secondary">
              <Check data-icon="inline-start" />
              {t("card.status.ready")}
            </Badge>
          )}
        </CardAction>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col gap-5">
        <div className="flex flex-col gap-5 sm:flex-row">
          <div className="mx-auto w-full max-w-52 shrink-0 sm:mx-0 sm:w-44">
            {loading ? (
              <Skeleton className="aspect-square w-full rounded-xl" role="status" aria-label={t(`codes.${item.key}.loading`)} />
            ) : exists ? (
              <div className="rounded-xl bg-paper p-2.5 shadow-xs ring-1 ring-foreground/10">
                {styled ? (
                  <StyledQr design={design} value={value} size={320} className="[&_canvas]:aspect-square [&_canvas]:h-auto [&_canvas]:w-full [&_svg]:aspect-square [&_svg]:h-auto [&_svg]:w-full aspect-square w-full" />
                ) : (
                  <img className="aspect-square w-full" src={qr.qr_data_url} alt={title} />
                )}
              </div>
            ) : (
              <Empty className="aspect-square border p-4">
                <EmptyHeader>
                  <EmptyMedia variant="icon"><QrCode aria-hidden="true" /></EmptyMedia>
                  <EmptyTitle>{t("card.empty.title")}</EmptyTitle>
                  <EmptyDescription>{t("card.empty.body")}</EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </div>

          <dl className="grid min-w-0 flex-1 grid-cols-2 content-start gap-x-6 gap-y-4">
            <Meta label={t(online ? "card.meta.opens" : "card.meta.contains")} className="col-span-2">
              {online ? (
                <span className="font-mono text-xs break-all">{profileUrl}</span>
              ) : (
                t("card.meta.containsValue")
              )}
            </Meta>
            {online && (
              <Meta label={t("card.meta.printedScans")}>
                {loading ? (
                  <Skeleton className="h-7 w-12" />
                ) : (
                  <span className="flex items-baseline gap-1.5">
                    <span className="font-sans text-2xl font-semibold tracking-tight tabular-nums">
                      {qr?.scan_count !== undefined ? qr.scan_count : "—"}
                    </span>
                    <span className="text-xs font-normal text-muted-foreground">{t("card.meta.allTime")}</span>
                  </span>
                )}
              </Meta>
            )}
            <Meta label={t("card.meta.lastGenerated")}>
              {loading ? <Skeleton className="h-5 w-24" /> : exists ? (
                <span className="flex flex-col">
                  <span>{formatDay(generatedAt, isNepali)}</span>
                  <span className="text-xs font-normal text-muted-foreground">{ago(generatedAt, t)}</span>
                </span>
              ) : "—"}
            </Meta>
            <Meta label={t("card.meta.firstCreated")}>
              {loading ? <Skeleton className="h-5 w-24" /> : exists ? formatDay(qr.created_at, isNepali) : "—"}
            </Meta>
          </dl>
        </div>

        {exists && stale && (
          <Alert>
            <TriangleAlert aria-hidden="true" />
            <AlertTitle>{t("card.stale.title")}</AlertTitle>
            <AlertDescription>
              {t("card.stale.body", { date: formatDay(generatedAt, isNepali) })}
            </AlertDescription>
          </Alert>
        )}
      </CardContent>

      <CardFooter className="mt-auto flex-wrap gap-2">
        {exists ? (
          <>
            <Button type="button" variant={stale ? "outline" : "default"} className="h-9 rounded-full px-4" onClick={downloadPng}>
              <Download data-icon="inline-start" />
              {t("card.downloadPng")}
            </Button>
            <Button type="button" variant={stale ? "default" : "outline"} className="h-9 rounded-full px-4" disabled={disabled} onClick={onGenerate}>
              <RefreshCw data-icon="inline-start" className={cn(busy && "animate-spin")} />
              {busy ? t("card.generating") : t("card.regenerate")}
            </Button>
          </>
        ) : (
          <Button type="button" className="h-9 rounded-full px-4" disabled={disabled || loading} onClick={onGenerate}>
            <QrCode data-icon="inline-start" />
            {busy ? t("card.generating") : t(`codes.${item.key}.generate`)}
          </Button>
        )}
        {online ? (
          <Button type="button" variant="outline" className="h-9 rounded-full px-4" onClick={onCopyLink}>
            {copied ? <Check data-icon="inline-start" /> : <Link2 data-icon="inline-start" />}
            {copied ? tc("action.copied") : t("card.copyLink")}
          </Button>
        ) : (
          exists && qr.vcard_content && (
            <Button type="button" variant="outline" className="h-9 rounded-full px-4" onClick={() => setVcardOpen(true)}>
              <FileText data-icon="inline-start" />
              {t("card.viewVcard")}
            </Button>
          )
        )}
        {exists && (
          <Button type="button" variant="ghost" className="h-9 rounded-full px-4" onClick={onTest}>
            <ExternalLink data-icon="inline-start" />
            {t(online ? "card.testLiveLink" : "card.howToTest")}
          </Button>
        )}
      </CardFooter>

      {!online && <VCardDialog open={vcardOpen} onOpenChange={setVcardOpen} content={qr?.vcard_content || ""} />}
    </Card>
  )
}

function Meta({ label, className, children }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{children}</dd>
    </div>
  )
}

/* vCard property -> the key of its name in the share text. */
const VCARD_LABEL_KEYS = {
  FN: "vcard.field.name", ORG: "vcard.field.company", TITLE: "vcard.field.jobTitle", TEL: "vcard.field.phone",
  EMAIL: "vcard.field.email", URL: "vcard.field.website", ADR: "vcard.field.address", NOTE: "vcard.field.note",
}

/* The readable fields of a vCard, in the order they appear. */
function vcardFields(content) {
  return content
    .split(/\r?\n/)
    .map((line) => {
      const colon = line.indexOf(":")
      if (colon < 0) return null
      const key = line.slice(0, colon).split(";")[0].toUpperCase()
      const value = line
        .slice(colon + 1)
        .replace(/\\n/gi, " ")
        .replace(/\\([,;])/g, "$1")
        .replace(/;+/g, ", ")
        .replace(/^[,\s]+|[,\s]+$/g, "")
      return VCARD_LABEL_KEYS[key] && value ? { labelKey: VCARD_LABEL_KEYS[key], value } : null
    })
    .filter(Boolean)
}

function VCardDialog({ open, onOpenChange, content }) {
  const { t } = useShareText()
  const fields = vcardFields(content)

  const copy = () => {
    navigator.clipboard.writeText(content).then(() => toast.success(t("vcard.toast.copied")))
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("vcard.title")}</DialogTitle>
          <DialogDescription>{t("vcard.description")}</DialogDescription>
        </DialogHeader>

        {fields.length > 0 && (
          <dl className="flex flex-col divide-y rounded-lg border">
            {fields.map((field, index) => (
              <div key={`${field.labelKey}-${index}`} className="flex items-baseline justify-between gap-4 px-3 py-2">
                <dt className="shrink-0 text-xs font-medium text-muted-foreground">{t(field.labelKey)}</dt>
                <dd className="min-w-0 text-right text-sm font-medium break-words">{field.value}</dd>
              </div>
            ))}
          </dl>
        )}

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">{t("vcard.rawText")}</span>
          <pre className="max-h-48 overflow-auto rounded-lg bg-muted p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all">{content}</pre>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={copy}>
            <Copy data-icon="inline-start" />
            {t("vcard.copyText")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
