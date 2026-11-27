import { signOut } from "@/lib/session"
import { useEffect, useState } from "react"
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom"
import { toast } from "sonner"
import {
  Check, ChevronsUpDown, Copy, ExternalLink, LogOut, Moon, Printer, QrCode, Search, Settings, Sparkles, Sun,
} from "lucide-react"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import {
  Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator,
} from "@/components/ui/command"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Kbd } from "@/components/ui/kbd"
import { Separator } from "@/components/ui/separator"
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader,
  SidebarInset, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarRail, SidebarTrigger,
} from "@/components/ui/sidebar"
import { TooltipProvider } from "@/components/ui/tooltip"
import { Logo } from "@/components/landing/primitives"
import { QrMatrix } from "@/components/landing/qr-matrix"
import { useCards, useContacts } from "@/data/store"
import { readableOn } from "@/data/theme"
import { useTheme } from "@/hooks/use-theme"
import { LANG_EN, LanguageContext } from "@/i18n/language"
import { useCommonText } from "@/i18n/use-common-text"
import { useShellText } from "@/i18n/use-shell-text"
import { cn } from "@/lib/utils"
import { publicProfileUrl } from "@/config/surfaces"
import { OwnProfileLink } from "@/components/surface/own-profile-link"
import { adminPath } from "@/config/surface-routes"
import { prefetchRoute, prefetchRoutesOnIdle } from "@/lib/route-prefetch"
import { DraftBar } from "./draft/draft-bar"
import { ADMIN_NAV_GROUPS, NAV_GROUPS, PROFILE_TABS, initialsOf, isNavItemActive } from "./nav"
import { LanguageSwitch } from "./language-switch"
import { NotificationBell } from "./notifications/notifications-bell"
import { useRequestCount } from "./requests/request-counts"
import { useNewMessageCount } from "./admin/message-counts"
import { accountContact } from "@/components/app/auth/phone-format"

/* The admin panel stays English: everything inside its shell reads this instead of the chosen language. */
const ENGLISH_ONLY = { lang: LANG_EN, setLang: () => {} }

function readUser() {
  try { return JSON.parse(localStorage.getItem("user") || "null") } catch { return null }
}

/**
 * The signed-in frame: sidebar, top bar, and the page inside it.
 * Pass `admin` for the admin panel; it swaps the navigation and where
 * settings and log-out lead.
 */
export function AppShell({ admin = false, ...props }) {
  if (!admin) return <ShellFrame {...props} />
  return (
    <LanguageContext.Provider value={ENGLISH_ONLY}>
      <ShellFrame admin {...props} />
    </LanguageContext.Provider>
  )
}

