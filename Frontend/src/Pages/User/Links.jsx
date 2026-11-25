import { useRef, useState } from "react";
import { Link2, Plus } from "lucide-react";
import { Reorder } from "motion/react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { LinkDialog } from "@/components/app/links/link-dialog";
import { LinkRow } from "@/components/app/links/link-row";
import { PreviewButton, PreviewColumn } from "@/components/app/links/profile-preview";
import { useProfilePreview } from "@/components/app/links/use-profile-preview";
import { PageBody, PANEL } from "@/components/app/page";
import { LINK_ICON } from "@/components/app/profile/link-icons";
import { ProfileWorkspaceHeader } from "@/components/app/profile/profile-workspace";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { useAppearance, useLinks } from "@/data/store";
import { resolveTheme } from "@/data/theme";
import { useProfileErrorText, useProfileText } from "@/i18n/use-profile-text";
import { cn } from "@/lib/utils";
import { linksApi } from "@/services/saasApi";

const number = new Intl.NumberFormat("en");

/*
 * Starting points for common links. `url` is filled in from the real profile when it can be.
 * A starter with a `titleKey` is offered, and titled, in the chosen language; `english` is its
 * English title, so a link that already carries it is not suggested again.
 */
function startersFor(profile, t) {
  const digits = (profile?.phone || "").replace(/\D/g, "");
  const named = (key, english) => ({ title: t(key), english });
  return [
    { title: "WhatsApp", english: "WhatsApp", icon: "message", url: digits.length >= 7 ? `https://wa.me/${digits}` : "", placeholder: "wa.me/9779800000000" },
    { ...named("links.starter.call", "Book a Call"), icon: "calendar", url: "", placeholder: "cal.com/your-name" },
    { ...named("links.starter.portfolio", "Portfolio"), icon: "globe", url: "", placeholder: "your-site.com/work" },
    { ...named("links.starter.email", "Email Me"), icon: "mail", url: profile?.public_email ? `mailto:${profile.public_email}` : "", placeholder: "you@example.com" },
    { ...named("links.starter.pay", "Pay Me"), icon: "wallet", url: "", placeholder: "your-payment-page.com/you" },
  ];
}

function Stat({ label, value, hint }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 px-4 first:pl-0 last:pr-0 sm:px-5">
      <dt className="truncate text-xs text-muted-foreground sm:text-sm">{label}</dt>
      <dd className="font-sans text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">{value}</dd>
      <dd className="text-xs text-pretty text-muted-foreground">{hint}</dd>
    </div>
  );
}

function Starters({ starters, onPick, className }) {
  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      {starters.map((starter) => {
        const Icon = LINK_ICON[starter.icon] || LINK_ICON.globe;
        return (
          <Button key={starter.english} variant="outline" size="sm" className="rounded-full" onClick={() => onPick({ title: starter.title, icon: starter.icon, url: starter.url, placeholder: starter.placeholder })}>
            <Icon data-icon="inline-start" />
            {starter.title}
          </Button>
        );
      })}
    </div>
  );
}

