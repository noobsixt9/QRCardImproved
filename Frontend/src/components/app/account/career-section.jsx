import { useState } from "react"
import { Plus, X } from "lucide-react"
import { EditorSection } from "@/components/app/account/editor-section"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldSeparator, FieldTitle } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useDraft } from "@/data/draft-store"
import { useCareerText } from "@/i18n/use-career-text"
import { useProfileText } from "@/i18n/use-profile-text"
import { addRole, cleanCareer, CV_MODES, MAX_ROLES, NOTE_MAX, readCareer, ROLE_MAX, sameCareer } from "./career-utils"
import { CvField } from "./cv-field"
import { useProfileSave } from "./use-profile-save"

/**
 * "Open to Work" for Personal and Student profiles: the tag, the roles and a short note, and
 * who can get the CV (everyone, on request, or nobody). The section keeps its own value and
 * saves itself to the draft; the CV file itself goes live when it is uploaded, as before.
 * `type` is the profile type chosen in the editor, `typeSaved` whether that choice is saved.
 */
export function CareerSection({ type, typeSaved, cvUrl, onCvChange }) {
  const { t } = useCareerText()
  const { t: profileText } = useProfileText()
  const { profile: live, effective, draft } = useDraft()
  const { saving, save } = useProfileSave()
  const [value, setValue] = useState(() => readCareer(effective))
  const [saved, setSaved] = useState(() => readCareer(effective))
  const [role, setRole] = useState("")
  const [roleError, setRoleError] = useState("")

  const set = (patch) => setValue((current) => ({ ...current, ...patch }))
  const dirty = !sameCareer(value, saved)
  // Waiting to be published: the career itself, or a CV choice that differs from the live one.
  const cvPending = Boolean(draft?.privacy) && readCareer({ privacy: draft.privacy }).cv !== readCareer(live).cv
  const pending = Boolean(draft && "career" in draft) || cvPending
  const full = value.roles.length >= MAX_ROLES

  const add = () => {
    const result = addRole(value.roles, role)
    setRoleError(result.error)
    if (result.error) return
    if (result.roles !== value.roles) set({ roles: result.roles })
    setRole("")
  }

  const submit = async (e) => {
    e.preventDefault()
    const career = cleanCareer(value)
    const next = { ...value, note: value.note.trim() }
    const ok = await save(
      { career, ...(value.cv !== saved.cv ? { privacy: { cv: value.cv } } : {}) },
      {
        message: t("editor.saved"),
        stored: (p) => readCareer(p).open === value.open && readCareer(p).cv === value.cv,
      },
    )
    if (ok) { setValue(next); setSaved(next) }
  }

  return (
    <EditorSection
      id="section-career"
      title={t("editor.title")}
      description={t("editor.description")}
      dirty={dirty}
      pending={pending}
      saving={saving}
      note={!typeSaved ? profileText("section.typeNotSaved") : undefined}
      onSubmit={submit}
    >
      <FieldGroup>
        <Field orientation="horizontal">
          <FieldContent>
            <FieldLabel htmlFor="dp-open-to-work">{t("editor.toggle")}</FieldLabel>
          </FieldContent>
          <Switch id="dp-open-to-work" checked={value.open} onCheckedChange={(open) => set({ open })} />
        </Field>

        <Field data-invalid={roleError ? true : undefined}>
          <FieldLabel htmlFor="dp-career-role">{t("editor.roles")}</FieldLabel>
          {value.roles.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label={t("editor.rolesListAria")}>
              {value.roles.map((item) => (
                <li key={item} className="max-w-full">
                  <Badge variant="secondary" className="h-7 max-w-full gap-1 pr-1 pl-2.5">
                    <span className="truncate">{item}</span>
                    <button
                      type="button"
                      className="flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                      onClick={() => { set({ roles: value.roles.filter((r) => r !== item) }); setRoleError("") }}
                      aria-label={t("editor.removeRoleAria", { role: item })}
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </button>
                  </Badge>
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            <Input
              id="dp-career-role"
              type="text"
              className="h-10 min-w-0 flex-1"
              value={role}
              onChange={(e) => { setRole(e.target.value); if (roleError) setRoleError("") }}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add() } }}
              placeholder={t("editor.rolePlaceholder")}
              maxLength={ROLE_MAX}
              disabled={full}
              aria-invalid={roleError ? true : undefined}
            />
            <Button type="button" variant="outline" className="h-10 shrink-0 rounded-full px-4" onClick={add} disabled={full || !role.trim()}>
              <Plus data-icon="inline-start" />
              {t("editor.addRole")}
            </Button>
          </div>
          {roleError
            ? <FieldError>{t(roleError, { max: roleError === "editor.rolesFull" ? MAX_ROLES : ROLE_MAX })}</FieldError>
            : (
              <FieldDescription className="tabular-nums">
                {t(full ? "editor.rolesFull" : "editor.rolesCount", { count: value.roles.length, max: MAX_ROLES })}
              </FieldDescription>
            )}
        </Field>

        <Field>
          <FieldLabel htmlFor="dp-career-note">{t("editor.note")}</FieldLabel>
          <Input
            id="dp-career-note"
            type="text"
            className="h-10"
            value={value.note}
            onChange={(e) => set({ note: e.target.value.slice(0, NOTE_MAX) })}
            placeholder={t("editor.notePlaceholder")}
            maxLength={NOTE_MAX}
          />
          <FieldDescription className="tabular-nums">{t("editor.noteCount", { count: value.note.length, max: NOTE_MAX })}</FieldDescription>
        </Field>

        <FieldSeparator />

        {type !== "STUDENT" && (
          <div className="flex flex-col gap-2">
            <CvField url={cvUrl} onUrlChange={onCvChange} />
            <p className="text-sm text-pretty text-muted-foreground">{t("editor.cvPersonalNote")}</p>
          </div>
        )}

        <Field>
          <FieldTitle id="dp-cv-access-label">{t("editor.cvAccess")}</FieldTitle>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            className="w-fit max-w-full flex-wrap"
            aria-labelledby="dp-cv-access-label"
            value={value.cv}
            disabled={!cvUrl}
            onValueChange={(next) => next && set({ cv: next })}
          >
            {CV_MODES.map((mode) => (
              <ToggleGroupItem key={mode} value={mode}>{profileText(`privacy.option.${mode}`)}</ToggleGroupItem>
            ))}
          </ToggleGroup>
          <FieldDescription>{t(cvUrl ? "editor.cvAccessHelp" : "editor.cvMissing")}</FieldDescription>
        </Field>
      </FieldGroup>
    </EditorSection>
  )
}
