import { useState } from "react"
import { CircleAlert } from "lucide-react"
import { toast } from "sonner"
import { checkPlanForm, emptyLimitText, isAccountKind, limitMax, NO_BADGE, planErrorField, planForm } from "@/components/app/admin/plan-admin"
import { PlanLandingFields } from "@/components/app/admin/plan-landing-fields"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { adminPlansApi } from "@/services/saasApi"

/** The form itself. Mounted fresh each time the dialog opens (see the `key` below). */
function PlanFormBody({ plan, kind, config, onSaved, onCancel }) {
  const editing = Boolean(plan)
  const [form, setForm] = useState(() => planForm(config, plan, kind))
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)

  const clear = (name) => setErrors((current) => ({ ...current, [name]: undefined, form: undefined }))
  const set = (name) => (event) => {
    const value = event.target.value
    setForm((current) => ({ ...current, [name]: value }))
    clear(name)
  }
  const setLimit = (key, change) => {
    setForm((current) => ({ ...current, limits: { ...current.limits, [key]: { ...current.limits[key], ...change } } }))
    clear(`limit.${key}`)
  }
  const setField = (name, value) => {
    setForm((current) => ({ ...current, [name]: value }))
    clear(name)
  }
  const setFeature = (key, on) => setForm((current) => ({ ...current, features: { ...current.features, [key]: on } }))
  const invalid = (name) => (errors[name] ? true : undefined)

  const submit = async (event) => {
    event.preventDefault()
    const checked = checkPlanForm(form, config, { editing })
    setErrors(checked.errors || {})
    if (checked.errors) return
    setSaving(true)
    try {
      const saved = editing ? await adminPlansApi.update(plan.id, checked.payload) : await adminPlansApi.create(checked.payload)
      toast.success(editing ? `${saved.name} was saved.` : `${saved.name} was created.`)
      onSaved(saved)
    } catch (err) {
      const field = planErrorField(err)
      setErrors(field ? { [field]: err.message } : { form: err.message })
    } finally {
      setSaving(false)
    }
  }

  const account = isAccountKind(form.kind)
  const recurring = form.billing === "MONTHLY" || form.billing === "PER_MEMBER"
  const priced = form.billing !== "FREE" && form.billing !== "CUSTOM"
  // An account plan that is the default, or has accounts on it, has to stay an account plan.
  const kindLocked = editing && plan.kind === "ACCOUNT" && (plan.is_default || plan.assigned_accounts > 0)
  const counters = config.limits.filter((limit) => limit.kind === "counter")
  const caps = config.limits.filter((limit) => limit.kind === "cap")

  const limitField = (limit) => {
    const field = form.limits[limit.key]
    const name = `limit.${limit.key}`
    const id = `plan-limit-${limit.key}`
    const capped = limit.kind === "cap" && limit.ceiling !== null
    return (
      <Field key={limit.key} data-invalid={invalid(name)}>
        <div className="flex items-center justify-between gap-3">
          <FieldLabel htmlFor={id}>{limit.label}</FieldLabel>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            {capped ? "Product Maximum" : "No Limit"}
            <Switch
              size="sm"
              checked={field.unlimited}
              onCheckedChange={(unlimited) => setLimit(limit.key, { unlimited })}
              aria-label={`${limit.label}: ${capped ? "use the product maximum" : "no limit"}`}
            />
          </label>
        </div>
        {field.unlimited ? (
          <p className="flex h-10 items-center rounded-md border border-dashed px-3 text-sm text-muted-foreground">{emptyLimitText(limit)}</p>
        ) : (
          <Input
            id={id} type="number" inputMode="numeric" className="h-10" min={0} max={limitMax(limit)} step={1}
            placeholder={capped ? `0 to ${limit.ceiling}` : "e.g. 10"}
            value={field.value} onChange={(event) => setLimit(limit.key, { value: event.target.value })} aria-invalid={invalid(name)}
          />
        )}
        {errors[name] && <FieldError>{errors[name]}</FieldError>}
      </Field>
    )
  }

  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={submit} noValidate>
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-4 pb-6 sm:px-6">
        <FieldGroup className="grid gap-4 sm:grid-cols-2">
          <Field data-invalid={invalid("name")}>
            <FieldLabel htmlFor="plan-name">Name</FieldLabel>
            <Input id="plan-name" className="h-10" maxLength={60} placeholder="e.g. Pro" value={form.name} onChange={set("name")} aria-invalid={invalid("name")} />
            {errors.name && <FieldError>{errors.name}</FieldError>}
          </Field>
          <Field data-invalid={invalid("key")}>
            <FieldLabel htmlFor="plan-key">Key</FieldLabel>
            <Input
              id="plan-key" className="h-10 font-mono uppercase" maxLength={24} placeholder="e.g. PRO" autoCapitalize="characters" spellCheck={false}
              value={form.key} onChange={set("key")} disabled={editing} aria-invalid={invalid("key")}
            />
            {errors.key
              ? <FieldError>{errors.key}</FieldError>
              : <FieldDescription>Cannot be changed later.</FieldDescription>}
          </Field>
          <Field data-invalid={invalid("kind")}>
            <FieldLabel htmlFor="plan-kind">Kind</FieldLabel>
            <Select value={form.kind} onValueChange={(value) => setField("kind", value)} disabled={kindLocked}>
              <SelectTrigger id="plan-kind" className="h-10 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {config.kinds.map((item) => <SelectItem key={item.key} value={item.key}>{item.label}</SelectItem>)}
                </SelectGroup>
              </SelectContent>
            </Select>
            {errors.kind
              ? <FieldError>{errors.kind}</FieldError>
              : kindLocked
                ? <FieldDescription>Locked: default plan or has accounts.</FieldDescription>
                : null}
          </Field>
        </FieldGroup>

        <FieldSet>
          <FieldLegend>Price</FieldLegend>
          <FieldGroup className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="plan-billing">Billing Wording</FieldLabel>
              <Select value={form.billing} onValueChange={(value) => setField("billing", value)}>
                <SelectTrigger id="plan-billing" className="h-10 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {config.billings.map((item) => <SelectItem key={item.key} value={item.key}>{item.label}</SelectItem>)}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            <Field data-invalid={invalid("price_monthly")}>
              <FieldLabel htmlFor="plan-price-monthly">{recurring ? "Monthly Price (Rs.)" : "Price (Rs.)"}</FieldLabel>
              <Input id="plan-price-monthly" className="h-10" inputMode="decimal" placeholder="0" disabled={!priced} value={priced ? form.price_monthly : ""} onChange={set("price_monthly")} aria-invalid={invalid("price_monthly")} />
              {errors.price_monthly && <FieldError>{errors.price_monthly}</FieldError>}
            </Field>
            <Field data-invalid={invalid("price_yearly")}>
              <FieldLabel htmlFor="plan-price-yearly">Per Month When Billed Annually (Rs.)</FieldLabel>
              <Input id="plan-price-yearly" className="h-10" inputMode="decimal" placeholder="0" disabled={!recurring} value={recurring ? form.price_yearly : ""} onChange={set("price_yearly")} aria-invalid={invalid("price_yearly")} />
              {errors.price_yearly
                ? <FieldError>{errors.price_yearly}</FieldError>
                : recurring
                  ? <FieldDescription>Per month when billed annually, not the yearly total.</FieldDescription>
                  : null}
            </Field>
          </FieldGroup>
        </FieldSet>

        <FieldSet>
          <FieldLegend>Landing Page</FieldLegend>
          <FieldGroup className="grid gap-4 sm:grid-cols-2">
            <Field orientation="horizontal" className="rounded-lg border p-3">
              <FieldContent>
                <FieldLabel htmlFor="plan-show-landing">Show on Landing Page</FieldLabel>
              </FieldContent>
              <Switch id="plan-show-landing" checked={form.show_on_landing} onCheckedChange={(on) => setField("show_on_landing", on)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="plan-badge">Badge</FieldLabel>
              <Select value={form.badge} onValueChange={(value) => setField("badge", value)}>
                <SelectTrigger id="plan-badge" className="h-10 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value={NO_BADGE}>No Badge</SelectItem>
                    {config.badges.map((item) => <SelectItem key={item.key} value={item.key}>{item.label}</SelectItem>)}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <FieldDescription>Coming Soon plans cannot be bought.</FieldDescription>
            </Field>
            <Field data-invalid={invalid("sort_order")}>
              <FieldLabel htmlFor="plan-sort-order">Sort Order</FieldLabel>
              <Input id="plan-sort-order" className="h-10" inputMode="numeric" placeholder={editing ? "0" : "Last"} value={form.sort_order} onChange={set("sort_order")} aria-invalid={invalid("sort_order")} />
              {errors.sort_order
                ? <FieldError>{errors.sort_order}</FieldError>
                : <FieldDescription>Lower comes first.</FieldDescription>}
            </Field>
          </FieldGroup>
        </FieldSet>

        <PlanLandingFields form={form} config={config} errors={errors} set={setField} />

        {account ? (
          <>
            <FieldSet>
              <FieldLegend>Monthly Allowances</FieldLegend>
              <FieldDescription>Per account, per month.</FieldDescription>
              <FieldGroup className="grid gap-4 sm:grid-cols-2">{counters.map(limitField)}</FieldGroup>
            </FieldSet>

            <FieldSet>
              <FieldLegend>Caps</FieldLegend>
              <FieldGroup className="grid gap-4 sm:grid-cols-2">{caps.map(limitField)}</FieldGroup>
            </FieldSet>

            <FieldSet>
              <FieldLegend>Features</FieldLegend>
              <FieldGroup className="grid gap-3 sm:grid-cols-2">
                {config.features.map((feature) => (
                  <Field key={feature.key} orientation="horizontal">
                    <FieldContent>
                      <FieldLabel htmlFor={`plan-feature-${feature.key}`}>{feature.label}</FieldLabel>
                    </FieldContent>
                    <Switch id={`plan-feature-${feature.key}`} checked={form.features[feature.key]} onCheckedChange={(on) => setFeature(feature.key, on)} />
                  </Field>
                ))}
              </FieldGroup>
            </FieldSet>
          </>
        ) : (
          <p className="rounded-lg border border-dashed p-3 text-sm text-pretty text-muted-foreground">
            This entry type has no limits.
          </p>
        )}

        {errors.form && (
          <Alert variant="destructive">
            <CircleAlert aria-hidden="true" />
            <AlertTitle>The Plan Was Not Saved</AlertTitle>
            <AlertDescription>{errors.form}</AlertDescription>
          </Alert>
        )}
      </div>

      <div className="flex flex-wrap justify-end gap-2 border-t bg-popover px-4 py-3 sm:px-6">
        <Button type="button" variant="outline" className="h-10 rounded-full px-4" disabled={saving} onClick={onCancel}>Cancel</Button>
        <Button type="submit" className="h-10 rounded-full px-4" disabled={saving}>
          {saving && <Spinner data-icon="inline-start" />}
          {saving ? "Saving…" : editing ? "Save Changes" : "Create Plan"}
        </Button>
      </div>
    </form>
  )
}

