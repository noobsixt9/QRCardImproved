import {
  ArrowDown, ArrowUp, ArrowUpDown, BellRing, CalendarCheck, CheckCheck, CircleDot, Eye, MapPin, MoreHorizontal, Pencil, Smartphone,
  Tags, Trash2,
} from "lucide-react"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { CONTACT_TAGS } from "@/data/sample"
import { useContactsText } from "@/i18n/use-contacts-text"
import { cn } from "@/lib/utils"
import { followUpPhraseText, formatShortDayText, isFollowUpDue } from "./follow-up"
import { SOURCE_ICONS, addedText, initialsOf, roleLineText, sourceText, tagText } from "./contact-utils"
import { LiveCardLink } from "./live-card-link"

/**
 * The contacts list. Everything it shows and every change it makes comes
 * through props, so the page owns the data.
 *
 * `selection` is "none" | "some" | "all" for the rows matching the filters.
 */
export function ContactsTable({
  rows, selectedIds, selection, sort, onSort, onToggle, onToggleAll,
  onOpen, onEdit, onToggleTag, onSetNew, onFollowUpDone, onSaveToPhone, onDelete,
}) {
  const { t, lang } = useContactsText()
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="w-10 pl-3">
            <Checkbox
              checked={selection === "all" ? true : selection === "some" ? "indeterminate" : false}
              onCheckedChange={(checked) => onToggleAll(checked === true)}
              aria-label={t("table.selectAll")}
            />
          </TableHead>
          <SortHead label={t("table.name")} column="name" sort={sort} onSort={onSort} />
          <TableHead className="hidden md:table-cell">{t("table.details")}</TableHead>
          <TableHead className="hidden xl:table-cell">{t("table.metAt")}</TableHead>
          <TableHead className="hidden lg:table-cell">{t("table.source")}</TableHead>
          <TableHead className="hidden sm:table-cell">{t("table.tags")}</TableHead>
          <SortHead label={t("table.added")} column="added" sort={sort} onSort={onSort} className="hidden sm:table-cell" />
          <TableHead className="w-10 pr-3"><span className="sr-only">{t("table.actions")}</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((contact) => {
          const selected = selectedIds.includes(contact.id)
          const SourceIcon = SOURCE_ICONS[contact.source]
          const subtitle = roleLineText(contact, t)
          const due = isFollowUpDue(contact)
          const metAt = (contact.metAt || "").trim()
          const metOn = formatShortDayText(contact.metOn, t, lang)
          const added = addedText(contact, t, lang)
          return (
            <TableRow
              key={contact.id}
              data-state={selected ? "selected" : undefined}
              className="cursor-pointer"
              onClick={() => onOpen(contact.id)}
            >
              <TableCell className="pl-3" onClick={(e) => e.stopPropagation()}>
                <Checkbox
                  checked={selected}
                  onCheckedChange={(checked) => onToggle(contact.id, checked === true)}
                  aria-label={t("table.select", { name: contact.name })}
                />
              </TableCell>
              <TableCell>
                <div className="flex items-center gap-3">
                  <Avatar>
                    <AvatarFallback className="text-xs font-medium">{initialsOf(contact.name)}</AvatarFallback>
                  </Avatar>
                  {/* The width cap keeps the whole row inside a phone screen; longer text is cut with an ellipsis. */}
                  <div className="flex max-w-42 min-w-0 flex-col sm:max-w-64">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        className={cn(
                          "min-w-0 truncate rounded-sm text-left outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50",
                          contact.isNew ? "font-semibold" : "font-medium",
                        )}
                        onClick={(e) => { e.stopPropagation(); onOpen(contact.id) }}
                      >
                        {contact.name}
                      </button>
                      {contact.isNew && <Badge className="shrink-0">{t("table.new")}</Badge>}
                      {due && (
                        <span
                          role="img"
                          className="flex shrink-0 items-center gap-1 text-xs font-medium text-destructive"
                          aria-label={t("table.followUpDueAria", { phrase: followUpPhraseText(contact.followUpAt, t) })}
                          title={t("table.followUpTitle", { phrase: followUpPhraseText(contact.followUpAt, t) })}
                        >
                          <BellRing className="size-3.5" aria-hidden="true" />
                          <span className="hidden sm:inline" aria-hidden="true">{t("table.followUp")}</span>
                        </span>
                      )}
                    </div>
                    {subtitle && <span className="truncate text-xs text-muted-foreground">{subtitle}</span>}
                    {metAt && (
                      <span className="flex items-center gap-1 text-xs text-muted-foreground xl:hidden">
                        <MapPin className="size-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">{metAt}</span>
                      </span>
                    )}
                    {/* On a phone the Added column is hidden, so the date sits under the name. */}
                    <span className="text-xs text-muted-foreground tabular-nums sm:hidden">{t("table.addedOn", { when: added })}</span>
                  </div>
                </div>
              </TableCell>
              <TableCell className="hidden md:table-cell">
                <div className="flex flex-col text-xs">
                  <span className="max-w-56 truncate">{contact.email || <span className="text-muted-foreground">{t("table.noEmail")}</span>}</span>
                  <span className="text-muted-foreground tabular-nums">{contact.phone || t("table.noPhone")}</span>
                </div>
              </TableCell>
              <TableCell className="hidden xl:table-cell">
                {metAt || metOn ? (
                  <div className="flex flex-col text-xs">
                    <span className="max-w-44 truncate">{metAt || <span className="text-muted-foreground">{t("table.noPlace")}</span>}</span>
                    {metOn && <span className="text-muted-foreground tabular-nums">{metOn}</span>}
                  </div>
                ) : (
                  <span className="text-xs text-muted-foreground">{t("table.notRecorded")}</span>
                )}
              </TableCell>
              <TableCell className="hidden lg:table-cell">
                <div className="flex flex-col items-start gap-1">
                  <Badge variant="outline">
                    {SourceIcon && <SourceIcon data-icon="inline-start" />}
                    {sourceText(contact.source, t)}
                  </Badge>
                  <LiveCardLink contact={contact} compact />
                </div>
              </TableCell>
              <TableCell className="hidden sm:table-cell">
                {contact.tags.length ? (
                  <div className="flex flex-wrap gap-1">
                    {contact.tags.map((tag) => <Badge key={tag} variant="secondary">{tagText(tag, t)}</Badge>)}
                  </div>
                ) : (
                  <span className="text-xs text-muted-foreground">{t("table.noTags")}</span>
                )}
              </TableCell>
              <TableCell className="hidden text-muted-foreground tabular-nums sm:table-cell">{added}</TableCell>
              <TableCell className="pr-3 text-right" onClick={(e) => e.stopPropagation()}>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={t("table.actionsFor", { name: contact.name })}>
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                    <DropdownMenuGroup>
                      <DropdownMenuItem onSelect={() => onOpen(contact.id)}>
                        <Eye />
                        {t("row.view")}
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => onEdit(contact.id)}>
                        <Pencil />
                        {t("row.edit")}
                      </DropdownMenuItem>
                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger>
                          <Tags />
                          {t("row.tags")}
                        </DropdownMenuSubTrigger>
                        <DropdownMenuSubContent className="w-36">
                          <DropdownMenuGroup>
                            {CONTACT_TAGS.map((tag) => (
                              <DropdownMenuCheckboxItem
                                key={tag}
                                checked={contact.tags.includes(tag)}
                                onCheckedChange={() => onToggleTag(contact.id, tag)}
                                onSelect={(e) => e.preventDefault()}
                              >
                                {tagText(tag, t)}
                              </DropdownMenuCheckboxItem>
                            ))}
                          </DropdownMenuGroup>
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>
                      <DropdownMenuItem onSelect={() => onSetNew(contact.id, !contact.isNew)}>
                        {contact.isNew ? <CheckCheck /> : <CircleDot />}
                        {contact.isNew ? t("row.markSeen") : t("row.markNew")}
                      </DropdownMenuItem>
                      {contact.followUpAt && !contact.followUpDone && (
                        <DropdownMenuItem onSelect={() => onFollowUpDone(contact.id)}>
                          <CalendarCheck />
                          {t("row.followUpDone")}
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem onSelect={() => onSaveToPhone(contact.id)}>
                        <Smartphone />
                        {t("row.saveToPhone")}
                      </DropdownMenuItem>
                    </DropdownMenuGroup>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <DropdownMenuItem variant="destructive" onSelect={() => onDelete(contact.id)}>
                        <Trash2 />
                        {t("row.delete")}
                      </DropdownMenuItem>
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

/** A column heading that sorts the list when pressed. */
function SortHead({ label, column, sort, onSort, className }) {
  const active = sort.key === column
  const Icon = !active ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown
  return (
    <TableHead className={className} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <Button variant="ghost" size="sm" className="-ml-2.5" onClick={() => onSort(column)}>
        {label}
        <Icon data-icon="inline-end" className={cn(!active && "text-muted-foreground")} />
      </Button>
    </TableHead>
  )
}
