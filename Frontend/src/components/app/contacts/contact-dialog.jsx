import { useState } from "react"
import { ScanText } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { CONTACT_TAGS } from "@/data/sample"
import { useContactsText } from "@/i18n/use-contacts-text"
import { MANUAL_SOURCE, SOURCES, sourceText, tagText, validateContactText } from "./contact-utils"
import { daysFromToday, fromDateInput, metPlaces, toDateInput } from "./follow-up"

/**
 * Add or edit a contact. `contact` is the one being edited, or null for a new
 * one. `prefill` holds starting values for a new one read from a paper card.
 * `onSave(values)` receives the cleaned fields.
 */
export function ContactDialog({ open, onOpenChange, contact, prefill = null, contacts, onSave }) {
  const { t } = useContactsText()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg" {...(contact ? { "aria-describedby": undefined } : null)}>
        <DialogHeader>
          <DialogTitle>{contact ? t("dialog.editTitle") : t("dialog.addTitle")}</DialogTitle>
          {!contact && <DialogDescription>{t("dialog.addDescription")}</DialogDescription>}
        </DialogHeader>
        {/* The form mounts with the dialog, so it starts from the contact's values every time. */}
        <ContactForm
          contact={contact}
          prefill={contact ? null : prefill}
          contacts={contacts}
          onSave={onSave}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  )
}

