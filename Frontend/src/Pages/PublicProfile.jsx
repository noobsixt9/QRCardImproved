import { publicProfileUrl } from "@/config/surfaces";
import { SurfaceLink } from "@/components/surface/surface-link";
import { useNoIndex } from "@/components/surface/use-robots-meta";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams, Link } from "react-router-dom";
import {
  ArrowRight, ArrowUpRight, EyeOff, Globe, Info, Link2, Mail, MapPin, MessageCircle, MessagesSquare, Phone, QrCode, Share2, UserRoundPlus, Users,
} from "lucide-react";
import { toast } from "sonner";
import { LINK_ICON } from "@/components/app/profile/link-icons";
import { AppointmentRequest } from "@/components/app/public/appointment-request";
import { BusinessSection } from "@/components/app/public/business-section";
import { ContactRows } from "@/components/app/public/contact-rows";
import { CvAccess } from "@/components/app/public/cv-access";
import { EventBanner } from "@/components/app/public/event-banner";
import { ExchangeDialog } from "@/components/app/public/exchange-dialog";
import { FeedbackLink } from "@/components/app/public/feedback-link";
import { InquiryForm } from "@/components/app/public/inquiry-form";
import { Testimonials } from "@/components/app/public/testimonials";
import {
  activeEvent, addressLink, buildTone, buildVCard, clean, resolveUploadUrl, safeHttpUrl, viberUrl, whatsappUrl,
} from "@/components/app/public/helpers";
import { Identity } from "@/components/app/public/identity";
import { LanguageSwitch } from "@/components/app/public/language-switch";
import { OpenToWorkDetails } from "@/components/app/public/open-to-work";
import { PhoneRequestDialog } from "@/components/app/public/phone-request-dialog";
import { PreviewBanner } from "@/components/app/public/preview-banner";
import { findTable } from "@/components/app/public/business-media";
import { QueueJoin } from "@/components/app/public/queue-join";
import { SaveCardButton } from "@/components/app/public/save-card-button";
import { StaffCheckLine } from "@/components/app/public/staff-check-line";
import { TableChip } from "@/components/app/public/table-chip";
import { QrDialog } from "@/components/app/public/qr-dialog";
import { StudentSection } from "@/components/app/public/student-section";
import { CardOffPreviewNote, InactiveCard, TeamDisclaimer, TeamLine, UnclaimedCard } from "@/components/app/public/team-card";
import { useNow, usePublicProfile } from "@/components/app/public/use-public-profile";
import { endVisit, entrySource, getVisitorId, isOwnProfile, recordVisit } from "@/components/app/public/visit";
import { Logo } from "@/components/landing/primitives";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { resolveTheme } from "@/data/theme";
import { usePublicText } from "@/i18n/use-public-text";
import { cn } from "@/lib/utils";
import { profileSaasApi } from "@/services/saasApi";

