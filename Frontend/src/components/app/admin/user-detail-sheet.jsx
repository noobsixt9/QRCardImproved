import { publicProfileUrl } from "@/config/surfaces"
import { useState } from "react"
import { Link } from "react-router-dom"
import { ArrowRight, CircleAlert, ExternalLink, Package, ShieldCheck, ShieldOff, UserCheck, UserX } from "lucide-react"
import { toast } from "sonner"
import { orderDetailPath } from "@/components/app/admin/admin-links"
import { PeopleConfirm } from "@/components/app/admin/people-parts"
import { useLastValue } from "@/components/app/admin/people-use-last-value"
import { ORDER_STATUS, shortId } from "@/components/app/admin/print-status"
import { RoleConfirmDialog } from "@/components/app/admin/role-confirm-dialog"
import { Count, Detail, Section } from "@/components/app/admin/sheet-parts"
import { useAdminResource } from "@/components/app/admin/use-admin-resource"
import { UserPlanSection } from "@/components/app/admin/plan-user-section"
import { UserCreditSection } from "@/components/app/admin/user-credit-section"
import { UserTwoStepSection } from "@/components/app/admin/user-two-step-section"
import { UserTestimonialsSection } from "@/components/app/admin/user-testimonials-section"
import { UserVerificationSection } from "@/components/app/admin/user-verification-section"
import {
  displayName, initialsOf, longDate, ordersSearchPath, PROFILE_TYPES, ROLE_LABELS, signInLabel,
} from "@/components/app/admin/users-admin"
import { formatDate } from "@/components/app/print/order-status"
import { formatPaisa, PAYMENT_STATE, paymentState } from "@/components/app/print/payment"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Progress } from "@/components/ui/progress"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { adminUsersApi } from "@/services/saasApi"
import { accountContact, formatPhone } from "@/components/app/auth/phone-format"

const TEAM_STATUS = { ACTIVE: "Active", INVITED: "Invited", DEACTIVATED: "Deactivated", DECLINED: "Declined", LEFT: "Left" }
const TEAM_ROLE = { OWNER: "Owner", ADMIN: "Team Admin", MEMBER: "Member" }

