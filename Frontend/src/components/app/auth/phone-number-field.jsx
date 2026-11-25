import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group"
import { usePhoneText } from "@/i18n/use-phone-text"
import { NEPAL_PREFIX, nationalDigits } from "./phone-format"

/**
 * A Nepali mobile number: a fixed +977 and the ten digits after it. `value` is those digits
 * and `onChange` receives them cleaned (a pasted full number loses its country code).
 */
export function PhoneNumberField({ id, value, onChange, error, description, label, autoFocus = false, disabled = false, name = "mobile" }) {
  const { t } = usePhoneText()
  const describedBy = error ? `${id}-error` : description ? `${id}-help` : undefined
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id}>{label || t("number.label")}</FieldLabel>
      <InputGroup className="h-10">
        <InputGroupAddon>
          <InputGroupText className="font-mono tabular-nums">{NEPAL_PREFIX}</InputGroupText>
        </InputGroupAddon>
        <InputGroupInput
          id={id}
          name={name}
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          // Room for a pasted "+977 98XX-XXXXXX"; what is kept is ten digits.
          maxLength={20}
          className="font-mono tabular-nums"
          placeholder={t("number.placeholder")}
          value={value}
          autoFocus={autoFocus}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          onChange={(e) => onChange(nationalDigits(e.target.value))}
        />
      </InputGroup>
      {error
        ? <FieldError id={`${id}-error`}>{error}</FieldError>
        : description && <FieldDescription id={`${id}-help`}>{description}</FieldDescription>}
    </Field>
  )
}
