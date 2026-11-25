import { publicProfileUrl } from "@/config/surfaces"
import { useState } from "react"
import { Link } from "react-router-dom"
import { CircleAlert, ExternalLink, Package } from "lucide-react"
import { toast } from "sonner"
import { PeopleConfirm } from "@/components/app/admin/people-parts"
import { useLastValue } from "@/components/app/admin/people-use-last-value"
import { ORDER_STATUS, shortId } from "@/components/app/admin/print-status"
import { teamPlanName } from "@/components/app/admin/team-plan-admin"
import { TeamPlanSection } from "@/components/app/admin/team-plan-section"
import { MEMBER_ROLE, MEMBER_STATUS, ownerName, PLAN_LABELS, seatSummary, TEAM_PLANS } from "@/components/app/admin/teams-admin"
import { useAdminResource } from "@/components/app/admin/use-admin-resource"
import { orderDetailPath } from "@/components/app/admin/admin-links"
import { longDate } from "@/components/app/admin/users-admin"
import { formatDate } from "@/components/app/print/order-status"
import { formatPaisa, PAYMENT_STATE, paymentState } from "@/components/app/print/payment"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { adminTeamsApi } from "@/services/saasApi"

function Section({ title, description, children }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h3 className="font-sans text-sm font-semibold tracking-tight">{title}</h3>
        {description && <p className="text-xs text-pretty text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  )
}

function Detail({ label, className, children }) {
  return (
    <div className={className}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-sm font-medium [overflow-wrap:anywhere]">{children}</dd>
    </div>
  )
}

/** The plan picker. Mounted fresh for each team, so its choice starts at the team's own plan. */
function ChangePlan({ team, busy, onAsk }) {
  const [plan, setPlan] = useState(team.plan)
  return (
    <FieldGroup>
      <Field>
        <FieldLabel htmlFor="team-plan-choice">Label</FieldLabel>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Select value={plan} onValueChange={setPlan}>
            <SelectTrigger id="team-plan-choice" className="h-10 w-full sm:w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {TEAM_PLANS.map((value) => (
                  <SelectItem key={value} value={value}>{PLAN_LABELS[value]}{value === team.plan ? " (current)" : ""}</SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <Button className="h-10 rounded-full px-4" disabled={busy || plan === team.plan} onClick={() => onAsk(plan)}>
            {busy && <Spinner data-icon="inline-start" />}
            Change Label
          </Button>
        </div>
        <FieldDescription>A list label only. It sets no limits.</FieldDescription>
      </Field>
    </FieldGroup>
  )
}

/**
 * One team in a side panel: its owner, its real plan with expiry and seats (Set Team Plan),
 * the members with their card addresses, the team's bulk orders, and the old plan label.
 * `onChanged` is told the team's new detail after a change so the list can follow.
 */
export function TeamDetailSheet({ target, onClose, onChanged }) {
  const shown = useLastValue(target) // kept while the panel animates closed
  const { data: team, error, loading, reload, setData } = useAdminResource(adminTeamsApi.get, target?.id || "")
  const [askPlan, setAskPlan] = useState(null)
  const [busy, setBusy] = useState(false)
  const [refusal, setRefusal] = useState("")
  const shownPlan = useLastValue(askPlan)

  const name = team?.name || shown?.name || "Team"

  const apply = async () => {
    const plan = askPlan
    setAskPlan(null)
    setBusy(true)
    setRefusal("")
    try {
      const updated = await adminTeamsApi.setPlan(team.id, plan)
      setData(updated)
      onChanged(updated)
      toast.success(`${updated.name} is now labelled ${PLAN_LABELS[updated.plan]}.`)
    } catch (err) {
      setRefusal(err.message)
      reload()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={Boolean(target)} onOpenChange={(open) => { if (!open) { setRefusal(""); onClose() } }}>
      <SheetContent className="gap-0 font-sans data-[side=right]:w-full data-[side=right]:sm:max-w-2xl">
        <SheetHeader className="border-b pr-12">
          <SheetTitle className="truncate font-sans text-xl font-medium tracking-tight">{name}</SheetTitle>
          <SheetDescription className="truncate">
            {team ? `${teamPlanName(team.team_plan)} · ${seatSummary(team.seats)}` : "Team workspace"}
          </SheetDescription>
        </SheetHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto p-4 pb-8">
          {refusal && (
            <Alert variant="destructive">
              <CircleAlert />
              <AlertTitle>The Label Was Not Changed</AlertTitle>
              <AlertDescription>{refusal}</AlertDescription>
            </Alert>
          )}

          {!team && loading && (
            <div className="flex flex-col gap-4" role="status" aria-label="Loading team details">
              <Skeleton className="h-24 rounded-xl" />
              <Skeleton className="h-48 rounded-xl" />
            </div>
          )}

          {!team && !loading && (
            <Alert variant="destructive">
              <CircleAlert />
              <AlertTitle>Team Details Did Not Load</AlertTitle>
              <AlertDescription>
                <p>{error || "Something went wrong."}</p>
                <Button type="button" variant="outline" size="sm" className="mt-3 rounded-full" onClick={reload}>Try Again</Button>
              </AlertDescription>
            </Alert>
          )}

          {team && (
            <>
              <Section title="Team">
                <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
                  <Detail label="Owner" className="col-span-2 sm:col-span-1">
                    {ownerName(team.owner)}
                    {team.owner && <span className="block text-xs font-normal text-muted-foreground">@{team.owner.username} · {team.owner.email || team.owner.phone || "No email"}</span>}
                  </Detail>
                  <Detail label="Owner's Account">
                    {team.owner
                      ? <Badge variant={team.owner.is_active ? "outline" : "destructive"}>{team.owner.is_active ? "Active" : "Deactivated"}</Badge>
                      : "—"}
                  </Detail>
                  <Detail label="Label"><Badge variant={team.plan === "STARTER" ? "secondary" : "default"}>{PLAN_LABELS[team.plan] || team.plan}</Badge></Detail>
                  <Detail label="Created">{longDate(team.created_at)}</Detail>
                  <Detail label="Members" className="col-span-2">{team.seats.total} in all: {seatSummary(team.seats)}</Detail>
                </dl>
              </Section>

              <Section title="Team Plan">
                <TeamPlanSection team={team} onChanged={(updated) => { setData(updated); onChanged(updated) }} />
              </Section>

              <Section title="Plan Label">
                <ChangePlan key={`${team.id}:${team.plan}`} team={team} busy={busy} onAsk={setAskPlan} />
              </Section>

              <Section title="Members">
                <ul className="flex flex-col divide-y rounded-xl border">
                  {team.members.map((member) => {
                    const status = MEMBER_STATUS[member.status] || { label: member.status, variant: "outline" }
                    return (
                      <li key={member.id} className="flex flex-col gap-2 p-3 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                        <span className="flex min-w-0 flex-col">
                          <span className="font-medium break-words">{member.name}</span>
                          <span className="text-xs break-all text-muted-foreground">{member.email}</span>
                          {member.card_address ? (
                            <a
                              href={publicProfileUrl(member.card_address)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex w-fit items-center gap-1 font-mono text-xs"
                            >
                              /u/{member.card_address}
                              <ExternalLink className="size-3" aria-hidden="true" />
                            </a>
                          ) : (
                            <span className="text-xs text-muted-foreground">No card address</span>
                          )}
                        </span>
                        <span className="flex shrink-0 flex-wrap gap-1.5">
                          <Badge variant="secondary">{MEMBER_ROLE[member.role] || member.role}</Badge>
                          <Badge variant={status.variant}>{status.label}</Badge>
                        </span>
                      </li>
                    )
                  })}
                </ul>
              </Section>

              <Section
                title="Team Orders"
                description={team.order_count > team.orders.length ? `Newest ${team.orders.length} of ${team.order_count}` : undefined}
              >
                {team.orders.length === 0 ? (
                  <Empty className="border">
                    <EmptyHeader>
                      <EmptyMedia variant="icon"><Package aria-hidden="true" /></EmptyMedia>
                      <EmptyTitle>No Team Orders</EmptyTitle>
                      <EmptyDescription>This team has not placed a bulk order.</EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <ul className="flex flex-col divide-y rounded-xl border">
                    {team.orders.map((order) => {
                      const status = ORDER_STATUS[order.status] || { label: order.status, variant: "outline" }
                      const payment = PAYMENT_STATE[paymentState(order)]
                      return (
                        <li key={order.id}>
                          <Link
                            to={orderDetailPath(order.id)}
                            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 p-3 text-sm no-underline! outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50"
                          >
                            <span className="flex min-w-0 flex-col">
                              <span className="font-mono font-medium">{shortId(order.id)}</span>
                              <span className="text-xs text-muted-foreground tabular-nums">
                                {formatDate(order.created_at)} · {order.quantity} cards for {order.member_count} {order.member_count === 1 ? "member" : "members"}
                              </span>
                            </span>
                            <span className="flex flex-wrap items-center gap-1.5">
                              <Badge variant={status.variant}>{status.label}</Badge>
                              <Badge variant={payment.variant}>{payment.label}</Badge>
                              <span className="min-w-20 text-right font-medium tabular-nums">{formatPaisa(order.total_amount)}</span>
                            </span>
                          </Link>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </Section>
            </>
          )}
        </div>

        <PeopleConfirm
          open={Boolean(askPlan)}
          onClose={() => setAskPlan(null)}
          onConfirm={apply}
          title="Change Plan Label"
          description={`${name} will be labelled ${PLAN_LABELS[shownPlan] || ""}. The owner is notified.`}
          confirmText="Change Label"
        />
      </SheetContent>
    </Sheet>
  )
}
