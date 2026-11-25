import { useState } from "react"
import { usePhoneText } from "@/i18n/use-phone-text"
import { describeError, numberProblem, toE164 } from "./phone-format"
import { useResendCountdown } from "./use-resend-countdown"

/**
 * The two steps every phone flow shares: ask for a code, then enter it.
 *
 *   request(phone, recaptchaToken)   asks the server to send a code; resolves { resend_after, dev_note? }
 *   verify(phone, code)              checks the code; what it resolves goes to onDone
 *   getRecaptchaToken()              optional: a fresh token for the request (public pages)
 *   validate()                       optional: the caller's other fields; returns false to stop
 *   onRefused(error)                 optional: return true when the caller placed the error itself
 *   errorKeys                        optional: { SERVER_CODE: "key" } to word a refusal this flow's own way
 *
 * `national` is what the number field holds (ten digits). Errors are sentences, ready to show.
 */
export function usePhoneCodeFlow({ request, verify, onDone, getRecaptchaToken, resetRecaptcha, validate, onRefused, errorKeys, initialNational = "" }) {
  const { t } = usePhoneText()
  const [step, setStep] = useState("number") // number | code
  const [national, setNationalValue] = useState(initialNational)
  const [code, setCodeValue] = useState("")
  const [numberError, setNumberError] = useState("")
  const [codeError, setCodeError] = useState("")
  const [formError, setFormError] = useState("")
  const [notice, setNotice] = useState("")
  const [devNote, setDevNote] = useState(false)
  const [busy, setBusy] = useState(false)
  const [resending, setResending] = useState(false)
  const [resendIn, startCountdown] = useResendCountdown()

  const phone = toE164(national)
  const words = (described, error) => {
    const own = errorKeys?.[error?.body?.code]
    if (own) return t(own)
    return described.key ? t(described.key, described.vars) : described.message
  }

  const setNational = (value) => { setNationalValue(value); setNumberError(""); setFormError("") }
  const setCode = (value) => { setCodeValue(value); setCodeError("") }

  async function ask({ again = false } = {}) {
    setFormError("")
    setCodeError("")
    setNotice("")
    const problem = numberProblem(national)
    const othersFine = again || !validate || validate() !== false
    if (problem) setNumberError(t(problem))
    if (problem || !othersFine) return false

    let token
    if (getRecaptchaToken) {
      token = await getRecaptchaToken()
      if (!token) {
        const message = t("error.captcha")
        if (again) setCodeError(message)
        else setFormError(message)
        return false
      }
    }

    if (again) setResending(true)
    else setBusy(true)
    try {
      const data = await request(phone, token)
      setCodeValue("")
      setDevNote(Boolean(data?.dev_note))
      startCountdown(data?.resend_after || 60)
      if (again) setNotice(t("code.resent"))
      setStep("code")
      return true
    } catch (error) {
      if (onRefused?.(error)) return false
      const described = describeError(error)
      // Asked again too soon: the code sent a moment ago still works, so go and enter it.
      if (described.key === "error.cooldown") {
        startCountdown(described.retryAfter)
        setStep("code")
        setCodeError(words(described, error))
      } else if (again) {
        setCodeError(words(described, error))
      } else if (error?.body?.code === "PHONE_TAKEN" || error?.body?.code === "SAME_NUMBER") {
        setNumberError(words(described, error))
      } else if (error?.status === 400 && !error?.body?.code) {
        // A number the server will not take (its own sentence says why).
        setNumberError(words(described, error))
      } else {
        setFormError(words(described, error))
      }
      return false
    } finally {
      setBusy(false)
      setResending(false)
      resetRecaptcha?.()
    }
  }

  async function submitCode() {
    setNotice("")
    if (code.length !== 6) { setCodeError(t("code.incomplete")); return false }
    setBusy(true)
    try {
      const data = await verify(phone, code)
      await onDone?.(data, phone)
      return true
    } catch (error) {
      if (onRefused?.(error)) return false
      setCodeValue("")
      setCodeError(words(describeError(error), error))
      return false
    } finally {
      setBusy(false)
    }
  }

  function changeNumber() {
    setStep("number")
    setCodeValue("")
    setCodeError("")
    setNotice("")
    setFormError("")
  }

  return {
    step, national, setNational, phone, code, setCode,
    numberError, codeError, formError, notice, devNote, busy, resending, resendIn,
    sendCode: () => ask(), resend: () => ask({ again: true }), submitCode, changeNumber,
  }
}