/** Account, profile, activity, recent orders and the actions, from GET /admin/users/:id. */
function Overview({ user, isSelf, busy, onAsk }) {
  const profile = user.profile
  const activity = user.activity || {}
  // The public page opens only for an active account whose profile is set to public.
  const profileOpens = user.is_active && profile && profile.is_public !== false
  const isAdmin = user.role === "ADMIN"

  return (
    <div className="flex flex-col gap-7">
      <Section title="Account">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
          <Detail label="Email" className="col-span-2 sm:col-span-1">{user.email || <span className="text-muted-foreground">No email</span>}</Detail>
          {/* The number the account signs in with (the one on the card is under Profile). */}
          <Detail label="Sign-In Mobile" className="col-span-2 sm:col-span-1">
            {user.phone ? <span className="font-mono tabular-nums">{formatPhone(user.phone)}</span> : <span className="text-muted-foreground">Not added</span>}
          </Detail>
          <Detail label="Username">@{user.username}</Detail>
          <Detail label="Role"><Badge variant={isAdmin ? "default" : "secondary"}>{ROLE_LABELS[user.role] || user.role}</Badge></Detail>
          <Detail label="Account Status">
            <Badge variant={user.is_active ? "outline" : "destructive"}>{user.is_active ? "Active" : "Deactivated"}</Badge>
          </Detail>
          <Detail label="Email Confirmed">{user.is_verified ? "Yes" : "No"}</Detail>
          <Detail label="Sign-In Method">{signInLabel(user.sign_in)}</Detail>
          <Detail label="Joined">{longDate(user.created_at)}</Detail>
          <Detail label="User ID" className="col-span-2"><span className="font-mono text-xs font-normal break-all">{user.id}</span></Detail>
        </dl>
        {profileOpens ? (
          <div>
            <Button variant="outline" className="h-9 rounded-full px-4" asChild>
              <a href={publicProfileUrl(user.username)} target="_blank" rel="noopener noreferrer" className="no-underline!">
                Open Public Profile
                <ExternalLink data-icon="inline-end" />
              </a>
            </Button>
          </div>
        ) : (
          <p className="text-sm text-pretty text-muted-foreground">
            {!user.is_active
              ? "Profile hidden: account deactivated."
              : profile
                ? "Profile hidden: set to private."
                : "This account has no profile yet."}
          </p>
        )}
      </Section>

      <UserPlanSection userId={user.id} />

      <Section title="Profile">
        {profile ? (
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
            <Detail label="Profile Type">{PROFILE_TYPES[profile.profile_type] || "—"}</Detail>
            <Detail label="Name">{profile.full_name || "—"}</Detail>
            <Detail label="Job Title">{profile.job_title || "—"}</Detail>
            <Detail label="Company">{profile.company || "—"}</Detail>
            <Detail label="Phone">{profile.phone || "—"}</Detail>
            <Detail label="Public Email">{profile.public_email || "—"}</Detail>
            <Detail label="Completeness">
              <span className="flex items-center gap-2">
                <Progress value={profile.completeness_score || 0} className="h-1.5 w-16" aria-label="Profile completeness" />
                <span className="tabular-nums">{profile.completeness_score || 0}%</span>
              </span>
            </Detail>
            <Detail label="Visibility">
              <Badge variant={profile.is_public === false ? "secondary" : "outline"}>{profile.is_public === false ? "Private" : "Public"}</Badge>
            </Detail>
            <Detail label="Unpublished Draft" className="col-span-2">
              {profile.has_unpublished_draft
                ? `Yes, saved ${formatDate(profile.draft_updated_at)}`
                : "No"}
            </Detail>
          </dl>
        ) : (
          <p className="text-sm text-muted-foreground">This account has no profile yet.</p>
        )}
      </Section>

      <Section title="Activity">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Count label="Profile Visits" value={activity.visits ?? 0} hint={`All time · ${activity.visits_in_range ?? 0} in the last ${activity.range_days ?? 30} days`} />
          <Count label="Estimated Unique Visitors" value={activity.unique_visitors ?? 0} hint={`All time · ${activity.unique_visitors_in_range ?? 0} in the last ${activity.range_days ?? 30} days`} />
          <Count label="Contacts Received" value={activity.contacts ?? 0} />
          <Count label="Links" value={activity.links ?? 0} hint={`${activity.active_links ?? 0} switched on`} />
          <Count label="Cards" value={activity.cards ?? 0} />
          <Count label="Print Orders" value={user.order_count ?? 0} />
        </div>
        {user.teams?.length > 0 ? (
          <ul className="flex flex-col divide-y rounded-xl border">
            {user.teams.map((team) => (
              <li key={team.member_id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <span className="flex min-w-0 flex-col">
                  <span className="text-xs text-muted-foreground">Team</span>
                  <span className="font-medium break-words">{team.team_name}</span>
                </span>
                <span className="flex flex-wrap gap-1.5">
                  <Badge variant="secondary">{TEAM_ROLE[team.role] || team.role}</Badge>
                  <Badge variant={team.status === "ACTIVE" ? "outline" : "destructive"}>{TEAM_STATUS[team.status] || team.status}</Badge>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Not in a team.</p>
        )}
      </Section>

      <Section title="Recent Orders" description={user.order_count > user.orders.length ? `The newest ${user.orders.length} of ${user.order_count}.` : undefined}>
        {user.orders.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon"><Package aria-hidden="true" /></EmptyMedia>
              <EmptyTitle>No Orders</EmptyTitle>
              <EmptyDescription>This user has not placed a print order.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <>
            <ul className="flex flex-col divide-y rounded-xl border">
              {user.orders.map((order) => {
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
                        <span className="text-xs text-muted-foreground tabular-nums">{formatDate(order.created_at)}</span>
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
            <div>
              <Button variant="outline" className="h-9 rounded-full px-4" asChild>
                <Link to={ordersSearchPath(user.email || user.username)} className="no-underline!">
                  All Orders of This User
                  <ArrowRight data-icon="inline-end" />
                </Link>
              </Button>
            </div>
          </>
        )}
      </Section>

      <Section title="Actions">
        {isSelf && (
          <p className="text-sm text-pretty text-muted-foreground">You cannot change your own role or status.</p>
        )}
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <Button
            variant="outline"
            className="h-10 rounded-full px-4"
            disabled={busy || (isSelf && isAdmin)}
            onClick={() => onAsk({ kind: "role", role: isAdmin ? "USER" : "ADMIN" })}
          >
            {isAdmin ? <ShieldOff data-icon="inline-start" /> : <ShieldCheck data-icon="inline-start" />}
            {isAdmin ? "Change Role to User" : "Change Role to Admin"}
          </Button>
          <Button
            variant={user.is_active ? "destructive" : "default"}
            className="h-10 rounded-full px-4"
            disabled={busy || (isSelf && user.is_active)}
            onClick={() => onAsk({ kind: "status", is_active: !user.is_active })}
          >
            {user.is_active ? <UserX data-icon="inline-start" /> : <UserCheck data-icon="inline-start" />}
            {user.is_active ? "Deactivate Account" : "Reactivate Account"}
          </Button>
        </div>
      </Section>
    </div>
  )
}

function confirmText(ask, username) {
  if (!ask) return { title: "", description: "", confirm: "", destructive: false }
  if (ask.kind === "role") {
    return ask.role === "ADMIN"
      ? {
        title: "Make This User an Admin",
        description: `@${username} gets full admin access, including making other admins.`,
        confirm: "Make Admin",
        destructive: false,
      }
      : {
        title: "Remove Admin Access",
        description: `@${username} loses admin access immediately.`,
        confirm: "Change to User",
        destructive: true,
      }
  }
  return ask.is_active
    ? {
      title: "Reactivate Account",
      description: `@${username} can sign in again.`,
      confirm: "Reactivate Account",
      destructive: false,
    }
    : {
      title: "Deactivate Account",
      description: `@${username} is signed out and their profile stops opening. Nothing is deleted.`,
      confirm: "Deactivate Account",
      destructive: true,
    }
}

/**
 * Everything about one user, in a side panel: Overview (account, profile, activity, recent
 * orders, actions), Store Credit and Verifications. `target` is the row from the list;
 * `onAccountChanged` is told the new role or status so the list can follow.
 */
export function UserDetailSheet({ target, ownId, onClose, onAccountChanged }) {
  const shown = useLastValue(target) // kept while the panel animates closed
  const { data: user, error, loading, reload, setData } = useAdminResource(adminUsersApi.get, target?.id || "")
  const [ask, setAsk] = useState(null)
  const [busy, setBusy] = useState(false)
  const [refusal, setRefusal] = useState("")
  const shownAsk = useLastValue(ask)

  const username = user?.username || shown?.username || ""
  const text = confirmText(shownAsk, username)

  // A status change: confirmed with a plain yes.
  const apply = async () => {
    const change = ask
    setAsk(null)
    setBusy(true)
    setRefusal("")
    try {
      const account = await adminUsersApi.setStatus(user.id, change.is_active)
      setData({ ...user, role: account.role, is_active: account.is_active })
      onAccountChanged(account)
      toast.success(`The account of @${username} was ${account.is_active ? "reactivated" : "deactivated"}.`)
    } catch (err) {
      // For example the last active admin: the server's own words say why.
      setRefusal(err.message)
      reload()
    } finally {
      setBusy(false)
    }
  }

  // A role change: confirmed with the acting admin's own password. A refusal is thrown back
  // to the dialog, which shows it and stays open.
  const applyRole = async (confirmation) => {
    const account = await adminUsersApi.setRole(user.id, ask.role, confirmation)
    setAsk(null)
    setRefusal("")
    setData({ ...user, role: account.role, is_active: account.is_active })
    onAccountChanged(account)
    toast.success(`@${username} is now ${account.role === "ADMIN" ? "an admin" : "a user"}.`)
  }

  return (
    <Sheet open={Boolean(target)} onOpenChange={(open) => { if (!open) { setRefusal(""); onClose() } }}>
      <SheetContent className="gap-0 font-sans data-[side=right]:w-full data-[side=right]:sm:max-w-2xl">
        <SheetHeader className="flex-row items-center gap-3 border-b pr-12">
          <Avatar size="lg">
            <AvatarFallback className="font-medium">{initialsOf(username)}</AvatarFallback>
          </Avatar>
          <div className="flex min-w-0 flex-col gap-0.5">
            <SheetTitle className="truncate font-sans text-xl font-medium tracking-tight">{displayName(user || shown) || "User"}</SheetTitle>
            <SheetDescription className="truncate">@{username} · {accountContact(user) || accountContact(shown) || "No email"}</SheetDescription>
          </div>
        </SheetHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 pb-8">
          {refusal && (
            <Alert variant="destructive">
              <CircleAlert />
              <AlertTitle>The Change Was Not Made</AlertTitle>
              <AlertDescription>{refusal}</AlertDescription>
            </Alert>
          )}

          {!user && loading && (
            <div className="flex flex-col gap-4" role="status" aria-label="Loading user details">
              <Skeleton className="h-8 w-64 max-w-full" />
              <Skeleton className="h-40 rounded-xl" />
              <Skeleton className="h-40 rounded-xl" />
            </div>
          )}

          {!user && !loading && (
            <Alert variant="destructive">
              <CircleAlert />
              <AlertTitle>User Details Did Not Load</AlertTitle>
              <AlertDescription>
                <p>{error || "Something went wrong."}</p>
                <Button type="button" variant="outline" size="sm" className="mt-3 rounded-full" onClick={reload}>Try Again</Button>
              </AlertDescription>
            </Alert>
          )}

          {user && (
            // A new panel for each user, so a tab or a half-typed form never carries over.
            <Tabs key={user.id} defaultValue="overview" className="gap-5">
              <TabsList className="w-full sm:w-fit">
                <TabsTrigger value="overview">Overview</TabsTrigger>
                <TabsTrigger value="credit">Store Credit</TabsTrigger>
                <TabsTrigger value="verification">Verifications</TabsTrigger>
              </TabsList>
              <TabsContent value="overview">
                <Overview user={user} isSelf={user.id === ownId} busy={busy} onAsk={setAsk} />
                <UserTwoStepSection user={user} onReset={reload} />
              </TabsContent>
              <TabsContent value="credit">
                <UserCreditSection userId={user.id} username={user.username} />
              </TabsContent>
              <TabsContent value="verification" className="flex flex-col gap-7">
                <UserVerificationSection userId={user.id} username={user.username} />
                <UserTestimonialsSection userId={user.id} />
              </TabsContent>
            </Tabs>
          )}
        </div>

        <RoleConfirmDialog
          open={ask?.kind === "role"}
          text={text}
          onClose={() => setAsk(null)}
          onSubmit={applyRole}
        />

        <PeopleConfirm
          open={Boolean(ask) && ask.kind !== "role"}
          onClose={() => setAsk(null)}
          onConfirm={apply}
          title={text.title}
          description={text.description}
          confirmText={text.confirm}
          destructive={text.destructive}
        />
      </SheetContent>
    </Sheet>
  )
}
