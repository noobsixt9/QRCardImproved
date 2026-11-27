import { useEffect, useRef, useState } from "react"
import { Download, FileDown, Info, Lightbulb, RotateCcw, Store } from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import { NE_FONT } from "@/components/app/public/helpers"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useDraft } from "@/data/draft-store"
import { useShareText } from "@/i18n/use-share-text"
import {
  STAND_STYLES, downloadBlob, drawCounterStand, renderCounterStand, standContent, standPdf, standPng,
} from "./counter-stand"
import { PAPERS, paperById } from "./counter-stand-layout"

/**
 * A printable A5 or A6 sheet for a shop counter: the name, a large QR, a headline and small
 * badges for what the published profile offers.
 *
 * It is drawn from the owner's row, whose plain columns are what is live; unpublished edits
 * sit apart in its draft and are not drawn. The row comes from the shared draft store, which
 * keeps up with saves and publishes made in this session; `profile` (the page's own copy,
 * cached for a few minutes) is only used until that has loaded.
 */
export function CounterStandTab({ person, profile: cachedProfile, design = null }) {
  const store = useDraft()
  const profile = store.profile || cachedProfile
  const hasDraft = store.profile ? Boolean(store.draft) : cachedProfile?.has_draft === true
  const [paperId, setPaperId] = useState("a5")
  const [styleId, setStyleId] = useState("light")
  const [showNepali, setShowNepali] = useState(true)
  // Null until the owner types, so the default can follow the profile once it has loaded.
  const [headlineEdit, setHeadlineEdit] = useState(null)
  const [headlineNeEdit, setHeadlineNeEdit] = useState(null)
  const [hidden, setHidden] = useState([])
  const [busy, setBusy] = useState(null)
  const canvasRef = useRef(null)
  const { t } = useShareText()

  const content = standContent(profile, person)
  const paper = paperById(paperId)
  const headline = headlineEdit ?? content.defaults.en
  const headlineNe = headlineNeEdit ?? content.defaults.ne
  const edited = headlineEdit !== null || headlineNeEdit !== null
  const badges = content.badges
    .filter((badge) => !hidden.includes(badge.id))
    .map((badge) => ({ ...badge, labelNe: showNepali ? badge.labelNe : "" }))

  const options = {
    paperId,
    styleId,
    name: content.name,
    nameNe: showNepali ? content.nameNe : "",
    headline,
    headlineNe: showNepali ? headlineNe : "",
    badges,
    address: content.address,
    scanUrl: content.scanUrl,
    design,
  }
  // One string that changes whenever the drawing would, so the preview redraws only then.
  const drawKey = JSON.stringify(options)

  useEffect(() => {
    let stale = false
    drawCounterStand(canvasRef.current, JSON.parse(drawKey), () => stale).catch(() => {})
    return () => { stale = true }
  }, [drawKey])

  const download = async (kind) => {
    setBusy(kind)
    try {
      // Drawn afresh, so the file never depends on how far the preview has got.
      const canvas = await renderCounterStand(options)
      const file = `qrcard-counter-stand-${person.handle}-${paper.id}`
      if (kind === "pdf") {
        downloadBlob(await standPdf(canvas, paperId, `${content.name} · QRCard`), `${file}.pdf`)
        toast.success(t("stand.toast.pdf"))
      } else {
        downloadBlob(await standPng(canvas), `${file}.png`)
        toast.success(t("stand.toast.png"))
      }
    } catch {
      toast.error(t("stand.toast.failed"))
    } finally {
      setBusy(null)
    }
  }

  const toggleBadge = (id, on) => {
    setHidden((current) => (on ? current.filter((item) => item !== id) : [...current, id]))
  }

  const paperSize = t("stand.paper.size", { name: paper.name, width: paper.widthMm, height: paper.heightMm })

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <Card className={PANEL}>
        <CardHeader>
          <CardTitle className="text-base">{t("stand.options.title")}</CardTitle>
          <CardDescription>{t("stand.options.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            {hasDraft && (
              <Alert>
                <Info aria-hidden="true" />
                <AlertDescription>{t("stand.draftNote")}</AlertDescription>
              </Alert>
            )}

            <Field>
              <FieldLabel>{t("stand.paper")}</FieldLabel>
              <ToggleGroup type="single" variant="outline" value={paperId} onValueChange={(v) => v && setPaperId(v)} className="w-full">
                {PAPERS.map((item) => (
                  <ToggleGroupItem key={item.id} value={item.id} className="flex-1">{item.name}</ToggleGroupItem>
                ))}
              </ToggleGroup>
              <FieldDescription>{paperSize}</FieldDescription>
            </Field>

            <Field>
              <FieldLabel>{t("stand.style")}</FieldLabel>
              <ToggleGroup type="single" variant="outline" value={styleId} onValueChange={(v) => v && setStyleId(v)} className="w-full">
                {STAND_STYLES.map((item) => (
                  <ToggleGroupItem key={item.id} value={item.id} className="flex-1 gap-2">
                    <span className="size-3.5 shrink-0 rounded-full border border-foreground/20" style={{ background: item.swatch }} aria-hidden="true" />
                    {t(`stand.style.${item.id}`)}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Field>

            <Field>
              <FieldLabel htmlFor="stand-headline">{t("stand.headline")}</FieldLabel>
              <Input
                id="stand-headline"
                value={headline}
                maxLength={60}
                onChange={(event) => setHeadlineEdit(event.target.value)}
              />
            </Field>

            {showNepali && (
              <Field>
                <FieldLabel htmlFor="stand-headline-ne">{t("stand.headlineNe")}</FieldLabel>
                <Input
                  id="stand-headline-ne"
                  lang="ne"
                  style={NE_FONT}
                  value={headlineNe}
                  maxLength={70}
                  onChange={(event) => setHeadlineNeEdit(event.target.value)}
                />
              </Field>
            )}

            {edited && (
              <Field>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="self-start rounded-full"
                  onClick={() => { setHeadlineEdit(null); setHeadlineNeEdit(null) }}
                >
                  <RotateCcw data-icon="inline-start" />
                  {t("stand.headlineReset")}
                </Button>
              </Field>
            )}

            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="stand-nepali">{t("stand.showNepali")}</FieldLabel>
                {!content.nameNe && <FieldDescription>{t("stand.showNepaliNoName")}</FieldDescription>}
              </FieldContent>
              <Switch id="stand-nepali" checked={showNepali} onCheckedChange={setShowNepali} />
            </Field>

            <FieldSet>
              <FieldLegend variant="label">{t("stand.badges")}</FieldLegend>
              {content.badges.length === 0 && <FieldDescription>{t("stand.badgesNone")}</FieldDescription>}
              {content.badges.length > 0 && (
                <FieldGroup className="gap-3">
                  {content.badges.map((badge) => (
                    <Field key={badge.id} orientation="horizontal">
                      <FieldContent>
                        <FieldLabel htmlFor={`stand-badge-${badge.id}`} className="font-normal">
                          {t(`stand.badge.${badge.id}`)}
                        </FieldLabel>
                      </FieldContent>
                      <Switch
                        id={`stand-badge-${badge.id}`}
                        checked={!hidden.includes(badge.id)}
                        onCheckedChange={(on) => toggleBadge(badge.id, on)}
                      />
                    </Field>
                  ))}
                </FieldGroup>
              )}
            </FieldSet>
          </FieldGroup>
        </CardContent>
      </Card>

      {/* First on a phone, so the stand and its download buttons are seen before the options. */}
      <Card className={`${PANEL} order-first lg:order-none`}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Store className="size-4 text-signal" aria-hidden="true" />
            {t("stand.preview.title")}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col items-center gap-3">
          {/* The drawing sets the canvas to the paper's print size; the box here only scales it down to fit.
              The stand's colours and words are the print's own, so they follow neither the theme nor the language. */}
          <canvas
            ref={canvasRef}
            role="img"
            aria-label={t("stand.preview.aria")}
            className="w-full max-w-sm rounded-lg border shadow-lg"
            style={{ aspectRatio: `${paper.widthMm} / ${paper.heightMm}` }}
          />
          <p className="text-xs text-muted-foreground tabular-nums">{paperSize}</p>
        </CardContent>
        <CardFooter className="flex-col items-stretch gap-4">
          <div className="flex flex-wrap gap-2">
            <Button className="min-w-40 flex-1 rounded-full" onClick={() => download("pdf")} disabled={busy !== null}>
              {busy === "pdf" ? <Spinner data-icon="inline-start" /> : <FileDown data-icon="inline-start" />}
              {t("stand.downloadPdf")}
            </Button>
            <Button variant="outline" className="min-w-40 flex-1 rounded-full" onClick={() => download("png")} disabled={busy !== null}>
              {busy === "png" ? <Spinner data-icon="inline-start" /> : <Download data-icon="inline-start" />}
              {t("stand.downloadPng")}
            </Button>
          </div>
          <p className="flex items-start gap-2 text-sm text-pretty text-muted-foreground">
            <Lightbulb className="mt-0.5 size-4 shrink-0 text-signal" aria-hidden="true" />
            {t("stand.tip")}
          </p>
        </CardFooter>
      </Card>
    </div>
  )
}
