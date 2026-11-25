import { useRef, useState } from "react"
import { Link } from "react-router-dom"
import { CircleAlert, CircleCheck, Send } from "lucide-react"
import RecaptchaWidget from "@/Component/RecaptchaWidget"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { RECAPTCHA_INVISIBLE } from "@/config/recaptcha"
import { useRecaptchaScript } from "@/hooks/use-recaptcha-script"
import { useContactText } from "@/i18n/use-contact-text"
import { siteContactApi } from "@/services/saasApi"
import {
  CONTACT_MAX, EMPTY_FORM, failureOf, FIELD_ERROR_KEYS, HONEYPOT_FIELD, MESSAGE_MAX, MESSAGE_MIN, messageText, NAME_MAX, TOPICS, validateContact,
} from "./contact-rules"

const FIELD_IDS = { name: "contact-name", contact: "contact-contact", topic: "contact-topic", message: "contact-message" }
const NOTICE_LINK = "underline underline-offset-4 hover:text-foreground"

/** What is shown in place of the form once a message has gone through. */
function SentPanel({ name, duplicate, onAnother }) {
  const { t } = useContactText()
  return (
    <div role="status" className="flex flex-col items-start gap-5">
      <span className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-signal">
        <CircleCheck className="size-6" aria-hidden="true" />
      </span>
      <div className="flex flex-col gap-2">
        <h2 className="font-sans text-2xl font-medium tracking-tight">{t("sent.title")}</h2>
        <p className="text-base text-pretty text-muted-foreground [overflow-wrap:anywhere]">
          {duplicate ? t("sent.duplicate") : t("sent.body", { name })}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" className="h-10 rounded-full px-4" onClick={onAnother} autoFocus>{t("sent.another")}</Button>
        <Button type="button" variant="ghost" className="h-10 rounded-full px-4" asChild>
          <Link to="/">{t("sent.home")}</Link>
        </Button>
      </div>
    </div>
  )
}

/**
 * The Contact page's form: name, an email address or phone number, a topic and the message.
 * Checked here the way the server checks it (contact-rules.js), then sent with a reCAPTCHA
 * token when Google gave one; the server decides whether one is needed.
 * `initialTopic` is the topic a link asked for (/contact?topic=teams).
 */
