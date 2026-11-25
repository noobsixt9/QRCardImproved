import { useEffect, useRef, useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { Bell, CheckCheck, CircleAlert, RotateCw, Settings, X } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Skeleton } from "@/components/ui/skeleton"
import { useShellText } from "@/i18n/use-shell-text"
import { cn } from "@/lib/utils"
import { adminPath } from "@/config/surface-routes"
import { notificationPath } from "./notification-links"
import { badgeCount, relativeTime, TYPE_ICONS } from "./notification-utils"
import { adminNotifications, userNotifications, useNotificationPolling, useNotifications } from "./notifications-store"

/**
 * Remembers which unread notification ids have already been shown as a top-right toast
 * during this signed-in session (sessionStorage is cleared on sign-in and sign-out).
 *
 * Two keys per role:
 *   …toasted.{role}        JSON array of ids already announced
 *   …toasted.{role}.seeded  set once the login/summary toast path has run this session
 */
function toastedStorageKeys(admin) {
  const base = `qrcard.notifications.toasted.${admin ? "admin" : "user"}`
  return { ids: base, seeded: `${base}.seeded` }
}

function readToastedIds(storageKey) {
  try {
    const raw = sessionStorage.getItem(storageKey)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    return new Set(Array.isArray(parsed) ? parsed : [])
  } catch {
    return new Set()
  }
}

function writeToastedIds(storageKey, ids) {
  try {
    sessionStorage.setItem(storageKey, JSON.stringify([...ids].slice(-100)))
  } catch { /* sessionStorage unavailable */ }
}

function isSeeded(seedKey) {
  try { return sessionStorage.getItem(seedKey) === "1" } catch { return false }
}

function markSeeded(seedKey) {
  try { sessionStorage.setItem(seedKey, "1") } catch { /* sessionStorage unavailable */ }
}

/**
 * The bell in the top bar: what happened on the owner's card, newest first.
 * With `admin` it is the admin panel's bell instead: the work waiting for an admin, its links
 * opening admin pages and its settings link the admin Settings page.
 */
