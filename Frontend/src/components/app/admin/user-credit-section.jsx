import { useState } from "react"
import { CircleAlert, Minus, Plus, Wallet } from "lucide-react"
import { toast } from "sonner"
import { PeopleConfirm } from "@/components/app/admin/people-parts"
import { useLastValue } from "@/components/app/admin/people-use-last-value"
import { useAdminResource } from "@/components/app/admin/use-admin-resource"
import { CREDIT_REASONS, rupeesToPaisa } from "@/components/app/admin/users-admin"
import { formatDateTime } from "@/components/app/print/order-status"
import { formatPaisa } from "@/components/app/print/payment"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { cn } from "@/lib/utils"
import { adminUsersApi } from "@/services/saasApi"

const EMPTY_FORM = { type: "ADD", rupees: "", note: "" }

// `key` is "<user id>|<page>".
const loadCredit = (key) => {
  const [id, page] = key.split("|")
  return adminUsersApi.credit(id, Number(page) || 1)
}

function Stat({ label, value, hint }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-xl bg-muted/50 px-4 py-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="font-sans text-2xl font-semibold tracking-tight tabular-nums">{value}</span>
      {hint && <span className="text-xs text-pretty text-muted-foreground">{hint}</span>}
    </div>
  )
}

/**
 * Store credit of one user: the balance, how many people they referred, the ledger, and
 * adding or deducting credit by hand with a note the customer will read.
 */
