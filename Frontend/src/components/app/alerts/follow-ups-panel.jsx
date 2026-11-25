import { Link } from "react-router-dom"
import { ArrowUpRight } from "lucide-react"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { useShellText } from "@/i18n/use-shell-text"
import { cn } from "@/lib/utils"
import { PANEL } from "../page"
import { contactInitials } from "./follow-ups"

const LIMIT = 5

/*
 * dueFollowUps() hands over the overdue label as English text ("Due", "Due Today",
 * "3 Days Overdue"). This reads it back into a text key and a day count.
 */
function overdueText(label, t) {
  if (label === "Due") return t("followUps.due")
  if (label === "Due Today") return t("followUps.dueToday")
  const days = Number(/^(\d+) Days? Overdue$/.exec(label || "")?.[1])
  if (!days) return label
  return days === 1 ? t("followUps.overdueOne") : t("followUps.overdueMany", { count: days })
}

/**
 * People it is time to get back to. `items` comes from dueFollowUps();
 * with none, the panel is not rendered at all.
 */
export function FollowUpsPanel({ items = [], className }) {
  const { t } = useShellText()
  if (!items.length) return null
  const shown = items.slice(0, LIMIT)
  return (
    <Card className={cn(PANEL, className)}>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {t("followUps.title")}
          <Badge variant="secondary" className="tabular-nums">{items.length}</Badge>
        </CardTitle>
        {items.length > LIMIT && <CardDescription>{t("followUps.bodyMore", { limit: LIMIT, count: items.length })}</CardDescription>}
        <CardAction>
          <Button variant="ghost" size="sm" className="rounded-full" asChild>
            <Link to="/contacts">
              {t("followUps.viewAll")}
              <ArrowUpRight data-icon="inline-end" />
            </Link>
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-2 @2xl:grid-cols-2 @5xl:grid-cols-3">
          {shown.map((item) => (
            <li key={item.id} className="min-w-0">
              <Link
                to="/contacts"
                className="flex h-full min-w-0 items-center gap-3 rounded-xl border px-3 py-2.5 outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <Avatar>
                  <AvatarFallback className="text-xs">{contactInitials(item.name)}</AvatarFallback>
                </Avatar>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium">{item.name}</span>
                  {item.metAt && <span className="truncate text-xs text-muted-foreground">{t("followUps.metAt", { place: item.metAt })}</span>}
                </span>
                <span className="shrink-0 text-xs font-medium text-destructive tabular-nums">{overdueText(item.overdue, t)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
