import { adminPath } from "@/config/surface-routes";
import { openOn } from "@/config/surfaces";
import { sessionEndedKey, sessionEnglish } from "@/i18n/use-session-text";
import { sessionEndReason, storeSession } from "@/lib/session";
import { useState, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { API_URL } from "../../config/api";
import RecaptchaWidget from "../../Component/RecaptchaWidget";
import { useRecaptchaScript } from "@/hooks/use-recaptcha-script";
import { CaptchaRow, FormMessage } from "@/components/app/auth-layout";
import { AdminAuthLayout } from "@/components/app/admin/admin-auth-layout";
import { AdminTwoStepSignIn } from "@/components/app/admin/admin-two-step";
import { PasswordInput } from "@/components/app/password-input";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

const AdminLogin = () => {
  const navigate = useNavigate();
  const recaptchaRef = useRef(null);
  useRecaptchaScript();

  const [email, setEmail]           = useState("");
  const [password, setPassword]     = useState("");
  // Why the admin was sent back here (an expired session, a deactivated account): AdminGuard says.
  const location = useLocation();
  const [error, setError]           = useState(() => {
    if (typeof location.state?.reason === "string") return location.state.reason;
    // Sent here by lib/session.js with "?session=ended" (a reason, never a token).
    const endedKey = sessionEndedKey(sessionEndReason(location.search));
    return endedKey ? sessionEnglish(endedKey) : "";
  });
  const [loading, setLoading]       = useState(false);
  const [showForgot, setShowForgot] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetMsg, setResetMsg]     = useState("");

  // The code step of a two-step sign-in. The challenge is kept in memory only.
  const [challenge, setChallenge] = useState("");
  const finishSignIn = ({ token, user, two_step_setup_required: mustSetUp }) => {
    // Verify this is an admin account
    if (user?.role !== "ADMIN") {
      throw new Error("Access denied. This portal is for administrators only.");
    }
    storeSession({ token, user, role: user.role });
    // REQUIRE_ADMIN_2FA: the panel answers nothing until two-step sign-in is on, so start there.
    navigate(mustSetUp ? `${adminPath("settings")}?two-step=required` : adminPath("dashboard"), { replace: true });
  };
  const handleTwoStepSignedIn = (data) => {
    try { finishSignIn(data); } catch (err) { setChallenge(""); setError(err.message); }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    // Get reCAPTCHA token
    const recaptchaToken = (await recaptchaRef.current?.getTokenAsync?.()) || "";

    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase(), password, recaptchaToken }),
      });

      const result = await res.json();

      if (!res.ok) {
        throw new Error(result.errors?.[0]?.message || result.message || "Login failed. Please try again.");
      }

      // An account with two-step sign-in: no session yet, the code step comes next.
      if (result.data?.two_step_required) { setChallenge(result.data.challenge); return; }
      finishSignIn(result.data || result);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
      recaptchaRef.current?.reset?.();
    }
  };

  const handleForgotPassword = async (e) => {
    e.preventDefault();
    setResetMsg("");
    if (!resetEmail.trim()) { setError("Please enter your email address."); return; }
    try {
      const recaptchaToken = (await recaptchaRef.current?.getTokenAsync?.()) || "";
      const res = await fetch(`${API_URL}/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: resetEmail.trim().toLowerCase(), recaptchaToken }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.message || "Failed to send reset OTP.");
      // The code is entered on the app address (sign-in pages live there); on one address this is /verify-otp as before.
      openOn("app", `/verify-otp?email=${encodeURIComponent(resetEmail.trim())}&purpose=PASSWORD_RESET`, navigate);
    } catch (err) {
      setError(err.message);
    } finally {
      recaptchaRef.current?.reset?.();
    }
  };

  if (showForgot) {
    return (
      <AdminAuthLayout
        title="Reset Admin Password"
        description="We'll email you a one-time code."
        footer={
          <Button variant="link" className="h-auto p-0"
            onClick={() => { setShowForgot(false); setError(""); recaptchaRef.current?.reset?.(); }}>
            Back to Log In
          </Button>
        }
      >
        <form onSubmit={handleForgotPassword}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="reset-email">Email Address</FieldLabel>
              <Input id="reset-email" type="email" autoComplete="email" autoFocus className="h-11 transition-[box-shadow,border-color] duration-200" value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)} placeholder="admin@qrcard.com" required />
            </Field>
            <CaptchaRow><RecaptchaWidget ref={recaptchaRef} widgetKey="admin-forgot" /></CaptchaRow>
            <FormMessage error={error} success={resetMsg} />
            <Button type="submit" size="lg" className="h-11 w-full rounded-full transition-[transform,box-shadow,background-color] duration-200 hover:shadow-md active:scale-[0.99]" disabled={loading}>Send Reset Code</Button>
          </FieldGroup>
        </form>
      </AdminAuthLayout>
    );
  }

  if (challenge) {
    return (
      <AdminAuthLayout
        title="Two-Step Sign-In"
        description="Enter the 6-digit code from your authenticator app, or a recovery code."
      >
        <AdminTwoStepSignIn challenge={challenge} onSignedIn={handleTwoStepSignedIn} onBack={(message) => { setChallenge(""); setPassword(""); setError(message || ""); }} />
      </AdminAuthLayout>
    );
  }

  return (
    <AdminAuthLayout title="Welcome Back" description="Sign in with your administrator account.">
      <form onSubmit={handleSubmit}>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="admin-email">Email Address</FieldLabel>
            <Input id="admin-email" type="email" autoComplete="email" autoFocus className="h-11 transition-[box-shadow,border-color] duration-200" value={email}
              onChange={(e) => setEmail(e.target.value)} placeholder="admin@qrcard.com" required />
          </Field>
          <Field>
            <div className="flex items-center justify-between">
              <FieldLabel htmlFor="admin-password">Password</FieldLabel>
              <Button type="button" variant="link" className="h-auto p-0 text-sm"
                onClick={() => { setShowForgot(true); setResetEmail(email); setError(""); recaptchaRef.current?.reset?.(); }}>
                Forgot Password?
              </Button>
            </div>
            <PasswordInput id="admin-password" autoComplete="current-password" className="h-11 transition-[box-shadow,border-color] duration-200" value={password}
              onChange={(e) => setPassword(e.target.value)} placeholder="Your password" required />
          </Field>
          <CaptchaRow><RecaptchaWidget ref={recaptchaRef} widgetKey="admin-login" /></CaptchaRow>
          <FormMessage error={error} />
          <Button type="submit" size="lg" className="h-11 w-full rounded-full transition-[transform,box-shadow,background-color] duration-200 hover:shadow-md active:scale-[0.99]" disabled={loading}>
            {loading && <Spinner data-icon="inline-start" />}
            {loading ? "Signing In" : "Sign In"}
          </Button>
        </FieldGroup>
      </form>
    </AdminAuthLayout>
  );
};

export default AdminLogin;
