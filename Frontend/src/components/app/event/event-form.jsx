import { useState } from "react"
import { CalendarClock } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useProfileText } from "@/i18n/use-profile-text"
import { usePublicText } from "@/i18n/use-public-text"
import {
  DEFAULT_LABEL, END_CHOICES, LABEL_LIMIT, NAME_LIMIT, normalizeUrl, resolveEnd, toLocalInput, validateEvent,
} from "./event-utils"
import { useFormatEnd } from "./use-format-end"

/** The form's starting values: from an event being edited or restarted, or blank. */
function initialValues(event, keepEnd) {
  return {
    name: event?.name || "",
    url: event?.url || "",
    label: event?.label && event.label !== DEFAULT_LABEL ? event.label : "",
    // Editing a running event keeps its end time until another one is chosen.
    end: keepEnd ? "custom" : "4h",
    custom: keepEnd ? toLocalInput(event.ends_at) : "",
  }
}

/**
 * Starts or edits Event Mode. `event` pre-fills the form; `editing` is true
 * while that event is still running. `onSubmit(eventMode)` receives the object
 * to store; `onDraft(values)` reports every change so the preview can follow.
 */
export function EventForm({ event, editing = false, saving = false, onSubmit, onCancel, onDraft }) {
  const { t } = useProfileText()
  // The default button label is the public page's own text.
  const { t: pt } = usePublicText()
  const formatEnd = useFormatEnd()
  const defaultLabel = pt("event.openLink")
  const [values, setValues] = useState(() => initialValues(event, editing))
  const [errors, setErrors] = useState({})

  const set = (key, value) => {
    const next = { ...values, [key]: value }
    setValues(next)
    onDraft?.(next)
    if (Object.keys(errors).length) setErrors({})
  }

  // Shown under the choices so it is clear what "2 Days" comes to. The exact time is worked out again on submit.
  const [openedAt] = useState(() => Date.now())
  const end = resolveEnd(values.end, values.custom, openedAt)

  const submit = (e) => {
    e.preventDefault()
    const now = Date.now()
    const found = validateEvent(values, now, t)
    setErrors(found)
    const first = Object.keys(found)[0]
    if (first) {
      e.currentTarget.querySelector(`[name="${first}"]`)?.focus()
      return
    }
    onSubmit({
      name: values.name.trim(),
      label: values.label.trim() || DEFAULT_LABEL,
      url: normalizeUrl(values.url) || "",
      ends_at: resolveEnd(values.end, values.custom, now).toISOString(),
    })
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6">
      <FieldGroup>
        <Field data-invalid={!!errors.name}>
          <FieldLabel htmlFor="event-name">{t("event.form.name")}</FieldLabel>
          <Input
            id="event-name"
            name="name"
            value={values.name}
            onChange={(e) => set("name", e.target.value)}
            maxLength={NAME_LIMIT}
            autoComplete="off"
            placeholder="CAN InfoTech 2026"
            required
            aria-invalid={!!errors.name}
            aria-describedby={errors.name ? "event-name-error" : undefined}
          />
          {errors.name && <FieldError id="event-name-error">{errors.name}</FieldError>}
        </Field>

        <div className="grid gap-5 sm:grid-cols-2">
          <Field data-invalid={!!errors.url}>
            <FieldLabel htmlFor="event-url">{t("event.form.url")}</FieldLabel>
            <Input
              id="event-url"
              name="url"
              type="url"
              inputMode="url"
              value={values.url}
              onChange={(e) => set("url", e.target.value)}
              autoComplete="off"
              placeholder="https://example.com/offer"
              aria-invalid={!!errors.url}
              aria-describedby={errors.url ? "event-url-error" : "event-url-help"}
            />
            {errors.url
              ? <FieldError id="event-url-error">{errors.url}</FieldError>
              : <FieldDescription id="event-url-help">{t("event.form.urlHelp")}</FieldDescription>}
          </Field>
          <Field data-invalid={!!errors.label}>
            <FieldLabel htmlFor="event-label">{t("event.form.label")}</FieldLabel>
            <Input
              id="event-label"
              name="label"
              value={values.label}
              onChange={(e) => set("label", e.target.value)}
              maxLength={LABEL_LIMIT}
              autoComplete="off"
              placeholder={defaultLabel}
              aria-invalid={!!errors.label}
              aria-describedby={errors.label ? "event-label-error" : "event-label-help"}
            />
            {errors.label
              ? <FieldError id="event-label-error">{errors.label}</FieldError>
              : <FieldDescription id="event-label-help">{t("event.form.labelHelp", { label: defaultLabel })}</FieldDescription>}
          </Field>
        </div>

        <Field data-invalid={!!errors.custom}>
          <FieldLabel id="event-end-label">{t("event.form.ends")}</FieldLabel>
          <ToggleGroup
            type="single"
            variant="outline"
            aria-labelledby="event-end-label"
            value={values.end}
            onValueChange={(value) => value && set("end", value)}
            className="flex-wrap"
          >
            {END_CHOICES.map((choice) => (
              <ToggleGroupItem key={choice.value} value={choice.value}>{t(choice.key)}</ToggleGroupItem>
            ))}
          </ToggleGroup>
          {values.end === "custom" && (
            <Input
              name="custom"
              type="datetime-local"
              value={values.custom}
              min={toLocalInput(new Date(openedAt).toISOString())}
              onChange={(e) => set("custom", e.target.value)}
              aria-label={t("event.form.endAria")}
              aria-invalid={!!errors.custom}
              aria-describedby={errors.custom ? "event-end-error" : end ? "event-end-help" : undefined}
              className="sm:max-w-xs"
            />
          )}
          {errors.custom ? (
            <FieldError id="event-end-error">{errors.custom}</FieldError>
          ) : end ? (
            <FieldDescription id="event-end-help">
              {t("event.form.endsAt", { when: formatEnd(end.toISOString()) })}
            </FieldDescription>
          ) : null}
        </Field>
      </FieldGroup>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {onCancel && <Button type="button" variant="outline" className="h-9 rounded-full px-4" disabled={saving} onClick={onCancel}>{t("common.cancel")}</Button>}
        <Button type="submit" className="h-9 rounded-full px-4" disabled={saving}>
          {saving ? <Spinner data-icon="inline-start" /> : <CalendarClock data-icon="inline-start" />}
          {t(editing ? "common.saveChanges" : "event.form.start")}
        </Button>
      </div>
    </form>
  )
}
