import { cn } from "@/lib/utils"

/** Small titled header used above each block on the public profile. */
export function SectionHeading({ icon: Icon, title, tone, children, className }) {
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-2", className)}>
      <h2 className="flex min-w-0 items-center gap-2 text-sm font-medium">
        {Icon && <Icon className="size-4 shrink-0 text-signal" style={tone.accentText} aria-hidden="true" />}
        <span className="min-w-0 break-words">{title}</span>
      </h2>
      {children}
    </div>
  )
}
