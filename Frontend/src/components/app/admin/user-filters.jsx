import { useState } from "react"
import { ChevronDown, FilterX, Info, Search, SlidersHorizontal, X } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"
import {
  activeFilterChips, BADGE_OPTIONS, checkTypedFilters, CLEARED, count, EMAIL_OPTIONS, EXPORT_MAX_ROWS, GENDER_OPTIONS,
  hasAgeFilter, hasFilters, MAX_AGE, MIN_AGE, OPEN_OPTIONS, ORDER_OPTIONS, PAGE_SIZE, planOptions, PROFILE_TYPE_OPTIONS,
  ROLE_OPTIONS, share, SORT_OPTIONS, STATUS_OPTIONS, TEAM_OPTIONS,
} from "./user-filters-rules"

function FilterSelect({ label, value, options, onChange, className }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className={cn("h-10 w-full", className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

/* The search box holds what is being typed; the search itself runs on Enter. Mounted fresh
   whenever the searched text changes elsewhere (a link, a removed chip, Clear All). */
function SearchBox({ value, onSearch }) {
  const [text, setText] = useState(value)
  const submit = (event) => {
    event.preventDefault()
    onSearch(text.trim())
  }
  return (
    <form onSubmit={submit} role="search" className="flex w-full gap-2 lg:max-w-md">
      <InputGroup className="h-10">
        <InputGroupAddon>
          <Search />
        </InputGroupAddon>
        <InputGroupInput
          type="text"
          maxLength={100}
          aria-label="Search all users by name, email, mobile number or username"
          placeholder="Name, email, mobile or username"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        {(text || value) && (
          <InputGroupAddon align="inline-end">
            <InputGroupButton type="button" size="icon-xs" aria-label="Clear search" onClick={() => { setText(""); if (value) onSearch("") }}>
              <X />
            </InputGroupButton>
          </InputGroupAddon>
        )}
      </InputGroup>
      <Button type="submit" variant="outline" className="h-10 shrink-0">Search</Button>
    </form>
  )
}

/* The filters that are typed: applied together with one button (or Enter), so a half-typed
   age or date never reaches the server. Mounted fresh whenever the applied values change. */
function TypedFilters({ filters, onApply, suggestions }) {
  const [draft, setDraft] = useState(() => ({
    profession: filters.profession, company: filters.company, city: filters.city,
    age_min: filters.age_min, age_max: filters.age_max, joined_from: filters.joined_from, joined_to: filters.joined_to,
  }))
  const [errors, setErrors] = useState({})
  const set = (key) => (event) => setDraft((current) => ({ ...current, [key]: event.target.value }))
  const changed = Object.keys(draft).some((key) => String(draft[key] ?? "").trim() !== String(filters[key] ?? ""))

  const submit = (event) => {
    event.preventDefault()
    const checked = checkTypedFilters(draft)
    setErrors(checked.errors)
    if (Object.keys(checked.errors).length === 0) onApply(checked.values)
  }

  const text = (key, label, placeholder, listId) => (
    <Field>
      <FieldLabel htmlFor={`uf-${key}`}>{label}</FieldLabel>
      <Input id={`uf-${key}`} type="text" className="h-10" maxLength={100} placeholder={placeholder} value={draft[key]} onChange={set(key)} list={listId} autoComplete="off" />
    </Field>
  )
  const age = (key, label) => (
    <Field data-invalid={errors[key] ? true : undefined}>
      <FieldLabel htmlFor={`uf-${key}`}>{label}</FieldLabel>
      <Input id={`uf-${key}`} type="number" inputMode="numeric" className="h-10" min={MIN_AGE} max={MAX_AGE} step={1} placeholder={key === "age_min" ? String(MIN_AGE) : String(MAX_AGE)} value={draft[key]} onChange={set(key)} aria-invalid={errors[key] ? true : undefined} />
      {errors[key] && <FieldError>{errors[key]}</FieldError>}
    </Field>
  )
  const day = (key, label) => (
    <Field data-invalid={errors[key] ? true : undefined}>
      <FieldLabel htmlFor={`uf-${key}`}>{label}</FieldLabel>
      <Input id={`uf-${key}`} type="date" className="h-10 min-w-0" max="2100-12-31" value={draft[key]} onChange={set(key)} aria-invalid={errors[key] ? true : undefined} />
      {errors[key] && <FieldError>{errors[key]}</FieldError>}
    </Field>
  )

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <FieldGroup>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {text("profession", "Profession", "Job title contains…", "uf-professions")}
          {text("company", "Company", "Company contains…", "uf-companies")}
          {text("city", "City / Address", "Address contains…")}
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {age("age_min", "Minimum Age")}
          {age("age_max", "Maximum Age")}
          {day("joined_from", "Joined From")}
          {day("joined_to", "Joined Until")}
        </div>
      </FieldGroup>
      <datalist id="uf-professions">
        {(suggestions?.professions || []).map((item) => <option key={item.value} value={item.value}>{`${count(item.count)} ${item.count === 1 ? "user" : "users"}`}</option>)}
      </datalist>
      <datalist id="uf-companies">
        {(suggestions?.companies || []).map((item) => <option key={item.value} value={item.value}>{`${count(item.count)} ${item.count === 1 ? "user" : "users"}`}</option>)}
      </datalist>
      <div>
        <Button type="submit" variant={changed ? "default" : "outline"} className="h-10">Apply Filters</Button>
      </div>
    </form>
  )
}

/**
 * Search, sort and every filter of the admin Users page. Each control changes the page
 * address (so a filtered view can be bookmarked); the server does the filtering.
 * `facets` supplies the plans and the suggestions for Profession and Company.
 */
export function UserFilters({ filters, onChange, facets }) {
  const chips = activeFilterChips(filters, facets?.plans)
  // Open from the start when the address already carries a filter that lives in the panel.
  const [open, setOpen] = useState(() => chips.some((chip) => chip.key !== "q"))
  const typedKey = [filters.profession, filters.company, filters.city, filters.age_min, filters.age_max, filters.joined_from, filters.joined_to].join("|")
  const select = (key, label, options) => (
    <FilterSelect label={label} value={filters[key]} options={options} onChange={(value) => onChange({ [key]: value })} />
  )

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <SearchBox key={filters.q} value={filters.q} onSearch={(q) => onChange({ q })} />
        <div className="flex gap-2">
          <FilterSelect label="Sort users" value={filters.sort} options={SORT_OPTIONS} onChange={(sort) => onChange({ sort })} className="lg:w-44" />
          <Button type="button" variant="outline" className="h-10 shrink-0" aria-expanded={open} aria-controls="uf-panel" onClick={() => setOpen((current) => !current)}>
            <SlidersHorizontal data-icon="inline-start" />
            Filters
            {chips.length > 0 && <Badge className="tabular-nums">{chips.length}</Badge>}
            <ChevronDown data-icon="inline-end" className={cn("transition-transform", open && "rotate-180")} />
          </Button>
        </div>
      </div>

      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleContent id="uf-panel">
          <div className="flex flex-col gap-4 rounded-2xl border p-4">
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
              {select("profile_type", "Filter by profile type", PROFILE_TYPE_OPTIONS)}
              {select("gender", "Filter by gender", GENDER_OPTIONS)}
              {select("role", "Filter by role", ROLE_OPTIONS)}
              {select("status", "Filter by status", STATUS_OPTIONS)}
              {select("plan", "Filter by plan", planOptions(facets?.plans))}
              {select("email_verified", "Filter by email verification", EMAIL_OPTIONS)}
              {select("badge", "Filter by verified badge", BADGE_OPTIONS)}
              {select("open_to_work", "Filter by open to work", OPEN_OPTIONS)}
              {select("has_order", "Filter by orders", ORDER_OPTIONS)}
              {select("team", "Filter by team membership", TEAM_OPTIONS)}
            </div>
            <TypedFilters key={typedKey} filters={filters} onApply={onChange} suggestions={facets} />
          </div>
        </CollapsibleContent>
      </Collapsible>

      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" aria-label="Filters in use">
          {chips.map((chip) => (
            <Badge key={chip.key} variant="secondary" className="max-w-full gap-1 pr-1">
              <span className="truncate">{chip.label}</span>
              <button
                type="button"
                className="rounded-full p-0.5 outline-none hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={`Remove filter: ${chip.label}`}
                onClick={() => onChange(chip.clear)}
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            </Badge>
          ))}
          {hasFilters(filters) && (
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange(CLEARED)}>
              <FilterX data-icon="inline-start" />
              Clear All
            </Button>
          )}
        </div>
      )}

      {hasAgeFilter(filters) && (
        <p className="text-sm text-pretty text-muted-foreground">
          Users without a date of birth are excluded.
        </p>
      )}
    </div>
  )
}

