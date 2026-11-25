import { useState } from "react"
import { FlaskConical, Settings2 } from "lucide-react"
import { toast } from "sonner"
import { PURCHASE_STATE, purchaseState } from "@/components/app/plans/purchase"
import { dateInputValue, seatLine, TEAM_PLAN_STATE, teamPlanName, teamPlanRequest } from "@/components/app/admin/team-plan-admin"
import { longDate } from "@/components/app/admin/users-admin"
import { PasswordInput } from "@/components/app/password-input"
import { formatPaisa } from "@/components/app/print/payment"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { adminTeamsApi } from "@/services/saasApi"

const NO_PLAN = "none"

/* The form: mounted only while the dialog is open, so it always starts from the team as it is. */
function SetPlanForm({ team, onCancel, onSaved }) {
  const current = team.team_plan
  const [form, setForm] = useState({
    planId: current.state === "none" ? "" : current.plan?.id || "",
    expires: dateInputValue(current.expires_at),
    seats: Number.isInteger(team.team_plan.seat_limit) ? String(team.team_plan.seat_limit) : "",
    note: "",
  })
  // "password" for an admin who has one; the server answers USERNAME_REQUIRED for an admin
  // who only signs in with Google, and the form then asks for their own username instead.
  const [mode, setMode] = useState("password")
  const [secret, setSecret] = useState("")
  const [error, setError] = useState("")
  const [sending, setSending] = useState(false)
  const byUsername = mode === "username"
  const set = (key) => (value) => { setForm((prev) => ({ ...prev, [key]: value })); setError("") }
  const noPlan = !form.planId
  // A plan the team is on that can no longer be assigned (switched off) is still listed, so it is not lost by opening the form.
  const options = team.assignable_plans.some((plan) => plan.id === current.plan?.id) || !current.plan?.id || current.state === "none"
    ? team.assignable_plans
    : [...team.assignable_plans, { id: current.plan.id, name: `${current.plan.name} (not assignable now)`, billing: current.plan.billing }]

  const submit = async (event) => {
    event.preventDefault()
    const request = teamPlanRequest(form)
    if (request.error) { setError(request.error); return }
    if (!secret.trim()) { setError(byUsername ? "Type your own username to confirm." : "Enter your own password to confirm."); return }
    setSending(true)
    setError("")
    try {
      const updated = await adminTeamsApi.setTeamPlan(team.id, { ...request.body, ...(byUsername ? { username: secret.trim() } : { password: secret }) })
      onSaved(updated)
    } catch (err) {
      const code = err.body?.code
      if (code === "USERNAME_REQUIRED") { setMode("username"); setSecret("") }
      else if (code === "PASSWORD_REQUIRED") { setMode("password"); setSecret("") }
      else setError(err.message || "The team plan could not be set.")
      setSending(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="team-plan-set-plan">Team Plan</FieldLabel>
          <Select value={form.planId || NO_PLAN} onValueChange={(value) => set("planId")(value === NO_PLAN ? "" : value)}>
            <SelectTrigger id="team-plan-set-plan" className="h-10 w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value={NO_PLAN}>No Team Plan (free allowance)</SelectItem>
                {options.map((plan) => (
                  <SelectItem key={plan.id} value={plan.id}>{plan.name}{plan.billing === "CUSTOM" ? " · Custom" : ""}{plan.badge === "COMING_SOON" ? " · Not on sale" : ""}</SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="team-plan-set-expires">Active Until</FieldLabel>
            <Input id="team-plan-set-expires" type="date" className="h-10" disabled={noPlan} value={noPlan ? "" : form.expires} onChange={(e) => set("expires")(e.target.value)} />
            <FieldDescription>Leave empty for no end date.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="team-plan-set-seats">Seat Limit</FieldLabel>
            <Input id="team-plan-set-seats" type="number" inputMode="numeric" min={1} step={1} className="h-10 tabular-nums" disabled={noPlan} value={noPlan ? "" : form.seats} onChange={(e) => set("seats")(e.target.value)} />
            <FieldDescription>{current.seats.used} in use. Leave empty for no cap.</FieldDescription>
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor="team-plan-set-note">Note to the Owner</FieldLabel>
          <Textarea id="team-plan-set-note" rows={2} maxLength={200} value={form.note} onChange={(e) => set("note")(e.target.value)} placeholder="e.g. Invoice 12" />
          <FieldDescription>Sent to the owner.</FieldDescription>
        </Field>
        <Field data-invalid={error ? true : undefined}>
          <FieldLabel htmlFor="team-plan-set-confirm">{byUsername ? "Your Username" : "Your Password"}</FieldLabel>
          {byUsername ? (
            <Input id="team-plan-set-confirm" className="h-10" autoComplete="off" autoCapitalize="none" spellCheck={false} value={secret} onChange={(e) => { setSecret(e.target.value); setError("") }} aria-invalid={error ? true : undefined} />
          ) : (
            <PasswordInput id="team-plan-set-confirm" className="h-10" autoComplete="current-password" value={secret} onChange={(e) => { setSecret(e.target.value); setError("") }} aria-invalid={error ? true : undefined} />
          )}
          {error
            ? <FieldError>{error}</FieldError>
            : <FieldDescription>{byUsername ? "No password on your account. Type your username." : "Your own password."}</FieldDescription>}
        </Field>
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="outline" className="h-10 rounded-full px-4" disabled={sending} onClick={onCancel}>Cancel</Button>
        <Button type="submit" className="h-10 rounded-full px-4" disabled={sending}>
          {sending && <Spinner data-icon="inline-start" />}
          {sending ? "Checking…" : "Set Team Plan"}
        </Button>
      </DialogFooter>
    </form>
  )
}

/**
 * The team's real plan in the admin's team panel: the plan, its expiry and seats, the team's
 * own plan purchases, and "Set Team Plan" (for an enterprise deal or a correction; asks for
 * the acting admin's password). `onChanged(team)` is told the team's new detail.
 */
export function TeamPlanSection({ team, onChanged }) {
  const [open, setOpen] = useState(false)
  const plan = team.team_plan
  const state = TEAM_PLAN_STATE[plan.state] || TEAM_PLAN_STATE.none
  const capped = Number.isInteger(plan.seats.limit)

  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
        <div className="col-span-2 sm:col-span-1">
          <dt className="text-xs text-muted-foreground">Team Plan</dt>
          <dd className="mt-1 flex flex-wrap items-center gap-2 text-sm font-medium [overflow-wrap:anywhere]">
            {teamPlanName(plan)}
            <Badge variant={state.variant}>{state.label}</Badge>
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{plan.state === "lapsed" ? "Ended" : "Active Until"}</dt>
          <dd className="mt-1 text-sm font-medium">
            {plan.state === "none" ? "—" : plan.expires_at ? `${longDate(plan.expires_at)}${plan.state === "active" ? ` · ${plan.days_left} days left` : ""}` : "No end date"}
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="text-xs text-muted-foreground">Seats</dt>
          <dd className="mt-1 flex flex-col gap-2 text-sm font-medium tabular-nums">
            {seatLine(plan)}
            {capped && <Progress value={Math.min(100, Math.round((plan.seats.used / plan.seats.limit) * 100))} className="h-2" aria-label={seatLine(plan)} />}
          </dd>
        </div>
      </dl>

      {!plan.enforced && (
        <Alert>
          <FlaskConical aria-hidden="true" />
          <AlertTitle>Seat Limits Are Not Applied Yet</AlertTitle>
          <AlertDescription>Plan limits are switched off on this server (ENFORCE_PLAN_LIMITS), so no team is refused a new member. The figures above are what will apply once it is on.</AlertDescription>
        </Alert>
      )}

      <div>
        <Button type="button" variant="outline" className="h-10 rounded-full px-4" onClick={() => setOpen(true)}>
          <Settings2 data-icon="inline-start" />
          Set Team Plan
        </Button>
      </div>

      {team.plan_purchases.length > 0 && (
        <ul className="flex flex-col divide-y rounded-xl border">
          {team.plan_purchases.map((purchase) => {
            const badge = PURCHASE_STATE[purchaseState(purchase)]
            return (
              <li key={purchase.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 p-3 text-sm">
                <span className="flex min-w-0 flex-col">
                  <span className="font-medium [overflow-wrap:anywhere]">{purchase.line || purchase.plan.name}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">{longDate(purchase.created_at)}{purchase.ends_at ? ` · until ${longDate(purchase.ends_at)}` : ""}</span>
                </span>
                <span className="flex flex-wrap items-center gap-1.5">
                  <Badge variant={badge.variant}>{badge.label}</Badge>
                  <span className="min-w-20 text-right font-medium tabular-nums">{formatPaisa(purchase.amount)}</span>
                </span>
              </li>
            )
          })}
        </ul>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto font-sans sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-sans font-medium tracking-tight">Set Team Plan</DialogTitle>
            <DialogDescription>Nothing is charged. The owner is notified.</DialogDescription>
          </DialogHeader>
          {open && (
            <SetPlanForm
              team={team}
              onCancel={() => setOpen(false)}
              onSaved={(updated) => { setOpen(false); onChanged(updated); toast.success(`${updated.name}: team plan set.`) }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
