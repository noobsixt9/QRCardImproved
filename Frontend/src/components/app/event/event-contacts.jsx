import { Link } from "react-router-dom"
import { ArrowRight, ContactRound } from "lucide-react"
import { PANEL } from "@/components/app/page"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { initialsOf, roleLine } from "@/components/app/contacts/contact-utils"
import { formatShortDay } from "@/components/app/contacts/follow-up"
import { useProfileText } from "@/i18n/use-profile-text"

const SHOWN = 5

/** The contacts tagged with this event's name, newest first as the store returns them. */
export function EventContacts({ eventName, contacts }) {
  const { t } = useProfileText()
  const matches = contacts.filter((c) => (c.metAt || "").trim() === eventName)
  const contactsLink = `/contacts?metAt=${encodeURIComponent(eventName)}`

  return (
    <Card className={PANEL}>
      <CardHeader>
        <CardTitle className="text-base">{t("event.contacts.title")}</CardTitle>
        {matches.length > 0 && (
          <CardDescription>
            {t(matches.length === 1 ? "event.contacts.one" : "event.contacts.other", { count: matches.length, name: eventName })}
          </CardDescription>
        )}
      </CardHeader>
      <CardContent>
        {matches.length === 0 ? (
          <Empty className="border py-10">
            <EmptyHeader>
              <EmptyMedia variant="icon"><ContactRound /></EmptyMedia>
              <EmptyTitle>{t("event.contacts.emptyTitle")}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="flex flex-col divide-y rounded-xl border">
            {matches.slice(0, SHOWN).map((contact) => (
              <li key={contact.id} className="flex items-center gap-3 px-3 py-2.5">
                <Avatar>
                  <AvatarFallback className="text-xs font-medium">{initialsOf(contact.name)}</AvatarFallback>
                </Avatar>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium">{contact.name}</span>
                  <span className="truncate text-xs text-muted-foreground">{roleLine(contact) || contact.email || contact.phone || t("event.contacts.noDetails")}</span>
                </div>
                {contact.metOn && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{formatShortDay(contact.metOn)}</span>}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      <CardFooter className="flex flex-wrap items-center justify-between gap-3">
        {matches.length > SHOWN && (
          <span className="text-sm text-muted-foreground">
            {t("event.contacts.showing", { shown: SHOWN, total: matches.length })}
          </span>
        )}
        <Button asChild variant="outline" size="sm" className="sm:ml-auto">
          <Link to={matches.length ? contactsLink : "/contacts"}>
            {t(matches.length ? "event.contacts.view" : "event.contacts.open")}
            <ArrowRight data-icon="inline-end" />
          </Link>
        </Button>
      </CardFooter>
    </Card>
  )
}
