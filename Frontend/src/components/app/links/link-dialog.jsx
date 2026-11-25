import { useId, useState } from "react"
import { LINK_ICON } from "@/components/app/profile/link-icons"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldError, FieldGroup, FieldLabel, FieldTitle } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { LINK_ICONS } from "@/data/sample"
import { useProfileText } from "@/i18n/use-profile-text"
import { normalizeUrl } from "./link-url"

const TITLE_MAX = 40

function LinkForm({ draft, isEdit, onSave, onCancel }) {
  const id = useId()
  const { t, tOr } = useProfileText()
  const [title, setTitle] = useState(draft.title || "")
  const [url, setUrl] = useState(draft.url || "")
  const [icon, setIcon] = useState(draft.icon || "globe")
  const [errors, setErrors] = useState({})

  function submit(event) {
    event.preventDefault()
    const cleanTitle = title.trim()
    const result = normalizeUrl(url, t)
    const next = {}
    if (!cleanTitle) next.title = t("links.dialog.errorTitle")
    if (result.error) next.url = result.error
    setErrors(next)
    if (next.title || next.url) return
    onSave({ title: cleanTitle, url: result.url, icon })
  }

  // Show the completed address in the field as soon as the user leaves it.
  function tidyUrl() {
    const result = normalizeUrl(url)
    if (result.url) {
      setUrl(result.url)
      setErrors((current) => ({ ...current, url: undefined }))
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{t(isEdit ? "links.dialog.editTitle" : "links.add")}</DialogTitle>
        <DialogDescription className="sr-only">{t("links.dialog.description")}</DialogDescription>
      </DialogHeader>

      <FieldGroup>
        <Field data-invalid={Boolean(errors.title)}>
          <FieldLabel htmlFor={`${id}-title`}>{t("links.dialog.title")}</FieldLabel>
          <Input
            id={`${id}-title`}
            value={title}
            maxLength={TITLE_MAX}
            placeholder={t("links.starter.portfolio")}
            autoComplete="off"
            aria-invalid={Boolean(errors.title)}
            onChange={(event) => { setTitle(event.target.value); if (errors.title) setErrors({ ...errors, title: undefined }) }}
          />
          {errors.title && <FieldError>{errors.title}</FieldError>}
        </Field>

        <Field data-invalid={Boolean(errors.url)}>
          <FieldLabel htmlFor={`${id}-url`}>URL</FieldLabel>
          <Input
            id={`${id}-url`}
            value={url}
            type="text"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="off"
            placeholder={draft.placeholder || "example.com/your-page"}
            aria-invalid={Boolean(errors.url)}
            onChange={(event) => { setUrl(event.target.value); if (errors.url) setErrors({ ...errors, url: undefined }) }}
            onBlur={tidyUrl}
          />
          {errors.url && <FieldError>{errors.url}</FieldError>}
        </Field>

        <Field>
          <FieldTitle id={`${id}-icon`}>{t("links.dialog.icon")}</FieldTitle>
          <ToggleGroup
            type="single"
            variant="outline"
            value={icon}
            onValueChange={(value) => value && setIcon(value)}
            aria-labelledby={`${id}-icon`}
            className="grid w-full grid-cols-4"
          >
            {Object.entries(LINK_ICONS).map(([key, label]) => {
              const Icon = LINK_ICON[key] || LINK_ICON.globe
              return (
                <ToggleGroupItem key={key} value={key} className="h-auto w-full min-w-0 flex-col gap-1.5 px-1 py-2.5 text-xs font-normal data-[state=on]:border-foreground/40 data-[state=on]:font-medium">
                  <Icon aria-hidden="true" />
                  <span className="max-w-full truncate">{tOr(`links.icon.${key}`, label)}</span>
                </ToggleGroupItem>
              )
            })}
          </ToggleGroup>
        </Field>
      </FieldGroup>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>{t("common.cancel")}</Button>
        <Button type="submit">{t(isEdit ? "common.saveChanges" : "links.add")}</Button>
      </DialogFooter>
    </form>
  )
}

/**
 * Add or edit one link. `editor` is null, or { key, id?, draft: { title, url, icon, placeholder? } };
 * an `id` means an existing link is being edited. `key` changes per opening so the form starts fresh.
 */
export function LinkDialog({ open, editor, onOpenChange, onSave }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {editor && (
          <LinkForm
            key={editor.key}
            draft={editor.draft}
            isEdit={Boolean(editor.id)}
            onSave={onSave}
            onCancel={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
