import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useProfileText } from "@/i18n/use-profile-text"
import { normalizeMessengerNumber } from "./profile-extras"

/**
 * A WhatsApp or Viber number box. "Same as Phone" copies the phone number in;
 * leaving the box tidies the number into the form it is saved in.
 */
export function MessengerField({ id, label, value, phone, checked = false, description, onChange }) {
  const { t } = useProfileText()
  const invalid = checked && normalizeMessengerNumber(value) === null
  const fromPhone = normalizeMessengerNumber(phone)
  return (
    <Field data-invalid={invalid ? true : undefined}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="-my-1 shrink-0"
          disabled={!fromPhone || fromPhone === value}
          onClick={() => onChange(fromPhone)}
        >
          {t("messenger.sameAsPhone")}
        </Button>
      </div>
      <Input
        id={id}
        type="tel"
        inputMode="tel"
        autoComplete="off"
        className="h-10"
        value={value}
        aria-invalid={invalid}
        onChange={(e) => onChange(e.target.value.replace(/[^\d+\s-]/g, ""))}
        onBlur={(e) => { const tidy = normalizeMessengerNumber(e.target.value); if (tidy !== null) onChange(tidy) }}
        placeholder="+977 9800000000"
        maxLength={20}
      />
      {invalid
        ? <FieldError>{t("messenger.invalid")}</FieldError>
        : <FieldDescription>{description}</FieldDescription>}
    </Field>
  )
}
