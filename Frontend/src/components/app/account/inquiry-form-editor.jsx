import { useState } from "react"
import { ArrowDown, ArrowUp, Eye, EyeOff, LayoutTemplate, Plus, Trash2, X } from "lucide-react"
import { InquiryQuestion } from "@/components/app/public/inquiry-form"
import {
  CHOICE_TYPES, FIELD_TYPES, MAX_FIELDS, MAX_HELP, MAX_INTRO, MAX_LABEL, MAX_OPTION, MAX_OPTIONS, MAX_SUBMIT_LABEL, MAX_TITLE,
  readInquiryForm,
} from "@/components/app/public/inquiry-utils"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { useFormsText } from "@/i18n/use-forms-text"
import { LANG_NE } from "@/i18n/language"
import { TEMPLATE_KEYS, blankField, cleanFormSettings, loadTemplate, moveField } from "./inquiry-form-utils"

/** The options of a choice question: one box each, with remove, and a button to add another. */
function OptionsEditor({ id, options, error, onChange }) {
  const { t } = useFormsText()
  const list = options.length >= 2 ? options : [...options, ...Array(2 - options.length).fill("")]
  const set = (index, value) => onChange(list.map((option, i) => (i === index ? value : option)))
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel id={`${id}-options-label`}>{t("editor.optionsLabel")}</FieldLabel>
      <ul className="flex flex-col gap-2" aria-labelledby={`${id}-options-label`}>
        {list.map((option, index) => (
          <li key={index} className="flex items-center gap-2">
            <Input
              type="text"
              className="h-10 min-w-0 flex-1"
              value={option}
              onChange={(e) => set(index, e.target.value)}
              maxLength={MAX_OPTION}
              placeholder={t("editor.optionPlaceholder", { n: index + 1 })}
              aria-label={t("editor.optionAria", { n: index + 1 })}
              aria-invalid={error ? true : undefined}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="shrink-0 text-muted-foreground"
              disabled={list.length <= 2}
              onClick={() => onChange(list.filter((_, i) => i !== index))}
              aria-label={t("editor.optionRemoveAria", { n: index + 1 })}
            >
              <X />
            </Button>
          </li>
        ))}
      </ul>
      <div>
        <Button type="button" variant="outline" size="sm" disabled={list.length >= MAX_OPTIONS} onClick={() => onChange([...list, ""])}>
          <Plus data-icon="inline-start" />
          {t("editor.optionAdd")}
        </Button>
      </div>
      {error
        ? <FieldError>{t(`editor.error.options.${error}`)}</FieldError>
        : <FieldDescription>{t("editor.optionsHelp", { max: MAX_OPTIONS })}</FieldDescription>}
    </Field>
  )
}

/** One question in the builder: its text, kind, whether it must be answered, options and a hint. */
function QuestionCard({ field, index, count, errors, onChange, onMove, onRemove }) {
  const { t } = useFormsText()
  const id = `dp-inq-${field.id}`
  const set = (patch) => onChange({ ...field, ...patch })
  const number = index + 1
  return (
    <li className="flex flex-col gap-4 rounded-xl border p-4">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-medium">{t("editor.questionTitle", { n: number })}</h4>
        <div className="flex items-center gap-1">
          <Button type="button" variant="ghost" size="icon" disabled={index === 0} onClick={() => onMove(-1)} aria-label={t("editor.moveUpAria", { n: number })}>
            <ArrowUp />
          </Button>
          <Button type="button" variant="ghost" size="icon" disabled={index === count - 1} onClick={() => onMove(1)} aria-label={t("editor.moveDownAria", { n: number })}>
            <ArrowDown />
          </Button>
          <Button type="button" variant="ghost" size="icon" className="text-muted-foreground" onClick={onRemove} aria-label={t("editor.removeAria", { n: number })}>
            <Trash2 />
          </Button>
        </div>
      </div>

      <Field data-invalid={errors?.label ? true : undefined}>
        <FieldLabel htmlFor={`${id}-label`}>{t("editor.questionLabel")}</FieldLabel>
        <Input
          id={`${id}-label`}
          type="text"
          className="h-10"
          value={field.label}
          onChange={(e) => set({ label: e.target.value })}
          maxLength={MAX_LABEL}
          placeholder={t("editor.questionPlaceholder")}
          aria-invalid={errors?.label ? true : undefined}
        />
        {errors?.label && <FieldError>{t("editor.error.label")}</FieldError>}
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor={`${id}-type`}>{t("editor.typeLabel")}</FieldLabel>
          <Select value={field.type} onValueChange={(type) => set({ type })}>
            <SelectTrigger id={`${id}-type`} className="h-10 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {FIELD_TYPES.map((type) => <SelectItem key={type} value={type}>{t(`editor.type.${type}`)}</SelectItem>)}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
        <Field orientation="horizontal" className="sm:self-end sm:pb-2">
          <FieldContent>
            <FieldLabel htmlFor={`${id}-required`}>{t("editor.requiredLabel")}</FieldLabel>
          </FieldContent>
          <Switch id={`${id}-required`} checked={field.required} onCheckedChange={(required) => set({ required })} />
        </Field>
      </div>

      {CHOICE_TYPES.includes(field.type) && (
        <OptionsEditor id={id} options={field.options} error={errors?.options} onChange={(options) => set({ options })} />
      )}

      <Field>
        <FieldLabel htmlFor={`${id}-help`}>{t("editor.helpLabel")}</FieldLabel>
        <Input
          id={`${id}-help`}
          type="text"
          className="h-10"
          value={field.help}
          onChange={(e) => set({ help: e.target.value })}
          maxLength={MAX_HELP}
          placeholder={t("editor.helpPlaceholder")}
        />
      </Field>
    </li>
  )
}