export function UserCreditSection({ userId, username }) {
  const [page, setPage] = useState(1)
  const { data, error, loading, reload } = useAdminResource(loadCredit, userId ? `${userId}|${page}` : "", { keepPrevious: true })
  const [form, setForm] = useState(EMPTY_FORM)
  const [errors, setErrors] = useState({})
  const [pending, setPending] = useState(null) // the checked adjustment waiting for confirmation
  const [saving, setSaving] = useState(false)

  const shownPending = useLastValue(pending) // kept while the dialog animates closed

  const max = data?.max_adjustment ?? 0
  const noteMin = data?.note_min ?? 5
  const noteMax = data?.note_max ?? 200

  const submit = (event) => {
    event.preventDefault()
    if (!data) return
    const found = {}
    const amount = rupeesToPaisa(form.rupees)
    const note = form.note.trim()
    if (amount === null) found.rupees = "Enter an amount in rupees, greater than zero, with at most two decimals."
    else if (amount > max) found.rupees = `One adjustment can be at most ${formatPaisa(max)}.`
    else if (form.type === "DEDUCT" && amount > data.balance) {
      found.rupees = data.balance > 0
        ? `The balance is ${formatPaisa(data.balance)}. It can never go below zero.`
        : "There is no credit to deduct."
    }
    if (note.length < noteMin) found.note = `Write a note of at least ${noteMin} characters. The customer sees it.`
    setErrors(found)
    if (Object.keys(found).length) return
    setPending({ type: form.type, amount, note })
  }

  const confirm = async () => {
    const adjustment = pending
    setPending(null)
    setSaving(true)
    try {
      const result = await adminUsersApi.adjustCredit(userId, adjustment)
      toast.success(`${formatPaisa(adjustment.amount)} ${adjustment.type === "ADD" ? "added" : "deducted"}. The balance is now ${formatPaisa(result.balance)}.`)
      setForm(EMPTY_FORM)
      setErrors({})
      if (page === 1) reload()
      else setPage(1)
    } catch (err) {
      // The balance may have changed since it was shown (an order, another admin): show the server's answer and refresh.
      setErrors({ form: err.message })
      reload()
    } finally {
      setSaving(false)
    }
  }

  if (!data && loading) {
    return (
      <div className="flex flex-col gap-3" role="status" aria-label="Loading store credit">
        <Skeleton className="h-20 rounded-xl" />
        <Skeleton className="h-40 rounded-xl" />
      </div>
    )
  }
  if (!data) {
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertTitle>Store Credit Did Not Load</AlertTitle>
        <AlertDescription>
          <p>{error}</p>
          <Button type="button" variant="outline" size="sm" className="mt-3 rounded-full" onClick={reload}>Try Again</Button>
        </AlertDescription>
      </Alert>
    )
  }

  const { meta } = data
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Credit Balance" value={formatPaisa(data.balance)} />
        <Stat label="People Referred" value={data.invited_count} />
        <Stat label="Rewards Earned" value={data.rewarded_count} />
      </div>

      <form onSubmit={submit} noValidate className="flex flex-col gap-4 rounded-xl border p-4">
        <div className="flex flex-col gap-1">
          <h4 className="font-sans text-sm font-semibold tracking-tight">Adjust Credit</h4>
          <p className="text-sm text-pretty text-muted-foreground">Up to {formatPaisa(max)} per adjustment.</p>
        </div>
        <FieldGroup>
          <Field>
            <FieldLabel id="credit-type-label">Direction</FieldLabel>
            <ToggleGroup
              type="single"
              variant="outline"
              aria-labelledby="credit-type-label"
              className="w-full sm:w-fit"
              value={form.type}
              onValueChange={(type) => { if (type) setForm((current) => ({ ...current, type })) }}
            >
              <ToggleGroupItem value="ADD" className="h-10 flex-1 px-4 sm:flex-none">
                <Plus data-icon="inline-start" />
                Add
              </ToggleGroupItem>
              <ToggleGroupItem value="DEDUCT" className="h-10 flex-1 px-4 sm:flex-none">
                <Minus data-icon="inline-start" />
                Deduct
              </ToggleGroupItem>
            </ToggleGroup>
          </Field>
          <Field data-invalid={errors.rupees ? true : undefined}>
            <FieldLabel htmlFor="credit-amount">Amount (Rs.)</FieldLabel>
            <Input
              id="credit-amount"
              inputMode="decimal"
              autoComplete="off"
              className="h-10 sm:max-w-48"
              placeholder="e.g. 500"
              value={form.rupees}
              onChange={(event) => setForm((current) => ({ ...current, rupees: event.target.value }))}
              aria-invalid={errors.rupees ? true : undefined}
            />
            {errors.rupees && <FieldError>{errors.rupees}</FieldError>}
          </Field>
          <Field data-invalid={errors.note ? true : undefined}>
            <FieldLabel htmlFor="credit-note">Note</FieldLabel>
            <Textarea
              id="credit-note"
              rows={2}
              maxLength={noteMax}
              placeholder="e.g. Compensation for delayed order #AB12CD34"
              value={form.note}
              onChange={(event) => setForm((current) => ({ ...current, note: event.target.value }))}
              aria-invalid={errors.note ? true : undefined}
            />
            <FieldDescription>The customer sees this note.</FieldDescription>
            {errors.note && <FieldError>{errors.note}</FieldError>}
          </Field>
        </FieldGroup>
        {errors.form && (
          <Alert variant="destructive">
            <CircleAlert />
            <AlertTitle>Credit Was Not Adjusted</AlertTitle>
            <AlertDescription>{errors.form}</AlertDescription>
          </Alert>
        )}
        <div>
          <Button type="submit" className="h-10 rounded-full px-4" disabled={saving}>
            {saving && <Spinner data-icon="inline-start" />}
            {form.type === "ADD" ? "Add Credit" : "Deduct Credit"}
          </Button>
        </div>
      </form>

      <section className="flex flex-col gap-2" aria-busy={loading}>
        <h4 className="font-sans text-sm font-semibold tracking-tight">Credit History</h4>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {meta.total === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon"><Wallet aria-hidden="true" /></EmptyMedia>
              <EmptyTitle>No Credit Yet</EmptyTitle>
              <EmptyDescription>No referral rewards or manual credit adjustments have been recorded for this user.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <>
            <ul className={cn("flex flex-col divide-y rounded-xl border", loading && "opacity-60")}>
              {data.items.map((row) => (
                <li key={row.id} className="flex items-start justify-between gap-4 p-3 text-sm">
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="font-medium">
                      {CREDIT_REASONS[row.reason] || "Credit Change"}
                      {row.order_ref && row.reason !== "ADMIN" && <span className="text-muted-foreground"> · #{row.order_ref}</span>}
                    </span>
                    {row.note && <span className="text-pretty break-words text-muted-foreground">{row.note}</span>}
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {formatDateTime(row.created_at)}
                      {row.reason === "ADMIN" && <> · Adjusted by {row.adjusted_by?.username ? `@${row.adjusted_by.username}` : "a deleted admin"}</>}
                    </span>
                  </span>
                  <span className={cn("shrink-0 font-medium tabular-nums", row.amount > 0 ? "text-signal" : "text-muted-foreground")}>
                    {row.amount > 0 ? "+ " : "− "}{formatPaisa(Math.abs(row.amount))}
                  </span>
                </li>
              ))}
            </ul>
            {meta.totalPages > 1 && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-muted-foreground tabular-nums">Page {meta.page} of {meta.totalPages} · {meta.total} entries</span>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={loading || meta.page <= 1} onClick={() => setPage(meta.page - 1)}>Previous</Button>
                  <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={loading || meta.page >= meta.totalPages} onClick={() => setPage(meta.page + 1)}>Next</Button>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      <PeopleConfirm
        open={Boolean(pending)}
        onClose={() => setPending(null)}
        onConfirm={confirm}
        title={shownPending?.type === "DEDUCT" ? "Deduct Credit" : "Add Credit"}
        description={shownPending
          ? `${formatPaisa(shownPending.amount)} will be ${shownPending.type === "ADD" ? "added to" : "deducted from"} @${username}'s credit. They are notified. This cannot be edited later.`
          : ""}
        confirmText={shownPending?.type === "DEDUCT" ? "Deduct Credit" : "Add Credit"}
        destructive={shownPending?.type === "DEDUCT"}
      />
    </div>
  )
}