export function ContactForm({ initialTopic }) {
  const { t } = useContactText()
  const [form, setForm] = useState(() => ({ ...EMPTY_FORM, topic: initialTopic || EMPTY_FORM.topic }))
  const [errors, setErrors] = useState({})
  const [failure, setFailure] = useState("")
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(null)
  const recaptchaRef = useRef(null)
  useRecaptchaScript()

  const set = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }))
    if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }))
  }
  const errorText = (field) => (errors[field] ? t(errors[field].key, errors[field].vars) : "")
  const describedBy = (field, ...more) => [errors[field] ? `${FIELD_IDS[field]}-error` : "", ...more].filter(Boolean).join(" ") || undefined
  const focusFirst = (problems) => {
    const first = Object.keys(FIELD_IDS).find((field) => problems[field])
    if (first) document.getElementById(FIELD_IDS[first])?.focus()
  }

  const submit = async (event) => {
    event.preventDefault()
    if (sending) return
    const checked = validateContact(form)
    if (checked.errors) {
      setErrors(checked.errors)
      setFailure("error.fields")
      focusFirst(checked.errors)
      return
    }
    setErrors({})
    setFailure("")
    setSending(true)
    try {
      // No token (Google's script blocked or still loading): the message is still sent, and
      // a server that requires the check answers that it is missing.
      const recaptchaToken = await (recaptchaRef.current?.getTokenAsync() ?? Promise.resolve(null))
      const answer = await siteContactApi.send(recaptchaToken ? { ...checked.payload, recaptchaToken } : checked.payload)
      setSent({ name: checked.payload.name, duplicate: Boolean(answer?.duplicate) })
    } catch (err) {
      const problem = failureOf(err)
      const fields = Object.fromEntries(problem.fields.map((field) => [field, { key: FIELD_ERROR_KEYS[field], vars: { min: MESSAGE_MIN } }]))
      setErrors(fields)
      setFailure(problem.key)
      focusFirst(fields)
      recaptchaRef.current?.reset()
    } finally {
      setSending(false)
    }
  }

  // Another message from the same person: who they are stays, the message starts empty.
  const another = () => {
    setForm((current) => ({ ...current, message: "", [HONEYPOT_FIELD]: "" }))
    setSent(null)
  }

  if (sent) return <SentPanel name={sent.name} duplicate={sent.duplicate} onAnother={another} />

  const used = messageText(form.message).length
  const max = MESSAGE_MAX.toLocaleString("en-US")

  return (
    <form onSubmit={submit} noValidate className="relative flex flex-col gap-6" aria-labelledby="contact-form-title">
      <h2 id="contact-form-title" className="font-sans text-2xl font-medium tracking-tight">{t("form.title")}</h2>

      {failure && (
        <Alert variant="destructive">
          <CircleAlert aria-hidden="true" />
          <AlertTitle>{t("error.title")}</AlertTitle>
          <AlertDescription>{t(failure)}</AlertDescription>
        </Alert>
      )}

      <FieldGroup>
        <Field data-invalid={errors.name ? true : undefined}>
          <FieldLabel htmlFor={FIELD_IDS.name}>{t("form.name")}</FieldLabel>
          <Input
            id={FIELD_IDS.name}
            name="name"
            autoComplete="name"
            maxLength={NAME_MAX}
            value={form.name}
            onChange={(event) => set("name", event.target.value)}
            placeholder={t("form.namePlaceholder")}
            aria-invalid={Boolean(errors.name)}
            aria-describedby={describedBy("name")}
            required
          />
          {errors.name && <FieldError id={`${FIELD_IDS.name}-error`}>{errorText("name")}</FieldError>}
        </Field>

        <Field data-invalid={errors.contact ? true : undefined}>
          <FieldLabel htmlFor={FIELD_IDS.contact}>{t("form.contact")}</FieldLabel>
          <Input
            id={FIELD_IDS.contact}
            name="contact"
            type="text"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={CONTACT_MAX}
            value={form.contact}
            onChange={(event) => set("contact", event.target.value)}
            placeholder={t("form.contactPlaceholder")}
            aria-invalid={Boolean(errors.contact)}
            aria-describedby={describedBy("contact", `${FIELD_IDS.contact}-hint`)}
            required
          />
          {errors.contact
            ? <FieldError id={`${FIELD_IDS.contact}-error`}>{errorText("contact")}</FieldError>
            : null}
          <FieldDescription id={`${FIELD_IDS.contact}-hint`}>{t("form.contactHint")}</FieldDescription>
        </Field>

        <Field data-invalid={errors.topic ? true : undefined}>
          <FieldLabel htmlFor={FIELD_IDS.topic}>{t("form.topic")}</FieldLabel>
          <Select value={form.topic} onValueChange={(value) => set("topic", value)}>
            <SelectTrigger id={FIELD_IDS.topic} className="w-full" aria-invalid={Boolean(errors.topic)} aria-describedby={describedBy("topic")}>
              <SelectValue placeholder={t("form.topicPlaceholder")} />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {TOPICS.map((topic) => <SelectItem key={topic} value={topic}>{t(`topic.${topic}`)}</SelectItem>)}
              </SelectGroup>
            </SelectContent>
          </Select>
          {errors.topic && <FieldError id={`${FIELD_IDS.topic}-error`}>{errorText("topic")}</FieldError>}
        </Field>

        <Field data-invalid={errors.message ? true : undefined}>
          <div className="flex items-baseline justify-between gap-3">
            <FieldLabel htmlFor={FIELD_IDS.message}>{t("form.message")}</FieldLabel>
            <span id={`${FIELD_IDS.message}-count`} className="text-xs text-muted-foreground tabular-nums">
              <span aria-hidden="true">{t("form.counter", { count: used.toLocaleString("en-US"), max })}</span>
              <span className="sr-only">{t("form.counterLabel", { count: used.toLocaleString("en-US"), max })}</span>
            </span>
          </div>
          <Textarea
            id={FIELD_IDS.message}
            name="message"
            rows={6}
            className="min-h-36"
            maxLength={MESSAGE_MAX}
            value={form.message}
            onChange={(event) => set("message", event.target.value)}
            placeholder={t("form.messagePlaceholder")}
            aria-invalid={Boolean(errors.message)}
            aria-describedby={describedBy("message", `${FIELD_IDS.message}-count`)}
            required
          />
          {errors.message && <FieldError id={`${FIELD_IDS.message}-error`}>{errorText("message")}</FieldError>}
        </Field>
      </FieldGroup>

      {/* Not for people: off screen, out of the tab order and hidden from screen readers. */}
      <div aria-hidden="true" className="pointer-events-none absolute top-0 -left-[9999px] size-px overflow-hidden opacity-0">
        <label htmlFor="contact-website">{t("form.honeypot")}</label>
        <input
          id="contact-website"
          name={HONEYPOT_FIELD}
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={form[HONEYPOT_FIELD]}
          onChange={(event) => set(HONEYPOT_FIELD, event.target.value)}
        />
      </div>

      <div className="flex flex-col gap-3">
        <Button type="submit" size="lg" className="h-11 w-full rounded-full sm:w-fit sm:px-6" disabled={sending} aria-busy={sending || undefined}>
          {sending ? <Spinner data-icon="inline-start" /> : <Send data-icon="inline-start" />}
          {sending ? t("form.sending") : t("form.submit")}
        </Button>
        <RecaptchaWidget ref={recaptchaRef} widgetKey="contact" />
        {RECAPTCHA_INVISIBLE && (
          <p className="text-xs text-pretty text-muted-foreground">
            {t("recaptcha.before")}{" "}
            <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer" className={NOTICE_LINK}>{t("recaptcha.privacy")}</a>{" "}
            {t("recaptcha.and")}{" "}
            <a href="https://policies.google.com/terms" target="_blank" rel="noreferrer" className={NOTICE_LINK}>{t("recaptcha.terms")}</a>{" "}
            {t("recaptcha.after")}
          </p>
        )}
      </div>
    </form>
  )
}