const Links = () => {
  const { t } = useProfileText();
  const errorText = useProfileErrorText();
  const [links, setLinks] = useLinks();
  const [appearance] = useAppearance();
  const { profile, loading, username } = useProfilePreview();

  const [editor, setEditor] = useState(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const orderBeforeDrag = useRef("");

  const visible = links.filter((link) => link.active).length;
  const clicks = links.reduce((sum, link) => sum + (link.clicks || 0), 0);
  const taken = new Set(links.map((link) => link.title.trim().toLowerCase()));
  const starters = startersFor(profile, t).filter((starter) => !taken.has(starter.title.toLowerCase()) && !taken.has(starter.english.toLowerCase()));

  const preview = {
    profile, loading, username, links,
    theme: resolveTheme(appearance),
    options: { showAvatar: appearance?.showAvatar !== false, showBio: appearance?.showBio !== false },
  };

  const orderOf = (list) => list.map((link) => link.id).join(",");

  function openEditor(draft, id) {
    setEditor({ key: `${id || "new"}-${Date.now()}`, id, draft });
    setEditorOpen(true);
  }

  async function save(values) {
    const editingId = editor?.id;
    try {
      if (editingId) {
        const updated = await linksApi.update(editingId, values);
        setLinks((current) => current.map((link) => (link.id === editingId ? updated : link)));
        toast.success(t("links.updated", { title: values.title }));
      } else {
        const created = await linksApi.create({ ...values, active: true });
        setLinks((current) => [...current, created]);
        toast.success(t("links.added", { title: values.title }));
      }
      setEditorOpen(false);
    } catch (err) {
      // A refusal because of the plan (the cap on links) has already been explained by the upgrade prompt.
      if (!err?.planRefusal) toast.error(errorText(err, "links.saveFailed"));
    }
  }

  async function toggle(id, active) {
    const link = links.find((item) => item.id === id);
    setLinks((current) => current.map((item) => (item.id === id ? { ...item, active } : item)));
    try {
      await linksApi.update(id, { active });
      toast.success(t(active ? "links.visible" : "links.hidden", { title: link.title }), { id: `link-visibility-${id}` });
    } catch (err) {
      setLinks((current) => current.map((item) => (item.id === id ? { ...item, active: !active } : item)));
      toast.error(errorText(err, "links.updateFailed"));
    }
  }

  async function duplicate(link) {
    try {
      const created = await linksApi.create({
        title: t("links.copyTitle", { title: link.title }).slice(0, 40),
        url: link.url,
        icon: link.icon,
        active: link.active,
      });
      setLinks((current) => {
        const index = current.findIndex((item) => item.id === link.id);
        return [...current.slice(0, index + 1), created, ...current.slice(index + 1)];
      });
      toast.success(t("links.duplicated", { title: link.title }));
    } catch (err) {
      if (!err?.planRefusal) toast.error(errorText(err, "links.duplicateFailed"));
    }
  }

  async function move(id, delta) {
    const from = links.findIndex((link) => link.id === id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= links.length) return;
    const next = [...links];
    [next[from], next[to]] = [next[to], next[from]];
    setLinks(next);
    try {
      await linksApi.reorder(next.map((l) => l.id));
      toast.success(t("links.moved", { title: links[from].title, position: to + 1, total: links.length }), { id: "link-order" });
    } catch {
      toast.error(t("links.orderFailed"));
    }
  }

  async function confirmDelete() {
    const link = deleting;
    if (!link) return;
    const index = links.findIndex((item) => item.id === link.id);
    setLinks((current) => current.filter((item) => item.id !== link.id));
    try {
      await linksApi.remove(link.id);
      toast.success(t("links.deleted", { title: link.title }));
    } catch (err) {
      setLinks((current) => [...current.slice(0, index), link, ...current.slice(index)]);
      toast.error(errorText(err, "links.deleteFailed"));
    }
  }

  return (
    <AppShell title={t("workspace.title")}>
      <PageBody>
        <ProfileWorkspaceHeader description={t("links.description")}>
          <PreviewButton preview={preview} />
          <Button className="h-9 rounded-full px-4" onClick={() => openEditor({ icon: "globe" })}>
            <Plus data-icon="inline-start" />
            {t("links.add")}
          </Button>
        </ProfileWorkspaceHeader>

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_21rem] xl:gap-10">
          <div className="flex min-w-0 flex-col gap-6">
            <Card className={PANEL}>
              <CardContent>
                <dl className="grid grid-cols-3 divide-x">
                  <Stat label={t("links.stat.links")} value={number.format(links.length)} />
                  <Stat label={t("links.stat.visible")} value={number.format(visible)} hint={t("links.stat.hidden", { count: number.format(links.length - visible) })} />
                  <Stat label={t("links.stat.clicks")} value={number.format(clicks)} hint={t("links.stat.clicksHint")} />
                </dl>
              </CardContent>
            </Card>

            <Card className={PANEL}>
              <CardHeader>
                <CardTitle className="text-base">{t("links.listTitle")}</CardTitle>
              </CardHeader>
              <CardContent>
                {links.length === 0 ? (
                  <Empty className="border py-10">
                    <EmptyHeader>
                      <EmptyMedia variant="icon"><Link2 /></EmptyMedia>
                      <EmptyTitle>{t("links.emptyTitle")}</EmptyTitle>
                    </EmptyHeader>
                    <EmptyContent>
                      <Starters starters={starters} onPick={openEditor} className="justify-center" />
                      <Button onClick={() => openEditor({ icon: "globe" })}>
                        <Plus data-icon="inline-start" />
                        {t("links.add")}
                      </Button>
                    </EmptyContent>
                  </Empty>
                ) : (
                  <Reorder.Group axis="y" values={links} onReorder={setLinks} className="flex flex-col gap-2">
                    {links.map((link, index) => (
                      <LinkRow
                        key={link.id}
                        link={link}
                        index={index}
                        count={links.length}
                        onToggle={toggle}
                        onEdit={(item) => openEditor({ title: item.title, url: item.url, icon: item.icon }, item.id)}
                        onDuplicate={duplicate}
                        onDelete={(item) => { setDeleting(item); setDeleteOpen(true); }}
                        onMove={move}
                        onDragStart={() => { orderBeforeDrag.current = orderOf(links); }}
                        onDragEnd={() => {
                          if (orderBeforeDrag.current !== orderOf(links)) {
                            linksApi.reorder(links.map((l) => l.id)).catch(() => {});
                            toast.success(t("links.orderSaved"), { id: "link-order" });
                          }
                        }}
                      />
                    ))}
                  </Reorder.Group>
                )}
              </CardContent>
            </Card>

            {links.length > 0 && starters.length > 0 && (
              <Card className={PANEL}>
                <CardHeader>
                  <CardTitle className="text-base">{t("links.suggestions")}</CardTitle>
                </CardHeader>
                <CardContent>
                  <Starters starters={starters} onPick={openEditor} />
                </CardContent>
              </Card>
            )}
          </div>

          <PreviewColumn preview={preview} />
        </div>
      </PageBody>

      <LinkDialog open={editorOpen} editor={editor} onOpenChange={setEditorOpen} onSave={save} />

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("links.deleteTitle", { title: deleting?.title })}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("links.deleteDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmDelete}>{t("links.deleteConfirm")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppShell>
  );
};

export default Links;
