import { sessionEndedKey, useSessionText } from "@/i18n/use-session-text";
import { sessionEndReason, storeSession } from "@/lib/session";
import { useState, useRef } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import RecaptchaWidget from "../Component/RecaptchaWidget";
import { useRecaptchaScript } from "@/hooks/use-recaptcha-script";
import { API_URL, getHeaders, publicHeaders } from "../config/api";
import { RECAPTCHA_INVISIBLE } from "../config/recaptcha";
import { getDefaultRouteForRole } from "../utils/auth";
import { AuthLayout, CaptchaRow, FormMessage, GoogleButton } from "@/components/app/auth-layout";
import { PasswordInput } from "@/components/app/password-input";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldSeparator } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { clearReferral, readReferral } from "@/components/app/rewards/referral-ref";
import { AuthMethodSwitch } from "@/components/app/auth/auth-method-switch";
import { PhoneLoginForm } from "@/components/app/auth/phone-login-form";
import { PhoneNumberField } from "@/components/app/auth/phone-number-field";
import { describeError, numberProblem, toE164 } from "@/components/app/auth/phone-format";
import { usePhoneText } from "@/i18n/use-phone-text";
import { phoneAuthApi } from "@/services/saasApi";
import { useIdentityText } from "@/i18n/use-identity-text";
import { cleanEmailInput, refusalReason } from "@/lib/username-rules";
import { finishSignIn } from "@/components/app/auth/finish-sign-in";
import { TwoStepSignIn } from "@/components/app/auth/two-step-sign-in";
import { useConfirmText } from "@/i18n/use-confirm-text";
import { takeSignupDetails } from "@/lib/after-signup";
import { useAuthText } from "@/i18n/use-auth-text";
import { authErrorText } from "@/lib/auth-errors";
import { LanguageSwitch } from "@/components/app/language-switch";

/* The stage beside the form, in the chosen language (`t` is the `auth` namespace). */
const stageText = (t) => ({
  heading: t("login.stageHeading"),
  body: t("login.stageBody"),
});

