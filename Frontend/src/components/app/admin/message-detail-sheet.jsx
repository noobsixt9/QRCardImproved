import { useState } from "react"
import { Link } from "react-router-dom"
import { CircleAlert, Mail, MailQuestion, MessageCircle, Phone, Save, Trash2 } from "lucide-react"
import { userDetailPath } from "@/components/app/admin/admin-links"
import { contactLinks, formatWhen, handlerName, NOTE_MAX, statusActions } from "@/components/app/admin/message-admin"
import { ContactLinks, MessageStatusBadge, MessageTopicBadge } from "@/components/app/admin/message-list"
import { useLastValue } from "@/components/app/admin/people-use-last-value"
import { Detail, Section } from "@/components/app/admin/sheet-parts"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldLabel } from "@/components/ui/field"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"

const LINK = "underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"

/** The internal note: its own text until saved. Mounted per message, so another message starts from its own note. */
function NoteEditor({ note, busy, onSave }) {
  const [text, setText] = useState(note || "")
  const changed = text.trim() !== (note || "").trim()
  return (
    <Field>
      <FieldLabel htmlFor="message-note" className="sr-only">Internal Note</FieldLabel>
      <Textarea
        id="message-note"
        rows={3}
        maxLength={NOTE_MAX}
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="What was agreed, who called back, what to do next"
      />
      <Button type="button" variant="outline" className="h-9 w-fit rounded-full px-4" disabled={busy || !changed} onClick={() => onSave(text)}>
        <Save data-icon="inline-start" />
        Save Note
      </Button>
    </Field>
  )
}

/**
 * One message from the Contact page, in a side panel: the full text as plain text, how to
 * answer it, its status, an internal note, who last changed it, and deleting it.
 * Opening the panel changes nothing: the status only moves with the buttons here.
 *
 *   messageId   the message named in the page address (?message=<id>), or ""
 *   row         its row from the list, shown in the header while the details load
 *   message / missing / error / loading / onRetry   the page's load of GET /admin/site-messages/:id
 *   onStatus(status), onSaveNote(text), onDelete()  the page's actions; `busy` while one runs
 */
