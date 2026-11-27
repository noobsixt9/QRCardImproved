import { useEffect, useRef, useState } from "react"
import { Link } from "react-router-dom"
import { Armchair, Copy, FileDown, Info, Lightbulb, Plus, RotateCcw, Save, Store, Trash2, TriangleAlert } from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import { whatsappUrl } from "@/components/app/public/helpers"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { saveDraft, useDraft } from "@/data/draft-store"
import { useErrorText } from "@/i18n/use-common-text"
import { useShareText } from "@/i18n/use-share-text"
import { downloadBlob, loadFonts, standContent } from "./counter-stand"
import {
  MAX_TABLES, TABLE_LABEL_MAX, TENT_SIZES, addTableRange, cleanTables, newTableId, readTables, sameTables, tableProblems, tableScanUrl,
  tentSheetCount, tentSizeById,
} from "./table-qr-layout"
import { PREVIEW_DPI, drawTableSheet, tableQrImages, tablesPdfBytes, tentText } from "./table-qr-sheet"

/** Where the WhatsApp number, the menu and the Order on WhatsApp switch live. */
const BUSINESS_PATH = "/digital-profile#section-business"

const businessOf = (profile) =>
  (profile?.profile_type === "BUSINESS" && profile.business && typeof profile.business === "object" ? profile.business : null)

/** "Tables 1 to 12": a word and two numbers. Starts from 1 to 10 each time it is shown. */
function RangeAdder({ onAdd, disabled }) {
  const { t } = useShareText()
  const [prefix, setPrefix] = useState(() => t("tables.defaultWord"))
  const [from, setFrom] = useState("1")
  const [to, setTo] = useState("10")
  const [error, setError] = useState("")

  const submit = (event) => {
    event.preventDefault()
    if (!/^\d{1,3}$/.test(from.trim()) || !/^\d{1,3}$/.test(to.trim())) {
      setError(t("tables.range.invalid"))
      return
    }
    setError("")
    onAdd({ prefix, from: Number(from), to: Number(to) })
  }

  return (
    <form onSubmit={submit} noValidate>
      <FieldSet>
        <FieldLegend variant="label">{t("tables.range.legend")}</FieldLegend>
        <div className="grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem] items-end gap-2">
          <Field>
            <FieldLabel htmlFor="tables-range-word" className="text-xs">{t("tables.range.prefix")}</FieldLabel>
            <Input id="tables-range-word" maxLength={14} value={prefix} onChange={(event) => setPrefix(event.target.value)} />
          </Field>
          <Field data-invalid={error ? true : undefined}>
            <FieldLabel htmlFor="tables-range-from" className="text-xs">{t("tables.range.from")}</FieldLabel>
            <Input id="tables-range-from" inputMode="numeric" maxLength={3} value={from} aria-invalid={Boolean(error)} onChange={(event) => { setFrom(event.target.value); setError("") }} />
          </Field>
          <Field data-invalid={error ? true : undefined}>
            <FieldLabel htmlFor="tables-range-to" className="text-xs">{t("tables.range.to")}</FieldLabel>
            <Input id="tables-range-to" inputMode="numeric" maxLength={3} value={to} aria-invalid={Boolean(error)} onChange={(event) => { setTo(event.target.value); setError("") }} />
          </Field>
        </div>
        {error && <FieldError>{error}</FieldError>}
        <Button type="submit" variant="secondary" className="self-start rounded-full px-4" disabled={disabled}>
          <Plus data-icon="inline-start" />
          {t("tables.range.add")}
        </Button>
      </FieldSet>
    </form>
  )
}

/**
 * The printable A4 sheet of table tents or stickers, made from the PUBLISHED tables so that
 * every printed code is one that works.
 */
