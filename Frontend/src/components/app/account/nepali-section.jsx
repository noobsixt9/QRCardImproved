import { useState } from "react"
import { toast } from "sonner"
import { EditorSection } from "@/components/app/account/editor-section"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useProfileText } from "@/i18n/use-profile-text"
import { cleanNe, NE_FONT, validateNe } from "./profile-extras"
import { useProfileSave } from "./use-profile-save"

const FIELDS = [
  { key: "fullName", id: "dp-full-name-ne", labelKey: "ne.fullName", placeholder: "आरव श्रेष्ठ" },
  { key: "jobTitle", id: "dp-job-title-ne", labelKey: "ne.jobTitle", placeholder: "प्रोडक्ट डिजाइनर" },
  { key: "company", id: "dp-company-ne", labelKey: "ne.company", placeholder: "क्यूआरकार्ड नेपाल", wide: true },
]

/** Optional Devanagari name, job title and company. */
export function NepaliSection({ value, dirty, pending, onChange, onSaved }) {
  const { t } = useProfileText()
  const { saving, save } = useProfileSave()
  const [checked, setChecked] = useState(false)
  const errors = checked ? validateNe(value, t) : {}

  const submit = async (e) => {
    e.preventDefault()
    setChecked(true)
    if (Object.keys(validateNe(value)).length) {
      toast.error(t("section.needsFixing"))
      return
    }
    const clean = cleanNe(value)
    const ok = await save(
      { full_name_ne: clean.fullName, job_title_ne: clean.jobTitle, company_ne: clean.company },
      {
        message: t("ne.saved"),
        stored: (p) =>
          (!clean.fullName || Boolean(p.full_name_ne)) &&
          (!clean.jobTitle || Boolean(p.job_title_ne)) &&
          (!clean.company || Boolean(p.company_ne)),
      },
    )
    if (ok) { onSaved(clean); setChecked(false) }
  }

  return (
    <EditorSection
      id="section-nepali"
      title={t("ne.title")}
      description={t("ne.description")}
      dirty={dirty}
      pending={pending}
      saving={saving}
      onSubmit={submit}
    >
      <FieldGroup>
        <div className="grid gap-5 sm:grid-cols-2">
          {FIELDS.map(({ key, id, labelKey, placeholder, wide }) => (
            <Field key={key} className={wide ? "sm:col-span-2" : undefined} data-invalid={errors[key] ? true : undefined}>
              <FieldLabel htmlFor={id}>{t(labelKey)}</FieldLabel>
              <Input
                id={id}
                type="text"
                lang="ne"
                className="h-10"
                style={NE_FONT}
                value={value[key]}
                onChange={(e) => onChange({ ...value, [key]: e.target.value })}
                placeholder={placeholder}
                maxLength={100}
                aria-invalid={errors[key] ? true : undefined}
              />
              {errors[key] && <FieldError>{errors[key]}</FieldError>}
            </Field>
          ))}
        </div>
      </FieldGroup>
    </EditorSection>
  )
}