function ContactForm({ contact, prefill, contacts, onSave, onCancel }) {
  const { t } = useContactsText()
  // The contact being edited, or what was read from a paper card, or nothing.
  const start = contact || prefill
  const [values, setValues] = useState({
    name: start?.name || "",
    role: start?.role || "",
    company: start?.company || "",
    email: start?.email || "",
    phone: start?.phone || "",
    source: start?.source || MANUAL_SOURCE,
    tags: start?.tags || [],
    note: start?.note || "",
    metAt: contact?.metAt || "",
    // A new contact was most likely met today.
    metOn: contact ? toDateInput(contact.metOn) : toDateInput(daysFromToday(0)),
    followUpAt: toDateInput(contact?.followUpAt),
  })
  const places = metPlaces(contacts)
  const [errors, setErrors] = useState({})

  const set = (key, value) => {
    setValues((v) => ({ ...v, [key]: value }))
    if (Object.keys(errors).length) setErrors({})
  }

  const submit = (event) => {
    event.preventDefault()
    const found = validateContactText(values, contacts, contact?.id, t)
    setErrors(found)
    const first = Object.keys(found)[0]
    if (first) {
      event.currentTarget.querySelector(`[name="${first}"]`)?.focus()
      return
    }
    const followUpAt = fromDateInput(values.followUpAt)
    const followUpChanged = values.followUpAt !== toDateInput(contact?.followUpAt)
    onSave({
      ...values,
      metAt: values.metAt.trim(),
      metOn: fromDateInput(values.metOn),
      // Left empty on a new contact, the account's default reminder applies; on an edit, empty clears it.
      ...(contact || followUpAt ? { followUpAt } : { followUpAt: undefined }),
      // A new date is a new reminder, so it is no longer "done".
      ...(contact && followUpChanged ? { followUpDone: false } : {}),
      name: values.name.trim(),
      role: values.role.trim(),
      company: values.company.trim(),
      email: values.email.trim(),
      phone: values.phone.trim(),
      note: values.note.trim(),
      // Keep tags in the standard order however they were clicked.
      tags: CONTACT_TAGS.filter((tag) => values.tags.includes(tag)),
    })
  }

  const text = (key, label, props = {}) => (
    <Field data-invalid={!!errors[key]}>
      <FieldLabel htmlFor={`contact-${key}`}>{label}</FieldLabel>
      <Input
        id={`contact-${key}`}
        name={key}
        value={values[key]}
        onChange={(e) => set(key, e.target.value)}
        aria-invalid={!!errors[key]}
        aria-describedby={errors[key] ? `contact-${key}-error` : undefined}
        {...props}
      />
      {errors[key] && <FieldError id={`contact-${key}-error`}>{errors[key]}</FieldError>}
    </Field>
  )

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {prefill && (
        <Alert>
          <ScanText />
          <AlertDescription>{t("dialog.scannedBody")}</AlertDescription>
        </Alert>
      )}
      <FieldGroup>
        {text("name", t("dialog.name"), { autoComplete: "off", placeholder: t("dialog.namePlaceholder"), required: true })}
        <div className="grid gap-5 sm:grid-cols-2">
          {text("role", t("dialog.role"), { autoComplete: "off", placeholder: t("dialog.rolePlaceholder") })}
          {text("company", t("dialog.company"), { autoComplete: "off", placeholder: t("dialog.companyPlaceholder") })}
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          {text("email", t("dialog.email"), { type: "email", inputMode: "email", autoComplete: "off", placeholder: "name@company.com" })}
          {text("phone", t("dialog.phone"), { type: "tel", inputMode: "tel", autoComplete: "off", placeholder: "+977 98…" })}
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="contact-source">{t("dialog.source")}</FieldLabel>
            <Select value={values.source} onValueChange={(value) => set("source", value)}>
              <SelectTrigger id="contact-source" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {SOURCES.map((source) => (
                    <SelectItem key={source} value={source}>{sourceText(source, t)}</SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel id="contact-tags-label">{t("dialog.tags")}</FieldLabel>
            <ToggleGroup
              type="multiple"
              variant="outline"
              aria-labelledby="contact-tags-label"
              value={values.tags}
              onValueChange={(tags) => set("tags", tags)}
              className="flex-wrap"
            >
              {CONTACT_TAGS.map((tag) => (
                <ToggleGroupItem key={tag} value={tag}>{tagText(tag, t)}</ToggleGroupItem>
              ))}
            </ToggleGroup>
          </Field>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field data-invalid={!!errors.metAt}>
            <FieldLabel htmlFor="contact-metAt">{t("dialog.metAt")}</FieldLabel>
            <Input
              id="contact-metAt"
              name="metAt"
              value={values.metAt}
              onChange={(e) => set("metAt", e.target.value)}
              list={places.length ? "contact-metAt-places" : undefined}
              autoComplete="off"
              placeholder={t("dialog.metAtPlaceholder")}
              aria-invalid={!!errors.metAt}
              aria-describedby={errors.metAt ? "contact-metAt-error" : undefined}
            />
            {places.length > 0 && (
              <datalist id="contact-metAt-places">
                {places.map((place) => <option key={place.name} value={place.name} />)}
              </datalist>
            )}
            {errors.metAt && <FieldError id="contact-metAt-error">{errors.metAt}</FieldError>}
          </Field>
          <Field>
            <FieldLabel htmlFor="contact-metOn">{t("dialog.metOn")}</FieldLabel>
            <Input
              id="contact-metOn"
              name="metOn"
              type="date"
              value={values.metOn}
              onChange={(e) => set("metOn", e.target.value)}
            />
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor="contact-followUpAt">{t("dialog.followUpOn")}</FieldLabel>
          <div className="flex items-center gap-2">
            <Input
              id="contact-followUpAt"
              name="followUpAt"
              type="date"
              value={values.followUpAt}
              onChange={(e) => set("followUpAt", e.target.value)}
              aria-describedby={contact ? undefined : "contact-followUpAt-help"}
              className="min-w-0 flex-1"
            />
            <Button type="button" variant="outline" disabled={!values.followUpAt} onClick={() => set("followUpAt", "")}>
              {t("dialog.clear")}
            </Button>
          </div>
          {!contact && <FieldDescription id="contact-followUpAt-help">{t("dialog.followUpHelpNew")}</FieldDescription>}
        </Field>
        <Field data-invalid={!!errors.note}>
          <FieldLabel htmlFor="contact-note">{t("dialog.note")}</FieldLabel>
          <Textarea
            id="contact-note"
            name="note"
            rows={3}
            value={values.note}
            onChange={(e) => set("note", e.target.value)}
            placeholder={t("dialog.notePlaceholder")}
            aria-invalid={!!errors.note}
          />
          {errors.note
            ? <FieldError>{errors.note}</FieldError>
            : <FieldDescription>{t("dialog.noteHelp")}</FieldDescription>}
        </Field>
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>{t("dialog.cancel")}</Button>
        <Button type="submit">{contact ? t("dialog.save") : t("dialog.add")}</Button>
      </DialogFooter>
    </form>
  )
}
