import { useState } from "react"
import { toast } from "sonner"
import { EditorSection } from "@/components/app/account/editor-section"
import { Field, FieldError, FieldGroup, FieldLabel, FieldSeparator } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useProfileText } from "@/i18n/use-profile-text"
import { CvField } from "./cv-field"
import { cleanStudent, validateStudent } from "./profile-extras"
import { ProjectsEditor } from "./projects-editor"
import { SkillsField } from "./skills-field"
import { useProfileSave } from "./use-profile-save"

/** Institution, program, skills, projects and CV. Shown while the profile type is Student. */
export function StudentSection({ value, dirty, pending, typeSaved, onChange, onSaved, cvUrl, onCvChange }) {
  const { t } = useProfileText()
  const { saving, save } = useProfileSave()
  const [checked, setChecked] = useState(false)
  const errors = checked ? validateStudent(value, t) : {}
  const set = (patch) => onChange({ ...value, ...patch })

  const submit = async (e) => {
    e.preventDefault()
    setChecked(true)
    if (Object.keys(validateStudent(value)).length) {
      toast.error(t("section.needsFixing"))
      return
    }
    const clean = cleanStudent(value)
    const ok = await save(
      { student: clean },
      { message: t("student.saved"), stored: (p) => Boolean(p.student) && typeof p.student === "object" },
    )
    if (ok) { onSaved(clean); setChecked(false) }
  }

  const problems = Object.keys(errors).length > 0

  return (
    <EditorSection
      id="section-student"
      title={t("student.title")}
      description={t("student.description")}
      dirty={dirty}
      pending={pending}
      saving={saving}
      note={
        problems
          ? t("section.fixFields")
          : !typeSaved
            ? t("section.typeNotSaved")
            : undefined
      }
      onSubmit={submit}
    >
      <FieldGroup>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field className="sm:col-span-2">
            <FieldLabel htmlFor="dp-institution">{t("student.institution")}</FieldLabel>
            <Input
              id="dp-institution"
              type="text"
              className="h-10"
              value={value.institution}
              onChange={(e) => set({ institution: e.target.value })}
              placeholder="Kathmandu University"
              maxLength={120}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="dp-program">{t("student.program")}</FieldLabel>
            <Input
              id="dp-program"
              type="text"
              className="h-10"
              value={value.program}
              onChange={(e) => set({ program: e.target.value })}
              placeholder="Bachelor of Design"
              maxLength={120}
            />
          </Field>
          <Field data-invalid={errors.graduation_year ? true : undefined}>
            <FieldLabel htmlFor="dp-graduation-year">{t("student.graduationYear")}</FieldLabel>
            <Input
              id="dp-graduation-year"
              type="text"
              inputMode="numeric"
              className="h-10"
              value={value.graduation_year}
              onChange={(e) => set({ graduation_year: e.target.value.replace(/\D/g, "").slice(0, 4) })}
              placeholder="2027"
              aria-invalid={errors.graduation_year ? true : undefined}
            />
            {errors.graduation_year && <FieldError>{errors.graduation_year}</FieldError>}
          </Field>
        </div>

        <SkillsField skills={value.skills} onChange={(skills) => set({ skills })} />

        <FieldSeparator />

        <ProjectsEditor projects={value.projects} errors={errors.projects} onChange={(projects) => set({ projects })} />

        <FieldSeparator />

        <CvField url={cvUrl} onUrlChange={onCvChange} />
      </FieldGroup>
    </EditorSection>
  )
}
