import { useState } from "react"
import { CalendarPlus, CircleCheck, TriangleAlert } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { useRequestsErrorText, useRequestsText } from "@/i18n/use-requests-text"
import { requestsApi } from "@/services/saasApi"
import { AppointmentStatus } from "./appointment-status"
import {
  MAX_DAYS_AHEAD, MAX_REQUEST_NOTE, addDays, hoursWarning, isEmail, isLiveRequest, isPhone, nepalDateKey,
  readAppointmentSettings, timeProblem, toNepalIso,
} from "./appointment-utils"
import { isOpenNow, normalizeHours, visitorIsOnNepalTime } from "./helpers"
import { useAppointment } from "./use-appointment"

const EMPTY = { name: "", phone: "", email: "", service: "", date: "", time: "", note: "" }

function validate(form, services, t) {
  const errors = {}
  if (!form.name.trim()) errors.name = t("form.errorName")
  else if (form.name.trim().length > 80) errors.name = t("form.errorNameLong")
  if (!form.phone.trim()) errors.phone = t("form.errorPhone")
  else if (!isPhone(form.phone)) errors.phone = t("form.errorPhoneInvalid")
  if (form.email.trim() && !isEmail(form.email)) errors.email = t("form.errorEmail")
  if (services.length > 0 && !services.includes(form.service)) errors.service = t("form.errorService")
  const problem = timeProblem(form.date, form.time)
  if (problem) errors.when = t(`form.errorTime.${problem}`, { days: MAX_DAYS_AHEAD })
  if (form.note.trim().length > MAX_REQUEST_NOTE) errors.note = t("form.errorNoteLong", { max: MAX_REQUEST_NOTE })
  return errors
}

/* Mounted only while the dialog is open, so every opening starts from a clean form. */
function RequestForm({ username, ownerName, services, hours, sent, onSent, onAnswer, onClose }) {
  const { t, isNepali, toastOptions } = useRequestsText()
  const errorText = useRequestsErrorText()
  const labelClass = isNepali ? "leading-snug" : undefined
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState("")
  const [sending, setSending] = useState(false)
  const [today] = useState(() => nepalDateKey())

  const set = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }))
    setErrors((current) => ({ ...current, [key === "date" || key === "time" ? "when" : key]: undefined }))
    setFormError("")
  }
  const change = (key) => (e) => set(key, e.target.value)

  // Asking for a time outside the opening hours is allowed; the visitor is only told.
  const warning = errors.when ? "" : hoursWarning(normalizeHours(hours), form.date, form.time, isOpenNow)

  const submit = async (e) => {
    e.preventDefault()
    const found = validate(form, services, t)
    setErrors(found)
    if (Object.keys(found).length > 0) return
    try {
      setSending(true)
      const result = await requestsApi.submitAppointment(username, {
        name: form.name.trim(),
        phone: form.phone.trim(),
        preferred_at: toNepalIso(form.date, form.time),
        ...(form.email.trim() ? { email: form.email.trim() } : {}),
        ...(services.length > 0 ? { service: form.service } : {}),
        ...(form.note.trim() ? { note: form.note.trim() } : {}),
      })
      onSent(result?.token || "", result)
      toast.success(t("form.sentToast"), toastOptions)
    } catch (err) {
      setFormError(errorText(err, "form.failed"))
    } finally {
      setSending(false)
    }
  }

  if (sent) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-col items-center gap-2 pt-2 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-primary/15 text-signal">
            <CircleCheck className="size-6" aria-hidden="true" />
          </span>
          <p className="text-base font-medium">{t("form.sentTitle")}</p>
          <p className="max-w-xs text-sm text-pretty text-muted-foreground">{t("form.sentBody", { name: ownerName })}</p>
        </div>
        <AppointmentStatus request={sent} ownerName={ownerName} onAnswer={onAnswer} />
        <DialogFooter>
          <Button className="rounded-full px-5" onClick={onClose}>{t("form.done")}</Button>
        </DialogFooter>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <FieldGroup>
        <Field data-invalid={errors.name ? true : undefined}>
          <FieldLabel htmlFor="ap-name" className={labelClass}>{t("form.name")}</FieldLabel>
          <Input id="ap-name" autoComplete="name" maxLength={80} value={form.name} aria-invalid={Boolean(errors.name)} onChange={change("name")} />
          {errors.name && <FieldError>{errors.name}</FieldError>}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field data-invalid={errors.phone ? true : undefined}>
            <FieldLabel htmlFor="ap-phone" className={labelClass}>{t("form.phone")}</FieldLabel>
            <Input
              id="ap-phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="98XXXXXXXX"
              maxLength={30}
              value={form.phone}
              aria-invalid={Boolean(errors.phone)}
              onChange={change("phone")}
            />
            {errors.phone && <FieldError>{errors.phone}</FieldError>}
          </Field>
          <Field data-invalid={errors.email ? true : undefined}>
            <FieldLabel htmlFor="ap-email" className={labelClass}>{t("form.email")}</FieldLabel>
            <Input
              id="ap-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              maxLength={120}
              value={form.email}
              aria-invalid={Boolean(errors.email)}
              onChange={change("email")}
            />
            {errors.email
              ? <FieldError>{errors.email}</FieldError>
              : <FieldDescription>{t("form.emailHelp")}</FieldDescription>}
          </Field>
        </div>
        {services.length > 0 && (
          <Field data-invalid={errors.service ? true : undefined}>
            <FieldLabel htmlFor="ap-service" className={labelClass}>{t("form.service")}</FieldLabel>
            <Select value={form.service} onValueChange={(value) => set("service", value)}>
              <SelectTrigger id="ap-service" className="w-full" aria-invalid={Boolean(errors.service)}>
                <SelectValue placeholder={t("form.servicePlaceholder")} />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {services.map((service) => <SelectItem key={service} value={service}>{service}</SelectItem>)}
                </SelectGroup>
              </SelectContent>
            </Select>
            {errors.service && <FieldError>{errors.service}</FieldError>}
          </Field>
        )}
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-4">
            <Field data-invalid={errors.when ? true : undefined}>
              <FieldLabel htmlFor="ap-date" className={labelClass}>{t("form.date")}</FieldLabel>
              <Input
                id="ap-date"
                type="date"
                min={today}
                max={addDays(today, MAX_DAYS_AHEAD)}
                value={form.date}
                aria-invalid={Boolean(errors.when)}
                aria-describedby="ap-when-help"
                onChange={change("date")}
              />
            </Field>
            <Field data-invalid={errors.when ? true : undefined}>
              <FieldLabel htmlFor="ap-time" className={labelClass}>{t("form.time")}</FieldLabel>
              <Input
                id="ap-time"
                type="time"
                step={300}
                value={form.time}
                aria-invalid={Boolean(errors.when)}
                aria-describedby="ap-when-help"
                onChange={change("time")}
              />
            </Field>
          </div>
          <div id="ap-when-help">
            {errors.when
              ? <FieldError>{errors.when}</FieldError>
              : <FieldDescription>{t(visitorIsOnNepalTime() ? "form.whenHelp" : "form.whenHelpAbroad", { days: MAX_DAYS_AHEAD })}</FieldDescription>}
          </div>
          {warning && (
            <Alert>
              <TriangleAlert />
              <AlertDescription>{t(`form.warning.${warning}`, { name: ownerName })}</AlertDescription>
            </Alert>
          )}
        </div>
        <Field data-invalid={errors.note ? true : undefined}>
          <FieldLabel htmlFor="ap-note" className={labelClass}>{t("form.note")}</FieldLabel>
          <Textarea id="ap-note" rows={2} value={form.note} aria-invalid={Boolean(errors.note)} onChange={change("note")} />
          {errors.note && <FieldError>{errors.note}</FieldError>}
        </Field>
        {formError && <FieldError>{formError}</FieldError>}
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="outline" className="rounded-full" onClick={onClose}>{t("form.cancel")}</Button>
        <Button type="submit" className="rounded-full px-5" disabled={sending}>
          {sending ? t("form.sending") : t("form.send")}
        </Button>
      </DialogFooter>
    </form>
  )
}

