import { useState } from "react"
import { NavLink, useLocation, useNavigate } from "react-router-dom"
import { PROFILE_TABS } from "@/components/app/nav"
import { PageHeader } from "@/components/app/page"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { useProfileText } from "@/i18n/use-profile-text"
import { prefetchRoute } from "@/lib/route-prefetch"
import { cn } from "@/lib/utils"

/**
 * The top of the My Profile workspace, shared by its four pages: the heading, the tab bar,
 * then the current tab's own `description` and actions (`children`).
 *
 * Each tab is a link to its own address, so the address decides which tab is open.
 * Pass `unsaved` while the tab holds edits that only exist on screen: switching tabs then
 * asks first instead of dropping them. It is the whole warning, already translated
 * ("Unsaved changes in 2 sections will be lost.").
 *
 * A tab's name comes from the dictionary key "tabs.<address>", falling back to its own label.
 */
export function ProfileWorkspaceHeader({ description, unsaved, children }) {
  const { t, tOr } = useProfileText()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [leaveTo, setLeaveTo] = useState(null)
  const [leaveOpen, setLeaveOpen] = useState(false)

  const guard = (event, to) => {
    if (!unsaved || to === pathname) return
    // Let the browser handle open-in-new-tab clicks: this tab keeps its edits.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
    event.preventDefault()
    setLeaveTo(to)
    setLeaveOpen(true)
  }

  return (
    <>
      <PageHeader title={t("workspace.title")} />

      <nav
        aria-label={t("workspace.tabsLabel")}
        className="flex h-auto w-full flex-wrap justify-start gap-0.5 rounded-lg bg-muted p-[3px] text-muted-foreground sm:w-fit"
      >
        {PROFILE_TABS.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end
            onMouseEnter={() => prefetchRoute(tab.to)}
            onFocus={() => prefetchRoute(tab.to)}
            onClick={(event) => guard(event, tab.to)}
            className={({ isActive }) => cn(
              "inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-transparent px-3 text-sm font-medium whitespace-nowrap transition-all duration-200 ease-out outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
              isActive
                ? "bg-background text-foreground shadow-sm dark:border-input dark:bg-input/30 [&_svg]:text-signal"
                : "text-foreground/60 hover:text-foreground dark:text-muted-foreground dark:hover:text-foreground",
            )}
          >
            {tab.icon && <tab.icon className="size-3.5 shrink-0 transition-colors duration-150" aria-hidden="true" />}
            {tOr(`tabs.${tab.to}`, tab.label)}
          </NavLink>
        ))}
      </nav>

      {(description || children) && (
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          {description && <p className="max-w-2xl min-w-0 text-pretty text-muted-foreground">{description}</p>}
          {children && <div className="flex shrink-0 flex-wrap items-center gap-2 sm:ml-auto">{children}</div>}
        </div>
      )}

      <AlertDialog open={leaveOpen} onOpenChange={setLeaveOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("leave.title")}</AlertDialogTitle>
            <AlertDialogDescription>{unsaved}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("leave.stay")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (leaveTo) navigate(leaveTo) }}>{t("leave.leave")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