export function NotificationBell({ admin = false }) {
  const store = admin ? adminNotifications : userNotifications
  const { status, items, unread, now } = useNotifications(store)
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const { t } = useShellText()
  const tRef = useRef(t)
  const navigateRef = useRef(navigate)
  useEffect(() => { tRef.current = t }, [t])
  useEffect(() => { navigateRef.current = navigate }, [navigate])
  useNotificationPolling(true, store)

  const showNotificationToast = (item, { description, toastId } = {}) => {
    const Icon = Object.hasOwn(TYPE_ICONS, item.type) ? TYPE_ICONS[item.type] : TYPE_ICONS.DEFAULT
    const to = notificationPath(item.link, { admin })
    toast(item.title, {
      id: toastId || `notif-${item.id}`,
      position: "top-right",
      duration: 6500,
      description: description || item.body || undefined,
      icon: <Icon className="size-4 text-signal" aria-hidden="true" />,
      action: {
        label: tRef.current("bell.view"),
        onClick: () => {
          store.markRead(item.id)
          if (to) navigateRef.current(to)
          else setOpen(true)
        },
      },
    })
  }

  // Login / first ready this session: one summary toast. Kept on stable deps only — `t` from
  // useShellText is a new function every render and must not reset this timer.
  useEffect(() => {
    if (status !== "ready") return undefined
    const { ids: idsKey, seeded: seedKey } = toastedStorageKeys(admin)
    if (isSeeded(seedKey)) return undefined

    const timer = window.setTimeout(() => {
      if (isSeeded(seedKey)) return
      const snap = store.getSnapshot()
      const unreadItems = (snap.items || []).filter((item) => !item.read && item.id)
      const ids = readToastedIds(idsKey)
      markSeeded(seedKey)
      for (const item of unreadItems) ids.add(item.id)
      writeToastedIds(idsKey, ids)
      if (unreadItems.length === 0) return
      const latest = unreadItems[0]
      const extraCount = Math.max(0, (snap.unread || unreadItems.length) - 1)
      const description = [
        latest.body,
        extraCount > 0 ? tRef.current("bell.moreUnread", { count: extraCount }) : null,
      ].filter(Boolean).join(" · ")
      showNotificationToast(latest, { description, toastId: `notif-summary-${latest.id}` })
    }, 300)

    return () => window.clearTimeout(timer)
    // showNotificationToast reads admin/store/setOpen via closure; admin + store are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally omit `t` / `items`
  }, [status, admin, store])

  // Live polling while signed in: toast newly arrived unread notifications (up to 2 at once).
  useEffect(() => {
    if (status !== "ready") return
    const { ids: idsKey, seeded: seedKey } = toastedStorageKeys(admin)
    if (!isSeeded(seedKey)) return

    const ids = readToastedIds(idsKey)
    const unreadItems = items.filter((item) => !item.read && item.id)
    const newUnread = unreadItems.filter((item) => !ids.has(item.id))
    if (newUnread.length === 0) return

    for (const item of newUnread) ids.add(item.id)
    writeToastedIds(idsKey, ids)
    for (const item of newUnread.slice(0, 2)) showNotificationToast(item)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally omit `t`
  }, [status, items, unread, admin, store])

  const onOpenChange = (next) => {
    setOpen(next)
    if (next) store.refresh()
  }

  const openItem = (item) => {
    store.markRead(item.id)
    setOpen(false)
    const to = notificationPath(item.link, { admin })
    if (to) navigate(to)
  }

  const hasRead = items.some((item) => item.read)

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative rounded-full" aria-label={unread ? t("bell.labelUnread", { count: unread }) : t("bell.label")}>
          <Bell />
          {unread > 0 && (
            <span
              className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-signal px-1 text-[10px] leading-none font-semibold text-signal-foreground tabular-nums ring-2 ring-background"
              aria-hidden="true"
            >
              {badgeCount(unread)}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" collisionPadding={12} className="w-[min(24rem,calc(100vw-1.5rem))] gap-0 p-0">
        <div className="flex min-h-12 items-center justify-between gap-2 border-b py-2 pr-2 pl-4">
          <span className="text-sm font-medium">{t("bell.title")}</span>
          {unread > 0 && (
            <Button variant="ghost" size="sm" className="rounded-full" onClick={store.markAllRead}>
              <CheckCheck data-icon="inline-start" />
              {t("bell.markAllRead")}
            </Button>
          )}
        </div>

        {items.length > 0 ? (
          <ul className="flex max-h-[min(26rem,calc(100dvh-12rem))] flex-col divide-y overflow-y-auto overscroll-contain">
            {items.map((item) => (
              <NotificationRow key={item.id} item={item} now={now} onOpen={openItem} onRemove={store.remove} />
            ))}
          </ul>
        ) : status === "error" ? (
          <Empty className="py-8">
            <EmptyHeader>
              <EmptyMedia variant="icon"><CircleAlert /></EmptyMedia>
              <EmptyTitle>{t("bell.errorTitle")}</EmptyTitle>
              <EmptyDescription>{t("bell.errorBody")}</EmptyDescription>
            </EmptyHeader>
            <Button variant="outline" size="sm" className="rounded-full" onClick={() => store.refresh()}>
              <RotateCw data-icon="inline-start" />
              {t("bell.retry")}
            </Button>
          </Empty>
        ) : status === "loading" ? (
          <div className="flex flex-col divide-y" aria-busy="true" aria-label={t("bell.loading")}>
            {[0, 1, 2].map((row) => (
              <div key={row} className="flex items-start gap-3 px-4 py-3">
                <Skeleton className="size-8 shrink-0 rounded-full" />
                <div className="flex flex-1 flex-col gap-2 py-0.5">
                  <Skeleton className="h-3.5 w-3/4" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Empty className="py-8">
            <EmptyHeader>
              <EmptyMedia variant="icon"><CheckCheck /></EmptyMedia>
              <EmptyTitle>{t("bell.emptyTitle")}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        )}

        <div className="flex items-center justify-between gap-2 border-t p-2">
          <Button asChild variant="ghost" size="sm" className="rounded-full text-muted-foreground">
            <Link to={admin ? adminPath("settings", "#notifications") : "/settings?section=notifications"} onClick={() => setOpen(false)}>
              <Settings data-icon="inline-start" />
              {t("bell.settings")}
            </Link>
          </Button>
          {hasRead && (
            <Button variant="ghost" size="sm" className="rounded-full text-muted-foreground" onClick={store.clearRead}>
              {t("bell.clearRead")}
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** One notification. Its text comes from the server as plain text and is rendered as text. */
function NotificationRow({ item, now, onOpen, onRemove }) {
  const { t } = useShellText()
  const Icon = Object.hasOwn(TYPE_ICONS, item.type) ? TYPE_ICONS[item.type] : TYPE_ICONS.DEFAULT
  const unread = !item.read
  return (
    <li className="flex items-start">
      <button
        type="button"
        onClick={() => onOpen(item)}
        className="flex min-w-0 flex-1 items-start gap-3 py-3 pr-1 pl-4 text-left outline-none transition-colors hover:bg-muted focus-visible:bg-muted"
      >
        <span className={cn("relative flex size-8 shrink-0 items-center justify-center rounded-full border bg-background", unread ? "text-foreground" : "text-muted-foreground")}>
          <Icon className="size-4" aria-hidden="true" />
          {unread && <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-signal ring-2 ring-popover" aria-hidden="true" />}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className={cn("text-sm break-words text-pretty", unread ? "font-medium" : "text-muted-foreground")}>
            {unread && <span className="sr-only">{t("bell.unread")}</span>}
            {item.title}
          </span>
          {item.body && <span className="line-clamp-3 text-xs break-words text-pretty text-muted-foreground">{item.body}</span>}
          <span className="text-xs text-muted-foreground tabular-nums">{relativeTime(item.created_at, now, t)}</span>
        </span>
      </button>
      <Button
        variant="ghost"
        size="icon-xs"
        className="mt-3 mr-2 shrink-0 rounded-full text-muted-foreground"
        aria-label={t("bell.delete", { title: item.title })}
        onClick={() => onRemove(item.id)}
      >
        <X />
      </Button>
    </li>
  )
}
