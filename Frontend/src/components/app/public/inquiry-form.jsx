import { useState } from "react"
import { CircleCheck, ClipboardList } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Textarea } from "@/components/ui/textarea"
import { useFormsErrorText, useFormsText } from "@/i18n/use-forms-text"
import { formsApi } from "@/services/saasApi"
import {
  MAX_CONTACT, MAX_LONG_ANSWER, MAX_NAME, MAX_TEXT_ANSWER, emptyAnswer, inquiryPayload, inquiryProblems, readInquiryForm,
  serverProblems,
} from "./inquiry-utils"

const REQUIRED_MARK = <span className="text-destructive" aria-hidden="true"> *</span>

/**
 * One question of the form, drawn from its definition. The label and the options are the
 * business owner's own text and are shown exactly as written (as text, never as markup).
 * With `disabled` it is the editor's preview: it looks the same and takes no input.
 */
export function InquiryQuestion({ field, value, error, onChange, disabled = false, idPrefix = "iq" }) {
  const { t } = useFormsText()
  const id = `${idPrefix}-${field.id}`
  const describedBy = error ? `${id}-error` : field.help ? `${id}-help` : undefined
  const help = error
    ? <FieldError id={`${id}-error`}>{error}</FieldError>
    : field.help
      ? <FieldDescription id={`${id}-help`} className="break-words">{field.help}</FieldDescription>
      : null
  const label = (
    <>
      <span className="break-words">{field.label}</span>
      {field.required && REQUIRED_MARK}
      {field.required && <span className="sr-only"> ({t("inquiry.required")})</span>}
    </>
  )

  if (field.type === "choice" || field.type === "yes_no") {
    const options = field.type === "yes_no"
      ? [{ value: "yes", label: t("inquiry.yes") }, { value: "no", label: t("inquiry.no") }]
      : field.options.map((option) => ({ value: option, label: option }))
    return (
      <FieldSet data-invalid={error ? true : undefined}>
        <FieldLegend variant="label" id={`${id}-label`}>{label}</FieldLegend>
        <RadioGroup
          value={value || ""}
          onValueChange={onChange}
          disabled={disabled}
          aria-labelledby={`${id}-label`}
          aria-describedby={describedBy}
          aria-required={field.required || undefined}
          aria-invalid={error ? true : undefined}
          className={field.type === "yes_no" ? "flex flex-wrap gap-x-6 gap-y-2" : "flex flex-col gap-2"}
        >
          {options.map((option, index) => (
            <label key={option.value} htmlFor={`${id}-${index}`} className="flex min-h-9 cursor-pointer items-center gap-2.5 text-sm">
              <RadioGroupItem id={`${id}-${index}`} value={option.value} />
              <span className="min-w-0 break-words">{option.label}</span>
            </label>
          ))}
        </RadioGroup>
        {help}
      </FieldSet>
    )
  }

  if (field.type === "multi_choice") {
    const chosen = Array.isArray(value) ? value : []
    const toggle = (option, on) => onChange(on ? field.options.filter((o) => o === option || chosen.includes(o)) : chosen.filter((o) => o !== option))
    return (
      <FieldSet data-invalid={error ? true : undefined}>
        <FieldLegend variant="label" id={`${id}-label`}>{label}</FieldLegend>
        <div role="group" aria-labelledby={`${id}-label`} aria-describedby={describedBy} className="flex flex-col gap-2">
          {field.options.map((option, index) => (
            <label key={option} htmlFor={`${id}-${index}`} className="flex min-h-9 cursor-pointer items-center gap-2.5 text-sm">
              <Checkbox
                id={`${id}-${index}`}
                checked={chosen.includes(option)}
                onCheckedChange={(on) => toggle(option, on === true)}
                disabled={disabled}
                aria-invalid={error ? true : undefined}
              />
              <span className="min-w-0 break-words">{option}</span>
            </label>
          ))}
        </div>
        {!error && !field.help && <FieldDescription>{t("inquiry.multiHelp")}</FieldDescription>}
        {help}
      </FieldSet>
    )
  }

  const shared = {
    id,
    value: value || "",
    disabled,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy,
    "aria-required": field.required || undefined,
    onChange: (e) => onChange(e.target.value),
  }
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id} className="leading-snug">{label}</FieldLabel>
      {field.type === "long_text" && <Textarea {...shared} rows={3} maxLength={MAX_LONG_ANSWER} />}
      {field.type === "text" && <Input {...shared} type="text" className="h-10" maxLength={MAX_TEXT_ANSWER} />}
      {field.type === "number" && <Input {...shared} type="text" inputMode="decimal" className="h-10" maxLength={24} autoComplete="off" />}
      {field.type === "date" && <Input {...shared} type="date" className="h-10" min="1900-01-01" max="2100-12-31" />}
      {help}
    </Field>
  )
}

