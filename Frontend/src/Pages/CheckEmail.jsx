import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { MailCheck } from "lucide-react";
import { AuthLayout, FormMessage } from "@/components/app/auth-layout";
import { LanguageSwitch } from "@/components/app/language-switch";
import { readReferral } from "@/components/app/rewards/referral-ref";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useCountdown } from "@/hooks/use-countdown";
import { useConfirmText } from "@/i18n/use-confirm-text";
import { forgetSignupEmail, readSignupCard, readSignupEmail } from "@/lib/after-signup";
import { confirmProblem, resendSeconds } from "@/lib/confirm-link";
import { signupApi } from "@/services/saasApi";

/*
 * Shown right after the Register form: a confirmation link was emailed, and the account is
 * created only when that link is opened and confirmed. From here the person can ask for the
 * email again (after a pause), start over with another address, or go to the sign-in page.
 */
const CheckEmail = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { t, containerProps } = useConfirmText();
  // From the Register form; after a reload of this page, from the tab's own memory.
  const [email] = useState(() => (typeof location.state?.email === "string" && location.state.email) || readSignupEmail());
  const [wait, startWait] = useCountdown(resendSeconds(location.state?.resendAfter));
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState({ error: "", success: "" });
  // The card as it looked on the Register page; read once, so it survives a reload of this screen.
  const [card] = useState(readSignupCard);
  const [notSent, setNotSent] = useState(location.state?.emailSent === false);

  if (!email) return <Navigate to="/register" replace />;

  const resend = async () => {
    setNotice({ error: "", success: "" });
    setSending(true);
    try {
      const data = await signupApi.resendLink(email, readReferral());
      setNotSent(false);
      setNotice({ error: "", success: t("check.resent") });
      startWait(resendSeconds(data?.resend_after));
    } catch (err) {
      setNotice({ error: t(confirmProblem(err) === "limited" ? "check.limited" : "check.failed"), success: "" });
    } finally {
      setSending(false);
    }
  };

  const leave = (to) => { forgetSignupEmail(); navigate(to); };
  const steps = [t("steps.create"), t("steps.confirm"), t("steps.build")];

  return (
    <AuthLayout
      stage={{
        heading: t("check.stageHeading"),
        steps,
        current: 1,
        stepLabel: t("steps.label", { current: 2, total: steps.length }),
        card: { ...card, email },
      }}
      title={t("check.title")}
      description={<span className="[overflow-wrap:anywhere]">{t("check.sentTo", { email })}</span>}
      textProps={containerProps()}
      headerActions={<LanguageSwitch />}
    >
      <div className="flex flex-col gap-6" {...containerProps()}>
        <div className="flex items-start gap-3 rounded-2xl bg-muted/50 p-4">
          <MailCheck className="mt-0.5 size-5 shrink-0 text-signal" aria-hidden="true" />
          <div className="flex min-w-0 flex-col gap-2 text-sm">
            <p className="text-pretty">{t("check.explain")}</p>
            <p className="text-pretty text-muted-foreground">{t("check.expiry")}</p>
          </div>
        </div>

        {notSent && !notice.success && (
          <Alert variant="destructive">
            <AlertDescription>{t("check.notSent")}</AlertDescription>
          </Alert>
        )}
        <FormMessage error={notice.error} success={notice.success} />

        <div className="flex flex-col gap-3">
          <Button type="button" size="lg" className="h-11 rounded-full" disabled={sending || wait > 0} onClick={resend}>
            {sending && <Spinner data-icon="inline-start" />}
            {sending ? t("check.resending") : wait > 0 ? <span className="tabular-nums">{t("check.resendIn", { seconds: wait })}</span> : t("check.resend")}
          </Button>
          <Button type="button" variant="outline" size="lg" className="h-11 rounded-full" onClick={() => leave("/register")}>
            {t("check.differentEmail")}
          </Button>
          <Button type="button" variant="ghost" size="lg" className="h-11 rounded-full" onClick={() => leave("/login")}>
            {t("check.toLogin")}
          </Button>
        </div>
      </div>
    </AuthLayout>
  );
};

export default CheckEmail;
