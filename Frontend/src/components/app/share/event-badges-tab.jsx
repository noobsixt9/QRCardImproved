import { useEffect, useMemo, useRef, useState } from "react"
import { CircleAlert, CircleCheck, FileDown, FileUp, IdCard, Lightbulb, Users, X } from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useShareText } from "@/i18n/use-share-text"
import { useUploadProblemText } from "@/i18n/use-upload-text"
import { checkFile, FILE_RULES } from "@/lib/file-check"
import { teamsApi } from "@/services/saasApi"
import { BADGE_SIZES, MAX_BADGES, badgeSizeById } from "./badge-layout"
import { parsePeople, readyPeople, teamPeople } from "./badge-people"
import { BADGE_ACCENTS, PREVIEW_DPI, badgeQrImages, badgesPdf, drawBadgeSheet, loadBadgeFonts, sheetCount } from "./badge-sheet"
import { downloadBlob } from "./counter-stand"

/* The list of people as a file, for checkFile() in lib/file-check.js: text only, by name and by contents. */
const LIST_FILE = { rule: FILE_RULES.list, maxBytes: 200 * 1024 }
const EVENT_MAX = 60

/**
 * Name badges for an event: A4 sheets of 8 or 6 badges, each with a name, a role or
 * organisation and a QR to that person's card. The people come from the organiser's own
 * team or from a pasted list; every row is shown with what is wrong with it before anything
 * is printed. The PDF is made in the browser, one sheet at a time.
 */
