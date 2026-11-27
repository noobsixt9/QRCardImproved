import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { AuthLayout, FormMessage } from "@/components/app/auth-layout";
import { NewLinkForm } from "@/components/app/auth/new-link-form";
import { LanguageSwitch } from "@/components/app/language-switch";
import { clearReferral, readReferral } from "@/components/app/rewards/referral-ref";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useConfirmText } from "@/i18n/use-confirm-text";
import { forgetSignupEmail, peekSignupName } from "@/lib/after-signup";
import { confirmProblem, readConfirmParams, withoutConfirmParams } from "@/lib/confirm-link";
import { readToken } from "@/lib/session";
import { signupApi } from "@/services/saasApi";

// The problems that end on a "this link cannot be used" screen with a way to get a new one.
const NEEDS_NEW_LINK = ["expired", "invalid", "missing"];

/*
 * The page a confirmation email's link opens: /confirm-account?token=…
 *
 * Opening it confirms NOTHING. Mail scanners and link previews open links on their own, so
 * the account is created only when the person presses "Confirm Account", which POSTs the
 * token. The token is taken out of the address as the page opens (it is then nowhere but
 * this page's memory), the page sends no Referer while it is open, and confirming signs
 * nobody in: the person is sent to the sign-in page with their address filled in.
 */
const ConfirmAccount = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { t, containerProps } = useConfirmText();

  // Read once, from the address the page was opened with.
  const [link] = useState(() => readConfirmParams(window.location.search));
  const [view, setView] = useState(link.token ? "checking" : "missing");
  const [pending, setPending] = useState(null); // { email, username } the link would create
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const [confirmedEmail, setConfirmedEmail] = useState("");

  // The token leaves the address bar and the history entry at once.
  useEffect(() => {
    const clean = withoutConfirmParams(location.pathname, location.search, location.hash);
    if (clean !== `${location.pathname}${location.search}${location.hash}`) navigate(clean, { replace: true, state: location.state });
  }, [location, navigate]);

  // While this page is open nothing it loads or links to is told the address it came from.
  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "referrer";
    meta.content = "no-referrer";
    document.head.appendChild(meta);
    return () => { meta.remove(); };
  }, []);

  // What the link would create, so the person can see the username before confirming.
  useEffect(() => {
    if (!link.token) return undefined;
    let cancelled = false;
    signupApi.preview(link.token)
      .then((data) => {
        if (cancelled) return;
        setPending({ email: data?.email || "", username: data?.username || "" });
        setView("ready");
      })
      .catch((err) => {
        if (cancelled) return;
        const problem = confirmProblem(err);
        // The server could not be asked: the button still works, and it decides.
        setView(NEEDS_NEW_LINK.includes(problem) ? problem : "ready");
      });
    return () => { cancelled = true; };
  }, [link.token]);

  const confirm = async () => {
    if (confirming) return;
    setError("");
    setConfirming(true);
    try {
      // The referral code from the link itself (it may be opened on another device), else this browser's.
      const data = await signupApi.confirm(link.token, link.ref || readReferral());
      clearReferral();
      forgetSignupEmail();
      const email = data?.email || pending?.email || "";
      if (readToken()) {
        // Someone is signed in here already: confirming never replaces their session.
        setConfirmedEmail(email);
        setView("done");
        return;
      }
      // Passed in the router's state, never in the address.
      navigate("/login", { replace: true, state: { confirmed: true, email } });
    } catch (err) {
      const problem = confirmProblem(err);
      if (problem === "failed" || problem === "limited") setError(t(problem === "limited" ? "page.limited" : "page.failed"));
      else setView(problem);
    } finally {
      setConfirming(false);
    }
  };

  const titles = {
    checking: "page.title", ready: "page.title", done: "done.title", expired: "expired.title", invalid: "invalid.title",
    missing: "missing.title", usernameTaken: "usernameTaken.title", emailTaken: "emailTaken.title",
  };
  const descriptions = {
    checking: "page.checking", ready: "page.readyBody", expired: "expired.body", invalid: "invalid.body",
    missing: "missing.body", usernameTaken: "usernameTaken.body", emailTaken: "emailTaken.body",
  };
  const steps = [t("steps.create"), t("steps.confirm"), t("steps.build")];
  const toLogin = (state) => navigate("/login", { replace: true, state });

  return (
    <AuthLayout
      stage={{
        heading: t("page.stageHeading"),
        body: t("page.stageBody"),
        steps,
        current: 1,
        stepLabel: t("steps.label", { current: 2, total: steps.length }),
        card: { name: peekSignupName(pending?.email || ""), username: pending?.username || "", email: pending?.email || "", phone: "" },
      }}
      title={t(titles[view])}
      description={descriptions[view] ? <span className="[overflow-wrap:anywhere]">{t(descriptions[view], { username: pending?.username || "" })}</span> : undefined}
      textProps={containerProps()}
      headerActions={<LanguageSwitch />}
    >
      <div className="flex flex-col gap-6" {...containerProps()}>
        {view === "checking" && (
          <div className="flex flex-col gap-3" role="status" aria-label={t("page.checking")}>
            <Skeleton className="h-24 rounded-2xl" />
            <Skeleton className="h-11 rounded-full" />
          </div>
        )}

        {view === "ready" && (
          <>
            {pending && (
              <dl className="flex flex-col gap-3 rounded-2xl bg-muted/50 p-4 text-sm">
                <div className="flex flex-col gap-0.5">
                  <dt className="text-muted-foreground">{t("page.username")}</dt>
                  <dd className="font-medium [overflow-wrap:anywhere]" lang="en">{pending.username}</dd>
                </div>
                <div className="flex flex-col gap-0.5">
                  <dt className="text-muted-foreground">{t("page.email")}</dt>
                  <dd className="font-medium [overflow-wrap:anywhere]" lang="en">{pending.email}</dd>
                </div>
              </dl>
            )}
            <FormMessage error={error} />
            <Button type="button" size="lg" className="h-11 rounded-full" disabled={confirming} onClick={confirm}>
              {confirming && <Spinner data-icon="inline-start" />}
              {confirming ? t("page.confirming") : t("page.confirm")}
            </Button>
            {pending && <p className="text-center text-sm text-pretty text-muted-foreground">{t("page.notYou")}</p>}
          </>
        )}

        {view === "done" && (
          <>
            <FormMessage success={t("done.otherSession")} />
            <Button type="button" size="lg" className="h-11 rounded-full" onClick={() => navigate("/dashboard", { replace: true })}>
              {t("done.toDashboard")}
            </Button>
            {confirmedEmail && <p className="text-center text-sm text-muted-foreground [overflow-wrap:anywhere]" lang="en">{confirmedEmail}</p>}
          </>
        )}

        {NEEDS_NEW_LINK.includes(view) && (
          <>
            <NewLinkForm defaultEmail={pending?.email || ""} />
            <Button type="button" variant="ghost" size="lg" className="h-11 rounded-full" onClick={() => navigate("/register")}>
              {t("toRegister")}
            </Button>
          </>
        )}

        {view === "usernameTaken" && (
          <Button type="button" size="lg" className="h-11 rounded-full" onClick={() => navigate("/register", { replace: true })}>
            {t("toRegister")}
          </Button>
        )}

        {view === "emailTaken" && (
          <Button type="button" size="lg" className="h-11 rounded-full" onClick={() => toLogin({ email: pending?.email || "" })}>
            {t("done.toLogin")}
          </Button>
        )}
      </div>
    </AuthLayout>
  );
};

export default ConfirmAccount;