/** The form as a visitor will see it. Nothing in it can be typed into. */
function FormPreview({ form }) {
  const { t } = useFormsText()
  // Through the same reader the public page uses, so the preview shows exactly what will be drawn.
  const shown = readInquiryForm(cleanFormSettings({ inquiry_form: { ...form, enabled: true } }))
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-dashed p-4" aria-label={t("editor.previewAria")}>
      <div className="flex flex-col gap-1">
        <p className="text-base font-medium break-words">{shown.title || t("inquiry.defaultTitle")}</p>
        {shown.intro && <p className="text-sm break-words text-muted-foreground">{shown.intro}</p>}
      </div>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="dp-inq-preview-name">{t("inquiry.name")} *</FieldLabel>
          <Input id="dp-inq-preview-name" className="h-10" disabled />
        </Field>
        <Field>
          <FieldLabel htmlFor="dp-inq-preview-contact">{t("inquiry.contact")} *</FieldLabel>
          <Input id="dp-inq-preview-contact" className="h-10" disabled />
          <FieldDescription>{t("editor.previewFixed")}</FieldDescription>
        </Field>
        {shown.fields.map((field) => (
          <InquiryQuestion key={field.id} field={field} value={field.type === "multi_choice" ? [] : ""} onChange={() => {}} disabled idPrefix="dp-inq-preview" />
        ))}
      </FieldGroup>
      {shown.fields.length < form.fields.length && (
        <p className="text-xs text-muted-foreground">{t("editor.previewIncomplete")}</p>
      )}
      <div>
        <Button type="button" className="max-w-full rounded-full px-5" disabled>
          <span className="truncate">{shown.submit_label || t("inquiry.send")}</span>
        </Button>
      </div>
    </div>
  )
}

/**
 * The custom inquiry form of a business profile: the switch, the heading texts, starter
 * templates, the question builder and a live preview. `value` is the business object from
 * the editor; `onChange(patch)` merges into it; `errors` is what inquiryFormProblems()
 * returned, or nothing. Like every other business field, a change is saved to the draft
 * and goes live on publish.
 */
