import { useState } from "react"
import { FormMessage } from "@/components/app/auth-layout"
import { PasswordInput } from "@/components/app/password-input"
import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { useIdentityText } from "@/i18n/use-identity-text"
import { refusalReason, usernameProblem } from "@/lib/username-rules"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { usePhoneText } from "@/i18n/use-phone-text"
import { phoneAuthApi } from "@/services/saasApi"
import { PhoneCodeStep } from "./phone-code-step"
import { PhoneNumberField } from "./phone-number-field"
import { UsernameHint } from "./username-hint"
import { usePhoneCodeFlow } from "./use-phone-code-flow"

/**
 * Create an account with a mobile number: name, username, the number and an OPTIONAL
 * password, then the code sent by SMS.
 *
 *   values / onFieldChange   the Register page's own fullName, username and password (so its
 *                            card preview keeps following what is typed)
 *   usernameCheck            the page's useUsernameCheck() answer for values.username
 *   referral                 the invite code kept by the Register page, if any
 *   onStep("number"|"code")  lets the page move its step bar
 *   onCreated                receives { token, user } once the account exists
 */
export function PhoneRegisterForm({ header, captcha, values, usernameCheck, onFieldChange, getRecaptchaToken, resetRecaptcha, referral, onStep, onCreated }) {
  const { t, containerProps } = usePhoneText()
  const { t: identityText } = useIdentityText()
  const [fieldErrors, setFieldErrors] = useState({})

  const validate = () => {
    const errors = {}
    if (!values.fullName.trim()) errors.fullName = t("signup.nameEmpty")
    // The same rules as the email sign-up (lib/username-rules.js), and the server's "not free".
    const usernameReason = usernameProblem(values.username) || (usernameCheck.state === "unavailable" ? usernameCheck.reason : null)
    if (usernameReason) errors.username = identityText(`username.${usernameReason}`)
    // Optional: only checked when something was typed.
    if (values.password && values.password.length < 8) errors.password = t("signup.passwordShort")
    setFieldErrors(errors)
    return Object.keys(errors).length === 0
  }

  const flow = usePhoneCodeFlow({
    request: (phone, token) => phoneAuthApi.requestSignup({ phone, username: values.username.trim(), password: values.password }, token),
    verify: (phone, code) => phoneAuthApi.verifySignup(phone, code, referral),
    onDone: onCreated,
    getRecaptchaToken,
    resetRecaptcha,
    validate,
    errorKeys: { PHONE_TAKEN: "signup.phoneTaken" },
    // "Already taken" goes on the field it is about.
    onRefused: (error) => {
      const reason = refusalReason(error?.body, "username") || (error?.body?.code === "USERNAME_INVALID" ? "reserved" : "")
      if (!reason) return false
      setFieldErrors({ username: identityText(`username.${reason}`) })
      flow.changeNumber()
      onStep?.("number")
      return true
    },
  })

  const change = (e) => {
    setFieldErrors((f) => ({ ...f, [e.target.name]: undefined }))
    onFieldChange(e)
  }

  const onSubmit = async (e) => {
    e.preventDefault()
    if (flow.step === "number") {
      if (await flow.sendCode()) onStep?.("code")
    } else {
      await flow.submitCode()
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate {...containerProps()}>
      <FieldGroup>
        {flow.step === "number" ? (
          <>
            {header}
            <Field data-invalid={fieldErrors.fullName ? true : undefined}>
              <FieldLabel htmlFor="reg-phone-name">{t("signup.name")}</FieldLabel>
              <Input id="reg-phone-name" type="text" name="fullName" autoComplete="name" autoFocus placeholder="Aarav Shrestha" className="h-10"
                value={values.fullName} onChange={change} aria-invalid={Boolean(fieldErrors.fullName)} />
              <FieldError>{fieldErrors.fullName}</FieldError>
            </Field>

            <Field data-invalid={fieldErrors.username ? true : undefined}>
              <FieldLabel htmlFor="reg-phone-username">{t("signup.username")}</FieldLabel>
              <Input id="reg-phone-username" type="text" name="username" autoComplete="username" placeholder="aarav_s" className="h-10" lang="en"
                autoCapitalize="none" spellCheck={false} maxLength={20}
                value={values.username} onChange={change} aria-invalid={Boolean(fieldErrors.username)} />
              <UsernameHint username={values.username} check={usernameCheck} error={fieldErrors.username} />
            </Field>

            <PhoneNumberField
              id="reg-phone-number"
              value={flow.national}
              onChange={flow.setNational}
              error={flow.numberError}
              disabled={flow.busy}
            />

            <Field data-invalid={fieldErrors.password ? true : undefined}>
              <FieldLabel htmlFor="reg-phone-password">{t("signup.password")}</FieldLabel>
              <PasswordInput id="reg-phone-password" name="password" autoComplete="new-password" placeholder={t("signup.passwordHint")} className="h-10"
                value={values.password} onChange={change} aria-invalid={Boolean(fieldErrors.password)} />
              {fieldErrors.password && <FieldError>{fieldErrors.password}</FieldError>}
            </Field>

            {captcha}
            <FormMessage error={flow.formError} />
            <Button type="submit" size="lg" className="h-11 rounded-full" disabled={flow.busy}>
              {flow.busy && <Spinner data-icon="inline-start" />}
              {flow.busy ? t("signup.sending") : t("signup.send")}
            </Button>
          </>
        ) : (
          <>
            <PhoneCodeStep
              id="reg-phone-code"
              phone={flow.phone}
              value={flow.code}
              onChange={flow.setCode}
              error={flow.codeError}
              notice={flow.notice}
              busy={flow.busy}
              resending={flow.resending}
              resendIn={flow.resendIn}
              onResend={flow.resend}
              onChangeNumber={() => { flow.changeNumber(); onStep?.("number") }}
              devNote={flow.devNote}
              submitLabel={t("signup.verify")}
              busyLabel={t("signup.verifying")}
            />
            {captcha}
          </>
        )}
      </FieldGroup>
    </form>
  )
}
