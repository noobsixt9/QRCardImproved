import { useState } from "react";
import { useSearchParams, Link } from "react-router-dom";
import {
  ArrowLeftRight, Check, ContactRound, Copy, ExternalLink, EyeOff, Info, Layers, MoreHorizontal, Pencil, Plus, Power, PowerOff, QrCode, ScanLine, Star, Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell, CardChip } from "@/components/app/app-shell";
import { CardDialog } from "@/components/app/cards/card-dialog";
import { CardFace } from "@/components/app/cards/card-face";
import { CardQrDialog } from "@/components/app/cards/card-qr-dialog";
import { MAX_CARDS, PUBLIC_HOST, cardState } from "@/components/app/cards/card-utils";
import { Kpi, PANEL, PageBody, PageHeader } from "@/components/app/page";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { publicProfileUrl } from "@/config/surfaces";
import { useCards } from "@/data/store";
import { useCardsErrorText, useCardsText } from "@/i18n/use-cards-text";
import { cn } from "@/lib/utils";
import { cardsApi } from "@/services/saasApi";

const number = new Intl.NumberFormat("en-GB");

const STATE_BADGE = {
  primary: { variant: "secondary", icon: Star, key: "badge.primary" },
  on: { variant: "outline", icon: Check, key: "badge.on", className: "text-signal" },
  off: { variant: "outline", icon: PowerOff, key: "badge.off" },
  notShowing: { variant: "outline", icon: EyeOff, key: "badge.notShowing" },
};

