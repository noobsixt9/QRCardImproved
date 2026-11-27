import { useEffect, useRef, useState } from "react"
import { Download, Monitor } from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useShareText } from "@/i18n/use-share-text"
import { cn } from "@/lib/utils"
import { BG_THEMES, downloadCanvas, drawMeetingBackground } from "./share-images"

/** A 1920x1080 background for video calls with the person's QR in a top corner. */
export function MeetingBackgroundTab({ person, design = null }) {
  const [themeId, setThemeId] = useState("obsidian")
  const [corner, setCorner] = useState("top-left")
  const [showTagline, setShowTagline] = useState(true)
  const canvasRef = useRef(null)
  const { t } = useShareText()

  const { name, tagline, host, handle, scanUrl } = person
  useEffect(() => {
    let stale = false
    drawMeetingBackground(
      canvasRef.current,
      { person: { name, tagline, host, handle, scanUrl }, themeId, corner, showTagline, design },
      () => stale,
    )
    return () => { stale = true }
  }, [name, tagline, host, handle, scanUrl, themeId, corner, showTagline, design])

  const download = () => {
    if (!canvasRef.current) return
    downloadCanvas(canvasRef.current, `qrcard-meeting-bg-${handle}.png`)
    toast.success(t("meeting.toast.downloaded"))
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[20rem_minmax(0,1fr)]">
      <Card className={PANEL}>
        <CardHeader>
          <CardTitle className="text-base">{t("meeting.options.title")}</CardTitle>
          <CardDescription>{t("meeting.options.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel>{t("meeting.theme")}</FieldLabel>
              <div className="grid grid-cols-2 gap-2">
                {BG_THEMES.map((theme) => (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => setThemeId(theme.id)}
                    aria-pressed={themeId === theme.id}
                    className={cn(
                      "flex flex-col gap-1.5 rounded-xl border p-2.5 text-left text-xs font-medium transition-colors",
                      themeId === theme.id ? "border-signal bg-muted" : "hover:bg-muted/50",
                    )}
                  >
                    <span className="h-6 w-full rounded-md" style={{ background: `linear-gradient(135deg, ${theme.bg1}, ${theme.bg2})` }} />
                    <span>{t(`meeting.theme.${theme.id}`)}</span>
                  </button>
                ))}
              </div>
            </Field>

            <Field>
              <FieldLabel>{t("meeting.placement")}</FieldLabel>
              <ToggleGroup type="single" variant="outline" value={corner} onValueChange={(v) => v && setCorner(v)} className="w-full">
                <ToggleGroupItem value="top-left" className="flex-1">{t("meeting.placement.topLeft")}</ToggleGroupItem>
                <ToggleGroupItem value="top-right" className="flex-1">{t("meeting.placement.topRight")}</ToggleGroupItem>
              </ToggleGroup>
              <FieldDescription>{t("meeting.placementHelp")}</FieldDescription>
            </Field>

            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="bg-tagline">{t("meeting.showTagline")}</FieldLabel>
              </FieldContent>
              <Switch id="bg-tagline" checked={showTagline} onCheckedChange={setShowTagline} />
            </Field>
          </FieldGroup>
        </CardContent>
        <CardFooter>
          <Button className="w-full rounded-full" onClick={download}>
            <Download data-icon="inline-start" />
            {t("meeting.download")}
          </Button>
        </CardFooter>
      </Card>

      <Card className={PANEL}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Monitor className="size-4 text-signal" aria-hidden="true" />
            {t("meeting.preview.title")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <canvas
            ref={canvasRef}
            width={1920}
            height={1080}
            role="img"
            aria-label={t("meeting.preview.aria")}
            className="aspect-video w-full rounded-2xl border shadow-lg"
          />
        </CardContent>
      </Card>
    </div>
  )
}
