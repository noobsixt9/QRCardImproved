import { useState } from "react"
import { Plus, X } from "lucide-react"
import { MAX_SERVICE_LENGTH, MAX_SERVICES, MAX_SETTING_NOTE } from "@/components/app/public/appointment-utils"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel, FieldSeparator } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { useFormsText } from "@/i18n/use-forms-text"
import { useRequestsText } from "@/i18n/use-requests-text"

/** The services a visitor can pick from, as removable chips with a box to add one at a time. */
function ServicesField({ services, onChange }) {
  const { t } = useRequestsText()
  const [draft, setDraft] = useState("")
  const [error, setError] = useState("")
  const full = services.length >= MAX_SERVICES

  const add = () => {
    const name = draft.trim().replace(/\s+/g, " ")
    if (!name) return
    if (services.some((s) => s.toLowerCase() === name.toLowerCase())) {
      setError(t("settings.serviceDuplicate"))
      return
    }
    onChange([...services, name.slice(0, MAX_SERVICE_LENGTH)])
    setDraft("")
  }

  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor="dp-appt-service">{t("settings.servicesLabel")}</FieldLabel>
      {services.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={t("settings.servicesAria")}>
          {services.map((service) => (
            <li key={service} className="max-w-full">
              <Badge variant="secondary" className="h-7 max-w-full gap-1 pr-1 pl-2.5">
                <span className="truncate">{service}</span>
                <button
                  type="button"
                  className="flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                  onClick={() => onChange(services.filter((s) => s !== service))}
                  aria-label={t("settings.serviceRemoveAria", { service })}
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
          id="dp-appt-service"
          type="text"
          className="h-10 min-w-0 flex-1"
          value={draft}
          onChange={(e) => { setDraft(e.target.value); if (error) setError("") }}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add() } }}
          placeholder={t("settings.servicePlaceholder")}
          maxLength={MAX_SERVICE_LENGTH}
          disabled={full}
          aria-invalid={error ? true : undefined}
        />
        <Button type="button" variant="outline" className="h-10 shrink-0 rounded-full px-4" onClick={add} disabled={full || !draft.trim()}>
          <Plus data-icon="inline-start" />
          {t("settings.serviceAdd")}
        </Button>
      </div>
      {error
        ? <FieldError>{error}</FieldError>
        : (
          <FieldDescription className="tabular-nums">
            {t(full ? "settings.servicesFull" : "settings.servicesHelp", { count: services.length, max: MAX_SERVICES })}
          </FieldDescription>
        )}
    </Field>
  )
}

/**
 * The two "customers can reach you" settings of a business profile: appointment requests
 * (switch, services to pick from, a short note) and private feedback (switch). `value` is
 * the business object from the editor; `onChange(patch)` merges into it. Like every other
 * business field, a change is saved to the draft and goes live on publish.
 */
export function RequestsSettings({ value, onChange }) {
  const { t, containerProps } = useRequestsText()
  const { t: tf } = useFormsText()
  const appointments = value.appointments
  const setAppointments = (patch) => onChange({ appointments: { ...appointments, ...patch } })

  return (
    <div className="flex flex-col gap-5" {...containerProps()}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-medium">{t("settings.title")}</h3>
          <p className="text-sm text-pretty text-muted-foreground">{t("settings.help")}</p>
        </div>

        <Field orientation="horizontal">
          <FieldContent>
            <FieldLabel htmlFor="dp-appt-enabled">{t("settings.appointmentsLabel")}</FieldLabel>
            <FieldDescription>{t("settings.appointmentsHelp")}</FieldDescription>
          </FieldContent>
          <Switch id="dp-appt-enabled" checked={appointments.enabled} onCheckedChange={(enabled) => setAppointments({ enabled })} />
        </Field>

        {appointments.enabled && (
          <>
            <ServicesField services={appointments.services} onChange={(services) => setAppointments({ services })} />
            <Field>
              <FieldLabel htmlFor="dp-appt-note">{t("settings.noteLabel")}</FieldLabel>
              <Input
                id="dp-appt-note"
                type="text"
                className="h-10"
                value={appointments.note}
                onChange={(e) => setAppointments({ note: e.target.value })}
                placeholder={t("settings.notePlaceholder")}
                maxLength={MAX_SETTING_NOTE}
              />
              <FieldDescription>{t("settings.noteHelp")}</FieldDescription>
            </Field>
          </>
        )}
      </div>

      <FieldSeparator />

      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor="dp-feedback-enabled">{t("settings.feedbackLabel")}</FieldLabel>
          <FieldDescription>{t("settings.feedbackHelp")}</FieldDescription>
        </FieldContent>
        <Switch id="dp-feedback-enabled" checked={value.feedback_enabled} onCheckedChange={(feedback_enabled) => onChange({ feedback_enabled })} />
      </Field>

      {/* Testimonials: feedback a customer allowed to be shown, which the owner then shows from the Requests page. */}
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor="dp-testimonials-enabled">{tf("settings.testimonialsLabel")}</FieldLabel>
          <FieldDescription>{tf("settings.testimonialsHelp")}</FieldDescription>
        </FieldContent>
        <Switch
          id="dp-testimonials-enabled"
          checked={value.testimonials_enabled}
          onCheckedChange={(testimonials_enabled) => onChange({ testimonials_enabled })}
        />
      </Field>

      {value.testimonials_enabled && (
        <Field orientation="horizontal">
          <FieldContent>
            <FieldLabel htmlFor="dp-testimonials-average">{tf("settings.averageLabel")}</FieldLabel>
            <FieldDescription>{tf("settings.averageHelp")}</FieldDescription>
          </FieldContent>
          <Switch
            id="dp-testimonials-average"
            checked={value.testimonials_average}
            onCheckedChange={(testimonials_average) => onChange({ testimonials_average })}
          />
        </Field>
      )}
    </div>
  )
}
