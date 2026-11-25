import { ArrowUpRight, FileDown, FolderGit2, GraduationCap, Sparkles } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { usePublicText } from "@/i18n/use-public-text"
import { clean, resolveUploadUrl, safeHttpUrl } from "./helpers"
import { SectionHeading } from "./section-heading"

const PANEL = "flex flex-col divide-y overflow-hidden rounded-2xl border bg-background"

/** Education, skills, projects and CV for a student profile. */
export function StudentSection({ student, cvUrl, tone }) {
  const { t } = usePublicText()
  const education = [
    { key: "institution", label: t("student.institution"), value: clean(student.institution) },
    { key: "program", label: t("student.program"), value: clean(student.program) },
    { key: "graduation-year", label: t("student.graduationYear"), value: clean(student.graduation_year) },
  ].filter((row) => row.value)
  const skills = (Array.isArray(student.skills) ? student.skills : []).map(clean).filter(Boolean)
  const projects = (Array.isArray(student.projects) ? student.projects : [])
    .map((p) => ({ title: clean(p?.title), description: clean(p?.description), url: safeHttpUrl(p?.url) }))
    .filter((p) => p.title)
  const cv = resolveUploadUrl(cvUrl)

  if (education.length === 0 && skills.length === 0 && projects.length === 0 && !cv) return null

  return (
    <div className="flex flex-col gap-6">
      {education.length > 0 && (
        <section className="flex flex-col gap-3" aria-label={t("student.education")}>
          <SectionHeading icon={GraduationCap} title={t("student.education")} tone={tone} />
          <dl className={PANEL} style={tone.panel}>
            {education.map((row) => (
              <div key={row.key} className="flex flex-col gap-0.5 px-4 py-3" style={tone.line}>
                <dt className="text-xs text-muted-foreground" style={tone.muted}>{row.label}</dt>
                <dd className="text-sm font-medium break-words">{row.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {skills.length > 0 && (
        <section className="flex flex-col gap-3" aria-label={t("student.skills")}>
          <SectionHeading icon={Sparkles} title={t("student.skills")} tone={tone} />
          <ul className="flex flex-wrap gap-1.5">
            {skills.map((skill, index) => (
              <li key={`${skill}-${index}`} className="max-w-full">
                <Badge variant="outline" className="h-6 max-w-full rounded-full bg-background px-2.5" style={tone.badge}>
                  <span className="truncate">{skill}</span>
                </Badge>
              </li>
            ))}
          </ul>
        </section>
      )}

      {projects.length > 0 && (
        <section className="flex flex-col gap-3" aria-label={t("student.projects")}>
          <SectionHeading icon={FolderGit2} title={t("student.projects")} tone={tone} />
          <ul className={PANEL} style={tone.panel}>
            {projects.map((project, index) => {
              const body = (
                <>
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-sm font-medium break-words">{project.title}</span>
                    {project.description && (
                      <span className="text-xs leading-relaxed break-words text-muted-foreground" style={tone.muted}>
                        {project.description}
                      </span>
                    )}
                  </div>
                  {project.url && <ArrowUpRight className="mt-0.5 size-4 shrink-0 opacity-60" aria-hidden="true" />}
                </>
              )
              return (
                <li key={index} style={tone.line}>
                  {project.url ? (
                    <a
                      href={project.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-muted/30"
                    >
                      {body}
                    </a>
                  ) : (
                    <div className="flex items-start gap-3 px-4 py-3">{body}</div>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {cv && (
        <Button variant="secondary" size="lg" className="h-11 w-full rounded-full" style={tone.secondaryButton} asChild>
          <a href={cv} target="_blank" rel="noreferrer noopener" download>
            <FileDown data-icon="inline-start" />
            {t("student.downloadCv")}
          </a>
        </Button>
      )}
    </div>
  )
}
