import { ArrowDown, ArrowUp, Check, Ellipsis, Eye, EyeOff, Pencil, Power, Sparkles, Star, Trash2, Users } from "lucide-react"
import { isAccountKind } from "@/components/app/admin/plan-admin"
import { BADGE_KEYS, hasAnnualPrice, isComingSoon, periodKeyOf, planText, priceOf } from "@/components/landing/pricing-plans"
import { PANEL } from "@/components/app/page"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { LANG_NE, languageProps, translate } from "@/i18n/language"
import landingEn from "@/i18n/landing.en"
import landingNe from "@/i18n/landing.ne"
import { Separator } from "@/components/ui/separator"
import { cn } from "@/lib/utils"

const LANDING_TEXT = { en: landingEn, ne: landingNe }
const amount = (value) => (value === null || value === undefined ? "no limit" : value.toLocaleString("en-US"))

/**
 * One entry, laid out like its card on the landing page's pricing section (name, price,
 * feature lines, one button) but in the admin panel's own plain card style, so this page
 * matches the rest of the panel. The wording and prices come from the same rules the landing
 * page uses. Around it is what only an admin needs: its state above, and
 * who is on it and what it allows below. Its button is Edit, which opens the editing panel;
 * the other actions are in the menu.
 *
 * `lang` ("en" | "ne") and `annual` choose which wording and price the card shows;
 * `featured` is the highlighted card, as on the landing page;
 * `config` is the server's lists of limits, switches, kinds and badges; `busy` disables the
 * actions while one runs; `onMove(plan, step)` moves it earlier (-1) or later (+1), and
 * `canMove` says which of the two are possible.
 */
