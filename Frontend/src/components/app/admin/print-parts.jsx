import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"
import { PANEL } from "../page"
import { ORDER_STATUS } from "./print-status"

/** A number tile, the same look as the dashboard's stats but not a link. */
export function PrintStat({ icon: Icon, label, value, note }) {
  return (
    <Card className={cn(PANEL, "h-full gap-3")}>
      <CardHeader>
        <CardDescription className="flex items-center gap-2">
          <Icon className="size-4 text-signal" aria-hidden="true" />
          {label}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-fade text-5xl font-medium tracking-tighter tabular-nums">{value}</p>
        <p className="mt-1 text-sm text-muted-foreground">{note}</p>
      </CardContent>
    </Card>
  )
}

/** Status badge above the five-segment progress bar. `labels` overrides a status's wording. */
export function PrintOrderStatus({ status, labels, className }) {
  const known = ORDER_STATUS[status]
  const meta = known || ORDER_STATUS.PENDING
  const label = labels?.[status] || known?.label || (status ? status.charAt(0) + status.slice(1).toLowerCase() : "—")
  return (
    <div className={cn("flex w-28 flex-col gap-2", className)}>
      <Badge variant={meta.variant} className="w-fit">{label}</Badge>
      <div className="flex gap-1" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((n) => (
          <span key={n} className={cn("h-1 flex-1 rounded-full", n <= meta.step ? "bg-signal" : "bg-muted")} />
        ))}
      </div>
    </div>
  )
}

/** Avatar initials, name and email in one table cell. */
export function PrintCustomer({ initials, name, email }) {
  return (
    <div className="flex items-center gap-3">
      <Avatar>
        <AvatarFallback className="text-xs font-medium">{initials}</AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-col">
        <span className="font-medium">{name}</span>
        <span className="text-xs text-muted-foreground">{email}</span>
      </div>
    </div>
  )
}

/** Asks before a destructive action. Controlled by `open`. */
export function PrintConfirm({ open, onOpenChange, title, description, actionLabel, onConfirm }) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="font-sans text-lg font-medium tracking-tight">{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep It</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>{actionLabel}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** Loading placeholder: four stat tiles and a table panel. */
export function PrintPageSkeleton({ label, panels = 1 }) {
  return (
    <div className="flex flex-col gap-8" role="status" aria-label={label}>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-36 rounded-3xl" />)}
      </div>
      {Array.from({ length: panels }, (_, i) => (
        <div key={i} className="flex flex-col gap-4 rounded-3xl p-6 ring-1 ring-foreground/8">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-4 w-72 max-w-full" />
          <div className="mt-2 flex flex-col gap-3">
            {[0, 1, 2, 3, 4].map((r) => <Skeleton key={r} className="h-12 w-full rounded-xl" />)}
          </div>
        </div>
      ))}
    </div>
  )
}
