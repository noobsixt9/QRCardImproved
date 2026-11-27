import { homePath } from "@/config/surface-routes";
import { rememberSignupDetails, rememberSignupCard, rememberSignupEmail } from "@/lib/after-signup";
import { finishSignIn } from "@/components/app/auth/finish-sign-in";
import { storeSession } from "@/lib/session";
import { useState, useRef, useEffect } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import RecaptchaWidget from "../Component/RecaptchaWidget";
import { useRecaptchaScript } from "@/hooks/use-recaptcha-script";
import { API_URL, getHeaders, publicHeaders } from "../config/api";
import { RECAPTCHA_INVISIBLE } from "../config/recaptcha";
import { AuthLayout, CaptchaRow, FormMessage, GoogleButton } from "@/components/app/auth-layout";
import { AuthMethodSwitch } from "@/components/app/auth/auth-method-switch";
import { PhoneRegisterForm } from "@/components/app/auth/phone-register-form";
import { TwoStepSignIn } from "@/components/app/auth/two-step-sign-in";
import { usePhoneText } from "@/i18n/use-phone-text";
import { useIdentityText } from "@/i18n/use-identity-text";
import { useAuthText } from "@/i18n/use-auth-text";
import { authErrorText } from "@/lib/auth-errors";
import { LanguageSwitch } from "@/components/app/language-switch";
import { UsernameHint } from "@/components/app/auth/username-hint";
import { useUsernameCheck } from "@/components/app/auth/use-username-check";
import { cleanEmailInput, cleanUsernameInput, refusalReason, usernameProblem } from "@/lib/username-rules";

import { PasswordInput } from "@/components/app/password-input";
import { clearReferral, readReferral, rememberReferral } from "@/components/app/rewards/referral-ref";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldSeparator } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";

/* Guidance only. The one rule the server enforces is eight characters. `label` is a key of the `auth` namespace. */
function passwordStrength(password) {
  if (!password) return { score: 0, label: "" };
  let score = 0;
  if (password.length >= 8) score += 1;
  if (password.length >= 12) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/\d/.test(password) && /[^A-Za-z0-9]/.test(password)) score += 1;
  if (password.length < 8) return { score: 0.5, label: "register.strength.short" };
  return { score, label: score ? `register.strength.${score}` : "" };
}