function PrintCard({ tables, businessName, scanUrl, handle, design = null }) {
  const { t } = useShareText()
  const [sizeId, setSizeId] = useState("6")
  const [progress, setProgress] = useState(null)
  const canvasRef = useRef(null)
  const size = tentSizeById(sizeId)
  const sheets = tentSheetCount(tables.length, sizeId)

  // One string that changes whenever the first sheet would, so the preview redraws only then.
  const drawKey = JSON.stringify({ tables: tables.slice(0, size.perPage), sizeId, businessName, scanUrl, design })
  useEffect(() => {
    const options = JSON.parse(drawKey)
    if (options.tables.length === 0) return undefined
    let stale = false
    // The faces are awaited for exactly these words, so Devanagari is shaped by its real font.
    loadFonts(tentText(options.tables, options.businessName))
      .then(() => tableQrImages({ tables: options.tables, scanUrl: options.scanUrl, design: options.design }))
      .then((qrImages) => { if (!stale && canvasRef.current) drawTableSheet(canvasRef.current, { ...options, dpi: PREVIEW_DPI, qrImages }) })
      .catch(() => {})
    return () => { stale = true }
  }, [drawKey])

  const download = async () => {
    setProgress({ done: 0, total: sheets })
    try {
      await loadFonts(tentText(tables, businessName))
      const bytes = await tablesPdfBytes({
        tables, sizeId, businessName, scanUrl, title: `${businessName} · Table QR`, design,
        onProgress: (done, total) => setProgress({ done, total }),
      })
      downloadBlob(new Blob([bytes], { type: "application/pdf" }), `qrcard-table-qr-${handle}-${size.perPage}-per-page.pdf`)
      toast.success(t("tables.print.done"))
    } catch {
      toast.error(t("tables.print.failed"))
    } finally {
      setProgress(null)
    }
  }

  return (
    <Card className={`${PANEL} order-first lg:order-none`}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Armchair className="size-4 text-signal" aria-hidden="true" />
          {t("tables.print.title")}
        </CardTitle>
        <CardDescription>{t("tables.print.description")}</CardDescription>
      </CardHeader>
      {tables.length === 0 ? (
        <CardContent>
          <p className="text-sm text-pretty text-muted-foreground">{t("tables.print.none")}</p>
        </CardContent>
      ) : (
        <>
          <CardContent className="flex flex-col gap-4">
            <Field>
              <FieldLabel>{t("tables.print.size")}</FieldLabel>
              <ToggleGroup type="single" variant="outline" value={sizeId} onValueChange={(value) => value && setSizeId(value)} className="w-full">
                {TENT_SIZES.map((item) => (
                  <ToggleGroupItem key={item.id} value={item.id} className="flex-1">{t(`tables.print.size.${item.id}`)}</ToggleGroupItem>
                ))}
              </ToggleGroup>
              <FieldDescription>
                {t("tables.print.sizeHelp", { width: size.widthMm, height: size.heightMm })}{" "}
                {t(sheets === 1 ? "tables.print.sheets.one" : "tables.print.sheets.other", { tables: tables.length, sheets })}
              </FieldDescription>
            </Field>
            {/* The drawing sets the canvas to A4; the box only scales it down to fit. The sheet's colours
                and words are the print's own, so they follow neither the theme nor the language. */}
            <canvas
              ref={canvasRef}
              role="img"
              aria-label={t("tables.print.previewAria")}
              className="mx-auto w-full max-w-sm rounded-lg border bg-white shadow-lg"
              style={{ aspectRatio: "210 / 297" }}
            />
          </CardContent>
          <CardFooter className="flex-col items-stretch gap-4">
            <Button className="rounded-full" onClick={download} disabled={progress !== null}>
              {progress ? <Spinner data-icon="inline-start" /> : <FileDown data-icon="inline-start" />}
              {progress ? t("tables.print.progress", { done: Math.min(progress.done + 1, progress.total), total: progress.total }) : t("tables.print.download")}
            </Button>
            <p className="flex items-start gap-2 text-sm text-pretty text-muted-foreground">
              <Lightbulb className="mt-0.5 size-4 shrink-0 text-signal" aria-hidden="true" />
              {t("tables.print.tip")}
            </p>
          </CardFooter>
        </>
      )}
    </Card>
  )
}

