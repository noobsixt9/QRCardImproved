import { useState } from "react"
import { CircleAlert } from "lucide-react"
import { toast } from "sonner"
import {
  endOfNepalDay, nepalDate, nepalDateInput, planReasonText, todayInNepal,
} from "@/components/app/admin/plan-admin"
import { useAdminResource } from "@/components/app/admin/use-admin-resource"
import { PURCHASE_STATE, purchaseState } from "@/components/app/plans/purchase"
import { formatPaisa, methodLabel } from "@/components/app/print/payment"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { adminPlansApi } from "@/services/saasApi"

const NO_PLAN = "none" // the select's value for "no assignment"
const NOTE_MAX = 200
const SOURCE_BADGE = { assigned: "Assigned", default: "Default Plan", fallback: "No Plan" }

/** Change Plan: an active plan (or none), an optional last day, an optional note. */
function ChangePlanForm({ userId, view, onSaved, onCancel }) {
  const plans = useAdminResource(adminPlansApi.list, "plans")
  const [form, setForm] = useState({
    plan: view.assigned?.is_active ? view.assigned.id : NO_PLAN,
    expires: view.assigned?.is_active ? nepalDateInput(view.expires_at) : "",
    note: view.note,
  })
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)

  // Only account plans can be assigned; products and team tiers are pricing-section entries.
  const active = (plans.data?.plans || []).filter((plan) => plan.is_active && plan.kind === "ACCOUNT")
  const defaultPlan = active.find((plan) => plan.is_default)
  const today = todayInNepal()

  const submit = async (event) => {
    event.preventDefault()
    const none = form.plan === NO_PLAN
    if (!none && form.expires && form.expires < today) {
      setErrors({ expires: "Choose today or a later date." })
      return
    }
    setSaving(true)
    setErrors({})
    try {
      const saved = await adminPlansApi.assign(userId, {
        plan_id: none ? null : form.plan,
        expires_at: none ? null : endOfNepalDay(form.expires),
        note: form.note.trim() || null,
      })
      toast.success(saved.effective.source === "assigned" ? `The account is now on ${saved.effective.name}.` : "The plan assignment was removed.")
      onSaved(saved)
    } catch (err) {
      setErrors({ form: err.message })
    } finally {
      setSaving(false)
    }
  }

  if (!plans.data) {
    return plans.loading
      ? <Skeleton className="h-40 rounded-xl" role="status" aria-label="Loading plans" />
      : (
        <Alert variant="destructive">
          <CircleAlert aria-hidden="true" />
          <AlertTitle>Plans Did Not Load</AlertTitle>
          <AlertDescription>
            <p>{plans.error}</p>
            <Button type="button" variant="outline" size="sm" className="mt-3 rounded-full" onClick={plans.reload}>Try Again</Button>
          </AlertDescription>
        </Alert>
      )
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4 rounded-xl border p-4">
      <FieldGroup className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="user-plan-select">Plan</FieldLabel>
          <Select value={form.plan} onValueChange={(plan) => setForm((current) => ({ ...current, plan }))}>
            <SelectTrigger id="user-plan-select" className="h-10 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value={NO_PLAN}>{defaultPlan ? `No Assignment (${defaultPlan.name}, the Default)` : "No Assignment"}</SelectItem>
                {active.map((plan) => <SelectItem key={plan.id} value={plan.id}>{plan.name}</SelectItem>)}
              </SelectGroup>
            </SelectContent>
          </Select>
          {active.length === 0 && <FieldDescription>No active plans exist yet. Create one on the Plans page.</FieldDescription>}
        </Field>
        <Field data-invalid={errors.expires ? true : undefined}>
          <FieldLabel htmlFor="user-plan-expires">Last Day (Optional)</FieldLabel>
          <Input
            id="user-plan-expires" type="date" className="h-10" min={today} disabled={form.plan === NO_PLAN}
            value={form.plan === NO_PLAN ? "" : form.expires}
            onChange={(event) => { const expires = event.target.value; setForm((current) => ({ ...current, expires })); setErrors({}) }}
            aria-invalid={errors.expires ? true : undefined}
          />
          {errors.expires
            ? <FieldError>{errors.expires}</FieldError>
            : <FieldDescription>Leave empty for no expiry.</FieldDescription>}
        </Field>
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor="user-plan-note">Note (Optional)</FieldLabel>
          <Input
            id="user-plan-note" className="h-10" maxLength={NOTE_MAX} placeholder="e.g. Paid Rs. 1,200 by bank transfer on 23 November"
            value={form.note} onChange={(event) => { const note = event.target.value; setForm((current) => ({ ...current, note })) }}
          />
          <FieldDescription>Admins only.</FieldDescription>
        </Field>
      </FieldGroup>

      {errors.form && (
        <Alert variant="destructive">
          <CircleAlert aria-hidden="true" />
          <AlertTitle>The Plan Was Not Changed</AlertTitle>
          <AlertDescription>{errors.form}</AlertDescription>
        </Alert>
      )}

      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" className="rounded-full" disabled={saving}>
          {saving && <Spinner data-icon="inline-start" />}
          {saving ? "Saving…" : "Save Plan"}
        </Button>
        <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={saving} onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}

