import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { BadgeCheck, CircleAlert, CircleX, Info, Search, ShieldQuestion } from "lucide-react";
import { getInitials, resolveUploadUrl } from "@/components/app/public/helpers";
import { Logo } from "@/components/landing/primitives";
import { SurfaceLink } from "@/components/surface/surface-link";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useIdcheckText } from "@/i18n/use-idcheck-text";
import { cleanIdCodeInput, formatIdCode, formatIdDay, normalizeIdCode } from "@/lib/id-code";
import { idCheckApi } from "@/services/saasApi";

const STATUS = {
  ACTIVE: { icon: BadgeCheck, variant: "secondary", tone: "text-signal" },
  EXPIRED: { icon: CircleAlert, variant: "destructive", tone: "text-destructive" },
  FORMER: { icon: CircleX, variant: "destructive", tone: "text-destructive" },
};

/**
 * The public ID check: /verify-id (type a code) and /verify-id/<code> (the QR on an ID).
 * It shows what the server's record says and nothing else; a code with no record, a malformed
 * one and a team that switched the check off all read the same. Nothing typed is ever put
 * back on the page: only the server's answer and this page's own words.
 */
const VerifyId = () => {
  const { t, lang, containerProps } = useIdcheckText();
  const params = useParams();
  const navigate = useNavigate();
  const code = normalizeIdCode(params.code || "");
  const [typed, setTyped] = useState("");
  const [formError, setFormError] = useState(false);
  // The answer for one code: { code, record } | { code, problem: "notFound" | "rateLimited" | "failed" }.
  const [answer, setAnswer] = useState(null);
  const pageTitle = t("page.title");

  useEffect(() => { document.title = `${pageTitle} — QRCard`; }, [pageTitle]);

  // An address that is not a code (/verify-id/anything-else) is the same "no record".
  const malformed = Boolean(params.code) && !code;

  useEffect(() => {
    if (!code) return undefined;
    let live = true;
    idCheckApi.check(code)
      .then((record) => { if (live) setAnswer({ code, record }); })
      .catch((err) => { if (live) setAnswer({ code, problem: err?.status === 404 ? "notFound" : err?.status === 429 ? "rateLimited" : "failed" }); });
    return () => { live = false; };
  }, [code]);

  const current = answer?.code === code ? answer : null;
  const loading = Boolean(code) && !current;
  const problem = malformed ? "notFound" : current?.problem || null;
  const record = current?.record || null;

  const submit = (event) => {
    event.preventDefault();
    const next = normalizeIdCode(typed);
    if (!next) { setFormError(true); return; }
    setTyped("");
    navigate(`/verify-id/${next}`);
  };

  return (
    <div className="flex min-h-svh flex-col items-center gap-6 bg-background px-5 py-10 font-sans text-foreground antialiased" {...containerProps()}>
      <SurfaceLink surface="site" to="/" aria-label={t("page.back")}><Logo /></SurfaceLink>

      <main className="flex w-full max-w-md flex-col gap-5">
        <header className="flex flex-col gap-1.5 text-center">
          <h1 className="font-sans text-2xl font-medium tracking-tight text-balance">{pageTitle}</h1>
          {!params.code && <p className="text-sm text-pretty text-muted-foreground">{t("page.description")}</p>}
        </header>

        {loading && <Skeleton className="h-72 w-full rounded-3xl" role="status" aria-label={t("form.checking")} />}

        {record && <Record record={record} code={code} lang={lang} />}

        {problem === "notFound" && (
          <Alert variant="destructive">
            <ShieldQuestion aria-hidden="true" />
            <AlertTitle>{t("result.notFound.title")}</AlertTitle>
            <AlertDescription>{t("result.notFound.body")}</AlertDescription>
          </Alert>
        )}
        {(problem === "rateLimited" || problem === "failed") && (
          <Alert variant="destructive">
            <CircleAlert aria-hidden="true" />
            <AlertDescription>{t(problem === "rateLimited" ? "result.rateLimited" : "result.failed")}</AlertDescription>
          </Alert>
        )}

        {!loading && (
          <form onSubmit={submit} noValidate className="flex flex-col gap-3 rounded-3xl bg-card p-5 ring-1 ring-foreground/8">
            <Field data-invalid={formError}>
              <FieldLabel htmlFor="id-code">{params.code ? t("form.again") : t("form.code")}</FieldLabel>
              <Input
                id="id-code"
                lang="en"
                value={typed}
                onChange={(e) => { setTyped(cleanIdCodeInput(e.target.value)); setFormError(false); }}
                placeholder={t("form.placeholder")}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={11}
                className="font-mono tracking-widest"
                aria-invalid={formError}
              />
              {formError ? <FieldError>{t("form.invalid")}</FieldError> : <FieldDescription>{t("form.help")}</FieldDescription>}
            </Field>
            <Button type="submit" className="h-10 rounded-full">
              <Search data-icon="inline-start" />
              {t("form.submit")}
            </Button>
          </form>
        )}

        <Alert>
          <Info aria-hidden="true" />
          <AlertTitle>{t("caution.title")}</AlertTitle>
          <AlertDescription>{t("caution.body")}</AlertDescription>
        </Alert>
      </main>
    </div>
  );
};