export function InquiryFormEditor({ value, errors, onChange }) {
  const { t, lang, containerProps } = useFormsText()
  const form = value.inquiry_form
  const [template, setTemplate] = useState(TEMPLATE_KEYS[0])
  const [confirming, setConfirming] = useState(false)
  const [previewing, setPreviewing] = useState(true)
  const set = (patch) => onChange({ inquiry_form: { ...form, ...patch } })
  const setFields = (fields) => set({ fields })
  const full = form.fields.length >= MAX_FIELDS

  const applyTemplate = () => {
    const loaded = loadTemplate(template, lang === LANG_NE ? "ne" : "en")
    if (loaded) set(loaded)
    setConfirming(false)
  }
  // Loading a template replaces the questions, so it asks first when there is something to lose.
  const requestTemplate = () => (form.fields.length > 0 || form.title || form.intro ? setConfirming(true) : applyTemplate())

  return (
    <div className="flex flex-col gap-5" {...containerProps()}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-medium">{t("editor.title")}</h3>
          <p className="text-sm text-pretty text-muted-foreground">{t("editor.help")}</p>
        </div>

        <Field orientation="horizontal" data-invalid={errors?.form ? true : undefined}>
          <FieldContent>
            <FieldLabel htmlFor="dp-inq-enabled">{t("editor.enabledLabel")}</FieldLabel>
            {errors?.form && <FieldError>{t("editor.error.noFields")}</FieldError>}
          </FieldContent>
          <Switch id="dp-inq-enabled" checked={form.enabled} onCheckedChange={(enabled) => set({ enabled })} />
        </Field>
      </div>

      <Field>
        <FieldLabel htmlFor="dp-inq-template">{t("editor.templateLabel")}</FieldLabel>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Select value={template} onValueChange={setTemplate}>
            <SelectTrigger id="dp-inq-template" className="h-10 w-full min-w-0 sm:flex-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {TEMPLATE_KEYS.map((key) => <SelectItem key={key} value={key}>{t(`template.${key}`)}</SelectItem>)}
              </SelectGroup>
            </SelectContent>
          </Select>
          <Button type="button" variant="outline" className="h-10 shrink-0 rounded-full px-4" onClick={requestTemplate}>
            <LayoutTemplate data-icon="inline-start" />
            {t("editor.templateLoad")}
          </Button>
        </div>
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="dp-inq-title">{t("editor.formTitleLabel")}</FieldLabel>
          <Input id="dp-inq-title" type="text" className="h-10" value={form.title} onChange={(e) => set({ title: e.target.value })} maxLength={MAX_TITLE} placeholder={t("inquiry.defaultTitle")} />
          <FieldDescription>{t("editor.formTitleHelp")}</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="dp-inq-submit">{t("editor.submitLabel")}</FieldLabel>
          <Input id="dp-inq-submit" type="text" className="h-10" value={form.submit_label} onChange={(e) => set({ submit_label: e.target.value })} maxLength={MAX_SUBMIT_LABEL} placeholder={t("inquiry.send")} />
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor="dp-inq-intro">{t("editor.introLabel")}</FieldLabel>
        <Input id="dp-inq-intro" type="text" className="h-10" value={form.intro} onChange={(e) => set({ intro: e.target.value })} maxLength={MAX_INTRO} placeholder={t("editor.introPlaceholder")} />
      </Field>

      <div className="flex flex-col gap-3">
        <h4 className="text-sm font-medium">{t("editor.questionsTitle")}</h4>
        {form.fields.length > 0 && (
          <ol className="flex flex-col gap-3">
            {form.fields.map((field, index) => (
              <QuestionCard
                key={field.id}
                field={field}
                index={index}
                count={form.fields.length}
                errors={errors?.fields?.[index]}
                onChange={(next) => setFields(form.fields.map((f, i) => (i === index ? next : f)))}
                onMove={(step) => setFields(moveField(form.fields, index, step))}
                onRemove={() => setFields(form.fields.filter((_, i) => i !== index))}
              />
            ))}
          </ol>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" className="h-10 rounded-full px-4" disabled={full} onClick={() => setFields([...form.fields, blankField(form.fields)])}>
            <Plus data-icon="inline-start" />
            {t("editor.addQuestion")}
          </Button>
          {form.fields.length > 0 && (
            <Button type="button" variant="ghost" className="h-10 rounded-full px-4" aria-expanded={previewing} onClick={() => setPreviewing((v) => !v)}>
              {previewing ? <EyeOff data-icon="inline-start" /> : <Eye data-icon="inline-start" />}
              {t(previewing ? "editor.previewHide" : "editor.previewShow")}
            </Button>
          )}
          <span className="text-sm text-muted-foreground tabular-nums">{t(full ? "editor.questionsFull" : "editor.questionsCount", { count: form.fields.length, max: MAX_FIELDS })}</span>
        </div>
        {previewing && form.fields.length > 0 && <FormPreview form={form} />}
      </div>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("editor.templateConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("editor.templateConfirmBody", { name: t(`template.${template}`) })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("inquiry.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={applyTemplate}>{t("editor.templateConfirm")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
