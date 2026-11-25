import { useRef, useState } from "react"
import { ImageUp, Lock, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import { resolveUploadUrl } from "@/components/app/public/helpers"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldSeparator, FieldTitle } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { THEMES } from "@/data/sample"
import { readableOn } from "@/data/theme"
import { useProfileText } from "@/i18n/use-profile-text"
import { useTeamsErrorText, useTeamsText } from "@/i18n/use-teams-text"
import { useUploadProblemText } from "@/i18n/use-upload-text"
import { checkFile, FILE_RULES } from "@/lib/file-check"
import { teamsApi } from "@/services/saasApi"
import { ColourSwatches } from "./create-team"

/* The team logo, for checkFile() in lib/file-check.js. The server checks again. */
const LOGO_FILE = { rule: FILE_RULES.image, maxBytes: 2 * 1024 * 1024 }
const LOCKS = ["company", "theme", "logo", "disclaimer"]
/* The locks that carry a line of help under their label. */
const LOCK_HELP = {
  company: "brand.lock.companyHelp",
  theme: "brand.lock.themeHelp",
  logo: "brand.lock.logoHelp",
  disclaimer: "brand.lock.disclaimerHelp",
}

/**
 * What the team locks on its members' cards. Every control saves at once, except the footer
 * note, which has its own button. `onChange(team)` receives the saved team.
 */