export function PlanCard({ plan, config, lang = "en", annual = false, featured = false, busy, canMove, onMove, onEdit, onSetDefault, onSetActive, onDelete }) {
  const account = isAccountKind(plan.kind)
  const kind = config.kinds.find((item) => item.key === plan.kind)
  // Listed on the pricing section only while it is both marked for it and active.
  const listed = plan.show_on_landing && plan.is_active
  // Assigned to the plan but not on it, because the assignment has expired.
  const lapsed = plan.is_default ? 0 : plan.assigned_accounts - plan.accounts
  const counters = config.limits.filter((limit) => limit.kind === "counter")
  const offFeatures = config.features.filter((feature) => plan.resolved_features?.[feature.key] === false)

  // What the pricing card says, by the landing page's own rules, in the chosen language.
  const t = (key) => translate(LANDING_TEXT, lang, key)
  const yearly = annual && hasAnnualPrice(plan)
  const text = planText(plan, lang === LANG_NE)
  const price = priceOf(plan, yearly)
  const periodKey = periodKeyOf(plan, yearly)
  const badgeKey = BADGE_KEYS[plan.badge]
  const soon = isComingSoon(plan)

  return (
    <article aria-label={plan.name} className="flex h-full flex-col gap-3">
      {/* Its state, and the menu */}
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Badge variant="outline">{kind?.label || plan.kind}</Badge>
          {plan.is_default && (
            <Badge>
              <Star data-icon="inline-start" />
              Default
            </Badge>
          )}
          {!plan.is_active && <Badge variant="destructive">Inactive</Badge>}
          <span className="font-mono text-xs text-muted-foreground">{plan.key}</span>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="icon-sm" className="shrink-0 rounded-full" disabled={busy} aria-label={`Actions for ${plan.name}`}>
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-48">
            <DropdownMenuGroup>
              <DropdownMenuItem onSelect={() => onEdit(plan)}>
                <Pencil />
                Edit
              </DropdownMenuItem>
              {account && !plan.is_default && plan.is_active && (
                <DropdownMenuItem onSelect={() => onSetDefault(plan)}>
                  <Star />
                  Make Default
                </DropdownMenuItem>
              )}
              {!plan.is_default && (
                <DropdownMenuItem onSelect={() => onSetActive(plan, !plan.is_active)}>
                  <Power />
                  {plan.is_active ? "Deactivate" : "Activate"}
                </DropdownMenuItem>
              )}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem disabled={!canMove.up} onSelect={() => onMove(plan, -1)}>
                <ArrowUp />
                Move Earlier
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!canMove.down} onSelect={() => onMove(plan, 1)}>
                <ArrowDown />
                Move Later
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem variant="destructive" onSelect={() => onDelete(plan)}>
                <Trash2 />
                Delete
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* The pricing card's content in the admin panel's own card style. Faded while visitors cannot see it. */}
      <Card {...languageProps(lang)} className={cn(PANEL, "flex-1 gap-5", featured && "ring-2 ring-signal/50", !listed && "opacity-60")}>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-base text-muted-foreground [overflow-wrap:anywhere]">{text.name}</CardTitle>
            {badgeKey && <Badge variant={soon ? "secondary" : "default"}>{t(badgeKey)}</Badge>}
          </div>
          <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 pt-3">
            <span className="font-sans text-4xl font-semibold tracking-tight tabular-nums">{price ?? t("pricing.custom")}</span>
            {periodKey && <span className="text-sm text-muted-foreground">{t(periodKey)}</span>}
          </p>
          {text.description && <CardDescription className="text-pretty [overflow-wrap:anywhere]">{text.description}</CardDescription>}
        </CardHeader>
        <CardContent className="flex flex-1 flex-col gap-5">
          <Separator />
          {text.features.length > 0 ? (
            <ul className={cn("flex flex-col gap-2.5 text-sm", soon && "text-muted-foreground")}>
              {text.features.map((line, index) => (
                <li key={index} className="flex items-start gap-2.5">
                  <Check className="mt-0.5 size-4 shrink-0 text-signal" aria-hidden="true" />
                  <span className="[overflow-wrap:anywhere]">{line}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No feature lines yet.</p>
          )}
        </CardContent>
        <CardFooter className="mt-auto border-0 bg-transparent">
          <Button type="button" variant={featured ? "default" : "secondary"} className="h-10 w-full rounded-full font-sans" disabled={busy} onClick={() => onEdit(plan)}>
            <Pencil data-icon="inline-start" />
            Edit
          </Button>
        </CardFooter>
      </Card>

      {/* What only an admin needs */}
      <div className="flex flex-col gap-2 rounded-2xl border bg-card px-4 py-3 text-sm">
        <p className={cn("flex items-center gap-2", !listed && "text-muted-foreground")}>
          {listed ? <Eye className="size-4 shrink-0 text-signal" aria-hidden="true" /> : <EyeOff className="size-4 shrink-0" aria-hidden="true" />}
          {listed ? "On landing page" : plan.show_on_landing ? "Hidden while inactive" : "Not on landing page"}
        </p>
        {account ? (
          <>
            <p className="flex items-center gap-2" title={plan.is_default ? "Includes every account with no plan, an expired plan or an inactive plan" : "Assigned by an admin"}>
              <Users className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span>
                <span className="font-medium tabular-nums">{plan.accounts.toLocaleString("en-US")}</span> {plan.accounts === 1 ? "account" : "accounts"} on this plan
                {lapsed > 0 && <span className="text-muted-foreground"> ({lapsed} expired)</span>}
              </span>
            </p>
            <p className="flex items-start gap-2">
              <Sparkles className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="text-pretty">
                <span className="text-muted-foreground">Each month: </span>
                {counters.map((limit) => `${amount(plan.resolved_limits?.[limit.key])} ${limit.label}`).join(" · ")}
                {offFeatures.length > 0 && <span className="text-muted-foreground"> · Off: {offFeatures.map((feature) => feature.label).join(", ")}</span>}
              </span>
            </p>
          </>
        ) : (
          <p className="text-pretty text-muted-foreground">Pricing entry only</p>
        )}
      </div>
    </article>
  )
}
