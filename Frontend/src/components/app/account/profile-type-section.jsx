import { GraduationCap, Store, User } from "lucide-react"
import { EditorSection } from "@/components/app/account/editor-section"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useProfileText } from "@/i18n/use-profile-text"
import { cn } from "@/lib/utils"
import { useProfileSave } from "./use-profile-save"

const TYPES = [
  { value: "PERSONAL", labelKey: "type.personal", icon: User },
  { value: "BUSINESS", labelKey: "type.business", icon: Store, addsKey: "type.business.adds" },
  { value: "STUDENT", labelKey: "type.student", icon: GraduationCap, addsKey: "type.student.adds" },
]

/** Personal, Business or Student: decides which extra block the public page shows. */
export function ProfileTypeSection({ value, dirty, pending, onChange, onSaved }) {
  const { t } = useProfileText()
  const { saving, save } = useProfileSave()

  const submit = async (e) => {
    e.preventDefault()
    const ok = await save(
      { profile_type: value },
      { message: t("type.saved"), stored: (p) => p.profile_type === value },
    )
    if (ok) onSaved(value)
  }

  return (
    <EditorSection
      id="section-profile-type"
      title={t("type.title")}
      description={t("type.description")}
      dirty={dirty}
      pending={pending}
      saving={saving}
      onSubmit={submit}
    >
      <FieldGroup>
        <Field>
          <FieldLabel id="dp-profile-type-label">{t("type.label")}</FieldLabel>
          <ToggleGroup
            type="single"
            variant="outline"
            aria-labelledby="dp-profile-type-label"
            value={value}
            onValueChange={(next) => next && onChange(next)}
            className="w-full"
          >
            {TYPES.map(({ value: type, labelKey, icon: Icon }) => (
              <ToggleGroupItem key={type} value={type} className="min-w-0 flex-1">
                <Icon data-icon="inline-start" />
                {t(labelKey)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Field>

        <ul className="flex flex-col gap-2 text-sm">
          {TYPES.filter((type) => type.addsKey).map(({ value: type, labelKey, addsKey }) => (
            <li
              key={type}
              className={cn("flex flex-col gap-0.5 rounded-xl border px-3 py-2.5 sm:flex-row sm:gap-3", type === value ? "bg-muted/60" : "border-transparent")}
            >
              <span className="shrink-0 font-medium sm:w-20">{t(labelKey)}</span>
              <span className="text-pretty text-muted-foreground">{t(addsKey)}</span>
            </li>
          ))}
        </ul>
      </FieldGroup>
    </EditorSection>
  )
}
