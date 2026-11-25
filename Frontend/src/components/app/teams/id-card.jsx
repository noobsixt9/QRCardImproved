import { useEffect, useState } from "react"
import { Printer, ShieldCheck } from "lucide-react"
import { getInitials, resolveUploadUrl } from "@/components/app/public/helpers"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"
import { useIdcheckText } from "@/i18n/use-idcheck-text"
import { formatIdDay } from "@/lib/id-code"
import { cn } from "@/lib/utils"
import { idCheckApi } from "@/services/saasApi"

const HEX = /^#[0-9a-f]{6}$/i

/**
 * A staff or student ID drawn as a card: the organisation, the photo, the name, the job title
 * or programme, the number, the last valid day and the QR that opens the public check.
 * `id` is what GET /teams/membership/id or …/members/:id/card answers. After the last valid
 * day (or once the member is switched off) the card is stamped and greyed.
 */
export function IdCardView({ id, className }) {
  const { t, lang } = useIdcheckText()
  const school = id.kind === "SCHOOL"
  const kind = school ? "SCHOOL" : "BUSINESS"
  const brand = HEX.test(id.team?.brand_color || "") ? id.team.brand_color : "#2e8b65"
  const logo = resolveUploadUrl(id.team?.logo_url)
  const photo = resolveUploadUrl(id.photo_url)
  const invalid = id.status === "EXPIRED" || id.status === "FORMER"
  const until = formatIdDay(id.valid_until, lang)

  return (
    <div className={cn("id-card-print relative w-full max-w-sm overflow-hidden rounded-2xl border bg-card text-card-foreground shadow-sm", className)}>
      {/* The team's own colour, so it is set inline. */}
      <div className="flex items-center gap-3 px-4 py-3 text-white" style={{ backgroundColor: brand }}>
        {logo ? <img src={logo} alt="" className="h-8 max-w-24 rounded bg-white/90 object-contain p-0.5" /> : <ShieldCheck className="size-6 shrink-0" aria-hidden="true" />}
        <div className="flex min-w-0 flex-col leading-tight">
          <span className="truncate text-sm font-semibold">{id.team?.name}</span>
          <span className="text-[11px] tracking-wide uppercase opacity-90">{t(school ? "idcard.student" : "idcard.staff")}</span>
        </div>
      </div>

      <div className={cn("flex gap-4 p-4", invalid && "opacity-60 grayscale")}>
        {photo ? (
          <img src={photo} alt="" className="size-20 shrink-0 rounded-xl object-cover" />
        ) : (
          <span className="flex size-20 shrink-0 items-center justify-center rounded-xl bg-muted text-xl font-semibold" aria-hidden="true">{getInitials(id.name)}</span>
        )}
        <dl className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm">
          <div className="flex flex-col">
            <dt className="sr-only">{t("label.name")}</dt>
            <dd className="truncate font-sans text-base font-semibold tracking-tight">{id.name}</dd>
          </div>
          {id.job_title && (
            <div className="flex flex-col">
              <dt className="text-[11px] text-muted-foreground">{t(`label.jobTitle.${kind}`)}</dt>
              <dd className="truncate">{id.job_title}</dd>
            </div>
          )}
          {id.member_no && (
            <div className="flex flex-col">
              <dt className="text-[11px] text-muted-foreground">{t(`label.memberNo.${kind}`)}</dt>
              <dd className="truncate font-mono text-xs" lang="en">{id.member_no}</dd>
            </div>
          )}
          <div className="flex flex-col">
            <dt className="text-[11px] text-muted-foreground">{t("label.validUntil")}</dt>
            <dd>{until || t("label.noEnd")}</dd>
          </div>
        </dl>
      </div>

      {id.qr_data_url ? (
        <div className={cn("flex items-center gap-3 border-t px-4 py-3", invalid && "opacity-60 grayscale")}>
          <img src={id.qr_data_url} alt={t("idcard.qrAlt")} className="size-24 shrink-0 rounded-md bg-white" />
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-xs text-pretty text-muted-foreground">{t("idcard.scan")}</span>
            <span className="font-mono text-sm font-medium tracking-wider" lang="en">{id.code_text}</span>
          </div>
        </div>
      ) : (
        <p className="border-t px-4 py-3 text-xs text-pretty text-muted-foreground">{t("idcard.off")}</p>
      )}

      {invalid && (
        <Badge variant="destructive" className="absolute top-16 right-3 rotate-6 px-3 py-1 text-sm tracking-wide uppercase">
          {t(id.status === "EXPIRED" ? "idcard.expired" : "idcard.former")}
        </Badge>
      )}
    </div>
  )
}

/** The owner's view of one member's ID, with Print. `member` is a row of the ID Check tab, or null. */
export function IdCardDialog({ teamId, member, onOpenChange }) {
  const { t, containerProps } = useIdcheckText()
  return (
    <Dialog open={Boolean(member)} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md" {...containerProps()}>
        <DialogHeader>
          <DialogTitle>{t("idcard.dialogTitle", { name: member?.name || "" })}</DialogTitle>
          <DialogDescription className="sr-only">{t("idcard.dialogDescription")}</DialogDescription>
        </DialogHeader>
        {member && <LoadedCard key={member.id} teamId={teamId} memberId={member.id} />}
      </DialogContent>
    </Dialog>
  )
}

function LoadedCard({ teamId, memberId }) {
  const { t } = useIdcheckText()
  const [state, setState] = useState({ id: null, failed: false })

  useEffect(() => {
    let live = true
    idCheckApi.card(teamId, memberId)
      .then((id) => { if (live) setState({ id, failed: false }) })
      .catch(() => { if (live) setState({ id: null, failed: true }) })
    return () => { live = false }
  }, [teamId, memberId])

  if (state.failed) return <Alert variant="destructive"><AlertDescription>{t("idcard.loadFailed")}</AlertDescription></Alert>
  if (!state.id) return <Skeleton className="h-64 w-full rounded-2xl" />
  return (
    <>
      <IdCardView id={state.id} className="mx-auto" />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => window.print()}>
          <Printer data-icon="inline-start" />
          {t("idcard.print")}
        </Button>
      </DialogFooter>
    </>
  )
}