const Register = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const recaptchaRef = useRef(null);
  useRecaptchaScript();

  // An invite link arrives as ?ref=CODE. It is kept until the account exists, and it rides in the confirmation link.
  const referral = searchParams.get("ref");
  useEffect(() => { rememberReferral(referral); }, [referral]);

  // A username claimed on the landing page arrives as ?username=.
  const [formData, setFormData] = useState(() => ({
    fullName: "",
    username: cleanUsernameInput(searchParams.get("username") || ""),
    email: "", phone: "", password: "",
  }));
  const [error,   setError]   = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  // A two-step code challenge, kept in memory only (an existing account signing in with Google).
  const [challenge, setChallenge] = useState("");
  const [capsLock, setCapsLock] = useState(false);
  const [focused, setFocused] = useState("");
  const [loading, setLoading] = useState(false);
  // "Email | Phone": sign up with an email address (this page's own form) or with a mobile
  // number and an SMS code (components/app/auth/phone-register-form.jsx).
  const [method, setMethod] = useState("email");
  const [phoneStep, setPhoneStep] = useState("number");
  const { t: phoneText } = usePhoneText();
  // The username's own rules as it is typed, then whether it is free (the same check sign-up makes).
  const { t: identityText } = useIdentityText();
  // This page's own words (the `auth` namespace), in the chosen language.
  const { t, containerProps } = useAuthText();
  const captchaMissing = t(RECAPTCHA_INVISIBLE ? "captcha.missing" : "captcha.missingCheckbox");
  const usernameCheck = useUsernameCheck(formData.username);
  const changeMethod = (next) => { setMethod(next); setPhoneStep("number"); setError(""); setFieldErrors({}); recaptchaRef.current?.reset(); };

  // The account was just made with a mobile number: keep the session, put the name on the new
  // profile (the sign-up call has no field for it) and go where every sign-in goes: the plan
  // chooser first, for as long as the server says this account still owes it an answer.
  const handlePhoneCreated = ({ token, user }) => {
    if (!token || !user) return;
    storeSession({ token, user, role: user.role?.toLowerCase() });
    clearReferral();
    const fullName = formData.fullName.trim();
    if (fullName) {
      fetch(`${API_URL}/profile`, { method: "PUT", headers: getHeaders(), body: JSON.stringify({ full_name: fullName }) })
        .catch(() => { /* they can add it on the profile page */ });
    }
    navigate(finishSignIn({ user, home: "/dashboard" }), { replace: true });
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setError("");
    setFieldErrors((f) => ({ ...f, [name]: undefined }));
    if (name === "fullName") {
      setFormData(p => ({ ...p, fullName: value.replace(/[^a-zA-Z\s.'-]/g, "") }));
      return;
    }
    if (name === "phone") {
      // Digits, with the usual punctuation people type in a number.
      setFormData(p => ({ ...p, phone: value.replace(/[^0-9+\s()-]/g, "").slice(0, 20) }));
      return;
    }
    if (name === "username") {
      // Always lower case: `Aarav` and `aarav` are one username.
      setFormData(p => ({ ...p, username: cleanUsernameInput(value) }));
      return;
    }
    setFormData(p => ({ ...p, [name]: value }));
  };

  // The same rules as before, reported next to the field they belong to.
  const validate = () => {
    const errors = {};
    if (!formData.fullName.trim()) errors.fullName = t("register.error.fullName");
    const usernameReason = usernameProblem(formData.username) || (usernameCheck.state === "unavailable" ? usernameCheck.reason : null);
    if (usernameReason) errors.username = identityText(`username.${usernameReason}`);
    if (!formData.email.trim()) errors.email = identityText("email.empty");
    const digits = formData.phone.replace(/\D/g, "");
    if (digits && (digits.length < 7 || digits.length > 15)) errors.phone = t("register.error.phoneInvalid");
    if (!formData.password.trim()) errors.password = t("register.error.password");
    else if (formData.password.length < 8) errors.password = t("register.error.passwordShort");
    return errors;
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setError("");

    const errors = validate();
    setFieldErrors(errors);
    if (Object.keys(errors).length) return;

    const recaptchaToken = await recaptchaRef.current?.getTokenAsync();
    if (!recaptchaToken) { setError(captchaMissing); return; }

    setLoading(true);
    // Sent as it is stored: trimmed and in lower case.
    const email = cleanEmailInput(formData.email);
    try {
      const response = await fetch(`${API_URL}/auth/register/request-link`, {
        method: "POST",
        // The page's language goes with the request: the confirmation email is written in it.
        headers: publicHeaders(),
        body: JSON.stringify({
          username: formData.username.trim(),
          email,
          password: formData.password,
          // Who invited them: the server puts it in the confirmation link, so it survives another device.
          ref: readReferral(),
          recaptchaToken,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        // The server says which rule refused the username or the address: shown in the page's language.
        const usernameReason = refusalReason(result, "username");
        const emailReason = refusalReason(result, "email");
        if (usernameReason || emailReason) {
          setFieldErrors({
            ...(usernameReason ? { username: identityText(`username.${usernameReason}`) } : {}),
            ...(emailReason ? { email: identityText(`email.${emailReason}`) } : {}),
          });
          return;
        }
        // A refusal we know is said in the page's language; anything else as the server put it.
        const msg = authErrorText(result, t, t("register.error.failed"));
        throw new Error(msg);
      }
      // No account exists yet: it is made when the emailed link is confirmed. The sign-up call
      // takes only username, email and password, so the name and phone are kept in this
      // browser, for this address, and put on the profile at its first sign-in (see Login).
      const sentTo = result.data?.email || email;
      rememberSignupDetails({ email: sentTo, fullName: formData.fullName.trim(), phone: formData.phone.trim() });
      rememberSignupEmail(sentTo);
      rememberSignupCard({ name: formData.fullName.trim(), username: formData.username, phone: formData.phone.trim() });
      navigate("/check-email", { state: { email: sentTo, emailSent: result.data?.email_sent !== false, resendAfter: result.data?.resend_after } });
    } catch (err) {
      // Put "already taken" answers on the field they are about.
      if (/username/i.test(err.message)) setFieldErrors({ username: err.message });
      else if (/email/i.test(err.message)) setFieldErrors({ email: err.message });
      else setError(err.message);
    } finally {
      setLoading(false);
      recaptchaRef.current?.reset();
    }
  };

  const handleGoogleLogin = async (credentialResponse) => {
    try {
      setError("");
      if (!credentialResponse.credential) { setError(t("login.error.google")); return; }
      const response = await fetch(`${API_URL}/auth/google`, {
        method: "POST",
        headers: publicHeaders(),
        body: JSON.stringify({ credential: credentialResponse.credential, ref: readReferral() }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(authErrorText(result, t, t("register.error.google")));
      // Google signs an existing account in, and one with two-step sign-in turned on owes its
      // code first: the server answers with a challenge, not a session, so show the same code
      // prompt the Login page does instead of failing with "Invalid response from server".
      if (result.data?.two_step_required) { setChallenge(result.data.challenge); return; }
      const { token, user } = result.data || {};
      if (token && user) {
        completeSignIn({ token, user });
      } else {
        throw new Error(t("server.badResponse"));
      }
    } catch (err) {
      setError(err.message || t("register.error.google"));
    }
  };

  // Google answers the same way for a new account and an existing one. The server says whether
  // this account still owes the plan chooser an answer; a remembered destination (a team
  // invitation opened before signing up) is kept for after it.
  const completeSignIn = ({ token, user }) => {
    if (!token || !user) return;
    clearReferral();
    storeSession({ token, user, role: user.role?.toLowerCase() });
    navigate(user.role === "ADMIN" ? homePath(user.role) : finishSignIn({ user, home: "/dashboard" }), { replace: true });
  };
  const leaveTwoStep = (message) => { setChallenge(""); setError(message || ""); };

  const strength = passwordStrength(formData.password);
  const invalid = (name) => (fieldErrors[name] ? true : undefined);

  if (challenge) {
    return (
      <AuthLayout
        stage={{ heading: t("register.stageHeading"), body: t("register.stageBody") }}
        title={t("login.title")}
        description={t("login.twoStepDescription")}
        textProps={containerProps()}
        headerActions={<LanguageSwitch />}
      >
        <TwoStepSignIn challenge={challenge} onSignedIn={completeSignIn} onBack={leaveTwoStep} />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      stage={{
        heading: t("register.stageHeading"),
        body: t("register.stageBody"),
        steps: [t("register.step.create"), method === "phone" ? t("register.step.verifyNumber") : t("register.step.confirmEmail"), t("register.step.build")],
        current: method === "phone" && phoneStep === "code" ? 1 : 0,
        card: { name: formData.fullName.trim(), username: formData.username, email: method === "phone" ? "" : formData.email.trim(), phone: method === "phone" ? "" : formData.phone.trim() },
        flipped: focused === "password",
      }}
      title={t("register.title")}
      description={t("register.description")}
      footer={<>{t("register.haveAccount")}<Link to="/login">{t("register.logIn")}</Link></>}
      textProps={containerProps()}
      headerActions={<LanguageSwitch />}
    >
      {method === "phone" ? (
        <div onFocus={(e) => setFocused(e.target.name || "")} onBlur={() => setFocused("")}>
          <PhoneRegisterForm
            header={
              <>
                <GoogleButton onSuccess={handleGoogleLogin} onError={() => setError(t("register.error.google"))} />
                <FormMessage error={error} />
                <FieldSeparator>{phoneText("divider")}</FieldSeparator>
                <AuthMethodSwitch value={method} onChange={changeMethod} />
              </>
            }
            captcha={<CaptchaRow localized><RecaptchaWidget ref={recaptchaRef} widgetKey="register" /></CaptchaRow>}
            values={formData}
            usernameCheck={usernameCheck}
            onFieldChange={handleChange}
            getRecaptchaToken={() => recaptchaRef.current?.getTokenAsync() ?? Promise.resolve(null)}
            resetRecaptcha={() => recaptchaRef.current?.reset()}
            referral={readReferral()}
            onStep={setPhoneStep}
            onCreated={handlePhoneCreated}
          />
        </div>
      ) : (
      <form onSubmit={handleRegister} onFocus={(e) => setFocused(e.target.name || "")} onBlur={() => setFocused("")} noValidate {...containerProps()}>
        <FieldGroup>
          <GoogleButton onSuccess={handleGoogleLogin} onError={() => setError(t("register.error.google"))} />
          <FieldSeparator>{phoneText("divider")}</FieldSeparator>
          <AuthMethodSwitch value={method} onChange={changeMethod} />
          <Field data-invalid={invalid("fullName")}>
            <FieldLabel htmlFor="reg-name">{t("field.fullName")}</FieldLabel>
            <Input id="reg-name" type="text" name="fullName" autoComplete="name" autoFocus placeholder="Aarav Shrestha" className="h-10"
              value={formData.fullName} onChange={handleChange} aria-invalid={Boolean(fieldErrors.fullName)} />
            <FieldError>{fieldErrors.fullName}</FieldError>
          </Field>

          <Field data-invalid={invalid("username")}>
            <FieldLabel htmlFor="reg-username">{t("field.username")}</FieldLabel>
            <Input id="reg-username" type="text" name="username" autoComplete="username" placeholder="aarav_s" className="h-10"
              autoCapitalize="none" spellCheck={false} maxLength={20}
              value={formData.username} onChange={handleChange} aria-invalid={Boolean(fieldErrors.username)} />
            <UsernameHint username={formData.username} check={usernameCheck} error={fieldErrors.username} />
          </Field>

          <Field data-invalid={invalid("email")}>
            <FieldLabel htmlFor="reg-email">{t("field.email")}</FieldLabel>
            <Input id="reg-email" type="email" name="email" autoComplete="email" placeholder="you@example.com" className="h-10"
              value={formData.email} onChange={handleChange} aria-invalid={Boolean(fieldErrors.email)} />
            <FieldError>{fieldErrors.email}</FieldError>
          </Field>

          <Field data-invalid={invalid("phone")}>
            <FieldLabel htmlFor="reg-phone">{t("field.phone")} ({t("register.optional")})</FieldLabel>
            <Input id="reg-phone" type="tel" name="phone" inputMode="tel" autoComplete="tel" placeholder="+977 980 000 0000" className="h-10"
              value={formData.phone} onChange={handleChange} aria-invalid={Boolean(fieldErrors.phone)} />
            <FieldError>{fieldErrors.phone}</FieldError>
            <FieldDescription>{t("register.phoneHelp")}</FieldDescription>
          </Field>

          <Field data-invalid={invalid("password")}>
            <FieldLabel htmlFor="reg-password">{t("field.password")}</FieldLabel>
            <PasswordInput showLabel={t("field.showPassword")} hideLabel={t("field.hidePassword")} id="reg-password" name="password" autoComplete="new-password" placeholder={t("field.passwordPlaceholder")} className="h-10"
              value={formData.password} onChange={handleChange} onCapsLock={setCapsLock} aria-invalid={Boolean(fieldErrors.password)} />
            {formData.password && !fieldErrors.password && (
              <div className="flex items-center gap-3">
                <Progress value={(strength.score / 4) * 100} className="h-1.5" aria-label={t("register.strength")} />
                <span className="w-20 shrink-0 text-right text-xs text-muted-foreground">{strength.label ? t(strength.label) : ""}</span>
              </div>
            )}
            <FieldError>{fieldErrors.password}</FieldError>
            {capsLock && <FieldDescription>{t("field.capsLock")}</FieldDescription>}
          </Field>

          <CaptchaRow localized><RecaptchaWidget ref={recaptchaRef} widgetKey="register" /></CaptchaRow>
          <FormMessage error={error} />
          <Button type="submit" size="lg" className="h-11 rounded-full" disabled={loading}>
            {loading && <Spinner data-icon="inline-start" />}
            {loading ? t("register.submitting") : t("register.submit")}
          </Button>
        </FieldGroup>
      </form>
      )}
    </AuthLayout>
  );
};

export default Register;