const Login = () => {
  const navigate  = useNavigate();
  const location  = useLocation();
  const recaptchaRef = useRef(null);
  useRecaptchaScript();

  // Arriving from the confirmation page: the account was just created (nobody is signed in by
  // that), so say so and fill in the address. Both come in the router's state, never the address bar.
  const { t: confirmText, containerProps: confirmProps } = useConfirmText();
  const justConfirmed = location.state?.confirmed === true;
  const [email,    setEmail]    = useState(() => (typeof location.state?.email === "string" ? location.state.email : ""));
  const [password, setPassword] = useState("");
  // Sent here because the session ended (expired, signed out everywhere, deactivated): say so.
  // The address carries only the reason ("?session=ended"), never a token.
  const { t: sessionText } = useSessionText();
  const endedKey = sessionEndedKey(sessionEndReason(location.search));
  const [error,    setError]    = useState(() => (endedKey ? sessionText(endedKey) : ""));
  const [fieldErrors, setFieldErrors] = useState({});
  const [capsLock, setCapsLock] = useState(false);
  const [focused, setFocused] = useState("");
  const [loading,  setLoading]  = useState(false);
  const [sending,  setSending]  = useState(false);
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  // "Email | Phone": which of the two this page asks for. The phone side is components/app/auth.
  const [method, setMethod] = useState("email");
  const [resetPhone, setResetPhone] = useState("");
  const { t: phoneText, containerProps: phoneProps } = usePhoneText();
  const { t: identityText } = useIdentityText();
  // This page's own words (the `auth` namespace), in the chosen language.
  const { t, containerProps } = useAuthText();
  const STAGE = stageText(t);
  const captchaMissing = t(RECAPTCHA_INVISIBLE ? "captcha.missing" : "captcha.missingCheckbox");
  const changeMethod = (next) => { setMethod(next); setError(""); setFieldErrors({}); recaptchaRef.current?.reset(); };
  const getRecaptchaToken = () => recaptchaRef.current?.getTokenAsync() ?? Promise.resolve(null);
  const resetRecaptcha = () => recaptchaRef.current?.reset();

  // Where a sign-in lands (components/app/auth/finish-sign-in.js): the plan chooser first for an
  // account that has not answered it yet, then the page they were on their way to, else home.
  const redirectAfterLogin = (user) => {
    const role = user?.role?.toUpperCase?.() || user?.role;
    const home = getDefaultRouteForRole(role);
    const fromPath = location.state?.from;
    const from = typeof fromPath === "string" && !["/login", "/register"].includes(fromPath) ? fromPath : null;
    if (from && from.startsWith("/admin") && role !== "ADMIN") {
      navigate(home, { replace: true });
      return;
    }
    navigate(finishSignIn({ user, home, from }), { replace: true });
  };

  // The name and phone typed on the Register form were kept in this browser for the address
  // that signed up (no account existed yet). Its first sign-in here puts them on the profile.
  const saveSignupDetails = (user) => {
    const details = takeSignupDetails(user?.email);
    if (!details) return;
    fetch(`${API_URL}/profile`, { method: "PUT", headers: getHeaders(), body: JSON.stringify(details) })
      .catch(() => { /* they can add them on the profile page */ });
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setError("");

    // Say which field is missing, next to that field.
    const missing = {};
    if (!email.trim()) missing.email = t("login.error.email");
    if (!password.trim()) missing.password = t("login.error.password");
    setFieldErrors(missing);
    if (Object.keys(missing).length) return;

    const recaptchaToken = await recaptchaRef.current?.getTokenAsync();
    if (!recaptchaToken) { setError(captchaMissing); return; }

    setLoading(true);
    try {
      const response = await fetch(`${API_URL}/auth/login`, {
        method: "POST",
        headers: publicHeaders(),
        // Trimmed and in lower case, as the server stores it: any letter case signs in.
        body: JSON.stringify({ email: cleanEmailInput(email), password, recaptchaToken }),
      });
      const result = await response.json();

      if (!response.ok) {
        // A refusal we know is said in the page's language; anything else as the server put it.
        const msg = authErrorText(result, t, t("login.error.failed"));
        throw new Error(msg);
      }

      // An account with two-step sign-in: no session yet, the code step comes next.
      if (result.data?.two_step_required) { setChallenge(result.data.challenge); return; }
      const token = result.data?.token;
      const user  = result.data?.user;
      if (token && user) {
        storeSession({ token, user, role: user.role?.toLowerCase() });
        saveSignupDetails(user);
      }
      redirectAfterLogin(user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
      recaptchaRef.current?.reset(); // always reset after any submission attempt
    }
  };

  const handleForgotPasswordClick = (e) => {
    e.preventDefault();
    setError("");
    setFieldErrors({});
    setResetEmail(email.trim());
    setShowForgotPassword(true);
    recaptchaRef.current?.reset();
  };

  const handleForgotPasswordSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (!resetEmail.trim()) { setFieldErrors({ resetEmail: t("forgot.error.email") }); return; }
    setFieldErrors({});

    const recaptchaToken = await recaptchaRef.current?.getTokenAsync();
    if (!recaptchaToken) { setError(captchaMissing); return; }

    setSending(true);
    try {
      const response = await fetch(`${API_URL}/auth/forgot-password`, {
        method: "POST",
        // The page's language goes with the request: the reset email is written in it.
        headers: publicHeaders(),
        body: JSON.stringify({ email: cleanEmailInput(resetEmail), recaptchaToken }),
      });
      const result = await response.json();
      if (!response.ok) {
        // The server says what is wrong with the address itself (never whether it has an account).
        const reason = refusalReason(result, "email");
        if (reason && reason !== "taken") { setFieldErrors({ resetEmail: identityText(`email.${reason}`) }); return; }
        throw new Error(authErrorText(result, t, t("forgot.error.failed")));
      }
      navigate(`/verify-otp?email=${encodeURIComponent(cleanEmailInput(resetEmail))}&purpose=PASSWORD_RESET`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
      recaptchaRef.current?.reset();
    }
  };

  // "Forgot password" for an account with a mobile number: the reset code goes by SMS, and the
  // code page takes it from there. The answer is the same whether or not the number has an account.
  const handleForgotByPhone = async (e) => {
    e.preventDefault();
    setError("");
    const problem = numberProblem(resetPhone);
    if (problem) { setFieldErrors({ resetPhone: phoneText(problem) }); return; }
    setFieldErrors({});

    const recaptchaToken = await getRecaptchaToken();
    if (!recaptchaToken) { setError(captchaMissing); return; }

    setSending(true);
    try {
      const data = await phoneAuthApi.requestReset(toE164(resetPhone), recaptchaToken);
      navigate(`/verify-otp?phone=${encodeURIComponent(resetPhone)}&purpose=PASSWORD_RESET`, { state: { devNote: Boolean(data?.dev_note), resendAfter: data?.resend_after } });
    } catch (err) {
      const described = describeError(err);
      // Asked again within a minute: the code sent a moment ago still works.
      if (described.key === "error.cooldown") {
        navigate(`/verify-otp?phone=${encodeURIComponent(resetPhone)}&purpose=PASSWORD_RESET`, { state: { resendAfter: described.retryAfter } });
        return;
      }
      setError(described.key ? phoneText(described.key, described.vars) : described.message);
    } finally {
      setSending(false);
      recaptchaRef.current?.reset();
    }
  };

  // The code step of a two-step sign-in (components/app/auth/two-step-sign-in.jsx). The
  // challenge is kept in memory only: never in the address, never in storage.
  const [challenge, setChallenge] = useState("");
  const handleTwoStepSignedIn = ({ token, user }) => {
    if (!token || !user) return;
    clearReferral();
    storeSession({ token, user, role: user.role?.toLowerCase() });
    saveSignupDetails(user);
    redirectAfterLogin(user);
  };
  const leaveTwoStep = (message) => { setChallenge(""); setPassword(""); setError(message || ""); };

  const handlePhoneSignedIn = ({ token, user, two_step_required: twoStep, challenge: phoneChallenge }) => {
    if (twoStep) { setChallenge(phoneChallenge); return; }
    if (!token || !user) return;
    storeSession({ token, user, role: user.role?.toLowerCase() });
    redirectAfterLogin(user);
  };

  const handleGoogleLogin = async (credentialResponse) => {
    try {
      setError("");
      if (!credentialResponse.credential) { setError(t("login.error.google")); return; }
      const response = await fetch(`${API_URL}/auth/google`, {
        method: "POST",
        headers: publicHeaders(),
        // Signing in with Google makes the account when there is none: an invite code kept by the Register page still counts then.
        body: JSON.stringify({ credential: credentialResponse.credential, ref: readReferral() }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(authErrorText(result, t, t("login.error.google")));
      if (result.data?.two_step_required) { setChallenge(result.data.challenge); return; }
      const { token, user } = result.data || {};
      if (token && user) {
        clearReferral();
        storeSession({ token, user, role: user.role?.toLowerCase() });
        saveSignupDetails(user);
        redirectAfterLogin(user);
      } else {
        throw new Error(t("server.badResponse"));
      }
    } catch (err) {
      setError(err.message || t("login.error.google"));
    }
  };

  if (challenge) {
    return (
      <AuthLayout stage={STAGE} title={t("login.title")} description={t("login.twoStepDescription")} textProps={containerProps()} headerActions={<LanguageSwitch />}>
        <TwoStepSignIn challenge={challenge} onSignedIn={handleTwoStepSignedIn} onBack={leaveTwoStep} />
      </AuthLayout>
    );
  }

  if (showForgotPassword) {
    return (
      <AuthLayout
        stage={{ ...STAGE, heading: t("forgot.stageHeading") }}
        title={t("forgot.title")}
        description={method === "phone" ? phoneText("forgot.description") : t("forgot.description")}
        textProps={containerProps()}
        headerActions={<LanguageSwitch />}
        footer={
          <Button
            variant="link"
            className="h-auto p-0"
            onClick={() => { setError(""); setFieldErrors({}); setShowForgotPassword(false); recaptchaRef.current?.reset(); }}
          >
            {t("forgot.back")}
          </Button>
        }
      >
        {method === "phone" ? (
          <form onSubmit={handleForgotByPhone} noValidate {...phoneProps()}>
            <FieldGroup>
              <AuthMethodSwitch value={method} onChange={changeMethod} disabled={sending} />
              <PhoneNumberField id="reset-phone" autoFocus value={resetPhone} error={fieldErrors.resetPhone} disabled={sending}
                onChange={(value) => { setResetPhone(value); setError(""); setFieldErrors({}); }} />
              <CaptchaRow localized><RecaptchaWidget ref={recaptchaRef} widgetKey="forgot" /></CaptchaRow>
              <FormMessage error={error} />
              <Button type="submit" size="lg" className="h-11 rounded-full" disabled={sending}>
                {sending && <Spinner data-icon="inline-start" />}
                {sending ? phoneText("forgot.sending") : phoneText("forgot.send")}
              </Button>
            </FieldGroup>
          </form>
        ) : (
        <form onSubmit={handleForgotPasswordSubmit} noValidate {...containerProps()}>
          <FieldGroup>
            <AuthMethodSwitch value={method} onChange={changeMethod} disabled={sending} />
            <Field data-invalid={fieldErrors.resetEmail ? true : undefined}>
              <FieldLabel htmlFor="reset-email">{t("field.email")}</FieldLabel>
              <Input id="reset-email" type="email" autoComplete="email" autoFocus placeholder="you@example.com" className="h-10"
                value={resetEmail} aria-invalid={Boolean(fieldErrors.resetEmail)}
                onChange={(e) => { setResetEmail(e.target.value); setError(""); setFieldErrors({}); }} />
              <FieldError>{fieldErrors.resetEmail}</FieldError>
            </Field>
            <CaptchaRow localized><RecaptchaWidget ref={recaptchaRef} widgetKey="forgot" /></CaptchaRow>
            <FormMessage error={error} />
            <Button type="submit" size="lg" className="h-11 rounded-full" disabled={sending}>
              {sending && <Spinner data-icon="inline-start" />}
              {sending ? t("forgot.submitting") : t("forgot.submit")}
            </Button>
          </FieldGroup>
        </form>
        )}
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      stage={{ ...STAGE, flipped: focused === "login-password" }}
      title={t("login.title")}
      description={t("login.description")}
      footer={<>{t("login.noAccount")}<Link to="/register">{t("login.createAccount")}</Link></>}
      textProps={containerProps()}
      headerActions={<LanguageSwitch />}
    >
      {method === "phone" ? (
        <PhoneLoginForm
          header={
            <>
              <GoogleButton onSuccess={handleGoogleLogin} onError={() => setError(t("login.error.google"))} />
              <FormMessage error={error} />
              <FieldSeparator>{phoneText("divider")}</FieldSeparator>
              <AuthMethodSwitch value={method} onChange={changeMethod} />
            </>
          }
          captcha={<CaptchaRow localized><RecaptchaWidget ref={recaptchaRef} widgetKey="login" /></CaptchaRow>}
          getRecaptchaToken={getRecaptchaToken}
          resetRecaptcha={resetRecaptcha}
          onSignedIn={handlePhoneSignedIn}
        />
      ) : (
      <form onSubmit={handleLogin} onFocus={(e) => setFocused(e.target.id || "")} onBlur={() => setFocused("")} noValidate {...containerProps()}>
        <FieldGroup>
          {justConfirmed && !error && <div {...confirmProps()}><FormMessage success={confirmText("login.confirmed")} /></div>}
          <GoogleButton onSuccess={handleGoogleLogin} onError={() => setError(t("login.error.google"))} />
          <FieldSeparator>{phoneText("divider")}</FieldSeparator>
          <AuthMethodSwitch value={method} onChange={changeMethod} />
          <Field data-invalid={fieldErrors.email ? true : undefined}>
            <FieldLabel htmlFor="login-email">{t("login.emailOrUsername")}</FieldLabel>
            <Input id="login-email" type="text" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus={!justConfirmed} placeholder="you@example.com" className="h-10"
              value={email} aria-invalid={Boolean(fieldErrors.email)}
              onChange={(e) => { setEmail(e.target.value); setError(""); setFieldErrors((f) => ({ ...f, email: undefined })); }} />
            <FieldError>{fieldErrors.email}</FieldError>
          </Field>
          <Field data-invalid={fieldErrors.password ? true : undefined}>
            <div className="flex items-center justify-between">
              <FieldLabel htmlFor="login-password">{t("field.password")}</FieldLabel>
              <Button type="button" variant="link" className="h-auto p-0 text-sm" onClick={handleForgotPasswordClick}>
                {t("login.forgot")}
              </Button>
            </div>
            <PasswordInput showLabel={t("field.showPassword")} hideLabel={t("field.hidePassword")} id="login-password" autoComplete="current-password" placeholder={t("login.passwordPlaceholder")} className="h-10" autoFocus={justConfirmed}
              value={password} aria-invalid={Boolean(fieldErrors.password)} onCapsLock={setCapsLock}
              onChange={(e) => { setPassword(e.target.value); setError(""); setFieldErrors((f) => ({ ...f, password: undefined })); }} />
            <FieldError>{fieldErrors.password}</FieldError>
            {capsLock && !fieldErrors.password && <FieldDescription>{t("field.capsLock")}</FieldDescription>}
          </Field>
          <CaptchaRow localized><RecaptchaWidget ref={recaptchaRef} widgetKey="login" /></CaptchaRow>
          <FormMessage error={error} />
          <Button type="submit" size="lg" className="h-11 rounded-full" disabled={loading}>
            {loading && <Spinner data-icon="inline-start" />}
            {loading ? t("login.submitting") : t("login.submit")}
          </Button>
        </FieldGroup>
      </form>
      )}
    </AuthLayout>
  );
};

export default Login;
