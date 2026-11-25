import { useState } from "react"
import { ArrowDown, ArrowUp, Copy, ExternalLink, GripVertical, MoreHorizontal, Pencil, Trash2 } from "lucide-react"
import { Reorder, useDragControls } from "motion/react"
import { LINK_ICON } from "@/components/app/profile/link-icons"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Switch } from "@/components/ui/switch"
import { useProfileText } from "@/i18n/use-profile-text"
import { cn } from "@/lib/utils"
import { displayUrl } from "./link-url"

const number = new Intl.NumberFormat("en")

/**
 * One link in the reorderable list. Dragging starts from the handle only, so
 * the list still scrolls on touch screens; the handle also takes the arrow
 * keys, and the menu has Move Up / Move Down.
 */
export function LinkRow({ link, index, count, onToggle, onEdit, onDuplicate, onDelete, onMove, onDragStart, onDragEnd }) {
  const { t } = useProfileText()
  const controls = useDragControls()
  const [dragging, setDragging] = useState(false)
  const Icon = LINK_ICON[link.icon] || LINK_ICON.globe
  const clicks = t(link.clicks === 1 ? "links.row.clicks.one" : "links.row.clicks.other", { count: number.format(link.clicks || 0) })

  function onHandleKey(event) {
    if (event.key === "ArrowUp") { event.preventDefault(); onMove(link.id, -1) }
    if (event.key === "ArrowDown") { event.preventDefault(); onMove(link.id, 1) }
  }

  return (
    <Reorder.Item
      as="li"
      value={link}
      dragListener={false}
      dragControls={controls}
      onDragStart={() => { setDragging(true); onDragStart() }}
      onDragEnd={() => { setDragging(false); onDragEnd() }}
      className={cn(
        "relative flex items-center gap-1.5 rounded-xl border bg-card py-2.5 pr-2 pl-1 transition-shadow sm:gap-3 sm:pr-3 sm:pl-2",
        dragging && "z-10 shadow-lg",
      )}
    >
      <button
        type="button"
        aria-label={t("links.row.reorderAria", { title: link.title })}
        onPointerDown={(event) => controls.start(event)}
        onKeyDown={onHandleKey}
        className={cn(
          "flex h-9 w-6 shrink-0 touch-none items-center justify-center rounded-md text-muted-foreground outline-none select-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
          dragging ? "cursor-grabbing" : "cursor-grab",
        )}
      >
        <GripVertical className="size-4" aria-hidden="true" />
      </button>

      <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted", !link.active && "text-muted-foreground")}>
        <Icon className="size-4" aria-hidden="true" />
      </span>

      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className={cn("truncate text-sm font-medium", !link.active && "text-muted-foreground")}>{link.title}</span>
          {!link.active && <Badge variant="secondary">{t("links.row.hidden")}</Badge>}
        </div>
        <span className="truncate text-xs text-muted-foreground">{displayUrl(link.url)}</span>
        <span className="text-xs text-muted-foreground tabular-nums sm:hidden">{clicks}</span>
      </div>

      <span className="hidden shrink-0 text-xs text-muted-foreground tabular-nums sm:block">{clicks}</span>

      <Switch
        checked={link.active}
        onCheckedChange={(checked) => onToggle(link.id, checked)}
        aria-label={t("links.row.showAria", { title: link.title })}
        className="mx-1.5 sm:mx-0"
      />

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={t("links.row.actionsAria", { title: link.title })}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-44">
          <DropdownMenuGroup>
            <DropdownMenuItem onSelect={() => onEdit(link)}><Pencil />{t("links.row.edit")}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onDuplicate(link)}><Copy />{t("links.row.duplicate")}</DropdownMenuItem>
            <DropdownMenuItem asChild>
              <a href={link.url} target="_blank" rel="noreferrer"><ExternalLink />{t("links.row.open")}</a>
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem disabled={index === 0} onSelect={() => onMove(link.id, -1)}><ArrowUp />{t("links.row.moveUp")}</DropdownMenuItem>
            <DropdownMenuItem disabled={index === count - 1} onSelect={() => onMove(link.id, 1)}><ArrowDown />{t("links.row.moveDown")}</DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem variant="destructive" onSelect={() => onDelete(link)}><Trash2 />{t("links.row.delete")}</DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </Reorder.Item>
  )
}
