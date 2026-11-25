import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { BookmarkCheck, BookmarkPlus, CircleAlert } from "lucide-react";
import { LanguageSwitch } from "@/components/app/language-switch";
import { getInitials, resolveUploadUrl } from "@/components/app/public/helpers";
import { Logo } from "@/components/landing/primitives";
import { SurfaceLink } from "@/components/surface/surface-link";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useQueueErrorText, useQueueText } from "@/i18n/use-queue-text";
import { checkSessionOnce } from "@/lib/session";
import { API_URL } from "@/config/api";
import { hasAuthToken, savedCardsApi } from "@/services/saasApi";

// Where Login, Register and the sign-up code page send people once they are signed in.
const RETURN_KEY = "afterLoginRedirect";
const MET_AT_MAX = 120;
const NOTE_MAX = 500;

function storedUsername() {
  try {
    return JSON.parse(localStorage.getItem("user") || "null")?.username || "";
  } catch {
    return "";
  }
}

const sameUser = (a, b) => String(a || "").toLowerCase() === String(b || "").toLowerCase();

const Shell = ({ children }) => (
  <div className="flex min-h-svh flex-col items-center bg-background px-4 py-6 font-sans text-foreground antialiased">
    <header className="flex w-full max-w-lg items-center justify-between">
      <Link to="/dashboard" aria-label="QRCard"><Logo className="text-lg" /></Link>
      <LanguageSwitch />
    </header>
    <main className="flex w-full max-w-lg flex-1 flex-col justify-center gap-4 py-8">{children}</main>
  </div>
);

/** A whole-page message with ways on: the card cannot be saved, or it has been. */
const Message = ({ icon: Icon, title, body, children }) => (
  <Card>
    <CardHeader>
      <CardTitle className="flex items-center gap-2 text-xl">
        {Icon && <Icon className="size-5 shrink-0 text-signal" aria-hidden="true" />}
        {title}
      </CardTitle>
      <CardDescription className="text-pretty">{body}</CardDescription>
    </CardHeader>
    <CardFooter className="flex flex-wrap gap-2">{children}</CardFooter>
  </Card>
);

/** The card being saved, from the public profile only: photo, name, role and company. */
const CardSummary = ({ card }) => {
  const name = card.full_name || card.username;
  const line = [card.job_title, card.company].filter(Boolean).join(" · ");
  return (
    <div className="flex items-center gap-3 rounded-2xl border bg-muted/40 p-3">
      <Avatar className="size-14">
        <AvatarImage src={resolveUploadUrl(card.avatar_url) || undefined} alt="" />
        <AvatarFallback className="text-base font-medium">{getInitials(name)}</AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-col">
        <span className="text-base font-semibold break-words">{name}</span>
        {line && <span className="text-sm break-words text-muted-foreground">{line}</span>}
        <span className="font-mono text-xs text-muted-foreground">@{card.username}</span>
      </div>
    </div>
  );
};

/**
 * /save-card/:username — "Save to My QRCard". The page a public profile's button opens, on
 * the app address, where the visitor's own session lives. A signed-out visitor is sent to
 * sign in (or register) and comes back here afterwards. It shows the card as the public sees
 * it, takes an optional "where did you meet" and note, and saves it to the visitor's own
 * contacts. The server builds the contact from the public profile; nothing typed here can
 * add a detail the owner keeps private.
 */
