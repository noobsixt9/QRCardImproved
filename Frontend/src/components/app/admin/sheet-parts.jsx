import { cn } from "@/lib/utils"

/* The small building blocks of the admin detail panels: user, vendor and order. */

/** A titled block of a panel, with an optional line under the title. */
export function Section({ title, description, children, className }) {
  return (
    <section className={cn("flex flex-col gap-3", className)}>
      <div className="flex flex-col gap-0.5">
        <h3 className="font-sans text-sm font-semibold tracking-tight">{title}</h3>
        {description && <p className="text-xs text-pretty text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  )
}

/** One label and its value, inside a <dl>. Long values wrap anywhere. */
export function Detail({ label, className, children }) {
  return (
    <div className={className}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-sm font-medium [overflow-wrap:anywhere]">{children}</dd>
    </div>
  )
}

/** A number on a soft tile, with what it counts. */
export function Count({ label, value, hint }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-xl bg-muted/50 px-3 py-2.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="font-sans text-xl font-semibold tracking-tight tabular-nums">{value}</span>
      {hint && <span className="text-xs text-pretty text-muted-foreground">{hint}</span>}
    </div>
  )
}

/** A label on the left and its value on the right, for a list of amounts or facts inside a <dl>. */
export function Line({ label, strong = false, children }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className={cn("min-w-0 text-sm", strong ? "font-medium" : "text-muted-foreground")}>{label}</dt>
      <dd className={cn("min-w-0 text-right text-sm tabular-nums [overflow-wrap:anywhere]", strong ? "font-semibold" : "font-medium")}>{children}</dd>
    </div>
  )
}