export function EventBadgesTab({ person, design = null }) {
  const { t } = useShareText()
  const problemText = useUploadProblemText()
  // The team the signed-in person owns, once loaded; null when there is none.
  const [teamState, setTeamState] = useState({ status: "loading", team: null })
  // Null until the organiser chooses, so the default can follow whether they own a team.
  const [sourceChoice, setSourceChoice] = useState(null)
  const [text, setText] = useState("")
  const [eventName, setEventName] = useState("")
  const [sizeId, setSizeId] = useState("8")
  const [accent, setAccent] = useState(BADGE_ACCENTS[0])
  // While the PDF is being made: how many sheets are done. Null otherwise.
  const [job, setJob] = useState(null)
  const cancelRef = useRef(false)
  const canvasRef = useRef(null)
  const fileRef = useRef(null)

  useEffect(() => {
    let alive = true
    teamsApi
      .get()
      .then((team) => { if (alive) setTeamState({ status: "ready", team: team || null }) })
      .catch(() => { if (alive) setTeamState({ status: "failed", team: null }) })
    return () => { alive = false }
  }, [])

  const team = teamState.team
  const source = sourceChoice ?? (team ? "team" : "paste")
  const origin = person.origin
  const rows = useMemo(
    () => (source === "team" ? teamPeople(team, origin) : parsePeople(text, origin)),
    [source, team, text, origin],
  )
  const ready = useMemo(() => readyPeople(rows), [rows])
  const skipped = rows.length - ready.length
  const size = badgeSizeById(sizeId)
  const sheets = sheetCount(ready.length, sizeId)
  const event = eventName.trim()

  // One string that changes whenever the first sheet would, so the preview redraws only then.
  const drawKey = JSON.stringify({
    people: ready.slice(0, size.perPage).map(({ name, title, url }) => ({ name, title, url })),
    sizeId,
    eventName: event,
    accent,
    design,
  })

  useEffect(() => {
    let stale = false
    const options = JSON.parse(drawKey)
    loadBadgeFonts(options.people, options.eventName)
      .then(() => badgeQrImages({ people: options.people, design: options.design }))
      .then((qrImages) => { if (!stale && canvasRef.current) drawBadgeSheet(canvasRef.current, { ...options, dpi: PREVIEW_DPI, qrImages }) })
      .catch(() => {})
    return () => { stale = true }
  }, [drawKey])

  const pickFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ""
    if (!file) return
    // The file is only ever read as text, and only after its name, size and bytes pass the check.
    const checked = await checkFile(file, LIST_FILE)
    if (!checked.ok) {
      // A spreadsheet saved by mistake as the wrong kind of file reads as binary.
      const own = { too_large: "badges.paste.fileTooBig", binary: "badges.paste.fileFailed", not_readable: "badges.paste.fileFailed" }[checked.code]
      toast.error(own ? t(own) : problemText(checked))
      return
    }
    setText(checked.text)
    setSourceChoice("paste")
    toast.success(t("badges.paste.fileLoaded", { name: file.name }))
  }

  const generate = async () => {
    cancelRef.current = false
    setJob({ done: 0, total: sheets })
    try {
      const blob = await badgesPdf({
        people: ready.map(({ name, title, url }) => ({ name, title, url })),
        sizeId,
        eventName: event,
        accent,
        design,
        title: `${event || "Event Badges"} · QRCard`,
        onProgress: (done, total) => setJob({ done, total }),
        isCancelled: () => cancelRef.current,
      })
      if (!blob) {
        toast(t("badges.toast.cancelled"))
        return
      }
      downloadBlob(blob, `qrcard-event-badges-${ready.length}.pdf`)
      toast.success(t("badges.toast.done"))
    } catch {
      toast.error(t("badges.toast.failed"))
    } finally {
      setJob(null)
    }
  }

  const working = job !== null

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <Card className={PANEL}>
        <CardHeader>
          <CardTitle className="text-base">{t("badges.options.title")}</CardTitle>
          <CardDescription>{t("badges.options.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel>{t("badges.source")}</FieldLabel>
              <ToggleGroup
                type="single"
                variant="outline"
                value={source}
                onValueChange={(next) => next && setSourceChoice(next)}
                className="w-full"
                disabled={working}
              >
                <ToggleGroupItem value="team" className="flex-1 gap-2">
                  <Users aria-hidden="true" />
                  {t("badges.source.team")}
                </ToggleGroupItem>
                <ToggleGroupItem value="paste" className="flex-1">{t("badges.source.paste")}</ToggleGroupItem>
              </ToggleGroup>
              {source === "team" && (
                <FieldDescription>
                  {teamState.status === "loading"
                    ? t("badges.team.loading")
                    : teamState.status === "failed"
                      ? t("badges.team.failed")
                      : team ? t("badges.team.help", { team: team.name }) : t("badges.team.none")}
                </FieldDescription>
              )}
            </Field>

            {source === "paste" && (
              <Field>
                <FieldLabel htmlFor="badges-list">{t("badges.paste.label")}</FieldLabel>
                <Textarea
                  id="badges-list"
                  rows={7}
                  className="max-h-72 font-mono text-xs"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={t("badges.paste.placeholder")}
                  spellCheck={false}
                  disabled={working}
                />
                <FieldDescription>{t("badges.paste.help")}</FieldDescription>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => fileRef.current?.click()} disabled={working}>
                    <FileUp data-icon="inline-start" />
                    {t("badges.paste.file")}
                  </Button>
                  {text && (
                    <Button type="button" variant="ghost" size="sm" className="rounded-full" onClick={() => setText("")} disabled={working}>
                      <X data-icon="inline-start" />
                      {t("badges.paste.clear")}
                    </Button>
                  )}
                  <input
                    ref={fileRef}
                    type="file"
                    accept={LIST_FILE.rule.accept}
                    className="sr-only"
                    tabIndex={-1}
                    aria-label={t("badges.paste.fileAria")}
                    onChange={pickFile}
                  />
                </div>
              </Field>
            )}

            <Field>
              <FieldLabel htmlFor="badges-event">{t("badges.event")}</FieldLabel>
              <Input
                id="badges-event"
                value={eventName}
                maxLength={EVENT_MAX}
                placeholder={t("badges.eventPlaceholder")}
                onChange={(e) => setEventName(e.target.value)}
                disabled={working}
              />
              <FieldDescription>{t("badges.eventHelp")}</FieldDescription>
            </Field>

            <Field>
              <FieldLabel>{t("badges.size")}</FieldLabel>
              <ToggleGroup type="single" variant="outline" value={sizeId} onValueChange={(next) => next && setSizeId(next)} className="w-full" disabled={working}>
                {BADGE_SIZES.map((item) => (
                  <ToggleGroupItem key={item.id} value={item.id} className="flex-1">{t(`badges.size.${item.id}`)}</ToggleGroupItem>
                ))}
              </ToggleGroup>
              <FieldDescription>
                {t("badges.size.detail", { width: size.widthMm, height: size.heightMm, count: size.perPage })}
                {size.id === "8" ? ` ${t("badges.size.holderNote")}` : ""}
              </FieldDescription>
            </Field>

            <Field>
              <FieldLabel>{t("badges.accent")}</FieldLabel>
              <ToggleGroup type="single" value={accent} onValueChange={(next) => next && setAccent(next)} className="flex-wrap justify-start gap-2" disabled={working}>
                {BADGE_ACCENTS.map((colour) => (
                  <ToggleGroupItem
                    key={colour}
                    value={colour}
                    aria-label={t("badges.accentAria", { colour })}
                    className="size-9 rounded-full p-0 data-[state=on]:ring-2 data-[state=on]:ring-ring data-[state=on]:ring-offset-2 data-[state=on]:ring-offset-background"
                  >
                    <span className="size-6 rounded-full border border-foreground/20" style={{ background: colour }} aria-hidden="true" />
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <div className="flex min-w-0 flex-col gap-6">
        <Card className={PANEL}>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2 text-base">
              {t("badges.list.title")}
              {ready.length > 0 && (
                <Badge variant="secondary" className="tabular-nums">
                  {t(sheets === 1 ? "badges.list.summaryOne" : "badges.list.summary", { ready: ready.length, sheets })}
                </Badge>
              )}
              {skipped > 0 && <Badge variant="outline" className="tabular-nums">{t("badges.list.skipped", { count: skipped })}</Badge>}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {rows.length === 0 ? (
              <Empty className="border py-10">
                <EmptyHeader>
                  <EmptyMedia variant="icon"><IdCard /></EmptyMedia>
                  <EmptyTitle>{t("badges.list.empty")}</EmptyTitle>
                </EmptyHeader>
              </Empty>
            ) : (
              <ol className="flex max-h-96 flex-col divide-y overflow-y-auto rounded-xl border">
                {rows.map((row, index) => (
                  <li key={row.id} className="flex items-start gap-3 px-3.5 py-2.5">
                    <span className="w-6 shrink-0 pt-0.5 text-right text-xs text-muted-foreground tabular-nums">{index + 1}</span>
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate text-sm font-medium">{row.name || "—"}</span>
                      <span className="truncate text-xs text-muted-foreground">{row.title || t("badges.list.noTitle")}</span>
                      <span className="truncate font-mono text-xs text-muted-foreground">{row.url || row.link || "—"}</span>
                    </div>
                    {row.error ? (
                      <span className="flex max-w-[45%] shrink-0 items-start gap-1.5 text-xs text-pretty text-destructive">
                        <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        {t(`badges.error.${row.error}`, { max: MAX_BADGES })}
                      </span>
                    ) : (
                      <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                        <CircleCheck className="size-3.5 text-signal" aria-hidden="true" />
                        {t("badges.list.ready")}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>

        <Card className={PANEL}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <IdCard className="size-4 text-signal" aria-hidden="true" />
              {t("badges.preview.title")}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col items-center gap-3">
            {/* The badges are printed material: white with dark text whatever the app's theme and language. */}
            <canvas
              ref={canvasRef}
              role="img"
              aria-label={t("badges.preview.aria")}
              className="w-full max-w-md rounded-lg border bg-white shadow-lg"
              style={{ aspectRatio: "210 / 297" }}
            />
          </CardContent>
          <CardFooter className="flex-col items-stretch gap-4">
            {working ? (
              <div className="flex flex-col gap-3" role="status" aria-live="polite">
                <div className="flex items-center gap-2 text-sm tabular-nums">
                  <Spinner />
                  {job.done === 0 ? t("badges.preparing") : t("badges.generating", { done: Math.min(job.done + 1, job.total), total: job.total })}
                </div>
                <Progress value={job.total ? (job.done / job.total) * 100 : 0} />
                <Button variant="outline" className="self-start rounded-full" onClick={() => { cancelRef.current = true }}>
                  <X data-icon="inline-start" />
                  {t("badges.cancel")}
                </Button>
              </div>
            ) : (
              <Button className="rounded-full sm:self-start sm:px-6" onClick={generate} disabled={ready.length === 0}>
                <FileDown data-icon="inline-start" />
                {t("badges.generate")}
              </Button>
            )}
            {skipped > 0 && ready.length > 0 && !working && (
              <Alert>
                <CircleAlert aria-hidden="true" />
                <AlertDescription>{t("badges.list.skipped", { count: skipped })}</AlertDescription>
              </Alert>
            )}
            <p className="flex items-start gap-2 text-sm text-pretty text-muted-foreground">
              <Lightbulb className="mt-0.5 size-4 shrink-0 text-signal" aria-hidden="true" />
              {t("badges.tip")}
            </p>
          </CardFooter>
        </Card>
      </div>
    </div>
  )
}