export function BrandLock({ team, onChange }) {
  const { t } = useTeamsText()
  const problemText = useUploadProblemText()
  const { tOr } = useProfileText()
  const errorText = useTeamsErrorText()
  const fileInput = useRef(null)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [note, setNote] = useState(team.template_config?.disclaimer || "")

  const locked = team.locked_fields || {}
  const config = team.template_config || {}
  const theme = THEMES.find((item) => item.id === config.themeId) || THEMES[0]
  const logoUrl = resolveUploadUrl(team.logo_url)
  const themeName = (item) => tOr(`theme.${item.id}`, item.name)

  const save = async (patch, doneKey) => {
    try {
      setSaving(true)
      onChange(await teamsApi.update(team.id, patch))
      toast.success(t(doneKey))
    } catch (err) {
      toast.error(errorText(err, "brand.saveFailed"))
    } finally {
      setSaving(false)
    }
  }

  const uploadLogo = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    const checked = await checkFile(file, LOGO_FILE)
    if (!checked.ok) { toast.error(problemText(checked)); return }
    try {
      setUploading(true)
      onChange(await teamsApi.uploadLogo(team.id, file))
      toast.success(t("brand.logoSaved"))
    } catch (err) {
      toast.error(errorText(err, "brand.logoFailed"))
    } finally {
      setUploading(false)
    }
  }

  // The sketch follows the locks: the team's look only where it is locked on.
  const sketch = locked.theme
    ? { backgroundColor: theme.surface, color: theme.text, borderColor: `${theme.text}22` }
    : undefined
  const accent = locked.theme ? team.brand_color : null
  const savedNote = config.disclaimer || ""

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <Card className={PANEL}>
        <CardHeader>
          <CardTitle className="text-base">{t("brand.title")}</CardTitle>
          <CardDescription>{t("brand.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldTitle id="brand-colour">{t("brand.colour")}</FieldTitle>
              <ColourSwatches
                value={team.brand_color}
                labelledBy="brand-colour"
                disabled={saving}
                onChange={(hex) => { if (hex !== team.brand_color) save({ brand_color: hex }, "brand.colourSaved") }}
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="brand-theme">{t("brand.theme")}</FieldLabel>
              <Select
                value={theme.id}
                disabled={saving}
                onValueChange={(themeId) => { if (themeId !== theme.id) save({ template_config: { themeId } }, "brand.themeSaved") }}
              >
                <SelectTrigger id="brand-theme" className="w-full sm:w-56"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {THEMES.map((item) => <SelectItem key={item.id} value={item.id}>{themeName(item)}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>

            <Field>
              <FieldTitle>{t("brand.logo")}</FieldTitle>
              <div className="flex flex-wrap items-center gap-3">
                {logoUrl && (
                  <img src={logoUrl} alt={t("brand.logoAlt", { team: team.name })} className="h-10 max-w-32 rounded-md border bg-background object-contain p-1" />
                )}
                <input ref={fileInput} type="file" accept={LOGO_FILE.rule.accept} className="hidden" onChange={uploadLogo} />
                <Button type="button" variant="outline" className="rounded-full" disabled={uploading} onClick={() => fileInput.current?.click()}>
                  <ImageUp data-icon="inline-start" />
                  {uploading ? t("brand.logoUploading") : t(logoUrl ? "brand.logoReplace" : "brand.logoUpload")}
                </Button>
                {logoUrl && (
                  <Button type="button" variant="ghost" className="rounded-full text-destructive hover:text-destructive" disabled={saving || uploading} onClick={() => save({ logo_url: null }, "brand.logoRemoved")}>
                    <Trash2 data-icon="inline-start" />
                    {t("brand.logoRemove")}
                  </Button>
                )}
              </div>
              <FieldDescription>{t("brand.logoHelp")}</FieldDescription>
            </Field>

            <FieldSeparator />

            {LOCKS.map((key) => (
              <Field key={key} orientation="horizontal">
                <FieldContent>
                  <FieldLabel htmlFor={`lock-${key}`}>{t(`brand.lock.${key}`)}</FieldLabel>
                  {LOCK_HELP[key] && <FieldDescription>{t(LOCK_HELP[key], { team: team.name })}</FieldDescription>}
                </FieldContent>
                <Switch
                  id={`lock-${key}`}
                  checked={Boolean(locked[key])}
                  disabled={saving}
                  onCheckedChange={(checked) => save({ locked_fields: { [key]: checked } }, "brand.policySaved")}
                />
              </Field>
            ))}

            <Field>
              <FieldLabel htmlFor="brand-note">{t("brand.disclaimer")}</FieldLabel>
              <Textarea
                id="brand-note"
                rows={2}
                maxLength={300}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder={t("brand.disclaimerPlaceholder")}
              />
            </Field>

            <FieldSeparator />

            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="brand-invitee-email">{t("brand.inviteeEmail")}</FieldLabel>
                <FieldDescription>{t("brand.inviteeEmailHelp")}</FieldDescription>
              </FieldContent>
              <Switch
                id="brand-invitee-email"
                checked={config.showInviteeEmail === true}
                disabled={saving}
                onCheckedChange={(checked) => save({ template_config: { showInviteeEmail: checked } }, "brand.policySaved")}
              />
            </Field>
          </FieldGroup>
        </CardContent>
        <CardFooter>
          <Button
            className="rounded-full px-5"
            disabled={saving || note.trim() === savedNote}
            onClick={() => save({ template_config: { disclaimer: note.trim() } }, "brand.disclaimerSaved")}
          >
            {saving ? t("common.saving") : t("brand.disclaimerSave")}
          </Button>
        </CardFooter>
      </Card>

      <Card className={PANEL}>
        <CardHeader>
          <CardTitle className="text-base">{t("brand.previewTitle")}</CardTitle>
          <CardDescription>{t("brand.previewDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-3 rounded-2xl border bg-background p-5 shadow-sm" style={sketch}>
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2 text-xs font-semibold tracking-tight">
                {locked.logo && logoUrl
                  ? <img src={logoUrl} alt="" className="h-5 max-w-20 object-contain" />
                  : <span className="size-3 shrink-0 rounded-full" style={{ backgroundColor: team.brand_color }} aria-hidden="true" />}
                <span className="truncate">{team.name}</span>
              </span>
              {LOCKS.some((key) => locked[key]) && (
                <Badge variant="outline" className="shrink-0 gap-1 text-[10px]" style={sketch}>
                  <Lock className="size-2.5" aria-hidden="true" />
                  {t("brand.locked")}
                </Badge>
              )}
            </div>
            <div className="pt-3">
              <p className="text-base font-semibold">{t("brand.previewName")}</p>
              <p className="text-xs opacity-70">
                {t("brand.previewRole")} · {locked.company ? team.name : t("brand.previewOwnCompany")}
              </p>
            </div>
            <div
              className="mt-2 h-9 rounded-full bg-primary text-center text-xs leading-9 font-medium text-primary-foreground"
              style={accent ? { backgroundColor: accent, color: readableOn(accent) } : undefined}
            >
              {t("brand.previewButton")}
            </div>
            {locked.disclaimer && savedNote && (
              <p className="border-t pt-2.5 text-[11px] text-pretty opacity-70" style={sketch ? { borderColor: sketch.borderColor } : undefined}>{savedNote}</p>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
