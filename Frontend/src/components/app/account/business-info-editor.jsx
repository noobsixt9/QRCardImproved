import { Field, FieldDescription, FieldLabel, FieldSeparator } from "@/components/ui/field"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { describeDay } from "@/components/app/public/business-days"
import { useBizinfoText } from "@/i18n/use-bizinfo-text"
import { BranchesEditor } from "./branches-editor"
import { useNepalToday } from "./business-info"
import { NoticesEditor } from "./notices-editor"

const STYLE_ORDER = ["BOTH", "BS", "AD"]

/** AD, Bikram Sambat or both, for the dates of notices and closures on the public page. */
function DateStyleField({ value, onChange }) {
  const { t, lang } = useBizinfoText()
  const today = useNepalToday()
  const example = describeDay(today, { style: value, lang, t, today })
  return (
    <Field>
      <FieldLabel id="dp-date-style-label">{t("dateStyle.title")}</FieldLabel>
      <ToggleGroup
        type="single"
        variant="outline"
        aria-labelledby="dp-date-style-label"
        value={value}
        onValueChange={(next) => next && onChange(next)}
        className="flex-wrap"
      >
        {STYLE_ORDER.map((style) => (
          <ToggleGroupItem key={style} value={style}>{t(`dateStyle.${style}`)}</ToggleGroupItem>
        ))}
      </ToggleGroup>
      {example && <FieldDescription>{t("dateStyle.example", { date: example.text })}</FieldDescription>}
    </Field>
  )
}

/**
 * The business-info part of the Business section: offers and notices, branches and the
 * date style. (Holiday closures sit under the opening hours, in HoursEditor.)
 * `value` is the whole business object; `onChange` takes a patch of it; `errors` is
 * what businessInfoProblems() returned, or nothing.
 */
export function BusinessInfoEditor({ value, errors, onChange }) {
  return (
    <>
      <NoticesEditor notices={value.notices} errors={errors?.notices} onChange={(notices) => onChange({ notices })} />
      <DateStyleField value={value.date_style} onChange={(date_style) => onChange({ date_style })} />
      <FieldSeparator />
      <BranchesEditor
        branches={value.branches}
        mainHours={value.hours}
        errors={errors?.branches}
        onChange={(branches) => onChange({ branches })}
      />
    </>
  )
}
