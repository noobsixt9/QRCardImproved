import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { surfaces, surfaceLink } from "@/config/surfaces";
import { Check, CircleAlert, Info, LogIn, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { LanguageSwitch } from "@/components/app/language-switch";
import { resolveUploadUrl } from "@/components/app/public/helpers";
import { formatDay } from "@/components/app/teams/team-utils";
import { Logo } from "@/components/landing/primitives";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { useTeamsErrorText, useTeamsText } from "@/i18n/use-teams-text";
import { hasAuthToken, teamsApi } from "@/services/saasApi";

const LOCKS = ["company", "theme", "logo", "disclaimer"];
// Where Login, Register and the sign-up code page send people once they are signed in.
const RETURN_KEY = "afterLoginRedirect";

function storedUsername() {
  try {
    return JSON.parse(localStorage.getItem("user") || "null")?.username || "";
  } catch {
    return "";
  }
}

const Shell = ({ children }) => (
  <div className="flex min-h-svh flex-col items-center bg-background px-4 py-6 font-sans text-foreground antialiased">
    <header className="flex w-full max-w-lg items-center justify-between">
      <Link to="/" aria-label="QRCard"><Logo className="text-lg" /></Link>
      <LanguageSwitch />
    </header>
    <main className="flex w-full max-w-lg flex-1 flex-col justify-center gap-4 py-8">{children}</main>
  </div>
);

/** A whole-page message with one way on: used when there is no invitation to answer. */
const Message = ({ title, body, children }) => (
  <Card>
    <CardHeader>
      <CardTitle className="text-xl">{title}</CardTitle>
      <CardDescription className="text-pretty">{body}</CardDescription>
    </CardHeader>
    <CardFooter className="flex flex-wrap gap-2">{children}</CardFooter>
  </Card>
);

/**
 * /team-invite/:token — the page an invitation link opens. Anyone with the link can read
 * the invitation and decline it; accepting needs a QRCard account, so a signed-out visitor
 * is sent to log in or register and comes back here afterwards.
 */
const TeamInvite = () => {
  const { t } = useTeamsText();
  const errorText = useTeamsErrorText();
  const navigate = useNavigate();
  const location = useLocation();
  const { token } = useParams();
  const signedIn = hasAuthToken();
  const [username] = useState(storedUsername);

  const [state, setState] = useState({ token: "", invite: null, gone: false, failed: false });
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState("");
  const [declineOpen, setDeclineOpen] = useState(false);
  // "accepted" or "declined" once the visitor has answered.
  const [answer, setAnswer] = useState("");

  useEffect(() => {
    let alive = true;
    // Back from signing in: the return address has done its job.
    try {
      if (signedIn && localStorage.getItem(RETURN_KEY) === `/team-invite/${token}`) localStorage.removeItem(RETURN_KEY);
    } catch { /* storage is blocked: nothing to tidy */ }
    teamsApi
      .invite(token)
      .then((invite) => { if (alive) setState({ token, invite, gone: false, failed: false }); })
      .catch((err) => { if (alive) setState({ token, invite: null, gone: err?.status === 404, failed: err?.status !== 404 }); });
    return () => { alive = false; };
  }, [token, signedIn]);

  const loading = state.token !== token;
  const invite = loading ? null : state.invite;
  const team = invite?.team?.name || "";

  const goSignIn = (path) => {
    // Split mode, on the site address: signing in happens on the app address, and what is
    // stored here is not visible there. The app serves this same page, so go to it and let it
    // carry on to sign-in ("?then=login"); someone already signed in there can accept at once.
    if (surfaces.split && surfaces.current === "site") {
      window.location.assign(surfaceLink("app", `/team-invite/${token}?then=${path === "/register" ? "register" : "login"}`).href);
      return;
    }
    try { localStorage.setItem(RETURN_KEY, `/team-invite/${token}`); } catch { /* they can open the link again after signing in */ }
    navigate(path);
  };

  // Arrived from the site address to sign in (see goSignIn): carry on, once.
  const then = new URLSearchParams(location.search).get("then");
  useEffect(() => {
    if (!surfaces.split || (then !== "login" && then !== "register")) return;
    if (signedIn) { navigate(`/team-invite/${token}`, { replace: true }); return; }
    try { localStorage.setItem(RETURN_KEY, `/team-invite/${token}`); } catch { /* they can open the link again after signing in */ }
    navigate(`/${then}`, { replace: true });
  }, [then, signedIn, token, navigate]);

  const accept = async () => {
    try {
      setBusy("accept");
      await teamsApi.acceptInvite(token, confirmed);
      setAnswer("accepted");
    } catch (err) {
      toast.error(errorText(err, "invite.answerFailed"));
      // The invitation changed under us (used, expired, withdrawn): show its real state.
      if ([404, 410].includes(err?.status)) setState({ token, invite: null, gone: true, failed: false });
    } finally {
      setBusy("");
    }
  };

  const decline = async () => {
    try {
      setBusy("decline");
      await teamsApi.declineInvite(token);
      setAnswer("declined");
    } catch (err) {
      toast.error(errorText(err, "invite.answerFailed"));
      if (err?.status === 404) setState({ token, invite: null, gone: true, failed: false });
    } finally {
      setBusy("");
      setDeclineOpen(false);
    }
  };

  if (loading) {
    return (
      <Shell>
        <div className="flex flex-col gap-4" role="status" aria-label={t("invite.loading")}>
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-40 w-full rounded-2xl" />
          <Skeleton className="h-11 w-full rounded-full" />
        </div>
      </Shell>
    );
  }

  const home = (
    <Button asChild variant="outline" className="rounded-full">
      <Link to={signedIn ? "/dashboard" : "/"}>{t("invite.home")}</Link>
    </Button>
  );

  if (answer === "accepted") {
    return (
      <Shell>
        <Message title={t("invite.acceptedTitle", { team })} body={t("invite.acceptedBody")}>
          <Button asChild className="rounded-full"><Link to="/team">{t("invite.viewTeam")}</Link></Button>
          <Button asChild variant="outline" className="rounded-full"><Link to="/digital-profile">{t("invite.viewProfile")}</Link></Button>
        </Message>
      </Shell>
    );
  }
  if (answer === "declined") {
    return <Shell><Message title={t("invite.declinedTitle")} body={t("invite.declinedBody")}>{home}</Message></Shell>;
  }
  if (!invite) {
    return (
      <Shell>
        <Message title={t("invite.goneTitle")} body={state.failed ? t("invite.loadFailed") : t("invite.goneBody")}>{home}</Message>
      </Shell>
    );
  }
  if (invite.state === "expired") {
    return (
      <Shell>
        <Message title={t("invite.expiredTitle")} body={t("invite.expiredBody", { inviter: invite.inviter_name, team })}>{home}</Message>
      </Shell>
    );
  }

  const logoUrl = resolveUploadUrl(invite.team?.logo_url);
  const locked = LOCKS.filter((key) => invite.locked?.[key]);
  const viewer = signedIn ? invite.viewer : null;
  const blocked = viewer?.blocked || "";
  const differentEmail = Boolean(viewer) && !blocked && viewer.email_matches === false;
  const points = [
    ...locked.map((key) => t(`invite.means.${key}`, { team })),
    t("invite.means.off", { team }),
    t("invite.means.change", { team }),
    t("invite.means.yours"),
    t("invite.means.leave"),
  ];

  return (
    <Shell>
      <Card>
        <CardHeader>
          <span className="flex items-center gap-2 font-mono text-[11px] font-medium tracking-[0.18em] text-muted-foreground uppercase">
            <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: invite.team?.brand_color || "currentColor" }} aria-hidden="true" />
            {t("invite.eyebrow")}
          </span>
          <div className="flex items-center gap-3">
            {logoUrl && <img src={logoUrl} alt={t("public.logoAlt", { team })} className="h-10 max-w-24 rounded-md border bg-background object-contain p-1" />}
            <CardTitle className="text-2xl break-words">{t("invite.title", { team })}</CardTitle>
          </div>
          <CardDescription className="text-pretty">
            {t("invite.intro", { inviter: invite.inviter_name, name: invite.name, team })}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p className="text-xs text-muted-foreground">
            {t("invite.sentTo", { email: invite.email_masked })}
            {invite.expires_at ? ` · ${t("invite.expires", { date: formatDay(invite.expires_at) })}` : ""}
          </p>

          <div className="flex flex-col gap-2">
            <h2 className="text-sm font-medium">{t("invite.meansTitle")}</h2>
            <ul className="flex flex-col gap-2 text-sm">
              {points.map((point) => (
                <li key={point} className="flex items-start gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-signal" aria-hidden="true" />
                  <span className="text-pretty">{point}</span>
                </li>
              ))}
            </ul>
          </div>

          {!signedIn && (
            <Alert>
              <Info />
              <AlertTitle>{t("invite.signInTitle")}</AlertTitle>
              <AlertDescription>{t("invite.signInBody")}</AlertDescription>
            </Alert>
          )}

          {signedIn && username && <p className="text-xs text-muted-foreground">{t("invite.signedInAs", { username: `@${username}` })}</p>}

          {blocked && (
            <Alert variant="destructive">
              <CircleAlert />
              <AlertDescription>{t(`error.${blocked}`)}</AlertDescription>
            </Alert>
          )}

          {differentEmail && (
            <Alert>
              <Info />
              <AlertDescription className="flex flex-col gap-3">
                {t("invite.differentEmail", { email: invite.email_masked })}
                <Field orientation="horizontal">
                  <Checkbox id="invite-confirm" checked={confirmed} onCheckedChange={(value) => setConfirmed(value === true)} />
                  <FieldLabel htmlFor="invite-confirm" className="font-normal text-foreground">{t("invite.confirmDifferent", { team })}</FieldLabel>
                </Field>
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
        <CardFooter className="flex flex-col gap-2 sm:flex-row">
          {signedIn ? (
            !blocked && (
              <Button className="h-11 w-full rounded-full sm:flex-1" disabled={Boolean(busy) || (differentEmail && !confirmed)} onClick={accept}>
                <Check data-icon="inline-start" />
                {busy === "accept" ? t("invite.accepting") : t("invite.accept")}
              </Button>
            )
          ) : (
            <>
              <Button className="h-11 w-full rounded-full sm:flex-1" onClick={() => goSignIn("/login")}>
                <LogIn data-icon="inline-start" />
                {t("invite.login")}
              </Button>
              <Button variant="secondary" className="h-11 w-full rounded-full sm:flex-1" onClick={() => goSignIn("/register")}>
                <UserPlus data-icon="inline-start" />
                {t("invite.register")}
              </Button>
            </>
          )}
          <Button variant="ghost" className="h-11 w-full rounded-full sm:w-auto" disabled={Boolean(busy)} onClick={() => setDeclineOpen(true)}>
            {t("invite.decline")}
          </Button>
        </CardFooter>
      </Card>

      <AlertDialog open={declineOpen} onOpenChange={setDeclineOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("invite.declineTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("invite.declineBody", { team })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy === "decline"}>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={busy === "decline"} onClick={(event) => { event.preventDefault(); decline(); }}>
              {busy === "decline" ? t("invite.declining") : t("invite.decline")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Shell>
  );
};

export default TeamInvite;