function Bars({ title, items, total }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <h3 className="text-sm font-medium">{title}</h3>
      <ul className="flex flex-col gap-1.5">
        {items.map((item) => {
          const percent = share(item.count, total)
          return (
            <li key={item.id} className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)_auto] items-center gap-2 text-sm">
              <span className={cn("truncate", item.id === "NOT_GIVEN" && "text-muted-foreground")}>{item.label}</span>
              <span className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <span className={cn("block h-full rounded-full", item.id === "NOT_GIVEN" ? "bg-muted-foreground/40" : "bg-primary")} style={{ width: `${percent}%` }} />
              </span>
              <span className="text-right tabular-nums text-muted-foreground">
                <span className="font-medium text-foreground">{count(item.count)}</span> · {percent}%
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/**
 * The Audience of the accounts the current filters match: gender, age band and profile
 * type, each as real counts that add up to the total, with how many gave an age or a gender.
 */
export function AudienceSummary({ facets, error, stale, filtered }) {
  if (error && !facets) {
    return (
      <Alert>
        <Info aria-hidden="true" />
        <AlertTitle>Audience Summary Did Not Load</AlertTitle>
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    )
  }
  if (!facets) return <Skeleton className="h-44 w-full rounded-2xl" role="status" aria-label="Loading audience summary" />

  const { total } = facets
  return (
    <section aria-label="Audience" className={cn("flex flex-col gap-4 rounded-2xl border p-4 transition-opacity", stale && "opacity-60")} aria-busy={stale || undefined}>
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-medium tracking-tight">
          Audience <span className="font-normal text-muted-foreground">· {count(total)} {total === 1 ? "user" : "users"}{filtered ? " matching the filters" : " in total"}</span>
        </h2>
        <p className="text-xs text-pretty text-muted-foreground">
          Age and gender reflect only accounts that added optional private details.
        </p>
      </div>
      {total === 0 ? (
        <p className="text-sm text-muted-foreground">No matching users.</p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <Bars title="Gender" items={facets.gender} total={total} />
          <Bars title="Age" items={facets.age_band} total={total} />
          <Bars title="Profile Type" items={facets.profile_type} total={total} />
        </div>
      )}
    </section>
  )
}

/** "Showing 21 to 40 of 132 users", with Previous and Next. */
export function UsersPager({ meta, loading, onPage }) {
  if (!meta || meta.total === 0) return null
  const first = (meta.page - 1) * PAGE_SIZE + 1
  const last = Math.min(meta.page * PAGE_SIZE, meta.total)
  return (
    <nav aria-label="User pages" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-muted-foreground tabular-nums" aria-live="polite">
        {first > meta.total
          ? `No users on page ${meta.page}. ${count(meta.total)} in total.`
          : `Showing ${count(first)} to ${count(last)} of ${count(meta.total)} ${meta.total === 1 ? "user" : "users"}`}
      </p>
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" size="sm" disabled={loading || meta.page <= 1} onClick={() => onPage(Math.min(meta.page - 1, meta.totalPages))}>
          Previous
        </Button>
        <span className="text-sm text-muted-foreground tabular-nums">Page {meta.page} of {meta.totalPages}</span>
        <Button type="button" variant="outline" size="sm" disabled={loading || meta.page >= meta.totalPages} onClick={() => onPage(meta.page + 1)}>
          Next
        </Button>
      </div>
    </nav>
  )
}

/**
 * Asked before every export: how many users the file will hold, and that it contains
 * personal details, the private ones included.
 */
export function ExportUsersDialog({ open, total, exporting, onConfirm, onClose }) {
  const rows = Math.min(total, EXPORT_MAX_ROWS)
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !exporting) onClose() }}>
      <DialogContent className="font-sans sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-sans font-medium tracking-tight">Export {count(rows)} {rows === 1 ? "User" : "Users"}</DialogTitle>
          <DialogDescription>{count(rows)} {rows === 1 ? "user" : "users"}, all pages.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3 text-sm text-pretty">
          <Alert>
            <Info aria-hidden="true" />
            <AlertTitle>This File Contains Personal Details</AlertTitle>
            <AlertDescription>Store it securely and delete it after use.</AlertDescription>
          </Alert>
          {total > EXPORT_MAX_ROWS && (
            <p className="text-muted-foreground">
              Only the newest {count(EXPORT_MAX_ROWS)} of {count(total)} are exported.
            </p>
          )}
          <p className="text-muted-foreground">This export is logged.</p>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={exporting} onClick={onClose}>Cancel</Button>
          <Button type="button" disabled={exporting || rows === 0} onClick={onConfirm}>
            {exporting && <Spinner data-icon="inline-start" />}
            {exporting ? "Exporting…" : "Download CSV"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
