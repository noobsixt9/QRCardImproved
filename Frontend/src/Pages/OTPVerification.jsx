import { useState, useEffect, useRef } from "react";
import { Navigate, useLocation, useSearchParams, useNavigate } from "react-router-dom";
import { REGEXP_ONLY_DIGITS } from "input-otp";
import RecaptchaWidget from "../Component/RecaptchaWidget";
import { useRecaptchaScript } from "@/hooks/use-recaptcha-script";
import { API_URL, publicHeaders } from "../config/api";
import { RECAPTCHA_INVISIBLE, RECAPTCHA_V3 } from "../config/recaptcha";
import { useAuthText } from "@/i18n/use-auth-text";
import { authErrorText } from "@/lib/auth-errors";
import { LanguageSwitch } from "@/components/app/language-switch";
import { describeError, formatPhone, isNepaliMobile, nationalDigits, toE164 } from "@/components/app/auth/phone-format";
import { usePhoneText } from "@/i18n/use-phone-text";
import { phoneAuthApi } from "@/services/saasApi";
import { PasswordInput } from "@/components/app/password-input";
import { AuthLayout, CaptchaRow, FormMessage } from "@/components/app/auth-layout";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Spinner } from "@/components/ui/spinner";


/*
 * The 6-digit code page of a PASSWORD RESET: the code that was emailed, or sent by SMS for an
 * account with a mobile number, then the new password.
 *
 * It is no longer part of signing up. An email sign-up is confirmed from a link (Pages/
 * CheckEmail.jsx, Pages/ConfirmAccount.jsx) and a mobile-number sign-up enters its SMS code on
 * the Register page itself, so an old /verify-otp?purpose=REGISTRATION address goes to Register.
 */
