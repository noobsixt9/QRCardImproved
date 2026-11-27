import { useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { ArrowRight, Check, Globe, Info, Lightbulb, Minus, WifiOff } from "lucide-react"
import { toast } from "sonner"
import { OutdatedCardAlert } from "@/components/app/alerts/outdated-card-alert"
import { PANEL } from "@/components/app/page"
import { QrCodeCard } from "@/components/app/print/qr-code-card"
import { QrDesignPanel } from "@/components/app/share/qr-design-panel"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { API_URL, getHeaders } from "@/config/api"
import { useErrorText } from "@/i18n/use-common-text"
import { useShareText } from "@/i18n/use-share-text"
import { profileSaasApi } from "@/services/saasApi"
import { cachedFetch, invalidate, CACHE } from "@/utils/cache"

/* The two kinds of code. `key` is also the group of their text: `codes.<key>.title` and so on. */
const TYPES = [
  { type: "ONLINE", key: "online", icon: Globe },
  { type: "OFFLINE", key: "offline", icon: WifiOff },
]

/*
 * How the two codes differ. `id` is the group of the row's text (`compare.<id>.label`, `.online`, `.offline`);
 * `yes` draws a tick or a dash before the text.
 */
const COMPARISON = [
  { id: "opens", online: {}, offline: {} },
  { id: "internet", online: { yes: false }, offline: { yes: true } },
  { id: "edits", online: { yes: true }, offline: { yes: false } },
  { id: "scans", online: { yes: true }, offline: { yes: false } },
  { id: "best", online: {}, offline: {} },
]

/**
 * The online and offline codes: view, download, and regenerate.
 * `profileUrl`, `copied` and `onCopyLink` come from the page, which owns the copy button.
 */
export function QrCodesTab({ profileUrl, copied, onCopyLink }) {
  const [qrCodes, setQrCodes] = useState({ online: null, offline: null })
  // The account-wide style both codes are drawn with; null until the codes load.
  const [design, setDesign] = useState(null)
  // The code being generated right now, so only its button shows progress.
  const [pendingType, setPendingType] = useState(null)
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [printedCard, setPrintedCard] = useState(null)
  // Hides the legacy "online code was updated" notice right away; the server remembers it too.
  const [noticeDismissed, setNoticeDismissed] = useState(false)
  const { t, isNepali } = useShareText()
  const errorText = useErrorText()

  useEffect(() => {
    let live = true
    cachedFetch(CACHE.QR, `${API_URL}/qr`, { headers: getHeaders(null) })
      .then((data) => { if (live && data) { setQrCodes(data); setDesign(data.design || null) } })
      .catch((err) => { if (live) toast.error(errorText(err)) })
      .finally(() => { if (live) setLoading(false) })
    // Optional: stays silent when the check is unavailable.
    profileSaasApi.printedCard().then((card) => { if (live) setPrintedCard(card) }).catch(() => {})
    return () => { live = false }
    // Runs once: the message of a failed load is in the language the page opened in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const dismissNotice = () => {
    setNoticeDismissed(true)
    profileSaasApi.saveOnboarding({ qr_notice_dismissed: true }).then(() => invalidate(CACHE.QR)).catch(() => {})
  }

  const generateQR = async (type) => {
    setGenerating(true)
    setPendingType(type)
    const online = type === "ONLINE"
    const failed = t(online ? "codes.toast.onlineFailed" : "codes.toast.offlineFailed")

    try {
      const response = await fetch(`${API_URL}/qr/${type.toLowerCase()}`, {
        method: "POST",
        headers: getHeaders(null),
      })

      const result = await response.json()
      if (!response.ok) {
        throw new Error(result.message || failed)
      }

      invalidate(CACHE.QR) // bust cache so dashboard re-fetches scan count
      setQrCodes((prev) => ({ ...prev, [type.toLowerCase()]: result.data }))
      toast.success(t(online ? "codes.toast.onlineGenerated" : "codes.toast.offlineGenerated"))
    } catch (err) {
      // The server only speaks English, so Nepali shows the app's own wording.
      toast.error(isNepali ? failed : err.message)
    } finally {
      setGenerating(false)
    }
  }

  const downloadQR = (type) => {
    const qr = type === "ONLINE" ? qrCodes?.online : qrCodes?.offline
    if (!qr?.qr_data_url) return
    const link = document.createElement("a")
    link.href = qr.qr_data_url
    link.download = `qrcard_${type.toLowerCase()}_qr.png`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  const handleTestQR = (type) => {
    if (type === "ONLINE") {
      window.open(profileUrl, "_blank")
    } else {
      toast.info(t("codes.toast.howToTest"))
    }
  }

  // The offline code holds a copy of the profile, so it goes stale when the profile changes.
  const profileEditedAt = qrCodes?.profile_updated_at ? new Date(qrCodes.profile_updated_at).getTime() : null
  const offlineMadeAt = qrCodes?.offline?.updated_at ? new Date(qrCodes.offline.updated_at).getTime() : null
  const offlineStale = Boolean(profileEditedAt && offlineMadeAt && offlineMadeAt < profileEditedAt)

  return (
    <div className="flex flex-col gap-6">
      <OutdatedCardAlert card={printedCard} />

      {/* Only for accounts that were already shared before scans were counted on their own. */}
      {!loading && qrCodes?.online && qrCodes?.legacy_visits > 0 && !qrCodes?.notice_dismissed && !noticeDismissed && (
        <Alert>
          <Info aria-hidden="true" />
          <AlertTitle>{t("codes.updated.title")}</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-3">
            <span>{t("codes.updated.body")}</span>
            <Button type="button" variant="outline" size="sm" onClick={dismissNotice}>
              {t("codes.updated.dismiss")}
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {!loading && design && (
        <QrDesignPanel design={design} previewValue={profileUrl} onSaved={setDesign} />
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        {TYPES.map((item) => (
          <QrCodeCard
            key={item.type}
            item={item}
            qr={qrCodes?.[item.key]}
            loading={loading}
            busy={generating && pendingType === item.type}
            disabled={generating}
            stale={item.type === "OFFLINE" && offlineStale}
            profileUrl={profileUrl}
            copied={copied}
            design={design}
            onGenerate={() => generateQR(item.type)}
            onDownload={() => downloadQR(item.type)}
            onTest={() => handleTestQR(item.type)}
            onCopyLink={onCopyLink}
          />
        ))}
      </div>

      <Card className={PANEL}>
        <CardHeader>
          <CardTitle className="text-base">{t("compare.title")}</CardTitle>
          <CardDescription>{t("compare.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-1/4"><span className="sr-only">{t("compare.feature")}</span></TableHead>
                <TableHead>
                  <span className="flex items-center gap-2"><Globe className="size-4 text-signal" aria-hidden="true" />{t("compare.online")}</span>
                </TableHead>
                <TableHead>
                  <span className="flex items-center gap-2"><WifiOff className="size-4 text-signal" aria-hidden="true" />{t("compare.offline")}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {COMPARISON.map((row) => (
                <TableRow key={row.id} className="hover:bg-transparent">
                  <TableHead scope="row" className="h-auto py-3 align-top text-muted-foreground whitespace-normal">{t(`compare.${row.id}.label`)}</TableHead>
                  <CompareCell yes={row.online.yes} text={t(`compare.${row.id}.online`)} />
                  <CompareCell yes={row.offline.yes} text={t(`compare.${row.id}.offline`)} />
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
        <CardFooter className="flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-start gap-2 text-sm text-muted-foreground">
            <Lightbulb className="mt-0.5 size-4 shrink-0 text-signal" aria-hidden="true" />
            {t("compare.tip")}
          </p>
          <Button variant="outline" className="h-9 shrink-0 rounded-full px-4" asChild>
            <Link to="/card-design">
              {t("compare.openCardDesign")}
              <ArrowRight data-icon="inline-end" />
            </Link>
          </Button>
        </CardFooter>
      </Card>
    </div>
  )
}

function CompareCell({ yes, text }) {
  const { t } = useShareText()
  return (
    <TableCell className="min-w-36 py-3 align-top whitespace-normal">
      <span className="flex items-start gap-2">
        {yes === true && <Check className="mt-0.5 size-4 shrink-0 text-signal" aria-label={t("compare.yes")} />}
        {yes === false && <Minus className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label={t("compare.no")} />}
        <span>{text}</span>
      </span>
    </TableCell>
  )
}
