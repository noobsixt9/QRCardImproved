import { Alert, AlertDescription } from "@/components/ui/alert"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useAccountText } from "@/i18n/use-account-text"

/**
 * The proof every sensitive change asks for: the current password, and (when two-step
 * sign-in is on) a code from the authenticator app or a recovery code.
 */
export function ProofFields({ idPrefix, password, onPassword, code, onCode, needCode = false, disabled = false, autoFocus = false }) {
  const { t } = useAccountText()
  return (
    <>
      <Field>
        <FieldLabel htmlFor={`${idPrefix}-password`}>{t("proof.password")}</FieldLabel>
        <Input
          id={`${idPrefix}-password`}
          type="password"
          className="h-10"
          autoComplete="current-password"
          autoFocus={autoFocus}
          value={password}
          disabled={disabled}
          maxLength={200}
          onChange={(e) => onPassword(e.target.value)}
        />
      </Field>
      {needCode && (
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-code`}>{t("proof.code")}</FieldLabel>
          <Input
            id={`${idPrefix}-code`}
            className="h-10 font-mono tracking-widest"
            inputMode="text"
            autoComplete="one-time-code"
            autoCapitalize="none"
            spellCheck={false}
            lang="en"
            value={code}
            disabled={disabled}
            maxLength={24}
            onChange={(e) => onCode(e.target.value)}
          />
          <FieldDescription>{t("proof.codeHelp")}</FieldDescription>
        </Field>
      )}
    </>
  )
}

/** The message of a refused request, in the reader's language. */
export function ProofError({ message }) {
  if (!message) return null
  return (
    <Alert variant="destructive" aria-live="polite">
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  )
}