/* Brand glyphs for the social links (lucide no longer ships brand icons). */
const SOCIALS = [
  { key: "linkedin", label: "LinkedIn", path: <><path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6zM2 9h4v12H2z" /><circle cx="4" cy="4" r="2" /></> },
  { key: "github", label: "GitHub", path: <path d="M12 2C6.477 2 2 6.477 2 12c0 4.418 2.865 8.166 6.839 9.489.5.092.682-.217.682-.482 0-.237-.008-.866-.013-1.7-2.782.604-3.369-1.34-3.369-1.34-.454-1.156-1.11-1.462-1.11-1.462-.908-.62.069-.608.069-.608 1.003.07 1.531 1.03 1.531 1.03.892 1.529 2.341 1.087 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.11-4.555-4.943 0-1.091.39-1.984 1.029-2.683-.103-.253-.446-1.27.098-2.647 0 0 .84-.269 2.75 1.025A9.578 9.578 0 0 1 12 6.836a9.59 9.59 0 0 1 2.504.337c1.909-1.294 2.747-1.025 2.747-1.025.546 1.377.202 2.394.1 2.647.64.699 1.028 1.592 1.028 2.683 0 3.842-2.339 4.687-4.566 4.935.359.309.678.919.678 1.852 0 1.336-.012 2.415-.012 2.743 0 .267.18.578.688.48C19.138 20.163 22 16.418 22 12c0-5.523-4.477-10-10-10z" /> },
  { key: "twitter", label: "X / Twitter", path: <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" /> },
  { key: "instagram", label: "Instagram", stroke: true, path: <><rect x="2" y="2" width="20" height="20" rx="5" /><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" /><line x1="17.5" y1="6.5" x2="17.51" y2="6.5" /></> },
];

const SHELL = "relative flex min-h-svh flex-col items-center overflow-hidden bg-background px-5 py-10 font-sans text-foreground antialiased selection:bg-signal selection:text-signal-foreground";

const storedUsername = () => {
  try { return JSON.parse(localStorage.getItem("user") || "null")?.username || ""; } catch { return ""; }
};

/**
 * The public profile. `entry` is set by the short entry routes (/s/, /n/, /v/ in App.jsx)
 * and says how the visitor arrived; the plain /u/ address carries nothing, or ?src=.
 * `ownPreview` is the app's /preview page in split mode: the signed-in owner's own page with
 * their unpublished changes (on one address that is /u/:username?preview=1).
 */
const PublicProfileView = ({ entry = "", ownPreview = false }) => {
  const { t, isNepali, containerProps, toastOptions } = usePublicText();
  const params = useParams();
  // `ownPreview` (the app's /preview page, split mode): there is no username in the address;
  // the page is the signed-in owner's own.
  const [ownUsername] = useState(() => (ownPreview ? storedUsername() : ""));
  const username = ownPreview ? ownUsername : params.username;
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const src = searchParams.get("src") || "";
  // Where this visit came from. Fixed on arrival, so tidying the address below cannot change it.
  const source = useMemo(() => entrySource(username, entry || src), [username, entry, src]);
  useEffect(() => () => endVisit(username), [username]);
  // The owner looking at their own page is not a visitor.
  const own = useMemo(() => isOwnProfile(username), [username]);

  // ?preview=1 asks for the owner's draft preview. It is only ever granted to the signed-in owner
  // (the server decides); anyone else gets the live profile, as if the parameter were not there.
  const wantsPreview = ownPreview || searchParams.get("preview") === "1";

  const { profile, loading, error, errorStatus, failed, access, preview, notice, markRequested } = usePublicProfile(username, wantsPreview);
  const now = useNow();
  const [copiedKey, setCopiedKey] = useState("");
  const [qrOpen, setQrOpen] = useState(false);
  const [exchangeOpen, setExchangeOpen] = useState(false);
  const [requestOpen, setRequestOpen] = useState(false);

  const shown = !loading && Boolean(profile);
  const arrivedMarked = Boolean(entry) || searchParams.has("src");
  // A card its team switched off, or the company card of an invited member: there is no visit to count.
  const teamOnly = Boolean(profile?.inactive || profile?.unclaimed);
  // One address per profile. The server answers with the username as it is stored (lower
  // case), so /u/Aarav and /u/AARAV become /u/aarav; so does a team's older card address for
  // someone who has since joined, whose own username is the real one.
  const canonical = profile?.username && profile.username !== username ? profile.username : "";
  // Not a page for search engines: a profile that is missing or private, a card its team switched
  // off or that is not claimed yet, and the owner's own preview.
  useNoIndex(!loading && (!profile || Boolean(profile.inactive || profile.unclaimed || canonical || preview)));

  useEffect(() => {
    if (!shown) return;
    if (canonical) {
      // Go to the real address, keeping how the visitor arrived so the visit is counted there.
      // The rest of the address (?appointment=, ?access=, ...) comes along unchanged.
      const params = new URLSearchParams(searchParams);
      if (source === "link") params.delete("src"); else params.set("src", source);
      const search = params.toString();
      navigate({ pathname: `/u/${encodeURIComponent(canonical)}`, search: search ? `?${search}` : "" }, { replace: true });
      return;
    }
    // One report per page entry. A preview and the owner's own view are never reported.
    if (!preview && !own && !teamOnly) recordVisit(username);
    // The address said how the visitor arrived (/s/, /n/, /v/ or ?src=). That is noted now, so
    // it becomes the plain address: a reload, or the link copied from here, is an ordinary view.
    if (arrivedMarked) {
      const params = new URLSearchParams(searchParams);
      params.delete("src");
      const search = params.toString();
      navigate({ pathname: `/u/${encodeURIComponent(username)}`, search: search ? `?${search}` : "" }, { replace: true });
    }
  }, [shown, preview, own, username, arrivedMarked, searchParams, navigate, canonical, source, teamOnly]);

  const copyValue = async (key, value, label) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      toast.success(t("toast.copied", { label }), toastOptions);
      setTimeout(() => setCopiedKey((current) => (current === key ? "" : current)), 1800);
    } catch {
      toast.error(t("toast.copyFailed"), toastOptions);
    }
  };

  if (loading || canonical) {
    return (
      <div className={SHELL} role="status" aria-label={t("state.loading")} {...containerProps()}>
        <div className="mt-10 flex w-full max-w-md flex-col items-center gap-5 rounded-3xl bg-card p-8 ring-1 ring-foreground/8">
          <Skeleton className="size-24 rounded-full" />
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-11 w-full rounded-full" />
        </div>
      </div>
    );
  }

  if (failed || !profile) {
    // The server explains a failure in English. A Nepali reader gets our own wording for it instead.
    const failureKey = errorStatus === 404 ? "state.notFoundBody" : errorStatus === 429 ? "state.tooManyRequests" : "state.loadFailed";
    const reason = failed
      ? (isNepali ? t(failureKey) : error || t("state.notFoundShort"))
      : t("state.notFoundBody");
    return (
      <div className={cn(SHELL, "justify-center text-center")} {...containerProps()}>
        <div className="flex max-w-sm flex-col items-center gap-4">
          {/* No font-sans or tight tracking in Nepali: Devanagari needs its own face and more line height. */}
          <h1 className={isNepali ? "text-3xl leading-snug font-medium" : "font-sans text-3xl font-medium tracking-tight"}>{t("state.notFoundTitle")}</h1>
          <p className="text-pretty text-muted-foreground">{reason}</p>
          <Button variant="secondary" size="lg" className="mt-2 h-11 rounded-full px-5" asChild>
            <Link to="/">{t("state.backHome")}</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (profile.inactive) return <InactiveCard team={profile.team} />;
  if (profile.unclaimed) return <UnclaimedCard profile={profile} />;

  const appearance = profile.appearance || null;
  const customTheme = appearance ? resolveTheme(appearance) : null;
  const tone = buildTone(customTheme);
  const showAvatar = appearance?.showAvatar !== false;
  const showBio = appearance?.showBio !== false;
  const leadCaptureEnabled = profile.lead_capture_enabled !== false;
  const customLinks = Array.isArray(profile.links) ? profile.links : [];
  // In Nepali the owner's Nepali name, when they added one, is the one used in sentences.
  const names = isNepali ? [profile.full_name_ne, profile.full_name] : [profile.full_name, profile.full_name_ne];
  const displayName = clean(names[0]) || clean(names[1]) || username;
  const firstName = (isNepali && clean(profile.full_name_ne) ? clean(profile.full_name_ne) : clean(profile.full_name)).split(" ")[0] || displayName;

  const linkStyle = (() => {
    if (!customTheme) return undefined;
    if (customTheme.button === "filled") return { backgroundColor: customTheme.accent, color: tone.accentFg, borderColor: customTheme.accent };
    if (customTheme.button === "outline") return { backgroundColor: "transparent", color: customTheme.text, borderColor: customTheme.accent };
    return { backgroundColor: customTheme.surface, color: customTheme.text, borderColor: "rgba(128,128,128,0.22)" };
  })();

  /* Phone privacy. The number only ever comes from the server: either on the
     profile itself, or on the visitor's own approved request. */
  const phoneAccess = profile.phone_access || "";
  const onRequest = phoneAccess === "request" || phoneAccess === "granted";
  const phone = clean(profile.phone) || (onRequest && access?.status === "APPROVED" ? access.phone : "");
  const phoneRequest = !phone && phoneAccess === "request" ? access?.status || "NONE" : null;

  const website = clean(profile.website);
  const websiteHref = safeHttpUrl(website) || (website && !/^[a-z][a-z0-9+.-]*:/i.test(website) ? `https://${website}` : null);
  const place = addressLink(profile, t("contact.viewOnMap"));
  const contacts = [
    phone && { key: "phone", label: t("contact.phone"), href: `tel:${phone}`, icon: Phone, text: phone, raw: phone },
    profile.public_email && { key: "email", label: t("contact.email"), href: `mailto:${profile.public_email}`, icon: Mail, text: profile.public_email, raw: profile.public_email },
    website && { key: "website", label: t("contact.website"), href: websiteHref, icon: Globe, text: website.replace(/^https?:\/\//, ""), raw: website, external: true },
    // Tapping the address opens a map; the copy button beside it still copies what the owner typed.
    place && {
      key: "address", label: t("contact.address"), icon: MapPin, text: place.text, raw: profile.address,
      href: place.href, external: true, hint: t("contact.opensInMaps"),
    },
  ].filter(Boolean);

  // Chat buttons: separate numbers the owner added, shown whatever the phone privacy is.
  const whatsappHref = whatsappUrl(profile.whatsapp, t("whatsapp.greeting", { name: firstName }));
  const viberHref = viberUrl(profile.viber);

  const avatarUrl = resolveUploadUrl(profile.avatar_url);
  const socials = SOCIALS.filter((s) => profile.social_links?.[s.key]);
  // Always the plain address, whatever this visitor opened: it is what the QR code and share sheet give out.
  const pageUrl = publicProfileUrl(username);
  // The link kept inside a saved contact. Opening it later is counted as "Offline Card Link".
  const contactUrl = pageUrl.replace(/\/u\/([^/]+)$/, "/v/$1");
  // A preview, or the owner on their own page, must not add to the analytics.
  const track = (payload) => {
    if (!preview && !own) profileSaasApi.trackPublicEvent(username, { ...payload, src: source, vid: getVisitorId() });
  };
  const event = activeEvent(profile.event, now, t("event.openLink"));
  const business = profile.profile_type === "BUSINESS" && profile.business && typeof profile.business === "object" ? profile.business : null;
  const student = profile.profile_type === "STUDENT" && profile.student && typeof profile.student === "object" ? profile.student : null;
  // Opened from a table's own QR code (?t=<id>): only a table on the published list counts.
  const table = findTable(business, searchParams.get("t"));

  const downloadVCard = () => {
    const blob = new Blob([buildVCard({ ...profile, phone }, username, contactUrl)], { type: "text/vcard;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${username}.vcf`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    track({ event_type: "CONTACT_SAVE" });
    toast.success(t("toast.contactDownloaded"), toastOptions);
  };

  const handleShare = async () => {
    if (navigator.share) {
      try { await navigator.share({ title: `${displayName} — QRCard`, url: pageUrl }); }
      catch { /* visitor closed the share sheet */ }
    } else {
      await copyValue("url", pageUrl, t("contact.profileLink"));
    }
  };

  // "Powered by {brand}": the logo sits where the dictionary puts {brand}.
  const [poweredBefore = "", poweredAfter = ""] = t("footer.poweredBy").split("{brand}").map((part) => part.trim());

  const hasDetails = contacts.length > 0 || Boolean(phoneRequest) || customLinks.length > 0 || Boolean(business) || Boolean(student);

  return (
    <>
    {preview && <PreviewBanner hasDraft={profile.has_draft === true} />}
    <div
      className={SHELL}
      {...containerProps(customTheme ? { backgroundColor: customTheme.background, color: customTheme.text } : undefined)}
    >
      <div aria-hidden="true" className="bg-dots pointer-events-none absolute inset-0 opacity-40 [mask-image:radial-gradient(ellipse_65%_55%_at_50%_15%,black,transparent)]" />
      <div
        aria-hidden="true"
        className="light-pool absolute top-0 left-1/2 h-96 w-[min(100vw,44rem)] -translate-x-1/2 opacity-50"
        style={tone.themed ? { background: `radial-gradient(circle, ${tone.accent}33 0%, transparent 65%)` } : undefined}
      />

      {notice && (
        <Alert className="relative w-full max-w-md">
          <Info />
          <AlertDescription>{t(notice)}</AlertDescription>
        </Alert>
      )}

      {preview && profile.card_inactive && <CardOffPreviewNote team={profile.team} />}

      {own && !preview && (
        <p className="relative flex w-full max-w-md items-center justify-center gap-1.5 text-center text-xs text-pretty text-muted-foreground" style={tone.muted}>
          <EyeOff className="size-3.5 shrink-0" aria-hidden="true" />
          {t("state.ownView")}
        </p>
      )}

      <main
        className={cn("surface-sheen relative mt-4 flex w-full max-w-md flex-col gap-6 overflow-hidden rounded-3xl bg-card p-6 shadow-2xl shadow-black/10 ring-1 ring-foreground/10 sm:mt-10 sm:p-8", hasDetails && "lg:max-w-4xl")}
        style={customTheme ? { backgroundColor: customTheme.surface, color: customTheme.text, borderColor: `${customTheme.text}18` } : undefined}
      >
        {/* Top bar */}
        <div className="flex items-center justify-between gap-2">
          <Badge
            variant="outline"
            className="min-w-0 shrink gap-1.5 rounded-full bg-background/60 px-2.5 font-mono text-[11px]"
            style={tone.badge}
          >
            <span className="size-1.5 shrink-0 rounded-full bg-signal" style={tone.themed ? { backgroundColor: tone.accent } : undefined} aria-hidden="true" />
            <span className="truncate">@{username}</span>
          </Badge>
          <div className="flex shrink-0 items-center gap-1">
            <Button type="button" variant="ghost" size="icon-sm" className="rounded-full" onClick={() => setQrOpen(true)} aria-label={t("action.showQr")}>
              <QrCode />
            </Button>
            <Button type="button" variant="ghost" size="icon-sm" className="rounded-full" onClick={handleShare} aria-label={t("action.share")}>
              <Share2 />
            </Button>
            <LanguageSwitch tone={tone} />
          </div>
        </div>

        {event && (
          <EventBanner
            event={event}
            now={now}
            tone={tone}
            onOpen={() => track({ event_type: "LINK_CLICK" })}
          />
        )}

        <TableChip table={table} tone={tone} />

        {/* On a wide screen: who they are on the left, how to reach them on the right, so it fits one view. */}
        <div className={cn("flex flex-col gap-6", hasDetails && "lg:flex-row lg:items-start lg:gap-10")}>
        <div className={cn("flex flex-col gap-6", hasDetails && "lg:w-80 lg:shrink-0")}>
        <Identity
          profile={profile}
          username={username}
          avatarUrl={avatarUrl}
          showAvatar={showAvatar}
          showBio={showBio}
          tone={tone}
          surface={customTheme?.surface}
        />

        {/* The member's team: its logo while that is locked on, and its name unless the company line already says it. */}
        <TeamLine team={profile.team} tone={tone} showName={clean(profile.company) !== clean(profile.team?.name)} className="-mt-2" />
        {/* "Verified Staff of …", linking to the public check of this member's ID, while their team has it on. */}
        <StaffCheckLine staff={profile.staff_check} tone={tone} className="-mt-3" />

        {/* Social links */}
        {socials.length > 0 && (
          <div className="flex justify-center gap-2">
            {socials.map((s) => (
              <Button
                key={s.key}
                variant="secondary"
                size="icon-lg"
                className="rounded-full"
                style={customTheme ? { backgroundColor: customTheme.background, color: customTheme.text } : undefined}
                asChild
              >
                <a href={profile.social_links[s.key]} target="_blank" rel="noreferrer" aria-label={s.label}>
                  <svg viewBox="0 0 24 24" fill={s.stroke ? "none" : "currentColor"} stroke={s.stroke ? "currentColor" : "none"} strokeWidth="2" aria-hidden="true">
                    {s.path}
                  </svg>
                </a>
              </Button>
            ))}
          </div>
        )}

        {/* Primary actions. The Nepali labels are longer, so they stay stacked on every width. */}
        <div className={cn("flex flex-col gap-2", !isNepali && "sm:flex-row")}>
          <Button size="lg" className={cn("h-11 rounded-full", !isNepali && "sm:flex-1")} style={tone.primaryButton} onClick={downloadVCard}>
            <UserRoundPlus data-icon="inline-start" />
            {t("action.saveContact")}
          </Button>
          {leadCaptureEnabled && (
            <Button
              variant="secondary"
              size="lg"
              className={cn("h-11 rounded-full", !isNepali && "sm:flex-1")}
              style={tone.secondaryButton}
              onClick={() => setExchangeOpen(true)}
              disabled={preview}
              title={preview ? t("preview.switchedOff") : undefined}
            >
              <Users data-icon="inline-start" />
              {t("action.exchangeContact")}
            </Button>
          )}
        </div>

        {/* A signed-in QRCard user keeps this card in their own contacts (a page of the app). */}
        {!preview && !own && <SaveCardButton username={username} tone={tone} className="-mt-4 h-11 rounded-full" />}

        {/* Chat actions */}
        {(whatsappHref || viberHref) && (
          <div className="-mt-4 flex flex-col gap-2">
            <div className="flex gap-2">
              {whatsappHref && (
                <Button variant="secondary" size="lg" className="h-11 min-w-0 flex-1 rounded-full" style={tone.secondaryButton} asChild>
                  <a href={whatsappHref} target="_blank" rel="noreferrer noopener" aria-label={t("action.messageOnWhatsApp", { name: firstName })}>
                    <MessageCircle data-icon="inline-start" />
                    WhatsApp
                  </a>
                </Button>
              )}
              {viberHref && (
                <Button variant="secondary" size="lg" className="h-11 min-w-0 flex-1 rounded-full" style={tone.secondaryButton} asChild>
                  <a href={viberHref} title={t("action.viberTitle")} aria-label={t("action.messageOnViber", { name: firstName })}>
                    <MessagesSquare data-icon="inline-start" />
                    Viber
                  </a>
                </Button>
              )}
            </div>
            {viberHref && (
              <p className="text-center text-xs text-pretty text-muted-foreground" style={tone.muted}>
                {t("action.viberNote")}
              </p>
            )}
          </div>
        )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-6">
        {/* Contact details come first: they are what a card is for. */}
        {(contacts.length > 0 || phoneRequest) && (
          <ContactRows
            contacts={contacts}
            phoneRequest={phoneRequest}
            copiedKey={copiedKey}
            onCopy={copyValue}
            onRequestPhone={() => setRequestOpen(true)}
            requestDisabled={preview}
            tone={tone}
          />
        )}

        {/* Live custom profile links */}
        {customLinks.length > 0 && (
          <ul className="flex flex-col gap-2">
            {customLinks.map((link) => {
              const Icon = LINK_ICON[link.icon] || Link2;
              return (
                <li key={link.id}>
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => track({ event_type: "LINK_CLICK", link_id: link.id })}
                    style={linkStyle}
                    className="flex items-center gap-3 rounded-2xl border bg-background px-4 py-3 text-sm font-medium transition-transform hover:-translate-y-0.5"
                  >
                    <Icon className="size-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{link.title}</span>
                    <ArrowUpRight className="size-4 shrink-0 opacity-60" aria-hidden="true" />
                  </a>
                </li>
              );
            })}
          </ul>
        )}

        {/* Take a number in the business's queue, and follow it. Only while a queue is open or a ticket is held. */}
        {business && <QueueJoin username={username} tone={tone} preview={preview} />}

        {/* Ask for an appointment (and see where a request stands). Only when the business switched it on. */}
        {business && <AppointmentRequest username={username} business={business} ownerName={displayName} tone={tone} preview={preview} />}

        {/* The business's own inquiry form, when it has one switched on. */}
        {business && <InquiryForm username={username} business={business} ownerName={displayName} tone={tone} preview={preview} />}

        {business && (
          <BusinessSection
            business={business}
            paymentQrUrl={profile.payment_qr_url}
            ownerName={displayName}
            now={now}
            tone={tone}
            onReviewClick={() => track({ event_type: "LINK_CLICK" })}
            brochureUrl={profile.brochure_url}
            whatsapp={profile.whatsapp}
            businessName={(isNepali && clean(profile.company_ne)) || clean(profile.company) || displayName}
            onMediaClick={() => track({ event_type: "LINK_CLICK" })}
            table={table}
          />
        )}

        {/* Private feedback to the owner. Separate from the Google review button above: neither depends on the other. */}
        {/* Feedback each customer allowed to be shown and the owner chose to show. */}
        {business && <Testimonials testimonials={profile.testimonials} tone={tone} />}

        {business && <FeedbackLink username={username} business={business} ownerName={displayName} tone={tone} preview={preview} />}

        {student && <StudentSection student={student} cvUrl={profile.cv_url} tone={tone} />}

        {/* What an owner who is open to work is looking for, kept away from the name and bio. */}
        <OpenToWorkDetails career={profile.career} tone={tone} />

        {/* The CV when it is kept on request, or public on a Personal profile that is open to work. */}
        <CvAccess profile={profile} username={username} ownerName={firstName} preview={preview} tone={tone} />
        </div>
        </div>

        <TeamDisclaimer team={profile.team} tone={tone} borderColor={customTheme ? `${customTheme.text}18` : undefined} />
      </main>

      {/* PLG Viral Growth Loop */}
      <div className="relative mt-7 flex flex-col items-center gap-2.5 text-center">
        <SurfaceLink
          surface="app"
          to="/register"
          className="inline-flex items-center gap-2 rounded-full border border-border/80 bg-card/85 px-4 py-2 text-xs font-medium text-foreground shadow-sm backdrop-blur-md transition-colors hover:bg-card"
        >
          <span>{t("footer.create")}</span>
          <ArrowRight className="size-3.5 text-signal" aria-hidden="true" />
        </SurfaceLink>
        <Link to="/" className="flex items-center gap-2 text-xs text-muted-foreground transition-colors hover:text-foreground">
          {poweredBefore}<Logo className="text-xs" />{poweredAfter}
        </Link>
      </div>

      <QrDialog open={qrOpen} onOpenChange={setQrOpen} name={displayName} pageUrl={pageUrl} design={profile.qr_design || null} onCopy={copyValue} />

      <ExchangeDialog
        open={exchangeOpen && !preview}
        onOpenChange={setExchangeOpen}
        username={username}
        src={source}
        ownerName={displayName}
        firstName={firstName}
        whatsapp={profile.whatsapp}
      />

      {phoneAccess === "request" && !preview && (
        <PhoneRequestDialog
          open={requestOpen}
          onOpenChange={setRequestOpen}
          username={username}
          ownerName={firstName}
          onRequested={markRequested}
        />
      )}
    </div>
    </>
  );
};

export default PublicProfileView;