/* Mounted only while the dialog is open, so every opening starts from a clean form. */
function InquiryDialogForm({ username, form, ownerName, onClose }) {
  const { t, toastOptions } = useFormsText()
  const errorText = useFormsErrorText()
  const [values, setValues] = useState(() => ({
    name: "", contact: "", answers: Object.fromEntries(form.fields.map((field) => [field.id, emptyAnswer(field)])),
  }))
  const [problems, setProblems] = useState({})
  const [formError, setFormError] = useState("")
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)

  const clear = (key) => {
    setProblems((current) => (current[key] ? { ...current, [key]: undefined } : current))
    setFormError("")
  }
  const set = (key, value) => { setValues((current) => ({ ...current, [key]: value })); clear(key) }
  const setAnswer = (id, value) => { setValues((current) => ({ ...current, answers: { ...current.answers, [id]: value } })); clear(id) }
  const problemText = (code, max) => (code ? t(`inquiry.error.${code}`, { max }) : "")

  const submit = async (e) => {
    e.preventDefault()
    const found = inquiryProblems(form, values)
    setProblems(found)
    if (Object.keys(found).length > 0) {
      setFormError(t("inquiry.fixFirst"))
      return
    }
    try {
      setSending(true)
      await formsApi.submitInquiry(username, inquiryPayload(form, values))
      setSent(true)
      toast.success(t("inquiry.sentToast"), toastOptions)
    } catch (err) {
      // The server checked each answer again: its refusals go under their own questions.
      const refused = serverProblems(err?.body)
      if (Object.keys(refused).length > 0) {
        setProblems(refused)
        setFormError(t("inquiry.fixFirst"))
      } else {
        setFormError(errorText(err, "inquiry.failed"))
      }
    } finally {
      setSending(false)
    }
  }

  if (sent) {
    return (
      <div className="flex flex-col items-center gap-3 py-4 text-center" role="status">
        <span className="flex size-12 items-center justify-center rounded-full bg-primary/15 text-signal">
          <CircleCheck className="size-6" aria-hidden="true" />
        </span>
        <p className="text-base font-medium">{t("inquiry.sentTitle")}</p>
        <p className="max-w-xs text-sm text-pretty text-muted-foreground">{t("inquiry.sentBody", { name: ownerName })}</p>
        <Button className="mt-2 rounded-full px-5" onClick={onClose}>{t("inquiry.done")}</Button>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <FieldGroup>
        <Field data-invalid={problems.name ? true : undefined}>
          <FieldLabel htmlFor="iq-fixed-name" className="leading-snug">{t("inquiry.name")}{REQUIRED_MARK}</FieldLabel>
          <Input
            id="iq-fixed-name"
            className="h-10"
            autoComplete="name"
            maxLength={MAX_NAME}
            value={values.name}
            aria-required="true"
            aria-invalid={problems.name ? true : undefined}
            aria-describedby={problems.name ? "iq-fixed-name-error" : undefined}
            onChange={(e) => set("name", e.target.value)}
          />
          {problems.name && <FieldError id="iq-fixed-name-error">{problemText(problems.name, MAX_NAME)}</FieldError>}
        </Field>
        <Field data-invalid={problems.contact ? true : undefined}>
          <FieldLabel htmlFor="iq-fixed-contact" className="leading-snug">{t("inquiry.contact")}{REQUIRED_MARK}</FieldLabel>
          <Input
            id="iq-fixed-contact"
            className="h-10"
            autoCapitalize="none"
            autoCorrect="off"
            maxLength={MAX_CONTACT}
            value={values.contact}
            aria-required="true"
            aria-invalid={problems.contact ? true : undefined}
            aria-describedby={problems.contact ? "iq-fixed-contact-error" : "iq-fixed-contact-help"}
            onChange={(e) => set("contact", e.target.value)}
          />
          {problems.contact
            ? <FieldError id="iq-fixed-contact-error">{problemText(problems.contact === "required" ? "contactRequired" : "contact")}</FieldError>
            : <FieldDescription id="iq-fixed-contact-help">{t("inquiry.contactHelp", { name: ownerName })}</FieldDescription>}
        </Field>
        {form.fields.map((field) => (
          <InquiryQuestion
            key={field.id}
            field={field}
            value={values.answers[field.id]}
            error={problemText(problems[field.id], field.type === "long_text" ? MAX_LONG_ANSWER : MAX_TEXT_ANSWER)}
            onChange={(value) => setAnswer(field.id, value)}
          />
        ))}
        {formError && <FieldError role="alert">{formError}</FieldError>}
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="outline" className="rounded-full" onClick={onClose}>{t("inquiry.cancel")}</Button>
        <Button type="submit" className="max-w-full rounded-full px-5" disabled={sending}>
          <span className="truncate">{sending ? t("inquiry.sending") : form.submit_label || t("inquiry.send")}</span>
        </Button>
      </DialogFooter>
    </form>
  )
}

/**
 * The "Inquiry" button on a business profile and the dialog behind it, generated from the
 * owner's own form definition. Shown only when the business switched its form on. What a
 * visitor sends goes to the owner's Requests page; nothing is shown publicly.
 */
export function InquiryForm({ username, business, ownerName, tone = {}, preview = false }) {
  const { t, isNepali, containerProps } = useFormsText()
  const [open, setOpen] = useState(false)
  const form = readInquiryForm(business)

  if (!form.enabled) return null
  const title = form.title || t("inquiry.defaultTitle")

  return (
    <section className="flex flex-col gap-3" aria-label={title} {...containerProps()}>
      <Button
        type="button"
        variant="secondary"
        size="lg"
        className="h-11 max-w-full rounded-full"
        style={tone.secondaryButton}
        onClick={() => setOpen(true)}
        disabled={preview}
        title={preview ? t("inquiry.previewOff") : undefined}
      >
        <ClipboardList data-icon="inline-start" />
        <span className="truncate">{title}</span>
      </Button>

      <Dialog open={open && !preview} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92svh] overflow-y-auto font-sans sm:max-w-md" {...containerProps()}>
          <DialogHeader>
            <DialogTitle className={isNepali ? "leading-snug break-words" : "break-words"}>{title}</DialogTitle>
            <DialogDescription className="break-words">{form.intro || t("inquiry.defaultIntro", { name: ownerName })}</DialogDescription>
          </DialogHeader>
          {open && <InquiryDialogForm username={username} form={form} ownerName={ownerName} onClose={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </section>
  )
}
