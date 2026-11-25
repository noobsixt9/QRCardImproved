import { Link } from "react-router-dom"
import { ArrowUpRight, Search } from "lucide-react"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Card, CardAction, CardContent, CardDescription, CardHeader } from "@/components/ui/card"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Skeleton } from "@/components/ui/skeleton"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { cn } from "@/lib/utils"
import { PANEL } from "@/components/app/page"

/** One number tile. With `to` the whole tile is a link. */
export function PeopleStat({ to, icon: Icon, label, value, note }) {
  const card = (
    <Card className={cn(PANEL, "h-full gap-3", to && "transition-[box-shadow] duration-300 group-hover/stat:ring-foreground/20")}>
      <CardHeader>
        <CardDescription className="flex items-center gap-2">
          <Icon className="size-4 text-signal" aria-hidden="true" />
          {label}
        </CardDescription>
        {to && (
          <CardAction>
            <ArrowUpRight className="size-4 text-muted-foreground transition-transform group-hover/stat:translate-x-0.5 group-hover/stat:-translate-y-0.5" aria-hidden="true" />
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        <p className="text-fade text-5xl font-medium tracking-tighter tabular-nums">{value}</p>
        <p className="mt-1 text-sm text-muted-foreground">{note}</p>
      </CardContent>
    </Card>
  )

  if (!to) return card
  return (
    <Link to={to} className="group/stat rounded-3xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
      {card}
    </Link>
  )
}

/** Avatar with initials, a name and an optional second line. For table cells. */
export function PersonCell({ initials, name, note, after }) {
  return (
    <div className="flex items-center gap-3">
      <Avatar>
        <AvatarFallback className="text-xs font-medium">{initials}</AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-col">
        <span className="flex min-w-0 items-center gap-1">
          <span className="truncate font-medium">{name}</span>
          {/* Sits straight after the name (a verified badge, for example), not at the end of the cell. */}
          {after}
        </span>
        {note && <span className="truncate text-xs text-muted-foreground">{note}</span>}
      </div>
    </div>
  )
}

/** Search box plus a status filter, above a table. */
export function PeopleToolbar({ query, onQueryChange, placeholder, filter, onFilterChange, filters }) {
  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
      <InputGroup className="h-10 md:max-w-sm">
        <InputGroupAddon>
          <Search aria-hidden="true" />
        </InputGroupAddon>
        <InputGroupInput
          type="text"
          aria-label={placeholder}
          placeholder={placeholder}
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
        />
      </InputGroup>
      <ToggleGroup
        type="single"
        variant="outline"
        aria-label="Filter by status"
        value={filter}
        onValueChange={(value) => { if (value) onFilterChange(value) }}
      >
        {filters.map((item) => (
          <ToggleGroupItem key={item.value} value={item.value} className="h-10 px-4">
            {item.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  )
}

/** Confirmation before blocking, unblocking, deactivating or activating. */
export function PeopleConfirm({ open, onClose, onConfirm, title, description, confirmText, destructive }) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!next) onClose() }}>
      <AlertDialogContent className="font-sans">
        <AlertDialogHeader>
          <AlertDialogTitle className="font-sans font-medium tracking-tight">{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant={destructive ? "destructive" : "default"} onClick={onConfirm}>
            {confirmText}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** Loading shape for a page of four stats and a table panel. */
export function PeopleSkeleton({ label }) {
  return (
    <div className="flex flex-col gap-8" role="status" aria-label={label}>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-36 rounded-3xl" />)}
      </div>
      <Card className={PANEL}>
        <CardHeader>
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-4 w-72 max-w-full" />
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Skeleton className="h-10 w-full md:max-w-sm" />
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center gap-3">
              <Skeleton className="size-8 shrink-0 rounded-full" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-5 w-16 rounded-full" />
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}
