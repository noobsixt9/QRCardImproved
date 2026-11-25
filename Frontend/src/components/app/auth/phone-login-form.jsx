import { FormMessage } from "@/components/app/auth-layout"
import { Button } from "@/components/ui/button"
import { FieldGroup } from "@/components/ui/field"
import { Spinner } from "@/components/ui/spinner"
import { usePhoneText } from "@/i18n/use-phone-text"
import { phoneAuthApi } from "@/services/saasApi"
import { PhoneCodeStep } from "./phone-code-step"
import { PhoneNumberField } from "./phone-number-field"
import { usePhoneCodeFlow } from "./use-phone-code-flow"

/**
 * Sign in with a mobile number: the number, then the code sent to it.
 *
 *   header              shown above the number field (the Google button and the Email | Phone switch)
 *   captcha             the page's reCAPTCHA row, shown with the number
 *   getRecaptchaToken   resolves a token for the LOGIN action, or null
 *   onSignedIn          receives { token, user }
 *
 * The page never says whether a number has an account: the server answers the same way
 * for both, and so do the words here.
 */
export function PhoneLoginForm({ header, captcha, getRecaptchaToken, resetRecaptcha, onSignedIn }) {
  const { t, containerProps } = usePhoneText()
  const flow = usePhoneCodeFlow({
    request: (phone, token) => phoneAuthApi.requestLogin(phone, token),
    verify: (phone, code) => phoneAuthApi.verifyLogin(phone, code),
    onDone: onSignedIn,
    getRecaptchaToken,
    resetRecaptcha,
  })

  const onSubmit = (e) => {
    e.preventDefault()
    if (flow.step === "number") flow.sendCode()
    else flow.submitCode()
  }

  return (
    <form onSubmit={onSubmit} noValidate {...containerProps()}>
      <FieldGroup>
        {flow.step === "number" ? (
          <>
            {header}
            <PhoneNumberField
              id="login-phone"
              autoFocus
              value={flow.national}
              onChange={flow.setNational}
              error={flow.numberError}
              description={t("number.hint")}
              disabled={flow.busy}
            />
            {captcha}
            <FormMessage error={flow.formError} />
            <Button type="submit" size="lg" className="h-11 rounded-full" disabled={flow.busy}>
              {flow.busy && <Spinner data-icon="inline-start" />}
              {flow.busy ? t("login.sending") : t("login.send")}
            </Button>
          </>
        ) : (
          <>
            <PhoneCodeStep
              id="login-phone-code"
              phone={flow.phone}
              maybe
              value={flow.code}
              onChange={flow.setCode}
              error={flow.codeError}
              notice={flow.notice}
              busy={flow.busy}
              resending={flow.resending}
              resendIn={flow.resendIn}
              onResend={flow.resend}
              onChangeNumber={flow.changeNumber}
              devNote={flow.devNote}
              submitLabel={t("login.verify")}
              busyLabel={t("login.verifying")}
            />
            {/* Kept mounted for "Send a New Code", which needs a fresh token. */}
            {captcha}
          </>
        )}
      </FieldGroup>
    </form>
  )
}
