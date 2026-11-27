import { useRef, useState } from "react"
import { Check, Download, ImageUp, Loader2, Palette, RotateCcw, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { ColorPicker, Range } from "@/components/app/designer/controls"
import { PANEL } from "@/components/app/page"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { cn } from "@/lib/utils"
import { useErrorText } from "@/i18n/use-common-text"
import { useShareText } from "@/i18n/use-share-text"
import { qrApi } from "@/services/saasApi"
import { applyPreset, DEFAULT_DESIGN, DOT_TYPES, downloadStyledQr, EYE_TYPES, matchesPreset, PRESETS } from "./qr-design"
import { StyledQr } from "./styled-qr"

const DEFAULT_GRADIENT = { type: "linear", from: "#2563eb", to: "#0ea5e9", rotation: 45 }

/* A labelled control group, used across the tabs for even spacing. */
function Group({ label, children, className }) {
  return (
    <div className={cn("flex flex-col gap-2.5", className)}>
      <Label className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</Label>
      {children}
    </div>
  )
}

/**
 * The account-wide QR style: a large live preview beside the style controls, grouped into Style,
 * Colours and Logo tabs. Saving stores the style (the server cleans it), and the codes below are
 * redrawn with it. `previewValue` is the text the preview code holds (the profile address).
 */
export function QrDesignPanel({ design: saved, previewValue, onSaved }) {
  const { t } = useShareText()
  const errorText = useErrorText()
  const fileInput = useRef(null)
  const [draft, setDraft] = useState(saved || DEFAULT_DESIGN)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)

  const dirty = JSON.stringify(draft) !== JSON.stringify(saved || DEFAULT_DESIGN)
  const set = (patch) => setDraft((d) => ({ ...d, preset: "custom", ...patch }))

  const save = async () => {
    setSaving(true)
    try {
      const result = await qrApi.saveDesign(draft)
      setDraft(result)
      onSaved?.(result)
      toast.success(t("design.toast.saved"))
    } catch (err) {
      if (!err.planRefusal) toast.error(errorText(err))
    } finally {
      setSaving(false)
    }
  }

  const reset = () => setDraft(saved || DEFAULT_DESIGN)

  const pickLogo = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    setUploading(true)
    try {
      const { url } = await qrApi.uploadLogo(file)
      set({ logo_url: url })
      toast.success(t("design.toast.logoAdded"))
    } catch (err) {
      if (!err.planRefusal) toast.error(errorText(err))
    } finally {
      setUploading(false)
    }
  }

  const download = (extension) =>
    downloadStyledQr(draft, previewValue, { name: "qrcard-qr", extension }).catch(() => toast.error(t("design.toast.downloadFailed")))

  return (
    <Card className={PANEL}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Palette className="size-4 text-signal" aria-hidden="true" />
          {t("design.title")}
        </CardTitle>
      </CardHeader>
      <CardContent className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_18rem]">
        {/* Controls, grouped into tabs so only a few options show at once. */}
        <Tabs defaultValue="style" className="min-w-0 gap-5">
          <TabsList className="w-full justify-start sm:w-fit">
            <TabsTrigger value="style">{t("design.tab.style")}</TabsTrigger>
            <TabsTrigger value="colours">{t("design.tab.colours")}</TabsTrigger>
            <TabsTrigger value="logo">{t("design.tab.logo")}</TabsTrigger>
          </TabsList>

          {/* Style: ready-made looks, dot and corner shapes, quiet margin. */}
          <TabsContent value="style" className="flex flex-col gap-6">
            <Group label={t("design.presets")}>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {PRESETS.map((preset) => {
                  const active = matchesPreset(draft, preset)
                  return (
                    <button
                      key={preset.key}
                      type="button"
                      onClick={() => setDraft((d) => applyPreset(d, preset))}
                      aria-pressed={active}
                      className={cn(
                        "group relative flex flex-col items-center gap-2.5 rounded-2xl border p-2.5 text-center outline-none transition-all focus-visible:ring-3 focus-visible:ring-ring/50",
                        active
                          ? "border-signal bg-signal/5 shadow-sm ring-1 ring-signal"
                          : "border-border hover:-translate-y-0.5 hover:border-foreground/20 hover:shadow-sm",
                      )}
                    >
                      {active && (
                        <span className="absolute -top-2 -right-2 flex size-5 items-center justify-center rounded-full bg-signal text-background shadow">
                          <Check className="size-3" aria-hidden="true" />
                        </span>
                      )}
                      <div className="w-full rounded-xl bg-white p-2.5 shadow-xs ring-1 ring-foreground/10">
                        <StyledQr design={{ ...preset, logo_url: null, logoSize: draft.logoSize, margin: 2 }} value={previewValue} size={128} className="[&_canvas]:aspect-square [&_canvas]:h-auto [&_canvas]:w-full [&_svg]:aspect-square [&_svg]:h-auto [&_svg]:w-full aspect-square w-full" />
                      </div>
                      <span className={cn("text-xs font-medium", active ? "text-signal" : "text-foreground")}>
                        {t(`design.preset.${preset.key}`)}
                      </span>
                    </button>
                  )
                })}
              </div>
            </Group>

            <div className="grid gap-6 sm:grid-cols-2">
              <Group label={t("design.dots")}>
                <ToggleGroup type="single" variant="outline" spacing={0} className="flex-wrap justify-start" value={draft.dotType} onValueChange={(v) => v && set({ dotType: v })} aria-label={t("design.dots")}>
                  {DOT_TYPES.map((shape) => (
                    <ToggleGroupItem key={shape} value={shape} className="px-2.5 text-xs">{t(`design.dot.${shape}`)}</ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </Group>
              <Group label={t("design.eyes")}>
                <ToggleGroup type="single" variant="outline" spacing={0} className="flex-wrap justify-start" value={draft.eyeType} onValueChange={(v) => v && set({ eyeType: v })} aria-label={t("design.eyes")}>
                  {EYE_TYPES.map((shape) => (
                    <ToggleGroupItem key={shape} value={shape} className="px-2.5 text-xs">{t(`design.eye.${shape}`)}</ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </Group>
            </div>

            <Group label={t("design.margin")}>
              <Range label={t("design.margin")} value={draft.margin} min={0} max={8} step={1} onLive={(v) => set({ margin: v })} onCommit={(v) => set({ margin: v })} />
            </Group>
          </TabsContent>

          {/* Colours: foreground, background, optional gradient. */}
          <TabsContent value="colours" className="flex flex-col gap-6">
            <div className="grid gap-6 sm:grid-cols-2">
              <Group label={t("design.foreground")}>
                <ColorPicker label={t("design.foreground")} value={draft.fg} onChange={(c) => set({ fg: c })} onLive={(c) => set({ fg: c })} />
              </Group>
              <Group label={t("design.background")}>
                <ColorPicker label={t("design.background")} value={draft.bg} onChange={(c) => set({ bg: c })} onLive={(c) => set({ bg: c })} />
              </Group>
            </div>

            <Group label={t("design.gradient")}>
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-muted-foreground">{t("design.gradientHint")}</span>
                <Switch
                  aria-label={t("design.gradient")}
                  checked={Boolean(draft.gradient)}
                  onCheckedChange={(on) => set({ gradient: on ? { ...DEFAULT_GRADIENT, from: draft.fg } : null })}
                />
              </div>
              {draft.gradient && (
                <div className="grid gap-6 sm:grid-cols-2">
                  <Group label={t("design.gradientFrom")}>
                    <ColorPicker label={t("design.gradientFrom")} value={draft.gradient.from} onChange={(c) => set({ gradient: { ...draft.gradient, from: c } })} onLive={(c) => set({ gradient: { ...draft.gradient, from: c } })} />
                  </Group>
                  <Group label={t("design.gradientTo")}>
                    <ColorPicker label={t("design.gradientTo")} value={draft.gradient.to} onChange={(c) => set({ gradient: { ...draft.gradient, to: c } })} onLive={(c) => set({ gradient: { ...draft.gradient, to: c } })} />
                  </Group>
                </div>
              )}
            </Group>
          </TabsContent>

          {/* Logo: a centre image and its size. */}
          <TabsContent value="logo" className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center gap-2">
              <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={pickLogo} />
              <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={uploading} onClick={() => fileInput.current?.click()}>
                {uploading ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <ImageUp data-icon="inline-start" />}
                {draft.logo_url ? t("design.logoReplace") : t("design.logoAdd")}
              </Button>
              {draft.logo_url && (
                <Button type="button" variant="ghost" size="sm" className="rounded-full text-destructive" onClick={() => set({ logo_url: null })}>
                  <Trash2 data-icon="inline-start" />
                  {t("design.logoRemove")}
                </Button>
              )}
            </div>
            <p className="text-sm text-muted-foreground">{t("design.logoHint")}</p>
            {draft.logo_url && (
              <Group label={t("design.logoSize")}>
                <Range label={t("design.logoSize")} value={Math.round(draft.logoSize * 100)} min={10} max={40} step={1} format={(v) => `${v}%`} onLive={(v) => set({ logoSize: v / 100 })} onCommit={(v) => set({ logoSize: v / 100 })} />
              </Group>
            )}
          </TabsContent>
        </Tabs>

        {/* The live preview and actions, kept beside the controls as they change. */}
        <div className="flex flex-col gap-4 lg:sticky lg:top-6">
          <div className="flex items-center justify-center rounded-2xl border bg-muted/30 p-6">
            <div className="w-full max-w-[220px] rounded-xl bg-white p-3 shadow-sm ring-1 ring-foreground/10">
              <StyledQr design={draft} value={previewValue} size={260} className="[&_canvas]:aspect-square [&_canvas]:h-auto [&_canvas]:w-full [&_svg]:aspect-square [&_svg]:h-auto [&_svg]:w-full aspect-square w-full" />
            </div>
          </div>
          <p className="text-center text-xs text-muted-foreground">{t("design.scanNote")}</p>

          <Button type="button" className="h-10 rounded-full" disabled={!dirty || saving} onClick={save}>
            {saving ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <Check data-icon="inline-start" />}
            {dirty ? t("design.save") : t("design.saved")}
          </Button>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" className="flex-1 rounded-full" onClick={() => download("png")}>
              <Download data-icon="inline-start" />PNG
            </Button>
            <Button type="button" variant="outline" size="sm" className="flex-1 rounded-full" onClick={() => download("svg")}>
              <Download data-icon="inline-start" />SVG
            </Button>
            {dirty && (
              <Button type="button" variant="ghost" size="icon" className="rounded-full" aria-label={t("design.reset")} onClick={reset}>
                <RotateCcw />
              </Button>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