/**
 * Create or edit an entry. `target` is null (closed), "new" (of `kind`), or the plan to edit; `shown` is the
 * last target (kept while the panel closes) and `round` changes on every open, so the form
 * always starts from the plan's saved values. The form is generated from `config`, the
 * server's own list of limits and switches.
 */
export function PlanDialog({ target, shown, round, kind, config, onClose, onSaved }) {
  const plan = shown && shown !== "new" ? shown : null
  return (
    <Sheet open={Boolean(target)} onOpenChange={(open) => { if (!open) onClose() }}>
      <SheetContent side="right" className="gap-0 font-sans data-[side=right]:w-full data-[side=right]:sm:max-w-2xl">
        <SheetHeader className="border-b pr-12">
          <SheetTitle className="font-sans text-xl font-medium tracking-tight">{plan ? `Edit ${plan.name}` : "New Entry"}</SheetTitle>
          <SheetDescription className={plan ? undefined : "sr-only"}>
            {plan ? "Changes apply immediately." : "Create a plan entry."}
          </SheetDescription>
        </SheetHeader>
        {shown && config && (
          <div className="flex min-h-0 flex-1 flex-col pt-5">
            <PlanFormBody key={round} plan={plan} kind={kind} config={config} onSaved={onSaved} onCancel={onClose} />
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}
