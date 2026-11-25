import { Copy, ExternalLink, Link2, MoreHorizontal, Send, Trash2 } from "lucide-react"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useTeamsText } from "@/i18n/use-teams-text"
import { JOINED, cardUrl, formatDay, initialsOf, statusKey } from "./team-utils"

const STATUS_VARIANT = { ACTIVE: "secondary", DEACTIVATED: "destructive" }

/**
 * The owner's list of members. `inviteLinks` maps a member id to an invitation token this
 * page was given (tokens are returned once, so most invited rows have none until resent).
 * Handlers: onToggle(member, on), onCopyCard, onCopyInvite, onResend, onRemove.
 */
export function MembersTable({ team, members, inviteLinks, busyId, onToggle, onCopyCard, onCopyInvite, onResend, onRemove }) {
  const { t } = useTeamsText()

  return (
    <div className="overflow-hidden rounded-xl border">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="pl-4">{t("members.col.member")}</TableHead>
            <TableHead>{t("members.col.role")}</TableHead>
            <TableHead>{t("members.col.status")}</TableHead>
            <TableHead>{t("members.col.card")}</TableHead>
            <TableHead className="pr-4 text-right">{t("members.col.actions")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {members.map((member) => {
            const owner = member.role === "OWNER"
            const joined = JOINED.includes(member.status) && member.has_account
            const invited = member.status === "INVITED"
            const canInvite = !owner && !joined
            const knownLink = invited && !member.invite_expired ? inviteLinks[member.id] : null
            const detail = invited
              ? member.invite_expired ? "" : member.invite_expires ? t("members.expires", { date: formatDay(member.invite_expires) }) : ""
              : joined && member.joined_at ? t("members.joined", { date: formatDay(member.joined_at) }) : ""
            return (
              <TableRow key={member.id}>
                <TableCell className="pl-4">
                  <div className="flex items-center gap-3">
                    <Avatar className="size-8">
                      <AvatarFallback className="text-xs" style={{ backgroundColor: `${team.brand_color}22`, color: team.brand_color }}>
                        {initialsOf(member.name)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <p className="max-w-48 truncate font-medium">{member.name}</p>
                      <p className="max-w-48 truncate text-xs text-muted-foreground">{[member.job_title, member.email].filter(Boolean).join(" · ")}</p>
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  <Badge variant={owner ? "default" : "outline"}>{t(`role.${member.role}`)}</Badge>
                </TableCell>
                <TableCell>
                  <div className="flex flex-col items-start gap-1">
                    <Badge variant={STATUS_VARIANT[member.status] || "outline"}>{t(statusKey(member))}</Badge>
                    {detail && <span className="text-xs whitespace-nowrap text-muted-foreground">{detail}</span>}
                  </div>
                </TableCell>
                <TableCell>
                  {member.card_username ? (
                    <div className="flex flex-col items-start gap-0.5">
                      <a
                        href={cardUrl(member.card_username)}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono text-xs underline-offset-3 hover:underline"
                      >
                        /u/{member.card_username}
                      </a>
                      {invited && <span className="text-xs text-muted-foreground">{t("members.unclaimedCard")}</span>}
                    </div>
                  ) : (
                    <span className="text-xs text-muted-foreground">{t("members.noCard")}</span>
                  )}
                </TableCell>
                <TableCell className="pr-4 text-right">
                  <div className="inline-flex items-center gap-2">
                    {!owner && (
                      <Switch
                        checked={joined && member.status === "ACTIVE"}
                        disabled={!joined || busyId === member.id}
                        onCheckedChange={(on) => onToggle(member, on)}
                        aria-label={t("members.switchLabel", { name: member.name })}
                        title={joined ? undefined : t("members.switchInvitedHint")}
                      />
                    )}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={t("members.actionsFor", { name: member.name })}>
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-60">
                        {!owner && !joined && (
                          <>
                            <DropdownMenuLabel className="text-xs font-normal text-pretty text-muted-foreground">
                              {t("members.switchInvitedHint")}
                            </DropdownMenuLabel>
                            <DropdownMenuSeparator />
                          </>
                        )}
                        {member.card_username && (
                          <>
                            <DropdownMenuItem asChild>
                              <a href={cardUrl(member.card_username)} target="_blank" rel="noreferrer">
                                <ExternalLink />
                                {t("members.openCard")}
                              </a>
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => onCopyCard(member)}>
                              <Copy />
                              {t("members.copyCard")}
                            </DropdownMenuItem>
                          </>
                        )}
                        {canInvite && (
                          <>
                            {invited && !member.invite_expired && (
                              <DropdownMenuItem disabled={!knownLink} onSelect={() => onCopyInvite(member)}>
                                <Link2 />
                                <span className="flex flex-col">
                                  {t("members.copyInvite")}
                                  {!knownLink && <span className="text-xs text-pretty">{t("members.copyInviteUnknown")}</span>}
                                </span>
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem disabled={busyId === member.id} onSelect={() => onResend(member)}>
                              <Send />
                              {t("members.resend")}
                            </DropdownMenuItem>
                          </>
                        )}
                        {!owner && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="destructive" onSelect={() => onRemove(member)}>
                              <Trash2 />
                              {t("members.remove")}
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}
