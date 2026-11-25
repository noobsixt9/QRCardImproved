import { useState } from "react"
import { Download, FilterX, Search, X } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import {
  hasFilters, ORDER_QUEUES, PAGE_SIZE, PAYMENT_METHOD_OPTIONS, PAYMENT_STATUS_OPTIONS, STATUS_OPTIONS,
} from "./orders-desk"

function FilterSelect({ label, value, options, onChange }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="h-10 w-full sm:w-44">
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
   whenever the searched text changes elsewhere (a link, Clear Filters). */
function SearchBox({ value, onSearch }) {
  const [text, setText] = useState(value)
  const submit = (event) => {
    event.preventDefault()
    onSearch(text.trim())
  }
  return (
    <form onSubmit={submit} role="search" className="flex w-full gap-2 sm:max-w-md">
      <InputGroup className="h-10">
        <InputGroupAddon>
          <Search />
        </InputGroupAddon>
        <InputGroupInput
          type="text"
          maxLength={100}
          aria-label="Search all orders"
          placeholder="Order ID, customer, email, company, phone"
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

/**
 * Search, the action queues, the three filters and the CSV export of the admin Orders
 * page. Every control changes the page address; the server does the searching.
 */
export function OrdersToolbar({ filters, onChange, queues, vendors = [], exporting, onExport }) {
  const vendorOptions = [
    { value: "all", label: "Any Vendor" },
    ...vendors.map((v) => ({ value: String(v.id), label: v.name })),
  ]
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <SearchBox key={filters.q} value={filters.q} onSearch={(q) => onChange({ q })} />
        <Button type="button" variant="outline" className="h-10 shrink-0" disabled={exporting} onClick={onExport}>
          {exporting ? <Spinner data-icon="inline-start" /> : <Download data-icon="inline-start" />}
          {exporting ? "Exporting…" : "Export CSV"}
        </Button>
      </div>

      <div className="-mx-1 overflow-x-auto px-1 py-1">
        <ToggleGroup
          type="single"
          variant="outline"
          aria-label="Order queues"
          value={filters.queue || "all"}
          onValueChange={(value) => value && onChange({ queue: value === "all" ? "" : value })}
        >
          <ToggleGroupItem value="all" className="rounded-full px-3">All Orders</ToggleGroupItem>
          {ORDER_QUEUES.map((queue) => (
            <ToggleGroupItem key={queue.id} value={queue.id} className="rounded-full px-3" title={queue.note}>
              {queue.short}
              {queues && <Badge variant={queues[queue.id] > 0 && queue.action !== false ? "default" : "outline"} className="tabular-nums">{queues[queue.id] ?? 0}</Badge>}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <FilterSelect label="Filter by order status" value={filters.status} options={STATUS_OPTIONS} onChange={(status) => onChange({ status })} />
        <FilterSelect label="Filter by payment status" value={filters.payment} options={PAYMENT_STATUS_OPTIONS} onChange={(payment) => onChange({ payment })} />
        <FilterSelect label="Filter by payment method" value={filters.method} options={PAYMENT_METHOD_OPTIONS} onChange={(method) => onChange({ method })} />
        {vendors.length > 0 && (
          <FilterSelect label="Filter by vendor" value={filters.vendorId || "all"} options={vendorOptions} onChange={(vendorId) => onChange({ vendorId })} />
        )}
        {hasFilters(filters) && (
          <Button type="button" variant="ghost" className="h-10" onClick={() => onChange({ q: "", status: "all", payment: "all", method: "all", vendorId: "all", queue: "" })}>
            <FilterX data-icon="inline-start" />
            Clear Filters
          </Button>
        )}
      </div>
    </div>
  )
}

/** "Showing 21 to 40 of 132 orders", with Previous and Next. */
export function OrdersPager({ meta, loading, onPage }) {
  if (!meta || meta.total === 0) return null
  const first = (meta.page - 1) * PAGE_SIZE + 1
  const last = Math.min(meta.page * PAGE_SIZE, meta.total)
  return (
    <nav aria-label="Order pages" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-muted-foreground tabular-nums" aria-live="polite">
        {first > meta.total
          ? `No orders on page ${meta.page}. ${meta.total.toLocaleString("en-US")} in total.`
          : `Showing ${first.toLocaleString("en-US")} to ${last.toLocaleString("en-US")} of ${meta.total.toLocaleString("en-US")} ${meta.total === 1 ? "order" : "orders"}`}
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
