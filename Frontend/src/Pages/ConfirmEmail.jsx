import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { AuthLayout, FormMessage } from "@/components/app/auth-layout";
import { LanguageSwitch } from "@/components/app/language-switch";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useAccountText } from "@/i18n/use-account-text";
import { readLinkToken, withoutToken } from "@/lib/account-security";
import { clearSession, readToken } from "@/lib/session";
import { accountApi } from "@/services/saasApi";

const problemOf = (error) => {
  const code = error?.body?.code;
  if (code === "LINK_EXPIRED") return "expired";
  if (code === "EMAIL_TAKEN") return "taken";
  if (code === "LINK_INVALID" || error?.status === 400) return "invalid";
  return "failed";
};

/*
 * The page the link in a "confirm your new email address" email opens: /confirm-email?token=…
 *
 * Opening it changes NOTHING: mail scanners open links on their own, so the address is
 * changed only when the person presses the button, which POSTs the token. The token is
 * taken out of the address as the page opens, the page sends no Referer while it is open, and
 * confirming signs nobody in: every session of the account ends and the person signs in
 * again with the new address.
 */
const ConfirmEmail = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { t, containerProps } = useAccountText();

  const [token] = useState(() => readLinkToken(window.location.search));
  const [view, setView] = useState(token ? "checking" : "missing"); // checking | ready | done | missing | invalid | expired | taken
  const [pending, setPending] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const [email, setEmail] = useState("");

  useEffect(() => {
    const clean = withoutToken(location.pathname, location.search, location.hash);
    if (clean !== `${location.pathname}${location.search}${location.hash}`) navigate(clean, { replace: true, state: location.state });
  }, [location, navigate]);

  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "referrer";
    meta.content = "no-referrer";
    document.head.appendChild(meta);
    return () => { meta.remove(); };
  }, []);

  useEffect(() => {
    if (!token) return undefined;
    let cancelled = false;
    accountApi.previewEmailChange(token)
      .then((data) => {
        if (cancelled) return;
        setPending({ username: data?.username || "", email: data?.new_email || "" });
        setView("ready");
      })
      .catch((err) => {
        if (cancelled) return;
        const problem = problemOf(err);
        // The server could not be asked: the button still works, and it decides.
        setView(problem === "failed" ? "ready" : problem);
      });
    return () => { cancelled = true; };
  }, [token]);

  const confirm = async () => {
    if (confirming) return;
    setError("");
    setConfirming(true);
    try {
      const data = await accountApi.confirmEmailChange(token);
      setEmail(data?.email || pending?.email || "");
      // The account's sessions have all ended. If this browser was signed in to it, forget that
      // session quietly so the next page does not open with a "session ended" notice.
      try {
        const remembered = JSON.parse(localStorage.getItem("user") || "null");
        if (readToken() && remembered?.username && remembered.username === data?.username) clearSession({ keepDrafts: true });
      } catch { /* nothing remembered */ }
      setView("done");
    } catch (err) {
      const problem = problemOf(err);
      if (problem === "failed") setError(err?.status === 429 ? t("error.rateLimit") : t("confirm.failed"));
      else setView(problem);
    } finally {
      setConfirming(false);
    }
  };

  const titles = { checking: "confirm.title", ready: "confirm.title", done: "confirm.done.title", missing: "confirm.missing.title", invalid: "confirm.invalid.title", expired: "confirm.expired.title", taken: "confirm.taken.title" };
  const bodies = { checking: "confirm.checking", ready: "confirm.ready", done: "confirm.done.body", missing: "confirm.missing.body", invalid: "confirm.invalid.body", expired: "confirm.expired.body", taken: "confirm.taken.body" };
  const signedIn = Boolean(readToken());

  return (
    <AuthLayout
      stage={{ heading: t("confirm.stageHeading"), body: t("confirm.stageBody"), points: [] }}
      title={t(titles[view])}
      description={<span className="[overflow-wrap:anywhere]">{t(bodies[view], { email })}</span>}
      textProps={containerProps()}
      headerActions={<LanguageSwitch />}
    >
      <div className="flex flex-col gap-6" {...containerProps()}>
        {view === "checking" && (
          <div className="flex flex-col gap-3" role="status" aria-label={t("confirm.checking")}>
            <Skeleton className="h-24 rounded-2xl" />
            <Skeleton className="h-11 rounded-full" />
          </div>
        )}

        {view === "ready" && (
          <>
            {pending && (
              <dl className="flex flex-col gap-3 rounded-2xl bg-muted/50 p-4 text-sm">
                <div className="flex flex-col gap-0.5">
                  <dt className="text-muted-foreground">{t("confirm.username")}</dt>
                  <dd className="font-medium [overflow-wrap:anywhere]" lang="en">{pending.username}</dd>
                </div>
                <div className="flex flex-col gap-0.5">
                  <dt className="text-muted-foreground">{t("confirm.newEmail")}</dt>
                  <dd className="font-medium [overflow-wrap:anywhere]" lang="en">{pending.email}</dd>
                </div>
              </dl>
            )}
            <FormMessage error={error} />
            <Button type="button" size="lg" className="h-11 rounded-full" disabled={confirming} onClick={confirm}>
              {confirming && <Spinner data-icon="inline-start" />}
              {t(confirming ? "confirm.confirming" : "confirm.button")}
            </Button>
            <p className="text-center text-sm text-pretty text-muted-foreground">{t("confirm.note")} {t("confirm.notYou")}</p>
          </>
        )}

        {view === "done" && (
          <Button type="button" size="lg" className="h-11 rounded-full" onClick={() => navigate("/login", { replace: true, state: { email } })}>
            {t("confirm.toLogin")}
          </Button>
        )}

        {["missing", "invalid", "expired", "taken"].includes(view) && (
          <Button type="button" size="lg" variant="secondary" className="h-11 rounded-full" onClick={() => navigate(signedIn ? "/settings" : "/login", { replace: true })}>
            {t(signedIn ? "confirm.toSettings" : "confirm.toLogin")}
          </Button>
        )}
      </div>
    </AuthLayout>
  );
};

export default ConfirmEmail;