const OTPVerification = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const email = searchParams.get("email") || "";
  const purpose = searchParams.get("purpose") || "PASSWORD_RESET";
  // A password reset for an account with a mobile number arrives as ?phone=98XXXXXXXX: the
  // code was sent by SMS and is checked against the number instead of an email address.
  const location = useLocation();
  const { t: phoneText } = usePhoneText();
  // This page's own words (the `auth` namespace), in the chosen language.
  const { t, containerProps } = useAuthText();
  const captchaMissing = t(RECAPTCHA_INVISIBLE ? "captcha.missing" : "captcha.missingCheckbox");
  const phoneDigits = nationalDigits(searchParams.get("phone") || "");
  const phone = purpose === "PASSWORD_RESET" && isNepaliMobile(phoneDigits) ? toE164(phoneDigits) : "";
  const devNote = Boolean(phone && location.state?.devNote);
  // Asking for another SMS needs a token for the "forgot password" action (v3 gives one silently).
  const resendRecaptchaRef = useRef(null);

  const [otp, setOtp] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);
  const [resendCountdown, setResendCountdown] = useState(() => {
    const given = Number(location.state?.resendAfter);
    return Number.isFinite(given) && given > 0 ? Math.min(Math.ceil(given), 3600) : 60;
  });
  const [isResetFlow, setIsResetFlow] = useState(false);
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  // The same reCAPTCHA widget, and the same key, as the other forms.
  const recaptchaRef = useRef(null);
  useRecaptchaScript();

  // Countdown before the code can be sent again
  useEffect(() => {
    if (resendCountdown <= 0) return;
    const timer = setTimeout(() => setResendCountdown((n) => n - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendCountdown]);

  const handleVerify = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");

    const otpCode = otp;
    if (otpCode.length !== 6) {
      setError(t("code.error.length"));
      return;
    }

    // Get reCAPTCHA response token
    const recaptchaToken = await recaptchaRef.current?.getTokenAsync();
    if (!recaptchaToken) {
      setError(captchaMissing);
      return;
    }

    setLoading(true);

    try {
      const response = await fetch(`${API_URL}/auth/verify-otp`, {
        method: "POST",
        headers: publicHeaders(),
        body: JSON.stringify({
          email: phone ? undefined : email,
          phone: phone || undefined,
          code: otpCode,
          purpose,
          recaptchaToken,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        if (phone) {
          const described = describeError({ status: response.status, body: result });
          throw new Error(described.key ? phoneText(described.key, described.vars) : described.message);
        }
        throw new Error(authErrorText(result, t, t("code.error.failed")));
      }

      setSuccess(t("code.verified"));

      setResetToken(result.data?.reset_token || result.data?.token || "");
      setIsResetFlow(true);
    } catch (err) {
      setError(err.message);
      // Reset reCAPTCHA widget
      recaptchaRef.current?.reset();
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setError("");
    setSuccess("");
    setOtp("");
    recaptchaRef.current?.reset();

    // By SMS: the same request the "Forgot Password" form makes, with its own limits.
    if (phone) {
      try {
        const token = await resendRecaptchaRef.current?.getTokenAsync();
        if (!token) throw new Error(captchaMissing);
        const data = await phoneAuthApi.requestReset(phone, token);
        setSuccess(phoneText("code.resent"));
        setResendCountdown(data?.resend_after || 60);
      } catch (err) {
        const described = describeError(err);
        if (described.retryAfter) setResendCountdown(Math.min(described.retryAfter, 3600));
        setError(described.key ? phoneText(described.key, described.vars) : described.message);
      }
      return;
    }

    try {
      const response = await fetch(`${API_URL}/auth/resend-otp`, {
        method: "POST",
        // The page's language goes with the request: the new code's email is written in it.
        headers: publicHeaders(),
        body: JSON.stringify({
          email,
          purpose,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(authErrorText(result, t, t("code.error.resend")));
      }

      setSuccess(t("code.resent"));
      setResendCountdown(60);
    } catch (err) {
      setError(err.message);
    }
  };

  const handlePasswordReset = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");

    if (newPassword.length < 8) {
      setError(t("reset.error.short"));
      return;
    }

    if (newPassword !== confirmPassword) {
      setError(t("reset.error.mismatch"));
      return;
    }

    setLoading(true);

    try {
      const response = await fetch(`${API_URL}/auth/reset-password`, {
        method: "POST",
        headers: publicHeaders(),
        body: JSON.stringify({
          token: resetToken,
          password: newPassword,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(authErrorText(result, t, t("reset.error.failed")));
      }

      setSuccess(t("reset.done"));
      setTimeout(() => {
        navigate("/login");
      }, 2000);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const stage = {
    heading: phone ? phoneText("code.stageHeading") : t("code.stageHeading"),
    body: phone ? undefined : t("code.stageBody"),
    code: otp,
  };

  // "We sent a 6-digit code to you@example.com." with the address set apart, wherever the
  // sentence of the chosen language puts it.
  const [beforeEmail, afterEmail = ""] = t("code.sentTo").split("{email}");
  const sentTo = <>{beforeEmail}<span className="font-medium text-foreground">{email || t("code.yourEmail")}</span>{afterEmail}</>;

  // Only a password reset is finished here.
  if (purpose !== "PASSWORD_RESET") return <Navigate to="/register" replace />;

  if (isResetFlow) {
    return (
      <AuthLayout stage={{ heading: t("reset.stageHeading"), body: t("reset.stageBody"), flipped: true }} title={t("reset.title")} description={t("reset.description")} textProps={containerProps()} headerActions={<LanguageSwitch />}>
        <form onSubmit={handlePasswordReset} {...containerProps()}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="new-password">{t("reset.new")}</FieldLabel>
              <PasswordInput showLabel={t("field.showPassword")} hideLabel={t("field.hidePassword")} id="new-password" autoComplete="new-password" placeholder={t("field.passwordPlaceholder")} className="h-10" autoFocus
                value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required />
            </Field>
            <Field>
              <FieldLabel htmlFor="confirm-password">{t("reset.confirm")}</FieldLabel>
              <PasswordInput showLabel={t("field.showPassword")} hideLabel={t("field.hidePassword")} id="confirm-password" autoComplete="new-password" placeholder={t("reset.confirmPlaceholder")} className="h-10"
                value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required />
            </Field>
            <FormMessage error={error} success={success} />
            <Button type="submit" size="lg" className="h-11 rounded-full" disabled={loading}>
              {loading && <Spinner data-icon="inline-start" />}
              {loading ? t("reset.submitting") : t("reset.submit")}
            </Button>
          </FieldGroup>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      stage={stage}
      title={t("code.title")}
      textProps={containerProps()}
      headerActions={<LanguageSwitch />}
      description={phone
        ? phoneText("code.sentToMaybe", { phone: formatPhone(phone) })
        : sentTo}
      footer={
        resendCountdown > 0 ? (
          <span className="tabular-nums">{t("code.resendIn", { seconds: resendCountdown })}</span>
        ) : phone && !RECAPTCHA_V3 ? (
          // A second reCAPTCHA box on this page would only confuse: ask again from the form itself.
          <Button type="button" variant="link" className="h-auto p-0" onClick={() => navigate("/login")}>{phoneText("code.resendOnLogin")}</Button>
        ) : (
          <Button type="button" variant="link" className="h-auto p-0" onClick={handleResend}>{t("code.resend")}</Button>
        )
      }
    >
      <form onSubmit={handleVerify} {...containerProps()}>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="otp">{t("code.label")}</FieldLabel>
            <InputOTP id="otp" maxLength={6} pattern={REGEXP_ONLY_DIGITS} value={otp} onChange={setOtp} autoFocus autoComplete="one-time-code" inputMode="numeric">
              <InputOTPGroup className="w-full justify-center">
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <InputOTPSlot key={i} index={i} className="h-12 flex-1 text-lg" />
                ))}
              </InputOTPGroup>
            </InputOTP>
          </Field>
          <CaptchaRow localized><RecaptchaWidget ref={recaptchaRef} widgetKey="otp" /></CaptchaRow>
          {phone && RECAPTCHA_V3 && <RecaptchaWidget ref={resendRecaptchaRef} widgetKey="forgot" />}
          {devNote && <FormMessage success={phoneText("code.devNote")} />}
          <FormMessage error={error} success={success} />
          <Button type="submit" size="lg" className="h-11 rounded-full" disabled={loading}>
            {loading && <Spinner data-icon="inline-start" />}
            {loading ? t("code.submitting") : t("code.submit")}
          </Button>
        </FieldGroup>
      </form>
    </AuthLayout>
  );
};

export default OTPVerification;