/**
 * Table QR codes for a restaurant or café: the list of tables (quick-add a numbered range,
 * rename, remove) and a printable sheet of their codes.
 *
 * The list is profile data (`business.tables`), so it is saved like the rest of the profile:
 * into the draft, and it reaches guests when the owner publishes. The sheet and the copied
 * links use the PUBLISHED list only. `profile` (the page's own cached copy) is used until the
 * shared draft store has loaded.
 */
export function TableQrTab({ person, profile: cachedProfile, design = null }) {
  const { t } = useShareText()
  const errorText = useErrorText()
  const store = useDraft()
  const live = store.profile || cachedProfile
  const effective = store.effective || cachedProfile
  // Null until the owner changes something, so the list follows the saved one until then.
  const [edit, setEdit] = useState(null)
  const [saving, setSaving] = useState(false)
  const [showProblems, setShowProblems] = useState(false)

  if (!effective) {
    return (
      <div className="flex flex-col gap-3" aria-busy="true" aria-label={t("tables.loading")}>
        <Skeleton className="h-40 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    )
  }

  const draftBusiness = businessOf(effective)
  if (!draftBusiness && effective.profile_type !== "BUSINESS") {
    return (
      <Empty className="border py-12">
        <EmptyHeader>
          <EmptyMedia variant="icon"><Store /></EmptyMedia>
          <EmptyTitle>{t("tables.notBusiness.title")}</EmptyTitle>
          <EmptyDescription>{t("tables.notBusiness.body")}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild variant="outline" className="h-9 rounded-full px-4">
            <Link to="/digital-profile">{t("tables.openProfile")}</Link>
          </Button>
        </EmptyContent>
      </Empty>
    )
  }

  const liveBusiness = businessOf(live)
  const published = readTables(liveBusiness)
  const saved = readTables(draftBusiness)
  const tables = edit ?? saved
  const dirty = edit !== null && !sameTables(edit, saved)
  const unpublished = !sameTables(saved, published)
  const problems = tableProblems(tables)
  const hasProblems = Object.keys(problems).length > 0
  const full = tables.length >= MAX_TABLES
  const liveIds = new Set(published.map((table) => table.id))

  // What a guest needs before a table's code can take an order, all of it published.
  const hasItems = Array.isArray(liveBusiness?.items) && liveBusiness.items.some((item) => String(item?.name || "").trim())
  const orderReady = liveBusiness?.order_on_whatsapp === true && Boolean(whatsappUrl(live?.whatsapp)) && hasItems

  const content = standContent(live, person)

  const addRange = (range) => {
    const result = addTableRange(tables, range)
    if (result.added > 0) {
      setEdit(result.tables)
      toast.success(result.added === 1 ? t("tables.range.addedOne") : t("tables.range.added", { n: result.added }))
    }
    if (result.full) toast.info(t("tables.range.full", { max: MAX_TABLES }))
    else if (result.added === 0) toast.info(t("tables.range.none"))
  }

  const addOne = () => {
    if (full) return
    const taken = new Set(tables.map((table) => table.label.toLowerCase()))
    let n = tables.length + 1
    while (taken.has(t("tables.newLabel", { n }).toLowerCase())) n += 1
    setEdit([...tables, { id: newTableId(tables.map((table) => table.id)), label: t("tables.newLabel", { n }) }])
  }

  const rename = (id, label) => setEdit(tables.map((table) => (table.id === id ? { ...table, label } : table)))
  const remove = (id) => setEdit(tables.filter((table) => table.id !== id))

  const save = async () => {
    if (hasProblems) {
      setShowProblems(true)
      return
    }
    setSaving(true)
    try {
      // `business` is saved whole, so everything else in it is sent back exactly as it is.
      await saveDraft({ business: { ...(draftBusiness || {}), tables: cleanTables(tables) } })
      setEdit(null)
      setShowProblems(false)
      toast.success(t("tables.saved"), { description: t("tables.savedHint") })
    } catch (err) {
      toast.error(errorText(err, "error.notSaved"))
    } finally {
      setSaving(false)
    }
  }

  const copyLink = async (table) => {
    try {
      await navigator.clipboard.writeText(tableScanUrl(person.scanUrl, table.id))
      toast.success(t("tables.linkCopied", { label: table.label }))
    } catch {
      toast.error(t("tables.linkCopyFailed"))
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {!orderReady && (
        <Alert>
          <TriangleAlert />
          <AlertTitle>{t("tables.orderOff.title")}</AlertTitle>
          <AlertDescription>
            {t("tables.orderOff.body")}{" "}
            <Link to={BUSINESS_PATH} className="font-medium underline underline-offset-4">{t("tables.orderOff.link")}</Link>
          </AlertDescription>
        </Alert>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <Card className={PANEL}>
          <CardHeader>
            <CardTitle className="text-base">{t("tables.manage.title")}</CardTitle>
            <CardDescription>{t("tables.manage.description")}</CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              {unpublished && !dirty && (
                <Alert>
                  <Info aria-hidden="true" />
                  <AlertDescription>{t("tables.unpublished")}</AlertDescription>
                </Alert>
              )}

              <RangeAdder onAdd={addRange} disabled={full} />

              <FieldSet>
                <FieldLegend variant="label" className="tabular-nums">{t("tables.count", { n: tables.length, max: MAX_TABLES })}</FieldLegend>
                {tables.length === 0 ? (
                  <FieldDescription>{t("tables.empty")}</FieldDescription>
                ) : (
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {tables.map((table, index) => {
                      const problem = showProblems ? problems[table.id] : problems[table.id] === "long" ? "long" : ""
                      return (
                        <li key={table.id} className="flex flex-col gap-1">
                          <div className="flex items-center gap-1">
                            <Input
                              value={table.label}
                              maxLength={TABLE_LABEL_MAX}
                              aria-label={t("tables.labelAria", { n: index + 1 })}
                              aria-invalid={Boolean(problem)}
                              className="min-w-0 flex-1"
                              onChange={(event) => rename(table.id, event.target.value)}
                            />
                            {liveIds.has(table.id) && (
                              <Button type="button" variant="ghost" size="icon-sm" className="shrink-0 text-muted-foreground" onClick={() => copyLink(table)} aria-label={t("tables.copyLink", { label: table.label })}>
                                <Copy />
                              </Button>
                            )}
                            <Button type="button" variant="ghost" size="icon-sm" className="shrink-0 text-muted-foreground" onClick={() => remove(table.id)} aria-label={t("tables.remove", { label: table.label })}>
                              <Trash2 />
                            </Button>
                          </div>
                          {problem && <FieldError>{t(`tables.problem.${problem}`, { max: TABLE_LABEL_MAX })}</FieldError>}
                        </li>
                      )
                    })}
                  </ul>
                )}
                <Button type="button" variant="outline" size="sm" className="self-start rounded-full" onClick={addOne} disabled={full}>
                  <Plus data-icon="inline-start" />
                  {t("tables.addOne")}
                </Button>
              </FieldSet>
            </FieldGroup>
          </CardContent>
          <CardFooter className="flex flex-wrap items-center gap-2">
            <Button className="rounded-full px-5" onClick={save} disabled={!dirty || saving}>
              {saving ? <Spinner data-icon="inline-start" /> : <Save data-icon="inline-start" />}
              {t("tables.save")}
            </Button>
            {dirty && (
              <Button variant="ghost" className="rounded-full" onClick={() => { setEdit(null); setShowProblems(false) }} disabled={saving}>
                <RotateCcw data-icon="inline-start" />
                {t("tables.reset")}
              </Button>
            )}
            {dirty && <span className="text-sm text-muted-foreground">{t("tables.unsaved")}</span>}
          </CardFooter>
        </Card>

        <PrintCard tables={published} businessName={content.name} scanUrl={person.scanUrl} handle={person.handle} design={design} />
      </div>
    </div>
  )
}