export function MessageDetailSheet({ messageId, row, message, missing, error, loading, onRetry, onClose, onCloseAutoFocus, onStatus, onSaveNote, onDelete, busy = false }) {
  const open = Boolean(messageId)
  // Kept while the panel animates closed, after the address has let go of the message.
  const lastMessage = useLastValue(message)
  const lastRow = useLastValue(row)
  const view = message || (open ? null : lastMessage)
  const head = view || (open ? row : lastRow) || null
  const links = contactLinks(view?.contact, view?.contact_kind)

  return (
    <Sheet open={open} onOpenChange={(next) => { if (!next) onClose() }}>
      <SheetContent className="gap-0 font-sans data-[side=right]:w-full data-[side=right]:sm:max-w-xl" onCloseAutoFocus={onCloseAutoFocus}>
        <SheetHeader className="gap-2 border-b pr-12">
          <div className="flex flex-wrap items-center gap-2">
            <SheetTitle className="font-sans text-xl font-medium tracking-tight [overflow-wrap:anywhere]">{head?.name || "Message"}</SheetTitle>
            {head?.status && <MessageStatusBadge status={head.status} />}
            {head?.topic && <MessageTopicBadge topic={head.topic} />}
          </div>
          <SheetDescription className="[overflow-wrap:anywhere]">
            {missing ? "No message has this ID." : head?.created_at ? formatWhen(head.created_at) : "Contact message"}
          </SheetDescription>
        </SheetHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto p-4 pb-8">
          {missing ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon"><MailQuestion aria-hidden="true" /></EmptyMedia>
                <EmptyTitle>Message Not Found</EmptyTitle>
                <EmptyDescription>
                  No message has the ID <span className="font-mono break-all">{messageId}</span>.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button type="button" variant="outline" className="rounded-full" onClick={onClose}>Back to Messages</Button>
              </EmptyContent>
            </Empty>
          ) : !view && loading ? (
            <div className="flex flex-col gap-4" role="status" aria-label="Loading message">
              <Skeleton className="h-20 rounded-xl" />
              <Skeleton className="h-40 rounded-xl" />
              <Skeleton className="h-24 rounded-xl" />
            </div>
          ) : !view ? (
            <Alert variant="destructive">
              <CircleAlert />
              <AlertTitle>The Message Did Not Load</AlertTitle>
              <AlertDescription>
                <p>{error || "Something went wrong."}</p>
                <Button type="button" variant="outline" size="sm" className="mt-3 rounded-full" onClick={onRetry}>Try Again</Button>
              </AlertDescription>
            </Alert>
          ) : (
            <>
              {error && (
                <Alert variant="destructive">
                  <CircleAlert />
                  <AlertTitle>The Message Could Not Be Refreshed</AlertTitle>
                  <AlertDescription>
                    <p>{error} What is shown may be out of date.</p>
                    <Button type="button" variant="outline" size="sm" className="mt-3 rounded-full" onClick={onRetry}>Try Again</Button>
                  </AlertDescription>
                </Alert>
              )}

              <Section title="From">
                <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
                  <Detail label="Name">{view.name}</Detail>
                  <Detail label="Contact"><ContactLinks contact={view.contact} kind={view.contact_kind} className="font-normal" /></Detail>
                  <Detail label="Account" className="sm:col-span-2">
                    {view.sender
                      ? <Link to={userDetailPath(view.sender.id)} className={LINK}>{view.sender.username || view.sender.email || "Open Account"}</Link>
                      : <span className="font-normal text-muted-foreground">Guest</span>}
                  </Detail>
                </dl>
              </Section>

              <Section title="Message">
                <p className="rounded-xl bg-muted/50 p-4 text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{view.message}</p>
              </Section>

              <Section
                title="Reply"
                description={links.mail || links.tel ? undefined : "No email or phone to reply to."}
              >
                <div className="flex flex-wrap gap-2">
                  {links.mail && (
                    <Button type="button" className="h-9 rounded-full px-4" asChild>
                      <a href={links.mail}>
                        <Mail data-icon="inline-start" />
                        Reply by Email
                      </a>
                    </Button>
                  )}
                  {links.tel && (
                    <Button type="button" className="h-9 rounded-full px-4" asChild>
                      <a href={links.tel}>
                        <Phone data-icon="inline-start" />
                        Call
                      </a>
                    </Button>
                  )}
                  {links.whatsapp && (
                    <Button type="button" variant="outline" className="h-9 rounded-full px-4" asChild>
                      <a href={links.whatsapp} target="_blank" rel="noreferrer noopener">
                        <MessageCircle data-icon="inline-start" />
                        WhatsApp
                      </a>
                    </Button>
                  )}
                </div>
              </Section>

              <Section title="Status">
                <div className="flex flex-wrap gap-2">
                  {statusActions(view.status).map((action, index) => (
                    <Button key={action.to} type="button" variant={index === 0 && view.status === "NEW" ? "default" : "outline"} className="h-9 rounded-full px-4" disabled={busy} onClick={() => onStatus(action.to)}>
                      {action.label}
                    </Button>
                  ))}
                </div>
                {view.handled_by && (
                  <p className="text-xs text-pretty text-muted-foreground">
                    Last changed by {handlerName(view.handled_by)} on {formatWhen(view.handled_at)}.
                  </p>
                )}
              </Section>

              <Section title="Internal Note">
                <NoteEditor key={view.id} note={view.admin_note} busy={busy} onSave={onSaveNote} />
              </Section>

              <Section title="Delete">
                <Button type="button" variant="ghost" className="h-9 w-fit rounded-full px-4 text-destructive" disabled={busy} onClick={onDelete}>
                  <Trash2 data-icon="inline-start" />
                  Delete Message
                </Button>
              </Section>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