/**
 * "Request Appointment" on a business profile: the button, the form behind it, and the
 * state of the request this visitor already sent (remembered in their browser). Renders
 * nothing unless the business switched appointment requests on. It is a request, not a
 * booking, until the business confirms; the wording says so throughout.
 */
export function AppointmentRequest({ username, business, ownerName, tone = {}, preview = false }) {
  const { t, isNepali, containerProps } = useRequestsText()
  const settings = readAppointmentSettings(business)
  const { request, remember, answer } = useAppointment(username, settings.enabled && !preview)
  const [open, setOpen] = useState(false)
  // Set once a request was sent from the open dialog, so the dialog shows its state until closed.
  const [justSent, setJustSent] = useState(false)

  if (!settings.enabled) return null

  const live = isLiveRequest(request)
  const close = (next) => {
    setOpen(next)
    if (!next) setJustSent(false)
  }

  return (
    <section className="flex flex-col gap-3" aria-label={t("public.appointmentAria")} {...containerProps()}>
      {request && <AppointmentStatus request={request} ownerName={ownerName} tone={tone} onAnswer={answer} />}
      {!live && (
        <Button
          type="button"
          variant="secondary"
          size="lg"
          className="h-11 rounded-full"
          style={tone.secondaryButton}
          onClick={() => setOpen(true)}
          disabled={preview}
          title={preview ? t("public.previewOff") : undefined}
        >
          <CalendarPlus data-icon="inline-start" />
          {t(request ? "public.requestAnother" : "public.requestAppointment")}
        </Button>
      )}
      {settings.note && (
        <p className="text-center text-xs text-pretty break-words text-muted-foreground" style={tone.muted}>{settings.note}</p>
      )}

      <Dialog open={open && !preview} onOpenChange={close}>
        <DialogContent className="max-h-[92svh] overflow-y-auto font-sans sm:max-w-md" {...containerProps()}>
          <DialogHeader>
            <DialogTitle className={isNepali ? "leading-snug" : undefined}>{t("form.title")}</DialogTitle>
            <DialogDescription>{t("form.description", { name: ownerName })}</DialogDescription>
          </DialogHeader>
          <RequestForm
            username={username}
            ownerName={ownerName}
            services={settings.services}
            hours={business?.hours}
            sent={justSent ? request : null}
            onSent={(token, result) => { remember(token, result); setJustSent(true) }}
            onAnswer={answer}
            onClose={() => close(false)}
          />
        </DialogContent>
      </Dialog>
    </section>
  )
}