function ShellFrame({ title, actions, admin = false, children }) {
  const { t, isNepali } = useShellText()
  const { t: commonText } = useCommonText()
  const groups = admin ? ADMIN_NAV_GROUPS : NAV_GROUPS
  const settingsPath = admin ? adminPath("settings") : "/settings"
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { theme, toggle } = useTheme()
  const [user] = useState(readUser)
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [contacts] = useContacts({ enabled: !admin })

  const username = user?.username || ""
  // The public card always lives on the site address, whichever address this page is on.
  const profileUrl = username ? publicProfileUrl(username) : ""
  // User navigation carries text keys; admin navigation has none and shows its English label.
  const nameOf = (entry) => (entry.key ? t(entry.key) : entry.label)
  // What the command palette matches on: in Nepali the English name still finds the page.
  const searchValue = (name, english) => (isNepali ? `${name} ${english}` : english)
  const activeGroup = groups.find((group) => group.items.some((item) => isNavItemActive(item, pathname)))
  const section = activeGroup ? nameOf(activeGroup) : undefined
  // Appointment requests waiting for a reply plus unread private feedback.
  const requestCount = useRequestCount(!admin)
  // Admin only: messages from the site's Contact page still marked New.
  const messageCount = useNewMessageCount(admin)
  const badges = { contacts: admin ? 0 : contacts.filter((c) => c.isNew).length, requests: requestCount, messages: messageCount }

  // ⌘K / Ctrl+K opens the command palette from anywhere.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setPaletteOpen((open) => !open)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  // Warm the sidebar navigation chunks during idle time so module switching never flashes a full-screen spinner.
  useEffect(() => {
    const navPaths = groups.flatMap((group) => group.items.map((item) => item.to))
    const profilePaths = admin ? [] : PROFILE_TABS.map((tab) => tab.to)
    return prefetchRoutesOnIdle([...navPaths, ...profilePaths, settingsPath])
  }, [groups, admin, settingsPath])

  // Ensure module switches start cleanly at the top of the viewport.
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" })
  }, [pathname])

  // Forgets the session and everything kept in this browser for the account, then loads the
  // site afresh so nothing of it stays in memory for whoever uses this browser next. The
  // token itself stays valid until it expires: "Sign Out Everywhere Else" in Settings is
  // what ends sessions on the server.
  const logout = () => signOut()

  const copyProfileLink = async () => {
    try {
      await navigator.clipboard.writeText(profileUrl)
      toast.success(t("toast.linkCopied"))
    } catch {
      toast.error(t("toast.linkCopyFailed"))
    }
  }

  const run = (action) => { setPaletteOpen(false); action() }

  return (
    <TooltipProvider>
      <SidebarProvider className="bg-background font-sans text-foreground antialiased selection:bg-signal selection:text-signal-foreground">
        <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:bg-background focus:px-4 focus:py-2 focus:text-foreground focus:ring-2 focus:ring-signal">{t("skip.main")}</a>
        <Sidebar collapsible="icon">
          <SidebarHeader>
            <SidebarMenu>
              <SidebarMenuItem>
                {admin ? (
                  <SidebarMenuButton size="lg" asChild tooltip={t("sidebar.home")}>
                    <Link to="/">
                      <Logo className="group-data-[collapsible=icon]:text-[0px] group-data-[collapsible=icon]:[&>svg]:mx-auto" />
                    </Link>
                  </SidebarMenuButton>
                ) : (
                  <CardSwitcher />
                )}
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarHeader>

          <SidebarContent>
            {groups.map((group) => (
              <SidebarGroup key={group.label}>
                <SidebarGroupLabel>{nameOf(group)}</SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {group.items.map((item) => (
                      <SidebarMenuItem key={item.to}>
                        <SidebarMenuButton asChild isActive={isNavItemActive(item, pathname)} tooltip={nameOf(item)}>
                          <NavLink
                            to={item.to}
                            data-tour={item.to}
                            onMouseEnter={() => prefetchRoute(item.to)}
                            onFocus={() => prefetchRoute(item.to)}
                          >
                            <item.icon />
                            <span>{nameOf(item)}</span>
                          </NavLink>
                        </SidebarMenuButton>
                        {item.badge && badges[item.badge] > 0 && <SidebarMenuBadge>{badges[item.badge]}</SidebarMenuBadge>}
                      </SidebarMenuItem>
                    ))}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            ))}
          </SidebarContent>

          <SidebarFooter>
            {/* Below the lg breakpoint the top bar has no room for the language switch, so it sits here. */}
            {!admin && (
              <div className="flex items-center justify-between gap-2 px-2 group-data-[collapsible=icon]:hidden lg:hidden">
                <span className="min-w-0 truncate text-xs text-muted-foreground">{commonText("language.label")}</span>
                <LanguageSwitch />
              </div>
            )}
            {!admin && (
              <div className="surface-sheen relative flex flex-col gap-3 rounded-xl border bg-background p-3 group-data-[collapsible=icon]:hidden">
                <span className="flex items-center gap-2 text-sm font-medium">
                  <Sparkles className="size-4 shrink-0 text-signal" aria-hidden="true" />
                  {t("sidebar.printTitle")}
                </span>
                <Button asChild size="sm" className="w-full rounded-full">
                  <Link to="/card-design">
                    <Printer data-icon="inline-start" />
                    {t("sidebar.printAction")}
                  </Link>
                </Button>
              </div>
            )}
            <SidebarMenu>
              <SidebarMenuItem>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <SidebarMenuButton size="lg" tooltip={username || t("sidebar.account")}>
                      <Avatar className="size-8 rounded-lg">
                        <AvatarFallback className="rounded-lg bg-primary text-xs font-medium text-primary-foreground">{initialsOf(username)}</AvatarFallback>
                      </Avatar>
                      <span className="flex min-w-0 flex-1 flex-col text-left leading-tight">
                        <span className="truncate font-medium">{username || t("sidebar.account")}</span>
                        <span className="truncate text-xs text-muted-foreground">{admin ? t("sidebar.administrator") : accountContact(user)}</span>
                      </span>
                      <ChevronsUpDown className="ml-auto" />
                    </SidebarMenuButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent side="top" align="start" className="min-w-56">
                    <DropdownMenuLabel className="truncate">{accountContact(user) || username}</DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      {username && !admin && (
                        <DropdownMenuItem asChild>
                          <OwnProfileLink username={username}>
                            <ExternalLink />
                            {t("menu.viewProfile")}
                          </OwnProfileLink>
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem asChild>
                        <Link to={settingsPath}>
                          <Settings />
                          {t("menu.settings")}
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={toggle}>
                        {theme === "dark" ? <Sun /> : <Moon />}
                        {t(theme === "dark" ? "menu.lightMode" : "menu.darkMode")}
                      </DropdownMenuItem>
                    </DropdownMenuGroup>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <DropdownMenuItem variant="destructive" onSelect={() => setConfirmLogout(true)}>
                        <LogOut />
                        {t("menu.logOut")}
                      </DropdownMenuItem>
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarFooter>
          <SidebarRail />
        </Sidebar>

        <SidebarInset className="min-w-0 bg-background">
          <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b bg-background/80 px-4 backdrop-blur-xl sm:px-6">
            <SidebarTrigger />
            <Separator orientation="vertical" className="h-5" />
            <Breadcrumb className="min-w-0">
              <BreadcrumbList className="flex-nowrap">
                {section && (
                  <>
                    <BreadcrumbItem className="hidden sm:inline-flex">{section}</BreadcrumbItem>
                    <BreadcrumbSeparator className="hidden sm:inline-flex" />
                  </>
                )}
                <BreadcrumbItem>
                  <BreadcrumbPage key={title} className="animate-tab-enter truncate font-medium">{title}</BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
            {admin && <Badge variant="secondary">{t("header.admin")}</Badge>}

            <div className="ml-auto flex items-center gap-1.5">
              {actions}
              <Button
                variant="outline"
                className="hidden h-9 w-56 justify-start gap-2 rounded-full px-3 text-muted-foreground md:inline-flex"
                onClick={() => setPaletteOpen(true)}
              >
                <Search data-icon="inline-start" />
                <span className="min-w-0 truncate">{t("header.searchButton")}</span>
                <Kbd className="ml-auto">⌘K</Kbd>
              </Button>
              <Button variant="ghost" size="icon" className="rounded-full md:hidden" onClick={() => setPaletteOpen(true)} aria-label={t("header.search")}>
                <Search />
              </Button>
              {/* The admin panel has its own bell: the work waiting for an admin. */}
              {admin && <NotificationBell admin />}
              {!admin && (
                <>
                  <Button variant="outline" data-tour="share-qr" className="hidden h-9 rounded-full lg:inline-flex" onClick={() => setShareOpen(true)}>
                    <QrCode data-icon="inline-start" />
                    {t("header.shareQr")}
                  </Button>
                  <Button variant="ghost" size="icon" data-tour="share-qr" className="rounded-full lg:hidden" onClick={() => setShareOpen(true)} aria-label={t("header.shareQr")}>
                    <QrCode />
                  </Button>
                  <NotificationBell />
                  <LanguageSwitch className="hidden lg:flex" />
                </>
              )}
              <Button variant="ghost" size="icon" className="rounded-full" onClick={toggle} aria-label={t(theme === "dark" ? "header.toLight" : "header.toDark")}>
                {theme === "dark" ? <Sun /> : <Moon />}
              </Button>
            </div>
          </header>
          {!admin && <DraftBar />}
          <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 px-4 py-8 sm:px-6 lg:px-10">{children}</main>
        </SidebarInset>
      </SidebarProvider>

      {/* Command palette */}
      <CommandDialog open={paletteOpen} onOpenChange={setPaletteOpen} title={t("palette.title")} description={t("palette.description")}>
        <Command>
        <CommandInput placeholder={t("palette.placeholder")} />
        <CommandList>
          <CommandEmpty>{t("palette.empty")}</CommandEmpty>
          {groups.map((group) => (
            <CommandGroup key={group.label} heading={nameOf(group)}>
              {group.items.map((item) => (
                <CommandItem key={item.to} value={searchValue(`${nameOf(group)} ${nameOf(item)}`, `${group.label} ${item.label}`)} onSelect={() => run(() => navigate(item.to))}>
                  <item.icon />
                  {nameOf(item)}
                </CommandItem>
              ))}
            </CommandGroup>
          ))}
          {!admin && (
            <CommandGroup heading={t("palette.profile")}>
              {PROFILE_TABS.map((tab) => (
                <CommandItem key={tab.to} value={searchValue(`${t("palette.profile")} ${t(tab.commandKey)}`, `My Profile ${tab.command}`)} onSelect={() => run(() => navigate(tab.to))}>
                  <tab.icon />
                  {t(tab.commandKey)}
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          <CommandSeparator />
          <CommandGroup heading={t("palette.actions")}>
            {!admin && (
              <>
                <CommandItem onSelect={() => run(() => setShareOpen(true))}>
                  <QrCode />
                  {t("palette.showQr")}
                </CommandItem>
                <CommandItem onSelect={() => run(() => navigate("/card-design"))}>
                  <Printer />
                  {t("palette.orderCards")}
                </CommandItem>
              </>
            )}
            {username && !admin && (
              <>
                <CommandItem onSelect={() => run(copyProfileLink)}>
                  <Copy />
                  {t("palette.copyLink")}
                </CommandItem>
                <CommandItem onSelect={() => run(() => window.open(`/u/${username}`, "_blank", "noopener"))}>
                  <ExternalLink />
                  {t("palette.openProfile")}
                </CommandItem>
              </>
            )}
            <CommandItem onSelect={() => run(toggle)}>
              {theme === "dark" ? <Sun /> : <Moon />}
              {t(theme === "dark" ? "palette.toLight" : "palette.toDark")}
            </CommandItem>
            <CommandItem onSelect={() => run(() => setConfirmLogout(true))}>
              <LogOut />
              {t("palette.logOut")}
            </CommandItem>
          </CommandGroup>
        </CommandList>
        </Command>
      </CommandDialog>

      {!admin && <ShareQrDialog open={shareOpen} onOpenChange={setShareOpen} url={profileUrl} username={username} onCopy={copyProfileLink} />}

      <AlertDialog open={confirmLogout} onOpenChange={setConfirmLogout}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("logout.title")}</AlertDialogTitle>
            <AlertDialogDescription className="sr-only">{t("logout.body")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("logout.stay")}</AlertDialogCancel>
            <AlertDialogAction onClick={logout}>{t("logout.confirm")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </TooltipProvider>
  )
}

/** The signed-in user's public profile as a QR code, with the link to copy or open. */
function ShareQrDialog({ open, onOpenChange, url, username, onCopy }) {
  const { t } = useShellText()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("share.title")}</DialogTitle>
          <DialogDescription className="sr-only">{t("share.body")}</DialogDescription>
        </DialogHeader>
        {url ? (
          <>
            <div className="mx-auto w-full max-w-56 rounded-2xl bg-paper p-4 text-ink ring-1 ring-foreground/10">
              <QrMatrix value={url} eye="currentColor" className="w-full" aria-label={t("share.qrLabel")} />
            </div>
            <p className="min-w-0 truncate rounded-lg border bg-muted px-3 py-2 text-center font-mono text-xs text-muted-foreground" title={url}>{url}</p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button className="flex-1 rounded-full" onClick={onCopy}>
                <Copy data-icon="inline-start" />
                {t("share.copyLink")}
              </Button>
              <Button asChild variant="outline" className="flex-1 rounded-full">
                <OwnProfileLink username={username}>
                  <ExternalLink data-icon="inline-start" />
                  {t("share.openProfile")}
                </OwnProfileLink>
              </Button>
            </div>
          </>
        ) : (
          <p className="rounded-lg border bg-muted px-3 py-4 text-center text-sm text-pretty text-muted-foreground">
            {t("share.noUsername")}{" "}
            <Link to="/digital-profile" className="font-medium text-foreground underline underline-offset-3" onClick={() => onOpenChange(false)}>
              {t("share.setUp")}
            </Link>
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** The card being worked on, at the top of the sidebar, with a menu to switch. */
function CardSwitcher() {
  const { cards, active, setActiveId } = useCards()
  const navigate = useNavigate()
  const { t } = useShellText()

  const pick = (card) => {
    setActiveId(card.id)
    toast.success(t("cards.switched", { card: card.label }))
  }

  // Extra cards have no links of their own yet, so with one card this is just a label that
  // opens the profile. The menu only appears for accounts that already made more cards.
  if (cards.length <= 1) {
    return (
      <SidebarMenuButton size="lg" tooltip={t("cards.profile")} asChild>
        <Link to="/digital-profile">
          <CardChip card={active} />
          <span className="flex min-w-0 flex-1 flex-col text-left leading-tight">
            <span className="truncate font-semibold tracking-tight">{active.name || active.label}</span>
            <span className="truncate text-xs text-muted-foreground">qrcard.dev/u/{active.username}</span>
          </span>
        </Link>
      </SidebarMenuButton>
    )
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SidebarMenuButton size="lg" tooltip={t("cards.cardTooltip", { card: active.label })}>
          <CardChip card={active} />
          <span className="flex min-w-0 flex-1 flex-col text-left leading-tight">
            <span className="truncate font-semibold tracking-tight">{active.label}</span>
            <span className="truncate text-xs text-muted-foreground">qrcard.dev/u/{active.username}</span>
          </span>
          <ChevronsUpDown className="ml-auto" />
        </SidebarMenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-60">
        <DropdownMenuLabel>{t("cards.yours")}</DropdownMenuLabel>
        <DropdownMenuGroup>
          {cards.map((card) => (
            <DropdownMenuItem key={card.id} onSelect={() => pick(card)}>
              <CardChip card={card} className="size-6 text-[10px]" />
              <span className="flex min-w-0 flex-1 flex-col leading-tight">
                <span className="truncate">{card.label}</span>
                <span className="truncate text-xs text-muted-foreground">{card.title || card.name}</span>
              </span>
              {card.id === active.id && <Check className="ml-auto" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={() => navigate("/cards")}>
            <Settings />
            {t("cards.manage")}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** A card's coloured square with its initials. The colour is the card's own accent. */
export function CardChip({ card, className }) {
  // Cards saved on the server may have no accent yet.
  const bg = card?.accent || "#2e8b65"
  return (
    <span
      className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg text-xs font-semibold", className)}
      style={{ backgroundColor: bg, color: readableOn(bg) }}
      aria-hidden="true"
    >
      {initialsOf(card?.label)}
    </span>
  )
}
