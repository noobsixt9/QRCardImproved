import { useState } from "react"
import { REGEXP_ONLY_DIGITS } from "input-otp"
import { ChevronDown, CircleAlert, Info, RefreshCcw } from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import { VerifiedIcon } from "@/components/app/verified-icon"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { useDraft } from "@/data/draft-store"
import { useVerifyErrorText, useVerifyText } from "@/i18n/use-verify-text"
import { monthYear } from "@/components/app/public/verification-utils"
import { TeamLockNote } from "@/components/app/teams/team-notice"
import { useSecondsUntil } from "./use-verified-email"

const CODE_LENGTH = 6
const BUTTON = "h-9 shrink-0 rounded-full px-4"
const text = (value) => (typeof value === "string" ? value.trim() : "")

/**
 * One verification (workplace or education): what it is for, its current state, and the
 * two steps that set it up, sending a code to an email address and entering it.
 */
function VerificationRow({ kind, slot, minutes, unpublished, team, actions }) {
  const { t, toastOptions } = useVerifyText()
  const errorText = useVerifyErrorText()
  const isStudent = kind === "STUDENT"
  const id = `dp-verify-${isStudent ? "student" : "work"}`

  const [email, setEmail] = useState("")
  const [code, setCode] = useState("")
  // "email" once the owner has asked to verify: the address form is open
  const [mode, setMode] = useState("auto")
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState("")
  const [triesLeft, setTriesLeft] = useState(null)

  const { subject, verified, pending } = slot
  // Granted by QRCard from a document, not with an email code: there is no domain to name.
  const manual = verified?.method === "ADMIN"
  // QRCard removed this verification and the owner has not verified again.
  const revokedAt = !verified && !pending ? slot.revoked_at : null
  const active = verified?.active === true
  const stale = Boolean(verified) && !active
  const showCode = Boolean(subject) && Boolean(pending) && mode !== "email"
  const showEmail = Boolean(subject) && !showCode && mode === "email"
  const resendIn = useSecondsUntil(pending?.resend_at)

  const statusKey = active ? "status.active" : showCode ? "status.pending" : stale ? "status.stale" : "status.none"
  const openForm = () => { setMode("email"); setError("") }

  const run = async (name, task) => {
    setBusy(name)
    setError("")
    try {
      await task()
    } catch (err) {
      if (typeof err?.body?.attempts_left === "number") setTriesLeft(err.body.attempts_left)
      if (name === "verify") setCode("")
      setError(errorText(err))
    } finally {
      setBusy(null)
    }
  }

  const send = (address) => run("send", async () => {
    const sent = await actions.request(kind, address)
    setCode("")
    setTriesLeft(null)
    setMode("auto")
    toast.success(t("toast.sent", { email: sent.pending?.email_masked || address }), toastOptions)
  })

  const submitEmail = (e) => {
    e.preventDefault()
    const address = email.trim()
    if (!address.includes("@")) { setError(t("error.INVALID_EMAIL")); return }
    send(address)
  }

  const submitCode = (e) => {
    e.preventDefault()
    if (code.length !== CODE_LENGTH) { setError(t("error.codeLength")); return }
    run("verify", async () => {
      const state = await actions.confirm(kind, code)
      setEmail("")
      setCode("")
      setTriesLeft(null)
      setMode("auto")
      const shown = state?.[isStudent ? "student" : "work"]?.verified?.active === true
      toast.success(t(shown ? "toast.verified" : "toast.verifiedHidden"), toastOptions)
    })
  }

  // The full address is only known here while the page stays open; after a reload it is typed again.
  const resend = () => (email.trim() ? send(email.trim()) : setMode("email"))

  const remove = () => run("remove", async () => {
    await actions.remove(kind)
    setMode("auto")
    setCode("")
    toast.success(t("toast.removed"), toastOptions)
  })

  const removeButton = (
    <Button type="button" variant="outline" className={BUTTON} disabled={busy !== null} onClick={remove}>
      {busy === "remove" && <Spinner data-icon="inline-start" />}
      {busy === "remove" ? t("action.removing") : t("action.remove")}
    </Button>
  )

  return (
    <section className="flex flex-col gap-4" aria-labelledby={`${id}-title`}>
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 id={`${id}-title`} className="text-sm font-medium">{t(isStudent ? "kind.student" : "kind.work")}</h3>
          <Badge variant={active ? "secondary" : "outline"}>
            {active && <VerifiedIcon data-icon="inline-start" className="text-signal" />}
            {stale && !showCode && <RefreshCcw data-icon="inline-start" />}
            {t(statusKey)}
          </Badge>
        </div>
        {!active && isStudent && (
          <p className="max-w-prose text-sm text-pretty text-muted-foreground">
            {t("kind.studentHelp")}
          </p>
        )}
        {subject && (
          <p className="text-sm break-words text-muted-foreground">
            {t(isStudent ? "subject.student" : "subject.work", { subject })}
          </p>
        )}
        {team && <TeamLockNote team={team}>{t("subject.team", { team })}</TeamLockNote>}
        {unpublished && !team && <p className="max-w-prose text-sm text-pretty text-muted-foreground">{t("subject.unpublished")}</p>}
      </div>

      {!subject && (
        <Alert>
          <Info />
          <AlertTitle>{t(isStudent ? "subject.missingStudentTitle" : "subject.missingWorkTitle")}</AlertTitle>
          <AlertDescription>
            <p className="text-pretty">{t(isStudent ? "subject.missingStudent" : "subject.missingWork")}</p>
          </AlertDescription>
        </Alert>
      )}

      {active && (
        <div className="flex flex-col gap-3 rounded-xl border bg-muted/30 p-4">
          <p className="flex items-start gap-2 text-sm text-pretty">
            <VerifiedIcon className="mt-0.5 size-5 shrink-0 text-signal" />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {manual
                ? t("active.bodyAdmin", { date: monthYear(verified.at, t) })
                : t("active.body", { domain: verified.domain, date: monthYear(verified.at, t) })}
            </span>
          </p>
          <div className="flex flex-wrap gap-2">
            {!showEmail && !showCode && (
              <Button type="button" variant="outline" className={BUTTON} disabled={busy !== null} onClick={openForm}>
                {t("action.change")}
              </Button>
            )}
            {removeButton}
          </div>
        </div>
      )}

      {stale && (
        <Alert>
          <RefreshCcw />
          <AlertTitle>{t("status.stale")}</AlertTitle>
          <AlertDescription>
            <p className="text-pretty [overflow-wrap:anywhere]">
              {manual
                ? t(subject ? "stale.bodyAdmin" : "stale.bodyAdminEmpty", { previous: verified.for, subject })
                : t(subject ? "stale.body" : "stale.bodyEmpty", { domain: verified.domain, previous: verified.for, subject })}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">{removeButton}</div>
          </AlertDescription>
        </Alert>
      )}

      {revokedAt && (
        <Alert>
          <Info />
          <AlertTitle>{t("revoked.title")}</AlertTitle>
          <AlertDescription>
            <p className="text-pretty">{t("revoked.body", { date: monthYear(revokedAt, t) })}</p>
          </AlertDescription>
        </Alert>
      )}

      {Boolean(subject) && !active && !showEmail && !showCode && (
        <div>
          <Button type="button" className={BUTTON} disabled={busy !== null} onClick={openForm}>
            {t(isStudent ? "action.verifyStudent" : "action.verifyWork")}
          </Button>
        </div>
      )}

      {showEmail && (
        <form onSubmit={submitEmail} noValidate>
          <FieldGroup>
            <Field data-invalid={error ? true : undefined}>
              <FieldLabel htmlFor={`${id}-email`}>{t(isStudent ? "form.studentEmail" : "form.workEmail")}</FieldLabel>
              <Input
                id={`${id}-email`}
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                className="h-10"
                value={email}
                onChange={(e) => { setEmail(e.target.value); setError("") }}
                placeholder={t(isStudent ? "form.emailStudentPlaceholder" : "form.emailWorkPlaceholder")}
                maxLength={254}
                aria-invalid={error ? true : undefined}
              />
              <FieldDescription>{t("form.emailHelp")}</FieldDescription>
              {error && <FieldError>{error}</FieldError>}
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" className={BUTTON} disabled={busy !== null || (Boolean(pending) && resendIn > 0)}>
                {busy === "send" && <Spinner data-icon="inline-start" />}
                {busy === "send"
                  ? t("form.sending")
                  : pending && resendIn > 0
                    ? t("form.resendIn", { seconds: resendIn })
                    : t("form.send")}
              </Button>
              {pending && (
                <Button type="button" variant="ghost" className={BUTTON} disabled={busy !== null} onClick={() => { setMode("auto"); setError("") }}>
                  {t("form.backToCode")}
                </Button>
              )}
              {!pending && (
                <Button type="button" variant="ghost" className={BUTTON} disabled={busy !== null} onClick={() => { setMode("auto"); setError("") }}>
                  {t("action.cancel")}
                </Button>
              )}
            </div>
          </FieldGroup>
        </form>
      )}

      {showCode && (
        <form onSubmit={submitCode} noValidate>
          <FieldGroup>
            <Field data-invalid={error ? true : undefined}>
              <FieldLabel htmlFor={`${id}-code`}>{t("form.code")}</FieldLabel>
              <InputOTP
                id={`${id}-code`}
                maxLength={CODE_LENGTH}
                pattern={REGEXP_ONLY_DIGITS}
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(value) => { setCode(value); setError("") }}
                disabled={busy === "verify"}
                aria-invalid={error ? true : undefined}
              >
                <InputOTPGroup>
                  {Array.from({ length: CODE_LENGTH }, (_, index) => (
                    <InputOTPSlot key={index} index={index} className="size-10 text-base" aria-invalid={error ? true : undefined} />
                  ))}
                </InputOTPGroup>
              </InputOTP>
              <FieldDescription className="[overflow-wrap:anywhere]">
                {t("form.codeSentTo", { email: pending.email_masked, minutes })}
                {typeof triesLeft === "number" && triesLeft > 0 && <> {t("form.attemptsLeft", { count: triesLeft })}</>}
              </FieldDescription>
              {error && <FieldError>{error}</FieldError>}
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" className={BUTTON} disabled={busy !== null}>
                {busy === "verify" && <Spinner data-icon="inline-start" />}
                {busy === "verify" ? t("form.verifying") : t("form.verify")}
              </Button>
              <Button type="button" variant="outline" className={BUTTON} disabled={busy !== null || resendIn > 0} onClick={resend}>
                {busy === "send" && <Spinner data-icon="inline-start" />}
                {resendIn > 0 ? t("form.resendIn", { seconds: resendIn }) : t("form.resend")}
              </Button>
              <Button type="button" variant="ghost" className={BUTTON} disabled={busy !== null} onClick={openForm}>
                {t("form.changeEmail")}
              </Button>
            </div>
          </FieldGroup>
        </form>
      )}

      {/* Without a form on screen, a failed Remove still needs somewhere to say so. */}
      {error && !showEmail && !showCode && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </section>
  )
}