/** One record, as the server answered it. Every value is shown as text. */
function Record({ record, code, lang }) {
  const { t } = useIdcheckText();
  const kind = record.kind === "SCHOOL" ? "SCHOOL" : "BUSINESS";
  const status = STATUS[record.status] ? record.status : "FORMER";
  const look = STATUS[status];
  const company = record.company?.name || "";
  const logo = resolveUploadUrl(record.company?.logo_url);
  const photo = resolveUploadUrl(record.photo_url);
  const until = formatIdDay(record.valid_until, lang);
  const checked = record.checked_at ? new Intl.DateTimeFormat(lang === "ne" ? "ne-NP-u-nu-latn" : "en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(record.checked_at)) : "";

  const headline = status === "ACTIVE" ? t(`headline.ACTIVE.${kind}`, { company, name: record.name })
    : status === "EXPIRED" ? t("headline.EXPIRED", { name: record.name, date: until })
      : t(`headline.FORMER.${kind}`, { company, name: record.name });
  const statusLabel = status === "FORMER" ? t(`status.FORMER.${kind}`) : t(`status.${status}`);

  const rows = [
    [t(`label.company.${kind}`), company],
    [t("label.name"), record.name],
    status !== "FORMER" && record.job_title ? [t(`label.jobTitle.${kind}`), record.job_title] : null,
    record.member_no ? [t(`label.memberNo.${kind}`), record.member_no] : null,
    status !== "FORMER" ? [t("label.validUntil"), until || t("label.noEnd")] : null,
  ].filter(Boolean);

  return (
    <section className="flex flex-col gap-4 rounded-3xl bg-card p-5 ring-1 ring-foreground/8" aria-live="polite">
      <div className="flex items-center gap-3">
        {logo && <img src={logo} alt={t("company.logoAlt", { company })} className="h-10 max-w-28 object-contain" />}
        <Badge variant={look.variant} className="ml-auto">
          <look.icon data-icon="inline-start" />
          {statusLabel}
        </Badge>
      </div>

      <div className="flex items-start gap-4">
        {status !== "FORMER" && (photo ? (
          <img src={photo} alt={t("photo.alt", { name: record.name })} className="size-20 shrink-0 rounded-2xl object-cover" />
        ) : (
          <span className="flex size-20 shrink-0 flex-col items-center justify-center rounded-2xl bg-muted text-lg font-semibold" title={t("photo.none")}>
            <span aria-hidden="true">{getInitials(record.name)}</span>
            <span className="sr-only">{t("photo.none")}</span>
          </span>
        ))}
        <div className="flex min-w-0 flex-col gap-1">
          <p className={`text-base font-medium text-pretty ${look.tone}`}>{headline}</p>
          {status === "ACTIVE" && photo && <p className="text-xs text-pretty text-muted-foreground">{t("photo.compare")}</p>}
          {status !== "ACTIVE" && <p className="text-sm text-pretty text-muted-foreground">{t(`advice.${status}`, { company })}</p>}
        </div>
      </div>

      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 border-t pt-4 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-medium break-words">{value}</dd>
          </div>
        ))}
      </dl>

      <p className="text-xs text-pretty text-muted-foreground">
        {record.company?.verified ? t("company.verified", { company }) : t("company.unverified")}
      </p>
      <p className="flex flex-wrap justify-between gap-x-3 gap-y-1 border-t pt-3 text-xs text-muted-foreground">
        <span className="font-mono tracking-wider" lang="en">{formatIdCode(code)}</span>
        {checked && <span>{t("label.checkedAt", { time: checked })}</span>}
      </p>
    </section>
  );
}

export default VerifyId;