const Cards = () => {
  const { cards, setCards, active, setActiveId } = useCards();
  const { t, containerProps, toastOptions } = useCardsText();
  const errorText = useCardsErrorText();
  const [params, setParams] = useSearchParams();
  const [editor, setEditor] = useState({ open: false, id: null });
  const [deleting, setDeleting] = useState({ open: false, card: null });
  const [qrCard, setQrCard] = useState(null);
  const [busyId, setBusyId] = useState(null);

  // "/cards?new=1" (the sidebar's New Card) opens the form straight away.
  const wantsNew = params.get("new") === "1";
  const full = cards.length >= MAX_CARDS;
  const dialogOpen = (wantsNew && !full) || editor.open;
  const editing = wantsNew ? null : cards.find((card) => card.id === editor.id) || null;
  const primary = cards.find((card) => card.primary) || cards[0];

  const closeDialog = () => {
    setEditor((e) => ({ open: false, id: wantsNew ? null : e.id }));
    if (wantsNew) {
      const next = new URLSearchParams(params);
      next.delete("new");
      setParams(next, { replace: true });
    }
  };

  /* ---------- actions ---------- */

  const select = (card) => {
    setActiveId(card.id);
    toast.success(t("toast.selected", { card: card.label }), toastOptions);
  };

  // Resolves when saved; rejects with the request's error so the form can mark the address.
  const saveCard = async (payload) => {
    try {
      if (editing) {
        const updated = await cardsApi.update(editing.id, payload);
        setCards((list) => list.map((card) => (card.id === editing.id ? updated : card)));
        toast.success(t("toast.updated", { card: updated.label }), toastOptions);
      } else {
        const created = await cardsApi.create(payload);
        setCards((list) => [...list, created]);
        toast.success(t("toast.created", { card: created.label }), toastOptions);
      }
      closeDialog();
    } catch (err) {
      toast.error(errorText(err, "toast.saveFailed"), toastOptions);
      throw err;
    }
  };

  const setEnabled = async (card, enabled) => {
    try {
      setBusyId(card.id);
      setCards(await cardsApi.activate(card.id, enabled));
      toast.success(t(enabled ? "toast.on" : "toast.off", { card: card.label }), toastOptions);
    } catch (err) {
      toast.error(errorText(err, "toast.saveFailed"), toastOptions);
    } finally {
      setBusyId(null);
    }
  };

  const copyAddress = async (card) => {
    try {
      await navigator.clipboard.writeText(publicProfileUrl(card.username));
      toast.success(t("toast.copied"), toastOptions);
    } catch {
      toast.error(t("toast.copyFailed"), toastOptions);
    }
  };

  const confirmDelete = async () => {
    const card = deleting.card;
    setDeleting((d) => ({ ...d, open: false }));
    if (!card || card.primary) return;
    try {
      await cardsApi.remove(card.id);
      if (active.id === card.id) setActiveId(primary.id);
      setCards((list) => list.filter((c) => c.id !== card.id));
      toast.success(t("toast.deleted", { card: card.label }), toastOptions);
    } catch (err) {
      toast.error(errorText(err, "toast.saveFailed"), toastOptions);
    }
  };

  return (
    <AppShell title={t("page.title")}>
      <PageBody>
        <PageHeader title={t("page.title")} description={t("page.description")}>
          <Button className="h-9 rounded-full px-4" disabled={full} onClick={() => setEditor({ open: true, id: null })}>
            <Plus data-icon="inline-start" />
            {t("action.new")}
          </Button>
        </PageHeader>

        <div className="grid gap-4 sm:grid-cols-3">
          <Kpi icon={Layers} label={t("kpi.cards")} value={cards.length} hint={t("kpi.cardsHint", { count: cards.length, max: MAX_CARDS })} />
          {/* The primary card's numbers are the whole account's: every visit, through any card. */}
          <Kpi icon={ScanLine} label={t("kpi.scans")} value={number.format(primary?.scans || 0)} hint={t("kpi.accountHint")} />
          <Kpi icon={ContactRound} label={t("kpi.contacts")} value={number.format(primary?.contacts || 0)} hint={t("kpi.accountHint")} />
        </div>

        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {cards.map((card) => {
            const state = cardState(card);
            const badge = STATE_BADGE[state];
            const selected = card.id === active.id;
            const busy = busyId === card.id;
            const note = card.address_ok === false ? "card.addressProblem"
              : state === "notShowing" ? "card.privateNote" : null;
            return (
              <li key={card.id} className="flex">
                <Card className={cn(PANEL, "w-full")}>
                  <CardHeader>
                    <CardTitle className="flex min-w-0 items-center gap-2.5 text-base">
                      <CardChip card={card} className="size-7 text-[11px]" />
                      <span className="truncate">{card.label}</span>
                    </CardTitle>
                    <CardDescription className="flex min-h-5 flex-wrap items-center gap-1.5">
                      <Badge variant={badge.variant} className={badge.className}>
                        <badge.icon data-icon="inline-start" />
                        {t(badge.key)}
                      </Badge>
                      {selected && cards.length > 1 && <Badge variant="secondary">{t("badge.selected")}</Badge>}
                    </CardDescription>
                    <CardAction>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon-sm" aria-label={t("menu.more", { card: card.label })}>
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56">
                          <DropdownMenuGroup>
                            <DropdownMenuItem onSelect={() => setEditor({ open: true, id: card.id })}>
                              <Pencil />
                              {t("menu.edit")}
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => setQrCard(card)}>
                              <QrCode />
                              {t("menu.qr")}
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => copyAddress(card)}>
                              <Copy />
                              {t("menu.copy")}
                            </DropdownMenuItem>
                            {card.live && (
                              <DropdownMenuItem asChild>
                                <a href={publicProfileUrl(card.username)} target="_blank" rel="noreferrer">
                                  <ExternalLink />
                                  {t("menu.open")}
                                </a>
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem disabled={selected} onSelect={() => select(card)}>
                              <ArrowLeftRight />
                              {t("menu.select")}
                            </DropdownMenuItem>
                          </DropdownMenuGroup>
                          {!card.primary && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuGroup>
                                <DropdownMenuItem variant="destructive" onSelect={() => setDeleting({ open: true, card })}>
                                  <Trash2 />
                                  {t("menu.delete")}
                                </DropdownMenuItem>
                              </DropdownMenuGroup>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </CardAction>
                  </CardHeader>

                  <CardContent className="flex flex-1 flex-col gap-4">
                    <CardFace card={card} />
                    <span className="sr-only">{t("card.srSummary", { name: card.name, role: [card.title, card.company].filter(Boolean).join(", ") })}</span>

                    <div className="flex items-center gap-1 rounded-lg border py-1 pr-1 pl-3">
                      <span className="min-w-0 flex-1 truncate font-mono text-xs" lang="en">
                        <span className="text-muted-foreground">{PUBLIC_HOST}</span>{card.username}
                      </span>
                      <Button variant="ghost" size="icon-sm" onClick={() => copyAddress(card)} aria-label={t("menu.copyLabel", { card: card.label })}>
                        <Copy />
                      </Button>
                    </div>

                    {note && (
                      <p className="flex items-start gap-2 text-xs text-pretty text-muted-foreground">
                        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        {t(note)}
                      </p>
                    )}

                    <dl className="mt-auto grid grid-cols-2 gap-3">
                      <Stat icon={ScanLine} label={t("stat.scans")} value={number.format(card.scans || 0)} />
                      <Stat icon={ContactRound} label={t("stat.contacts")} value={number.format(card.contacts || 0)} />
                    </dl>
                  </CardContent>

                  <CardFooter className="grid grid-cols-2 gap-2">
                    {card.primary ? (
                      <Button variant="secondary" asChild>
                        <Link to="/digital-profile">
                          <Pencil data-icon="inline-start" />
                          {t("menu.editProfile")}
                        </Link>
                      </Button>
                    ) : card.enabled ? (
                      <Button variant="secondary" disabled={busy} onClick={() => setEnabled(card, false)}>
                        <PowerOff data-icon="inline-start" />
                        {t("menu.switchOff")}
                      </Button>
                    ) : (
                      <Button disabled={busy || card.address_ok === false} onClick={() => setEnabled(card, true)}>
                        <Power data-icon="inline-start" />
                        {t("menu.switchOn")}
                      </Button>
                    )}
                    <Button variant="outline" onClick={() => setQrCard(card)}>
                      <QrCode data-icon="inline-start" />
                      {t("menu.qr")}
                    </Button>
                  </CardFooter>
                </Card>
              </li>
            );
          })}

          <li className="flex">
            {full ? (
              <p className="flex min-h-56 w-full items-center justify-center rounded-2xl border border-dashed p-6 text-center text-sm text-pretty text-muted-foreground">
                {t("tile.limit", { max: MAX_CARDS })}
              </p>
            ) : (
              <button
                type="button"
                onClick={() => setEditor({ open: true, id: null })}
                className="flex min-h-56 w-full flex-col items-center justify-center gap-3 rounded-2xl border border-dashed p-6 text-center transition-colors outline-none hover:bg-muted/50 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <span className="flex size-10 items-center justify-center rounded-full bg-muted">
                  <Plus className="size-5" aria-hidden="true" />
                </span>
                <span className="flex flex-col gap-1">
                  <span className="font-sans text-sm font-medium tracking-tight">{t("tile.title")}</span>
                  <span className="text-xs text-pretty text-muted-foreground">{t("tile.description")}</span>
                </span>
              </button>
            )}
          </li>
        </ul>
      </PageBody>

      <CardDialog
        open={dialogOpen}
        onOpenChange={(open) => { if (!open) closeDialog(); }}
        card={editing}
        template={primary}
        cards={cards}
        onSave={saveCard}
      />

      <CardQrDialog card={qrCard} onOpenChange={(open) => { if (!open) setQrCard(null); }} />

      <AlertDialog open={deleting.open} onOpenChange={(open) => setDeleting((d) => ({ ...d, open }))}>
        <AlertDialogContent {...containerProps()}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("delete.title", { card: deleting.card?.label || "" })}</AlertDialogTitle>
            <AlertDialogDescription>{t("delete.body", { address: `${PUBLIC_HOST}${deleting.card?.username || ""}` })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("action.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmDelete}>
              <Trash2 data-icon="inline-start" />
              {t("delete.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppShell>
  );
};

/** One figure under a card, with what it counts. */
function Stat({ icon: Icon, label, value }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg bg-muted/50 px-3 py-2.5">
      <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="size-3.5" aria-hidden="true" />
        {label}
      </dt>
      <dd className="font-sans text-lg font-semibold tracking-tight tabular-nums">{value}</dd>
    </div>
  );
}

export default Cards;