/**
 * "Verifications" in My Profile → Details. The owner verifies where they work or study with
 * an email address from that organisation; the public profile then shows the verified icon
 * after their name, opening a panel that says what was verified and what it does not
 * guarantee. It acts at once on the published profile, so unlike the other sections it has
 * no draft to save.
 *
 * `verifications` is the result of useVerifications(), held by the page so its preview can
 * show the icon too. `companyTeam` is the team's name while it sets the company on the card.
 */
export function VerificationsSection({ verifications, companyTeam = "" }) {
  const { t } = useVerifyText()
  const errorText = useVerifyErrorText()
  const { profile, draft } = useDraft()
  const { state, loading, error, retry, request, confirm, remove } = verifications
  const actions = { request, confirm, remove }

  const draftKeys = Object.keys(draft || {})
  const workUnpublished = draftKeys.includes("company")
  const studentUnpublished =
    draftKeys.includes("profile_type") ||
    (draftKeys.includes("student") && text(draft?.student?.institution) !== text(profile?.student?.institution))

  const student = state?.student
  // A verification QRCard granted from a document: what it means is explained beside the email one.
  const hasManual = [state?.work, student].some((slot) => slot?.verified?.method === "ADMIN")
  const showStudent = Boolean(student) && (
    student.available || Boolean(student.verified) || Boolean(student.pending) || draft?.profile_type === "STUDENT"
  )

  return (
    <Card id="section-verifications" className={`${PANEL} scroll-mt-20`}>
      <CardHeader>
        <CardTitle className="flex items-center gap-1.5 text-base">
          {t("section.title")}
          <VerifiedIcon className="size-5 text-signal" />
        </CardTitle>
        <CardDescription>{t("section.description")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {/* Kept folded so the section stays short this high up the page. */}
        <Collapsible>
          <CollapsibleTrigger asChild>
            <Button type="button" variant="ghost" className="group h-8 self-start rounded-full px-3 text-muted-foreground">
              <Info data-icon="inline-start" />
              {t("section.meansTitle")}
              <ChevronDown data-icon="inline-end" className="transition-transform group-data-[state=open]:rotate-180" />
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="flex flex-col gap-2 pt-2 text-sm text-muted-foreground">
            <p className="max-w-prose text-pretty">{t("section.means")}</p>
            {hasManual && <p className="max-w-prose text-pretty">{t("section.meansAdmin")}</p>}
            <p className="max-w-prose text-pretty">{t("section.privacy")}</p>
          </CollapsibleContent>
        </Collapsible>

        {loading && (
          <div className="flex flex-col gap-3" role="status" aria-label={t("section.loading")}>
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-10 w-full" />
          </div>
        )}

        {error && !loading && (
          <Alert variant="destructive">
            <CircleAlert />
            <AlertTitle>{t("section.loadFailed")}</AlertTitle>
            <AlertDescription>
              <p className="text-pretty">{errorText(error)}</p>
              <Button type="button" variant="outline" className={`${BUTTON} mt-3`} onClick={retry}>{t("action.retry")}</Button>
            </AlertDescription>
          </Alert>
        )}

        {state && (
          <>
            <Separator />
            <VerificationRow
              kind="WORK"
              slot={state.work}
              minutes={state.code_ttl_minutes}
              unpublished={workUnpublished}
              team={state.work.locked_by || companyTeam}
              actions={actions}
            />
            {showStudent && (
              <>
                <Separator />
                <VerificationRow
                  kind="STUDENT"
                  slot={student}
                  minutes={state.code_ttl_minutes}
                  unpublished={studentUnpublished}
                  actions={actions}
                />
              </>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
