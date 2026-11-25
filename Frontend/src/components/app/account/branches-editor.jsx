import { Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { useBizinfoText } from "@/i18n/use-bizinfo-text"
import { MAX_BRANCH_ADDRESS, MAX_BRANCH_NAME, MAX_BRANCHES, blankBranch, defaultBranchHours } from "./business-info"
import { HoursEditor } from "./hours-editor"

/**
 * Branches: other locations, each with a name, address, optional phone and map link,
 * and its own opening hours behind the "Use Different Hours" switch. `mainHours` seeds
 * a branch's hours when the switch is turned on. `errors` is keyed by branch id.
 */
export function BranchesEditor({ branches, mainHours, errors = {}, onChange }) {
  const { t } = useBizinfoText()
  const full = branches.length >= MAX_BRANCHES
  const setBranch = (id, patch) => onChange(branches.map((b) => (b.id === id ? { ...b, ...patch } : b)))
  const remove = (id) => onChange(branches.filter((b) => b.id !== id))
  const add = () => { if (!full) onChange([...branches, blankBranch()]) }
  const seedHours = () =>
    (Array.isArray(mainHours) && mainHours.length === 7 ? mainHours : defaultBranchHours())
      .map((h) => ({ day: h.day, closed: h.closed, open: h.open, close: h.close }))

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-medium">{t("branches.title")}</h3>
        <p className="text-sm text-pretty text-muted-foreground">{t("branches.help")}</p>
      </div>

      {branches.length > 0 && (
        <ul className="flex flex-col gap-3">
          {branches.map((branch, index) => {
            const n = index + 1
            const error = errors[branch.id] || {}
            const base = `dp-branch-${branch.id}`
            const hourErrors = Object.fromEntries(Object.entries(error.hours || {}).map(([day, code]) => [day, t(code)]))
            return (
              <li key={branch.id} className="flex flex-col gap-3 rounded-xl border p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-sm font-medium">{branch.name.trim() || t("branch.heading", { n })}</span>
                  <Button type="button" variant="ghost" size="icon" className="size-10 shrink-0" onClick={() => remove(branch.id)} aria-label={t("branch.removeAria", { n })}>
                    <Trash2 />
                  </Button>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <Field data-invalid={error.name ? true : undefined}>
                    <FieldLabel htmlFor={`${base}-name`}>{t("branch.nameLabel")}</FieldLabel>
                    <Input
                      id={`${base}-name`}
                      type="text"
                      className="h-10"
                      value={branch.name}
                      onChange={(e) => setBranch(branch.id, { name: e.target.value })}
                      placeholder={t("branch.namePlaceholder")}
                      maxLength={MAX_BRANCH_NAME}
                      aria-invalid={error.name ? true : undefined}
                    />
                    {error.name && <FieldError>{t(error.name)}</FieldError>}
                  </Field>
                  <Field data-invalid={error.phone ? true : undefined}>
                    <FieldLabel htmlFor={`${base}-phone`}>{t("branch.phoneLabel")}</FieldLabel>
                    <Input
                      id={`${base}-phone`}
                      type="tel"
                      inputMode="tel"
                      className="h-10"
                      value={branch.phone}
                      onChange={(e) => setBranch(branch.id, { phone: e.target.value })}
                      placeholder="01-5550000"
                      maxLength={30}
                      aria-invalid={error.phone ? true : undefined}
                    />
                    {error.phone && <FieldError>{t(error.phone)}</FieldError>}
                  </Field>
                </div>

                <Field data-invalid={error.address ? true : undefined}>
                  <FieldLabel htmlFor={`${base}-address`}>{t("branch.addressLabel")}</FieldLabel>
                  <Input
                    id={`${base}-address`}
                    type="text"
                    className="h-10"
                    value={branch.address}
                    onChange={(e) => setBranch(branch.id, { address: e.target.value })}
                    placeholder={t("branch.addressPlaceholder")}
                    maxLength={MAX_BRANCH_ADDRESS}
                    aria-invalid={error.address ? true : undefined}
                  />
                  {error.address && <FieldError>{t(error.address)}</FieldError>}
                </Field>

                <Field data-invalid={error.map_url ? true : undefined}>
                  <FieldLabel htmlFor={`${base}-map`}>{t("branch.mapLabel")}</FieldLabel>
                  <Input
                    id={`${base}-map`}
                    type="text"
                    inputMode="url"
                    className="h-10"
                    value={branch.map_url}
                    onChange={(e) => setBranch(branch.id, { map_url: e.target.value })}
                    placeholder="https://maps.app.goo.gl/…"
                    maxLength={500}
                    aria-invalid={error.map_url ? true : undefined}
                  />
                  {error.map_url && <FieldError>{t(error.map_url)}</FieldError>}
                </Field>

                <div className="flex items-center justify-between gap-3">
                  <label htmlFor={`${base}-own-hours`} className="min-w-0 text-sm font-medium">{t("branch.ownHours")}</label>
                  <Switch
                    id={`${base}-own-hours`}
                    className="shrink-0"
                    checked={Boolean(branch.hours)}
                    onCheckedChange={(on) => setBranch(branch.id, { hours: on ? seedHours() : null })}
                  />
                </div>
                {branch.hours && (
                  <HoursEditor bare hours={branch.hours} errors={hourErrors} onChange={(hours) => setBranch(branch.id, { hours })} />
                )}
              </li>
            )
          })}
        </ul>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Button type="button" variant="outline" className="h-9 self-start rounded-full px-4" onClick={add} disabled={full}>
          <Plus data-icon="inline-start" />
          {t("branches.add")}
        </Button>
        <p className="text-xs text-muted-foreground">{t("branches.limit", { max: MAX_BRANCHES })}</p>
      </div>
    </div>
  )
}
