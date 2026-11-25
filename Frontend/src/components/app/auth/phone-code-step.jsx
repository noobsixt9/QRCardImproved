import { REGEXP_ONLY_DIGITS } from "input-otp"
import { TerminalSquare } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp"
import { Spinner } from "@/components/ui/spinner"
import { usePhoneText } from "@/i18n/use-phone-text"
import { formatPhone } from "./phone-format"

const SLOTS = [0, 1, 2, 3, 4, 5]

/**
 * The second step of every phone flow: the 6-digit code that was sent by SMS.
 * Goes inside the caller's <form> and FieldGroup; the caller's submit handler verifies.
 *
 *   phone         the stored form (+9779XXXXXXXXX), shown back so a typo is noticed
 *   maybe         true where the page must not say whether the number has an account
 *   resendIn      seconds until another code may be asked for (0: the button shows)
 *   devNote       truthy in local development, when the code only reached the server log
 */
export function PhoneCodeStep({
  id = "phone-code", phone, value, onChange, error, notice, busy = false, resending = false,
  resendIn = 0, onResend, onChangeNumber, devNote, maybe = false, submitLabel, busyLabel,
}) {
  const { t } = usePhoneText()
  const shown = <span className="font-mono font-medium text-foreground tabular-nums">{formatPhone(phone)}</span>
  const [before, after] = t(maybe ? "code.sentToMaybe" : "code.sentTo", { phone: "§§" }).split("§§")
  return (
    <>
      <Field data-invalid={error ? true : undefined}>
        <FieldLabel htmlFor={id}>{t("code.label")}</FieldLabel>
        <FieldDescription id={`${id}-sent`}>{before}{shown}{after}</FieldDescription>
        <InputOTP
          id={id}
          maxLength={6}
          pattern={REGEXP_ONLY_DIGITS}
          inputMode="numeric"
          // Lets the phone offer the code straight from the message.
          autoComplete="one-time-code"
          value={value}
          onChange={onChange}
          disabled={busy}
          autoFocus
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : `${id}-sent`}
        >
          <InputOTPGroup className="w-full justify-center">
            {SLOTS.map((i) => (
              <InputOTPSlot key={i} index={i} className="h-12 flex-1 font-mono text-lg" aria-invalid={error ? true : undefined} />
            ))}
          </InputOTPGroup>
        </InputOTP>
        {error
          ? <FieldError id={`${id}-error`} aria-live="polite">{error}</FieldError>
          : notice && <FieldDescription aria-live="polite">{notice}</FieldDescription>}
      </Field>

      {devNote && (
        <Alert>
          <TerminalSquare />
          <AlertDescription>{t("code.devNote")}</AlertDescription>
        </Alert>
      )}

      <Button type="submit" size="lg" className="h-11 rounded-full" disabled={busy || value.length !== 6}>
        {busy && <Spinner data-icon="inline-start" />}
        {busy ? busyLabel : submitLabel}
      </Button>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
        {resendIn > 0 ? (
          <span className="text-muted-foreground" aria-live="off">
            {t("code.resendIn", { seconds: resendIn })}
          </span>
        ) : (
          <Button type="button" variant="link" className="h-auto p-0" onClick={onResend} disabled={busy || resending}>
            {resending && <Spinner data-icon="inline-start" />}
            {t("code.resend")}
          </Button>
        )}
        {onChangeNumber && (
          <Button type="button" variant="link" className="h-auto p-0" onClick={onChangeNumber} disabled={busy}>
            {t("code.differentNumber")}
          </Button>
        )}
      </div>
    </>
  )
}
