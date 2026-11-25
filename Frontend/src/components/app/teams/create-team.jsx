import { useState } from "react"
import { Building2, Mail, Palette, Plus, PowerOff } from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldTitle } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useIdcheckText } from "@/i18n/use-idcheck-text"
import { useTeamsErrorText, useTeamsText } from "@/i18n/use-teams-text"
import { cn } from "@/lib/utils"
import { teamsApi } from "@/services/saasApi"
import { BRAND_COLORS } from "./team-utils"

const REASONS = [
  { icon: Palette, title: "why.brandTitle", body: "why.brandBody" },
  { icon: Mail, title: "why.consentTitle", body: "why.consentBody" },
  { icon: PowerOff, title: "why.offTitle", body: "why.offBody" },
]

/** A row of colour swatches; `onChange(hex)`. */
export function ColourSwatches({ value, onChange, labelledBy, disabled = false }) {
  const { t } = useTeamsText()
  return (
    <div role="group" aria-labelledby={labelledBy} className="flex flex-wrap gap-2">
      {BRAND_COLORS.map((hex) => (
        <button
          key={hex}
          type="button"
          disabled={disabled}
          onClick={() => onChange(hex)}
          aria-label={t("create.selectColour", { colour: hex })}
          aria-pressed={value === hex}
          className={cn(
            "size-8 rounded-full ring-2 ring-offset-2 ring-offset-card transition-transform hover:scale-105 disabled:opacity-60",
            value === hex ? "ring-foreground" : "ring-transparent",
          )}
          style={{ backgroundColor: hex }}
        />
      ))}
    </div>
  )
}

/** Shown to someone who is in no team: the form that makes them a team owner. `onCreated(team)`. */
export function CreateTeam({ onCreated }) {
  const { t } = useTeamsText()
  const errorText = useTeamsErrorText()
  const [name, setName] = useState("")
  const [colour, setColour] = useState(BRAND_COLORS[0])
  // A company with staff or a school with students: the wording of IDs (the `idcheck` text).
  const [kind, setKind] = useState("BUSINESS")
  const { t: idText } = useIdcheckText()
  const [creating, setCreating] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    if (name.trim().length < 2) {
      toast.error(t("create.nameTooShort"))
      return
    }
    try {
      setCreating(true)
      const created = await teamsApi.create({ name: name.trim(), brand_color: colour, kind })
      toast.success(t("create.done", { team: created.name }))
      onCreated(created)
    } catch (err) {
      toast.error(errorText(err, "create.failed"))
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <Card className={PANEL}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Building2 className="size-5 text-signal" aria-hidden="true" />
            {t("create.title")}
          </CardTitle>
          <CardDescription>{t("create.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form id="create-team-form" onSubmit={submit}>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="team-name">{t("create.name")}</FieldLabel>
                <Input id="team-name" placeholder={t("create.namePlaceholder")} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} required />
                <FieldDescription>{t("create.nameHelp")}</FieldDescription>
              </Field>
              <Field>
                <FieldTitle id="team-kind">{idText("create.kind")}</FieldTitle>
                <ToggleGroup type="single" variant="outline" aria-labelledby="team-kind" value={kind} onValueChange={(next) => next && setKind(next)} className="flex-wrap justify-start">
                  <ToggleGroupItem value="BUSINESS" className="px-3">{idText("kind.BUSINESS")}</ToggleGroupItem>
                  <ToggleGroupItem value="SCHOOL" className="px-3">{idText("kind.SCHOOL")}</ToggleGroupItem>
                </ToggleGroup>
              </Field>
              <Field>
                <FieldTitle id="team-colour">{t("create.colour")}</FieldTitle>
                <ColourSwatches value={colour} onChange={setColour} labelledBy="team-colour" />
              </Field>
            </FieldGroup>
          </form>
        </CardContent>
        <CardFooter>
          <Button type="submit" form="create-team-form" className="rounded-full px-6" disabled={creating}>
            <Plus data-icon="inline-start" />
            {creating ? t("create.submitting") : t("create.submit")}
          </Button>
        </CardFooter>
      </Card>

      <Card className={PANEL}>
        <CardHeader>
          <CardTitle className="text-base">{t("why.title")}</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col gap-3.5 text-sm">
            {REASONS.map((item) => (
              <li key={item.title} className="flex items-start gap-3">
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-signal">
                  <item.icon className="size-4" aria-hidden="true" />
                </span>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <p className="font-medium">{t(item.title)}</p>
                  <p className="text-xs text-pretty text-muted-foreground">{t(item.body)}</p>
                </div>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  )
}
