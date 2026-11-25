import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { bsHint } from "@/components/app/public/business-days"
import { useBizinfoText } from "@/i18n/use-bizinfo-text"

/**
 * A native (AD) date input with the Bikram Sambat date of the chosen day written
 * beneath it. `value` and `onChange` use "YYYY-MM-DD", "" when empty. `help` is shown
 * while no day is chosen.
 */
export function BsDateField({ id, label, value, onChange, min, error, help }) {
  const { t, lang } = useBizinfoText()
  const bs = bsHint(value, lang, t)
  const hint = value ? (bs ? t("hint.bs", { date: bs }) : t("hint.noBs")) : help
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        type="date"
        className="h-10 min-w-0"
        value={value}
        min={min || undefined}
        max="2100-12-31"
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
      />
      {error ? <FieldError>{error}</FieldError> : hint ? <FieldDescription>{hint}</FieldDescription> : null}
    </Field>
  )
}
