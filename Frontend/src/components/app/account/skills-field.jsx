import { useState } from "react"
import { Plus, X } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useProfileText } from "@/i18n/use-profile-text"
import { addSkill, MAX_SKILL_LENGTH, MAX_SKILLS } from "./profile-extras"

/** Skills as removable chips, with a box to add one at a time. */
export function SkillsField({ skills, onChange }) {
  const { t } = useProfileText()
  const [draft, setDraft] = useState("")
  const [error, setError] = useState("")
  const full = skills.length >= MAX_SKILLS

  const add = () => {
    const result = addSkill(skills, draft, t)
    setError(result.error)
    if (result.error) return
    if (result.skills !== skills) onChange(result.skills)
    setDraft("")
  }

  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor="dp-skill">{t("skills.label")}</FieldLabel>
      {skills.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={t("skills.listAria")}>
          {skills.map((skill) => (
            <li key={skill} className="max-w-full">
              <Badge variant="secondary" className="h-7 max-w-full gap-1 pr-1 pl-2.5">
                <span className="truncate">{skill}</span>
                <button
                  type="button"
                  className="flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                  onClick={() => onChange(skills.filter((s) => s !== skill))}
                  aria-label={t("skills.removeAria", { skill })}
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
          id="dp-skill"
          type="text"
          className="h-10 min-w-0 flex-1"
          value={draft}
          onChange={(e) => { setDraft(e.target.value); if (error) setError("") }}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add() } }}
          placeholder="Figma"
          maxLength={MAX_SKILL_LENGTH}
          disabled={full}
          aria-invalid={error ? true : undefined}
        />
        <Button type="button" variant="outline" className="h-10 shrink-0 rounded-full px-4" onClick={add} disabled={full || !draft.trim()}>
          <Plus data-icon="inline-start" />
          {t("skills.add")}
        </Button>
      </div>
      {error
        ? <FieldError>{error}</FieldError>
        : (
          <FieldDescription className="tabular-nums">
            {t(full ? "skills.countFull" : "skills.count", { count: skills.length, max: MAX_SKILLS })}
          </FieldDescription>
        )}
    </Field>
  )
}