const SaveCard = () => {
  const { t } = useQueueText();
  const errorText = useQueueErrorText();
  const navigate = useNavigate();
  const { username } = useParams();
  const signedIn = hasAuthToken();
  const [me] = useState(storedUsername);
  const path = `/save-card/${encodeURIComponent(username)}`;

  const [state, setState] = useState({ key: "", card: null, problem: "" });
  const [metAt, setMetAt] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // "saved" or "already" once the server has answered.
  const [done, setDone] = useState("");

  useEffect(() => {
    if (signedIn) {
      // Back from signing in: the return address has done its job.
      try { if (localStorage.getItem(RETURN_KEY) === path) localStorage.removeItem(RETURN_KEY); } catch { /* storage is blocked */ }
      checkSessionOnce(API_URL);
      return;
    }
    try { localStorage.setItem(RETURN_KEY, path); } catch { /* they can open the link again after signing in */ }
    navigate("/login", { replace: true });
  }, [signedIn, path, navigate]);

  useEffect(() => {
    if (!signedIn) return undefined;
    let alive = true;
    savedCardsApi.card(username)
      .then((card) => {
        if (!alive) return;
        if (card?.inactive) setState({ key: username, card: null, problem: "inactive" });
        else if (!card?.username || card.unclaimed) setState({ key: username, card: null, problem: "notFound" });
        else setState({ key: username, card, problem: "" });
      })
      .catch((err) => { if (alive) setState({ key: username, card: null, problem: err?.status === 404 ? "notFound" : err?.status === 410 ? "inactive" : "failed" }); });
    return () => { alive = false; };
  }, [username, signedIn]);

  if (!signedIn) return null;

  const loading = state.key !== username;
  const card = loading ? null : state.card;
  const problem = loading ? "" : state.problem;
  const name = card ? card.full_name || card.username : "";

  const backToCard = (target = username) => (
    <Button variant="outline" className="rounded-full" asChild>
      <SurfaceLink surface="site" to={`/u/${encodeURIComponent(target)}`}>{t("save.backToCard")}</SurfaceLink>
    </Button>
  );
  const dashboard = (
    <Button variant="outline" className="rounded-full" asChild>
      <Link to="/dashboard">{t("save.goDashboard")}</Link>
    </Button>
  );

  if (loading) {
    return (
      <Shell>
        <Card aria-busy="true" aria-label={t("save.loading")}>
          <CardHeader>
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-4 w-64" />
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Skeleton className="h-20 rounded-2xl" />
            <Skeleton className="h-10" />
          </CardContent>
        </Card>
      </Shell>
    );
  }

  if (problem === "inactive") {
    return <Shell><Message icon={CircleAlert} title={t("save.inactiveTitle")} body={t("save.inactiveBody")}>{dashboard}</Message></Shell>;
  }
  if (problem || !card) {
    return (
      <Shell>
        <Message icon={CircleAlert} title={t("save.notFoundTitle")} body={t(problem === "failed" ? "save.failed" : "save.notFoundBody")}>{dashboard}</Message>
      </Shell>
    );
  }
  if (sameUser(card.username, me)) {
    return <Shell><Message icon={CircleAlert} title={t("save.ownTitle")} body={t("save.ownBody")}>{backToCard(card.username)}{dashboard}</Message></Shell>;
  }

  if (done) {
    return (
      <Shell>
        <Message
          icon={BookmarkCheck}
          title={t(done === "already" ? "save.alreadyTitle" : "save.savedTitle")}
          body={t(done === "already" ? "save.alreadyBody" : "save.savedBody", { name })}
        >
          <Button className="rounded-full" asChild>
            <Link to="/contacts">{t("save.openContacts")}</Link>
          </Button>
          {backToCard(card.username)}
        </Message>
      </Shell>
    );
  }

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await savedCardsApi.save({
        username: card.username,
        ...(metAt.trim() ? { met_at: metAt.trim() } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      setDone(result?.already ? "already" : "saved");
    } catch (err) {
      // The card changed under us (went private, was switched off): show its real state.
      if (err?.status === 404) setState({ key: username, card: null, problem: "notFound" });
      else if (err?.status === 410) setState({ key: username, card: null, problem: "inactive" });
      else setError(errorText(err, "save.failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell>
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">{t("save.title")}</CardTitle>
          <CardDescription className="text-pretty">{t("save.description", { name })}</CardDescription>
        </CardHeader>
        <form onSubmit={submit} noValidate className="flex flex-col gap-6">
          <CardContent className="flex flex-col gap-5">
            <CardSummary card={card} />
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="save-met-at">{t("save.metAt")}</FieldLabel>
                <Input id="save-met-at" maxLength={MET_AT_MAX} placeholder={t("save.metAtPlaceholder")} value={metAt} onChange={(event) => setMetAt(event.target.value)} />
              </Field>
              <Field>
                <FieldLabel htmlFor="save-note">{t("save.note")}</FieldLabel>
                <Textarea id="save-note" rows={3} maxLength={NOTE_MAX} placeholder={t("save.notePlaceholder")} value={note} onChange={(event) => setNote(event.target.value)} />
              </Field>
              {error && <FieldError>{error}</FieldError>}
            </FieldGroup>
          </CardContent>
          <CardFooter className="flex flex-wrap gap-2">
            <Button type="submit" className="rounded-full px-5" disabled={busy}>
              {busy ? <Spinner data-icon="inline-start" /> : <BookmarkPlus data-icon="inline-start" />}
              {t(busy ? "save.saving" : "save.submit")}
            </Button>
            <Button type="button" variant="ghost" className="rounded-full" asChild>
              <SurfaceLink surface="site" to={`/u/${encodeURIComponent(card.username)}`}>{t("save.cancel")}</SurfaceLink>
            </Button>
          </CardFooter>
        </form>
      </Card>
    </Shell>
  );
};

export default SaveCard;