/**
 * The Plan section of the admin's user sheet: the plan the account is really on and why, its
 * expiry and note, this month's use against the allowance, and Change Plan.
 */
export function UserPlanSection({ userId }) {
  const { data: view, error, loading, reload, setData } = useAdminResource(adminPlansApi.userPlan, userId || "")
  const [editing, setEditing] = useState(false)

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h3 className="font-sans text-sm font-semibold tracking-tight">Plan</h3>
        {view && !view.enforced && <p className="text-xs text-pretty text-muted-foreground">Limits are not enforced.</p>}
      </div>

      {!view && loading && <Skeleton className="h-28 rounded-xl" role="status" aria-label="Loading the plan" />}

      {!view && !loading && (
        <Alert variant="destructive">
          <CircleAlert aria-hidden="true" />
          <AlertTitle>The Plan Did Not Load</AlertTitle>
          <AlertDescription>
            <p>{error || "Something went wrong."}</p>
            <Button type="button" variant="outline" size="sm" className="mt-3 rounded-full" onClick={reload}>Try Again</Button>
          </AlertDescription>
        </Alert>
      )}

      {view && (
        <>
          <div className="flex flex-col gap-3 rounded-xl bg-muted/50 px-3 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="font-sans text-base font-semibold tracking-tight [overflow-wrap:anywhere]">{view.effective.name}</span>
                <Badge variant={view.effective.source === "assigned" ? "default" : "secondary"}>{SOURCE_BADGE[view.effective.source]}</Badge>
                {view.exempt && <Badge variant="outline">Admin: Never Refused</Badge>}
              </div>
              {!editing && (
                <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => setEditing(true)}>Change Plan</Button>
              )}
            </div>
            <p className="text-xs text-pretty text-muted-foreground">
              {planReasonText(view)}
              {view.effective.source === "assigned" && (view.expires_at ? ` · ends ${nepalDate(view.expires_at)}` : " · no expiry")}
              {view.effective.reason === "expired" && view.expires_at && ` · ended ${nepalDate(view.expires_at)}`}
            </p>
            {view.note && <p className="text-xs [overflow-wrap:anywhere]"><span className="text-muted-foreground">Note: </span>{view.note}</p>}
            {view.last_purchase && (
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs [overflow-wrap:anywhere]">
                <span className="text-muted-foreground">Last purchase:</span>
                <span>
                  {view.last_purchase.plan.name}, {view.last_purchase.months} {view.last_purchase.months === 1 ? "month" : "months"}, {formatPaisa(view.last_purchase.amount)} by {methodLabel(view.last_purchase.payment_method)}
                  {view.last_purchase.status === "PAID" && view.last_purchase.ends_at
                    ? ` (${nepalDate(view.last_purchase.starts_at)} to ${nepalDate(view.last_purchase.ends_at)})`
                    : ` (started ${nepalDate(view.last_purchase.created_at)})`}
                </span>
                <Badge variant={PURCHASE_STATE[purchaseState(view.last_purchase)].variant}>{PURCHASE_STATE[purchaseState(view.last_purchase)].label}</Badge>
              </p>
            )}

            <ul className="flex flex-col gap-2.5">
              {view.allowances.map((item) => (
                <li key={item.key} className="flex flex-col gap-1">
                  <div className="flex items-baseline justify-between gap-3 text-xs">
                    <span>{item.label}</span>
                    <span className="text-muted-foreground tabular-nums">
                      {item.limit === null ? `${item.used} used · no limit` : `${item.used} of ${item.limit} used`}
                    </span>
                  </div>
                  {item.limit !== null && (
                    <Progress value={item.limit > 0 ? Math.min(100, (item.used / item.limit) * 100) : 100} aria-label={`${item.label}: ${item.used} of ${item.limit} used`} />
                  )}
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">Resets {nepalDate(view.resets_at)}</p>
          </div>

          {editing && (
            <ChangePlanForm
              userId={userId}
              view={view}
              onCancel={() => setEditing(false)}
              onSaved={(saved) => { setData(saved); setEditing(false) }}
            />
          )}
        </>
      )}
    </section>
  )
}
