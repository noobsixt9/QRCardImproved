import { useState } from "react"
import { CircleDot, Lock } from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { syncLiveProfile } from "@/data/draft-store"
import { usePrivateinfoText } from "@/i18n/use-privateinfo-text"
import { privateDetailsApi } from "@/services/saasApi"
import {
  dateOfBirthProblem, dayOf, GENDERS, MAX_AGE, MIN_AGE, nepalToday, NO_GENDER, yearsBefore,
} from "./private-details"

/**
 * "About You (Private)": an optional date of birth and gender. They are saved at once with
 * their own request and are no part of the draft or of publishing, because nothing public
 * changes: neither is ever shown on the card or the public profile.
 */
export function PrivateDetailsSection({ dateOfBirth, gender }) {
  const { t, toastOptions } = usePrivateinfoText()
  const [saved, setSaved] = useState(() => ({ day: dayOf(dateOfBirth), gender: GENDERS.includes(gender) ? gender : NO_GENDER }))
  const [form, setForm] = useState(saved)
  const [saving, setSaving] = useState(false)
  const [checked, setChecked] = useState(false)
  const [today] = useState(() => nepalToday())

  const dirty = form.day !== saved.day || form.gender !== saved.gender
  const problem = dateOfBirthProblem(form.day, today)
  const error = checked && problem ? t(problem, { min: MIN_AGE, max: MAX_AGE }) : ""

  const submit = async (event) => {
    event.preventDefault()
    setChecked(true)
    if (problem || saving) return
    setSaving(true)
    try {
      const profile = await privateDetailsApi.save({
        date_of_birth: form.day || null,
        gender: form.gender === NO_GENDER ? null : form.gender,
      })
      syncLiveProfile(profile)
      setSaved(form)
      setChecked(false)
      toast.success(t("saved"), toastOptions)
    } catch {
      toast.error(t("failed"), toastOptions)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card id="section-private" className={`${PANEL} scroll-mt-20`}>
      <CardHeader>
        <CardTitle className="text-base">{t("section.title")}</CardTitle>
        <CardDescription>{t("section.description")}</CardDescription>
        <CardAction>
          {dirty ? (
            <Badge variant="outline" className="gap-1.5">
              <CircleDot data-icon="inline-start" className="text-signal" />
              {t("section.unsaved")}
            </Badge>
          ) : (
            <Badge variant="secondary">
              <Lock data-icon="inline-start" />
              {t("section.badge")}
            </Badge>
          )}
        </CardAction>
      </CardHeader>
      <form onSubmit={submit} noValidate className="flex flex-col gap-5">
        <CardContent className="flex flex-col gap-5">
          <FieldGroup>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field data-invalid={error ? true : undefined}>
                <FieldLabel htmlFor="dp-private-dob">{t("dob.label")}</FieldLabel>
                <div className="flex gap-2">
                  <Input
                    id="dp-private-dob"
                    type="date"
                    className="h-10 min-w-0"
                    value={form.day}
                    min={yearsBefore(today, MAX_AGE + 1)}
                    max={today}
                    autoComplete="off"
                    onChange={(event) => setForm((current) => ({ ...current, day: event.target.value }))}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? "dp-private-dob-help" : undefined}
                  />
                  {form.day && (
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-10 shrink-0"
                      aria-label={t("dob.clearAria")}
                      onClick={() => setForm((current) => ({ ...current, day: "" }))}
                    >
                      {t("dob.clear")}
                    </Button>
                  )}
                </div>
                {error && <FieldError id="dp-private-dob-help">{error}</FieldError>}
              </Field>

              <Field>
                <FieldLabel htmlFor="dp-private-gender">{t("gender.label")}</FieldLabel>
                <Select value={form.gender} onValueChange={(value) => setForm((current) => ({ ...current, gender: value }))}>
                  <SelectTrigger id="dp-private-gender" className="h-10 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value={NO_GENDER}>{t("gender.none")}</SelectItem>
                      {GENDERS.map((value) => <SelectItem key={value} value={value}>{t(`gender.${value}`)}</SelectItem>)}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </div>
          </FieldGroup>
        </CardContent>
        <CardFooter className="flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-end">
          <Button type="submit" className="h-9 shrink-0 rounded-full px-4" disabled={saving || !dirty}>
            {saving && <Spinner data-icon="inline-start" />}
            {saving ? t("saving") : t("save")}
          </Button>
        </CardFooter>
      </form>
    </Card>
  )
}
