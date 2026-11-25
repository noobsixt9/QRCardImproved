import { Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { useProfileText } from "@/i18n/use-profile-text"
import { MAX_PROJECTS, withHttps } from "./profile-extras"

/** Up to eight projects: title, link and a short description. `errors` is keyed by row index. */
export function ProjectsEditor({ projects, errors = {}, onChange }) {
  const { t } = useProfileText()
  const full = projects.length >= MAX_PROJECTS
  const setProject = (index, patch) => onChange(projects.map((p, i) => (i === index ? { ...p, ...patch } : p)))
  const add = () => { if (!full) onChange([...projects, { title: "", url: "", description: "" }]) }
  const remove = (index) => onChange(projects.filter((_, i) => i !== index))

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-medium">{t("projects.title")}</h3>
        <p className="text-sm text-pretty text-muted-foreground">{t("projects.help", { max: MAX_PROJECTS })}</p>
      </div>

      {projects.length > 0 && (
        <ul className="flex flex-col gap-3">
          {projects.map((project, index) => {
            const error = errors[index] || {}
            const n = index + 1
            return (
              <li key={index} className="flex flex-col gap-3 rounded-xl border p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-muted-foreground">{t("projects.item", { n })}</span>
                  <Button type="button" variant="ghost" size="sm" onClick={() => remove(index)} aria-label={t("projects.removeAria", { n })}>
                    <Trash2 data-icon="inline-start" />
                    {t("upload.remove")}
                  </Button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field data-invalid={error.title ? true : undefined}>
                    <FieldLabel htmlFor={`dp-project-title-${index}`}>{t("projects.fieldTitle")}</FieldLabel>
                    <Input
                      id={`dp-project-title-${index}`}
                      type="text"
                      className="h-10"
                      value={project.title}
                      onChange={(e) => setProject(index, { title: e.target.value })}
                      placeholder="Trekking Permit App"
                      maxLength={100}
                      aria-invalid={error.title ? true : undefined}
                    />
                    {error.title && <FieldError>{error.title}</FieldError>}
                  </Field>
                  <Field data-invalid={error.url ? true : undefined}>
                    <FieldLabel htmlFor={`dp-project-url-${index}`}>{t("projects.link")}</FieldLabel>
                    <Input
                      id={`dp-project-url-${index}`}
                      type="text"
                      inputMode="url"
                      className="h-10"
                      value={project.url}
                      onChange={(e) => setProject(index, { url: e.target.value })}
                      onBlur={(e) => setProject(index, { url: withHttps(e.target.value) })}
                      placeholder="https://github.com/aarav/permit-app"
                      maxLength={500}
                      aria-invalid={error.url ? true : undefined}
                    />
                    {error.url && <FieldError>{error.url}</FieldError>}
                  </Field>
                  <Field className="sm:col-span-2">
                    <FieldLabel htmlFor={`dp-project-description-${index}`}>{t("projects.description")}</FieldLabel>
                    <Textarea
                      id={`dp-project-description-${index}`}
                      rows={2}
                      value={project.description}
                      onChange={(e) => setProject(index, { description: e.target.value })}
                      placeholder={t("projects.descriptionPlaceholder")}
                      maxLength={300}
                    />
                  </Field>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" className="h-9 rounded-full px-4" onClick={add} disabled={full}>
          <Plus data-icon="inline-start" />
          {t("projects.add")}
        </Button>
        <p className="text-sm text-muted-foreground tabular-nums">
          {t(full ? "projects.countFull" : "projects.count", { count: projects.length, max: MAX_PROJECTS })}
        </p>
      </div>
    </div>
  )
}
