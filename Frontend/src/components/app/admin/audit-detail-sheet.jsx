import { Link } from "react-router-dom"
import { ArrowRight, CircleAlert, FileSearch } from "lucide-react"
import { actionLabel, actionTone, actorName, detailView, formatWhen, targetLabel, targetPath } from "@/components/app/admin/audit-admin"
import { useLastValue } from "@/components/app/admin/people-use-last-value"
import { Detail, Section } from "@/components/app/admin/sheet-parts"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"

export function ActionBadge({ action }) {
  const tone = actionTone(action)
  return <Badge variant={tone === "alert" ? "destructive" : tone === "strong" ? "default" : "secondary"}>{actionLabel(action)}</Badge>
}

/**
 * One line of the audit log, in a side panel: who, when, from where, and the facts that
 * were recorded (the before and after of a change side by side). Read-only: nothing here
 * changes a line, and every value is shown as plain text.
 *
 *   entryId   the line named in the page address (?entry=<id>), or ""
 *   row       its row from the list, shown in the header while the detail loads
 *   entry / missing / error / loading / onRetry   the page's load of GET /admin/audit-log/:id
 */
export function AuditDetailSheet({ entryId, row, entry, missing, error, loading, onRetry, onClose, onCloseAutoFocus }) {
  const open = Boolean(entryId)
  const lastEntry = useLastValue(entry)
  const lastRow = useLastValue(row)
  const view = entry || (open ? null : lastEntry)
  const head = view || (open ? row : lastRow) || null
  const { changes, facts } = detailView(view?.detail)
  const target = view ? targetPath(view) : ""

  return (
    <Sheet open={open} onOpenChange={(next) => { if (!next) onClose() }}>
      <SheetContent className="gap-0 font-sans data-[side=right]:w-full data-[side=right]:sm:max-w-xl" onCloseAutoFocus={onCloseAutoFocus}>
        <SheetHeader className="gap-2 border-b pr-12">
          <div className="flex flex-wrap items-center gap-2">
            <SheetTitle className="font-sans text-xl font-medium tracking-tight">Audit Entry</SheetTitle>
            {head?.action && <ActionBadge action={head.action} />}
          </div>
          <SheetDescription className="[overflow-wrap:anywhere]">
            {missing ? "No audit entry has this ID." : head?.summary || "Audit entry"}
          </SheetDescription>
        </SheetHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto p-4 pb-8">
          {missing ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon"><FileSearch /></EmptyMedia>
                <EmptyTitle>Entry Not Found</EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : error && !view ? (
            <Alert variant="destructive">
              <CircleAlert />
              <AlertTitle>Entry Could Not Be Loaded</AlertTitle>
              <AlertDescription className="flex flex-col items-start gap-3">
                {error}
                <Button variant="outline" size="sm" onClick={onRetry}>Try Again</Button>
              </AlertDescription>
            </Alert>
          ) : !view ? (
            <div role="status" aria-label="Loading entry" className="flex flex-col gap-3">
              {[0, 1, 2].map((i) => <Skeleton key={i} className="h-20 w-full rounded-xl" />)}
            </div>
          ) : (
            <>
              <Section title="What Happened">
                <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2" aria-busy={loading || undefined}>
                  <Detail label="When">{formatWhen(view.at)}</Detail>
                  <Detail label="Admin">{actorName(view)}</Detail>
                  <Detail label="Action">{actionLabel(view.action)}</Detail>
                  <Detail label="Target">
                    {view.target_type ? targetLabel(view.target_type) : "—"}
                    {view.target_id && <span className="mt-0.5 block font-mono text-xs font-normal text-muted-foreground">{view.target_id}</span>}
                  </Detail>
                  <Detail label="Summary" className="sm:col-span-2">{view.summary}</Detail>
                </dl>
                {target && (
                  <Button variant="outline" className="h-9 w-fit rounded-full px-4" asChild>
                    <Link to={target}>
                      Open {targetLabel(view.target_type)}
                      <ArrowRight data-icon="inline-end" />
                    </Link>
                  </Button>
                )}
              </Section>

              {changes.length > 0 && (
                <Section title="Before and After">
                  <div className="overflow-hidden rounded-xl border">
                    <table className="w-full text-sm">
                      <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                        <tr>
                          <th scope="col" className="px-3 py-2 font-medium">Field</th>
                          <th scope="col" className="px-3 py-2 font-medium">Before</th>
                          <th scope="col" className="px-3 py-2 font-medium">After</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {changes.map((change) => (
                          <tr key={change.key}>
                            <th scope="row" className="px-3 py-2 text-left font-normal text-muted-foreground">{change.label}</th>
                            <td className="px-3 py-2 [overflow-wrap:anywhere]">{change.before}</td>
                            <td className="px-3 py-2 font-medium [overflow-wrap:anywhere]">{change.after}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Section>
              )}

              {facts.length > 0 && (
                <Section title="Recorded Facts">
                  <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {facts.map((fact) => <Detail key={fact.key} label={fact.label}><span className="whitespace-pre-wrap">{fact.value}</span></Detail>)}
                  </dl>
                </Section>
              )}

              <Section title="Where It Came From">
                <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Detail label="IP Address"><span className="font-mono text-xs">{view.ip || "—"}</span></Detail>
                  <Detail label="Entry ID"><span className="font-mono text-xs">{view.id}</span></Detail>
                  <Detail label="Browser" className="sm:col-span-2"><span className="text-xs font-normal">{view.user_agent || "—"}</span></Detail>
                </dl>
              </Section>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
