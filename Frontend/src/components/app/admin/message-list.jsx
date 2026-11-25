import { ArrowRight, Mail, MessageCircle, Phone, StickyNote } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { contactLinks, formatWhen, statusLabel, topicLabel } from "./message-admin"

const LINK = "inline-flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"

export function MessageStatusBadge({ status }) {
  if (status === "NEW") return <Badge>{statusLabel(status)}</Badge>
  return <Badge variant={status === "REPLIED" ? "secondary" : "outline"}>{statusLabel(status)}</Badge>
}

export function MessageTopicBadge({ topic }) {
  return <Badge variant="outline" className="text-muted-foreground">{topicLabel(topic)}</Badge>
}

/** The sender's contact as links: write, call, and WhatsApp for a Nepali mobile number. Plain text when it is neither. */
export function ContactLinks({ contact, kind, className }) {
  const links = contactLinks(contact, kind)
  if (!links.mail && !links.tel) return <span className={`text-sm text-muted-foreground [overflow-wrap:anywhere] ${className || ""}`}>{contact}</span>
  return (
    <span className={`flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 ${className || ""}`}>
      {links.mail && (
        <a href={links.mail} className={LINK}>
          <Mail className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="[overflow-wrap:anywhere]">{contact}</span>
        </a>
      )}
      {links.tel && (
        <a href={links.tel} className={`${LINK} tabular-nums`}>
          <Phone className="size-3.5 shrink-0" aria-hidden="true" />
          {contact}
        </a>
      )}
      {links.whatsapp && (
        <a href={links.whatsapp} target="_blank" rel="noreferrer noopener" className={LINK}>
          <MessageCircle className="size-3.5 shrink-0" aria-hidden="true" />
          WhatsApp
        </a>
      )}
    </span>
  )
}

/** One message in the inbox list. `onOpen(id)` opens its panel; nothing here changes its status. */
export function MessageRow({ message, onOpen }) {
  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <MessageStatusBadge status={message.status} />
          <MessageTopicBadge topic={message.topic} />
          {message.has_note && (
            <Badge variant="ghost" className="text-muted-foreground">
              <StickyNote aria-hidden="true" />
              Note
            </Badge>
          )}
          <span className="text-xs text-muted-foreground tabular-nums">{formatWhen(message.created_at)}</span>
        </div>
        <button
          type="button"
          onClick={() => onOpen(message.id)}
          className="w-fit max-w-full text-left font-medium text-foreground underline-offset-4 outline-none [overflow-wrap:anywhere] hover:underline focus-visible:underline"
        >
          {message.name}
        </button>
        <ContactLinks contact={message.contact} kind={message.contact_kind} />
        <p className="line-clamp-2 text-sm text-pretty text-muted-foreground [overflow-wrap:anywhere]">{message.excerpt}</p>
      </div>
      <Button variant="outline" size="sm" className="shrink-0 self-start" onClick={() => onOpen(message.id)}>
        Open
        <ArrowRight data-icon="inline-end" />
      </Button>
    </li>
  )
}
