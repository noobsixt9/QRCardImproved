import { OwnProfileLink } from "@/components/surface/own-profile-link";
import { clearSession, signInAddress } from "@/lib/session";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Camera, CircleAlert, ExternalLink, Smartphone, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { PageBody, PANEL } from "@/components/app/page";
import { BusinessSection } from "@/components/app/account/business-section";
import { EditorSection } from "@/components/app/account/editor-section";
import { MessengerField } from "@/components/app/account/messenger-field";
import { NepaliSection } from "@/components/app/account/nepali-section";
import { PrivacySection } from "@/components/app/account/privacy-section";
import { PrivateDetailsSection } from "@/components/app/account/private-details-section";
import { ScanMyCard } from "@/components/app/account/scan-my-card";
import { ProfileCompleteness } from "@/components/app/account/profile-completeness";
import { AVATAR_FILE, normalizeMessengerNumber, readExtras, sameValue } from "@/components/app/account/profile-extras";
import { ProfileTypeSection } from "@/components/app/account/profile-type-section";
import { GitHubIcon, InstagramIcon, LinkedInIcon, XIcon } from "@/components/app/account/social-icons";
import { StudentSection } from "@/components/app/account/student-section";
import { CareerSection } from "@/components/app/account/career-section";
import { useVerifications } from "@/components/app/account/use-verified-email";
import { VerificationsSection } from "@/components/app/account/verifications-section";
import { PlanRemaining } from "@/components/app/plans/plan-remaining";
import { usePlanLimit } from "@/components/app/plans/use-plan-limit";
import { PhonePreview } from "@/components/app/profile/phone-preview";
import { ProfileWorkspaceHeader } from "@/components/app/profile/profile-workspace";
import { TeamCardOffNotice, TeamLockNote } from "@/components/app/teams/team-notice";
import { lockedByTeam, useTeamMembership } from "@/components/app/teams/use-team-membership";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { saveDraft, syncLiveProfile, useDraft } from "@/data/draft-store";
import { useAppearance, useLinks } from "@/data/store";
import { resolveTheme } from "@/data/theme";
import { useProfileErrorText, useProfileText } from "@/i18n/use-profile-text";
import { useUploadProblemText } from "@/i18n/use-upload-text";
import { checkFile } from "@/lib/file-check";
import { cn } from "@/lib/utils";
import { hasAuthToken } from "@/services/saasApi";
import { API_URL, getHeaders } from "../../config/api";

/* Each saved detail the completeness panel checks, and the field that fills it. Its name is the dictionary key "details.field.<key>". */
const DETAILS = [
  { key: "photo",    field: "dp-photo" },
  { key: "fullName", field: "dp-full-name" },
  { key: "jobTitle", field: "dp-job-title" },
  { key: "company",  field: "dp-company" },
  { key: "email",    field: "dp-email" },
  { key: "phone",    field: "dp-phone" },
  { key: "website",  field: "dp-website" },
  { key: "address",  field: "dp-address" },
  { key: "social",   field: "dp-linkedin" },
  { key: "bio",      field: "dp-bio" },
];

const differs = (a, b) => Object.keys(a).some((k) => a[k] !== b[k]);

const readUsername = () => {
  try { return JSON.parse(localStorage.getItem("user") || "null")?.username || ""; } catch { return ""; }
};

const SOCIALS = [
  { key: "linkedin",  label: "LinkedIn",    icon: LinkedInIcon,  placeholder: "linkedin.com/in/username" },
  { key: "github",    label: "GitHub",      icon: GitHubIcon,    placeholder: "github.com/username" },
  { key: "twitter",   label: "Twitter / X", icon: XIcon,         placeholder: "x.com/username" },
  { key: "instagram", label: "Instagram",   icon: InstagramIcon, placeholder: "instagram.com/username" },
];

const showToast = (msg, type = "success") => {
  if (type === "error") toast.error(msg);
  else if (type === "info") toast.info(msg);
  else toast.success(msg);
};

/** The four plain-field sections, read from a profile row. */
const readForm = (p) => {
  const sl = p.social_links || {};
  return {
    basic: {
      fullName: p.full_name  || "",
      jobTitle: p.job_title  || "",
      company:  p.company    || "",
    },
    contact: {
      email:   p.public_email || "",
      phone:   p.phone        || "",
      whatsapp: p.whatsapp    || "",
      viber:   p.viber        || "",
      website: p.website      || "",
      address: p.address      || "",
    },
    social: {
      linkedin:  sl.linkedin  || "",
      github:    sl.github    || "",
      twitter:   sl.twitter   || "",
      instagram: sl.instagram || "",
    },
    bio: { bio: p.bio || "" },
  };
};

/* Which draft fields belong to which section, to mark sections that are waiting to be published. */
const SECTION_FIELDS = {
  basic:    ["full_name", "job_title", "company"],
  contact:  ["public_email", "phone", "whatsapp", "viber", "website", "address"],
  social:   ["social_links"],
  bio:      ["bio"],
  type:     ["profile_type"],
  ne:       ["full_name_ne", "job_title_ne", "company_ne"],
  privacy:  ["privacy"],
  business: ["business"],
  student:  ["student"],
};

const ProfileSkeleton = () => {
  const { t } = useProfileText();
  return (
    <AppShell title={t("workspace.title")}>
      <PageBody>
        <ProfileWorkspaceHeader />
        <div className="flex flex-col gap-6" role="status" aria-label={t("details.loading")}>
          <Skeleton className="h-4 w-96 max-w-full" />
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_23rem]">
            <div className="flex flex-col gap-6">
              <Skeleton className="h-36 rounded-2xl" />
              <Skeleton className="h-72 rounded-2xl" />
              <Skeleton className="h-64 rounded-2xl" />
            </div>
            <Skeleton className="hidden h-[42rem] rounded-2xl lg:block" />
          </div>
        </div>
      </PageBody>
    </AppShell>
  );
};

/**
 * Loads the profile through the shared draft store and hands the editor the live
 * values with the draft on top, so pending edits are there when the owner comes back.
 * The editor restarts (new key) only when the draft is discarded.
 */
const DigitalProfile = () => {
  const navigate = useNavigate();
  const errorText = useProfileErrorText();
  const { status, profile, effective, draft, error, version } = useDraft();
  const signedOut = !hasAuthToken();
  const expired = error?.status === 401 || error?.status === 403;
  const loadError = status === "error" && !expired ? errorText(error, "details.loadFailed") : "";

  useEffect(() => {
    if (signedOut) { navigate("/login", { replace: true }); return; }
    if (expired) {
      clearSession({ keepDrafts: true });
      navigate(signInAddress("/digital-profile"), { replace: true });
    }
  }, [signedOut, expired, navigate]);

  useEffect(() => {
    if (loadError) showToast(loadError, "error");
  }, [loadError]);

  if (signedOut || expired || (status !== "ready" && !loadError)) return <ProfileSkeleton />;

  return (
    <ProfileEditor
      key={version}
      profile={effective || {}}
      draft={draft}
      score={profile?.completeness_score || 0}
      loadError={loadError}
    />
  );
};

const ProfileEditor = ({ profile: loadedProfile, draft, score: completenessScore, loadError }) => {
  const { t } = useProfileText();
  const errorText = useProfileErrorText();
  // What the editor starts from: live values with the draft on top
  const [initial] = useState(() => ({
    ...readForm(loadedProfile),
    extras: readExtras(loadedProfile),
    // Kept so a save does not drop a social link this form has no box for
    socialLinks: loadedProfile.social_links || {},
  }));

  const [profilePhoto, setProfilePhoto] = useState(loadedProfile.avatar_url || null);
  const [selectedPhoto, setSelectedPhoto] = useState(null);

  // Per-tab state
  const [basic,   setBasic]   = useState(initial.basic);
  const [contact, setContact] = useState(initial.contact);
  const [social,  setSocial]  = useState(initial.social);
  const [bio,     setBio]     = useState(initial.bio);

  // Profile type, Nepali details, privacy, business and student: each is its own section component
  // that saves itself; the values live here so the unsaved count and the type switch can see them.
  const [extras, setExtras] = useState(initial.extras);
  const [savedExtras, setSavedExtras] = useState(initial.extras);
  // Uploaded files go live the moment they are chosen, so they are never "unsaved" or in the draft
  const [files, setFiles] = useState({ paymentQrUrl: loadedProfile.payment_qr_url || null, cvUrl: loadedProfile.cv_url || null, brochureUrl: loadedProfile.brochure_url || null });

  // A team the account has joined can lock the company name and switch the card off.
  const { membership } = useTeamMembership();
  const uploadProblemText = useUploadProblemText();
  const companyTeam = lockedByTeam(membership, "company");
  // Held here so the preview shows the verified icon the moment a code is confirmed
  const verifications = useVerifications(companyTeam);

  // Per-tab saving/message state
  const [saving,  setSaving]  = useState({ basic: false, contact: false, social: false, bio: false });
  // Set once Basic Info is submitted with a blank required field
  const [basicChecked, setBasicChecked] = useState(false);
  // Set once Contact is submitted with a WhatsApp or Viber number that is not a phone number
  const [contactChecked, setContactChecked] = useState(false);

  // AI bio
  const [generatingBio, setGeneratingBio] = useState(false);
  const bioPlan = usePlanLimit("ai_bio");

  // Display only: what was last loaded or saved to the draft, to mark unsaved sections and list what is missing
  const [saved, setSaved] = useState({ basic: initial.basic, contact: initial.contact, social: initial.social, bio: initial.bio });
  const [hasSavedPhoto, setHasSavedPhoto] = useState(Boolean(loadedProfile.avatar_url));
  const [previewOpen, setPreviewOpen] = useState(false);
  const [username] = useState(readUsername);

  // Preview features (sample data): the link buttons and the profile theme
  const [links] = useLinks();
  const [appearance] = useAppearance();
  const theme = resolveTheme(appearance);

  // Links such as "Write a Bio with AI" arrive with #dp-bio: bring that field into view once the form is on screen.
  useEffect(() => {
    if (!window.location.hash) return;
    const target = document.getElementById(window.location.hash.slice(1));
    if (target) { target.scrollIntoView({ block: "center" }); target.focus({ preventScroll: true }); }
  }, []);

  const handlePhotoUpload = async (e) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    // Name, size, declared type and first bytes: a file that fails is never previewed or sent.
    const checked = await checkFile(file, AVATAR_FILE);
    if (!checked.ok) {
      input.value = "";
      toast.error(uploadProblemText(checked));
      return;
    }
    setSelectedPhoto(file);
    setProfilePhoto(URL.createObjectURL(file));
  };

  const uploadAvatar = async () => {
    if (!selectedPhoto) return;
    const fd = new FormData();
    fd.append("avatar", selectedPhoto);
    const res = await fetch(`${API_URL}/profile/avatar`, {
      method: "POST", headers: getHeaders(null), body: fd,
    });
    const result = await res.json();
    if (!res.ok) throw new Error(result.message || t("identity.avatarFailed"));
    // The photo is live at once; this also brings the new completeness score in.
    syncLiveProfile(result.data);
    setSelectedPhoto(null);
    setHasSavedPhoto(true);
  };

  const normalizeUrl = (v) => {
    if (!v || v.trim() === "") return "";
    const trimmed = v.trim();
    if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) return trimmed;
    return `https://${trimmed}`;
  };

  // ── Save handlers (each section saves to the draft on its own) ──────────

  const saveSection = async (key, payload, current, message, before) => {
    setSaving(s => ({ ...s, [key]: true }));
    try {
      if (before) await before();
      await saveDraft(payload);
      setSaved(s => ({ ...s, [key]: current }));
      showToast(message);
    } catch (err) {
      // A refusal because of the plan has already been explained by the upgrade prompt.
      if (!err?.planRefusal) showToast(errorText(err, "save.failed"), "error");
    } finally {
      setSaving(s => ({ ...s, [key]: false }));
    }
  };

  const saveBasic = (e) => {
    e.preventDefault();
    if (!basic.fullName.trim() || !basic.jobTitle.trim()) {
      setBasicChecked(true);
      showToast(t("identity.required"), "error"); return;
    }
    saveSection(
      "basic",
      {
        full_name: basic.fullName.trim(),
        job_title: basic.jobTitle.trim(),
        company:   basic.company.trim(),
      },
      basic,
      t(selectedPhoto ? "identity.savedWithPhoto" : "identity.saved"),
      selectedPhoto ? uploadAvatar : undefined,
    );
  };

  const saveContact = (e) => {
    e.preventDefault();
    const whatsapp = normalizeMessengerNumber(contact.whatsapp);
    const viber = normalizeMessengerNumber(contact.viber);
    if (whatsapp === null || viber === null) {
      setContactChecked(true);
      showToast(t(whatsapp === null ? "contact.whatsappInvalid" : "contact.viberInvalid"), "error"); return;
    }
    // The boxes show the numbers the way they are saved
    const tidy = { ...contact, whatsapp, viber };
    setContact(tidy);
    saveSection(
      "contact",
      {
        public_email: contact.email.trim(),
        phone:        contact.phone.trim(),
        whatsapp,
        viber,
        website:      normalizeUrl(contact.website),
        address:      contact.address.trim(),
      },
      tidy,
      t("contact.saved"),
    );
  };

  const saveSocial = (e) => {
    e.preventDefault();
    saveSection(
      "social",
      {
        social_links: {
          ...initial.socialLinks,
          linkedin:  normalizeUrl(social.linkedin),
          github:    normalizeUrl(social.github),
          twitter:   normalizeUrl(social.twitter),
          instagram: normalizeUrl(social.instagram),
        },
      },
      social,
      t("social.saved"),
    );
  };

  const saveBio = (e) => {
    e.preventDefault();
    saveSection("bio", { bio: bio.bio.trim() }, bio, t("bio.saved"));
  };

  const generateAIBio = async () => {
    setGeneratingBio(true);
    try {
      const res    = await fetch(`${API_URL}/ai/bio`, { method: "POST", headers: getHeaders(null) });
      const result = await res.json();
      // The month's plan allowance is used up: the upgrade prompt says so, and the bio is left as it is.
      if (bioPlan.report(result)) return;
      if (!res.ok) throw new Error(result.message || "AI unavailable");
      setBio({ bio: result.data?.bio || "" });
      showToast(t("bio.generated"), "info");
      bioPlan.refresh();
    } catch {
      // Fallback template. Like the AI bio it stands in for, this is profile content, so it is not translated.
      const fallback = `${basic.fullName || "I"} is a ${basic.jobTitle || "professional"}${basic.company ? ` at ${basic.company}` : ""}, focused on delivering impactful and high-quality outcomes.`;
      setBio({ bio: fallback });
      showToast(t("bio.fallback"), "info");
    } finally {
      setGeneratingBio(false);
    }
  };

  const initials = basic.fullName
    ? basic.fullName.split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase()
    : "ME";

  const nameInvalid = basicChecked && !basic.fullName.trim();
  const titleInvalid = basicChecked && !basic.jobTitle.trim();
  const bioBlocked = !basic.fullName || !basic.jobTitle;

  // Display only: which sections differ from what was last loaded or saved
  const dirty = {
    basic:   Boolean(selectedPhoto) || differs(basic, saved.basic),
    contact: differs(contact, saved.contact),
    social:  differs(social, saved.social),
    bio:     differs(bio, saved.bio),
  };
  // A section that is hidden by the profile type keeps its data but is not counted
  const extraDirty = {
    type:     extras.type !== savedExtras.type,
    ne:       !sameValue(extras.ne, savedExtras.ne),
    privacy:  !sameValue(extras.privacy, savedExtras.privacy),
    business: extras.type === "BUSINESS" && !sameValue(extras.business, savedExtras.business),
    student:  extras.type === "STUDENT" && !sameValue(extras.student, savedExtras.student),
  };
  const unsavedCount = [...Object.values(dirty), ...Object.values(extraDirty)].filter(Boolean).length;

  // Sections whose saved changes are in the draft, waiting to be published
  const draftKeys = Object.keys(draft || {});
  const pending = Object.fromEntries(
    Object.entries(SECTION_FIELDS).map(([section, fields]) => [section, fields.some(field => draftKeys.includes(field))]),
  );

  // Props shared by every extras section: its value, and what to do on edit and after a save
  const extraProps = (key) => ({
    value: extras[key],
    dirty: extraDirty[key],
    pending: pending[key],
    onChange: (value) => setExtras(s => ({ ...s, [key]: value })),
    onSaved: (value) => {
      setExtras(s => ({ ...s, [key]: value }));
      setSavedExtras(s => ({ ...s, [key]: value }));
    },
  });

  const savedValue = {
    photo:    hasSavedPhoto,
    fullName: saved.basic.fullName.trim(),
    jobTitle: saved.basic.jobTitle.trim(),
    company:  saved.basic.company.trim(),
    email:    saved.contact.email.trim(),
    phone:    saved.contact.phone.trim(),
    website:  saved.contact.website.trim(),
    address:  saved.contact.address.trim(),
    social:   Object.values(saved.social).some(v => v.trim()),
    bio:      saved.bio.bio.trim(),
  };
  const missing = DETAILS.filter(d => !savedValue[d.key]).map(d => ({ ...d, label: t(`details.field.${d.key}`) }));

  const goToField = (key) => {
    const el = document.getElementById(DETAILS.find(d => d.key === key)?.field);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.focus({ preventScroll: true });
  };

  const preview = (
    <PhonePreview
      profile={{
        full_name:    basic.fullName,
        job_title:    basic.jobTitle,
        company:      companyTeam || basic.company,
        bio:          bio.bio,
        phone:        contact.phone,
        public_email: contact.email,
        whatsapp:     contact.whatsapp,
        viber:        contact.viber,
        avatar_url:   profilePhoto,
        profile_type: extras.type,
        business:     extras.business,
      }}
      links={links}
      theme={theme}
      username={username || "you"}
      options={{ showAvatar: appearance.showAvatar, showBio: appearance.showBio }}
      verified={verifications.hasActive}
      openToWork={extras.type !== "BUSINESS" && (draft?.career ?? loadedProfile?.career)?.open_to_work === true}
    />
  );

  return (
    <AppShell title={t("workspace.title")}>
      <PageBody>
        <ProfileWorkspaceHeader
          description={t("details.description")}
          unsaved={unsavedCount > 0 ? t(unsavedCount === 1 ? "leave.details.one" : "leave.details.other", { count: unsavedCount }) : undefined}
        >
          {unsavedCount > 0 && (
            <Badge variant="outline" className="h-9 rounded-full px-3 tabular-nums">
              {t(unsavedCount === 1 ? "details.unsaved.one" : "details.unsaved.other", { count: unsavedCount })}
            </Badge>
          )}
          <Button type="button" variant="outline" className="h-9 rounded-full px-4 lg:hidden" onClick={() => setPreviewOpen(true)}>
            <Smartphone data-icon="inline-start" />
            {t("preview.button")}
          </Button>
          {username && (
            <Button asChild variant="outline" className="h-9 rounded-full px-4">
              <OwnProfileLink username={username}>
                {t("details.viewPublic")}
                <ExternalLink data-icon="inline-end" />
              </OwnProfileLink>
            </Button>
          )}
        </ProfileWorkspaceHeader>

        <TeamCardOffNotice membership={membership} />

        {loadError && (
          <Alert variant="destructive">
            <CircleAlert />
            <AlertTitle>{t("details.loadErrorTitle")}</AlertTitle>
            <AlertDescription>{t("details.loadErrorBody", { error: loadError })}</AlertDescription>
          </Alert>
        )}

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_23rem]">
          {/* Editor */}
          <div className="flex min-w-0 flex-col gap-6">
            <ProfileCompleteness score={completenessScore} missing={missing} total={DETAILS.length} onPick={goToField} />

            {/* Fills the form from a photo of the owner's own paper card. Nothing is saved until each section is. */}
            <ScanMyCard
              current={{
                fullName: basic.fullName, jobTitle: basic.jobTitle, company: basic.company,
                phone: contact.phone, email: contact.email, website: contact.website, address: contact.address,
                fullNameNe: extras.ne?.fullName, jobTitleNe: extras.ne?.jobTitle, companyNe: extras.ne?.company,
              }}
              locked={companyTeam ? ["company", "companyNe"] : []}
              onApply={(patch) => {
                if (Object.keys(patch.basic).length) setBasic((p) => ({ ...p, ...patch.basic }));
                if (Object.keys(patch.contact).length) setContact((p) => ({ ...p, ...patch.contact }));
                if (Object.keys(patch.ne).length) setExtras((p) => ({ ...p, ne: { ...p.ne, ...patch.ne } }));
              }}
            />

            {/* Photo and identity */}
            <EditorSection
              id="section-identity"
              title={t("identity.title")}
              dirty={dirty.basic}
              pending={pending.basic}
              saving={saving.basic}
              note={selectedPhoto ? t("identity.photoNote") : undefined}
              onSubmit={saveBasic}
            >
              <FieldGroup>
                <div className="flex items-center gap-4">
                  <Avatar className="size-20">
                    {profilePhoto && <AvatarImage src={profilePhoto} alt={t("identity.photoAlt")} />}
                    <AvatarFallback className="text-xl font-medium">{initials}</AvatarFallback>
                  </Avatar>
                  <div className="flex min-w-0 flex-col items-start gap-2">
                    <Button asChild variant="outline" className="h-9 cursor-pointer rounded-full px-4 focus-within:ring-3 focus-within:ring-ring/50">
                      <label>
                        <Camera data-icon="inline-start" />
                        {t(profilePhoto ? "identity.changePhoto" : "identity.addPhoto")}
                        <input id="dp-photo" type="file" accept={AVATAR_FILE.rule.accept} className="sr-only" onChange={handlePhotoUpload} />
                      </label>
                    </Button>
                    <p className="text-sm text-pretty text-muted-foreground">{t("identity.photoHelp")}</p>
                  </div>
                </div>

                <div className="grid gap-5 sm:grid-cols-2">
                  <Field data-invalid={nameInvalid || undefined}>
                    <FieldLabel htmlFor="dp-full-name">{t("identity.fullName")}</FieldLabel>
                    <Input
                      id="dp-full-name"
                      type="text"
                      className="h-10"
                      value={basic.fullName}
                      onChange={e => setBasic(p => ({ ...p, fullName: e.target.value.replace(/[^a-zA-Z\s.'-]/g, "") }))}
                      placeholder="Aarav Shrestha"
                      aria-invalid={nameInvalid || undefined}
                      required
                    />
                  </Field>
                  <Field data-invalid={titleInvalid || undefined}>
                    <FieldLabel htmlFor="dp-job-title">{t("identity.jobTitle")}</FieldLabel>
                    <Input
                      id="dp-job-title"
                      type="text"
                      className="h-10"
                      value={basic.jobTitle}
                      onChange={e => setBasic(p => ({ ...p, jobTitle: e.target.value }))}
                      placeholder="Backend Developer"
                      aria-invalid={titleInvalid || undefined}
                      required
                    />
                  </Field>
                  <Field className="sm:col-span-2">
                    <FieldLabel htmlFor="dp-company">{t("identity.company")}</FieldLabel>
                    {/* Locked by the team: its name is what the card shows. Their own text stays stored underneath. */}
                    <Input
                      id="dp-company"
                      type="text"
                      className="h-10"
                      value={companyTeam || basic.company}
                      onChange={e => setBasic(p => ({ ...p, company: e.target.value }))}
                      placeholder="QRCard Nepal"
                      readOnly={Boolean(companyTeam)}
                      aria-readonly={companyTeam ? true : undefined}
                    />
                    <TeamLockNote team={companyTeam} />
                  </Field>
                </div>
              </FieldGroup>
            </EditorSection>

            {/* Straight after the company it vouches for, not at the foot of the page. */}
            <VerificationsSection verifications={verifications} companyTeam={companyTeam} />

            <NepaliSection {...extraProps("ne")} />

            {/* Contact */}
            <EditorSection
              id="section-contact"
              title={t("contact.title")}
              dirty={dirty.contact}
              pending={pending.contact}
              saving={saving.contact}
              onSubmit={saveContact}
            >
              <FieldGroup className="grid gap-5 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="dp-email">{t("contact.email")}</FieldLabel>
                  <Input
                    id="dp-email"
                    type="email"
                    className="h-10"
                    value={contact.email}
                    onChange={e => setContact(p => ({ ...p, email: e.target.value }))}
                    placeholder="you@example.com"
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="dp-phone">{t("contact.phone")}</FieldLabel>
                  <Input
                    id="dp-phone"
                    type="tel"
                    className="h-10"
                    value={contact.phone}
                    onChange={e => setContact(p => ({ ...p, phone: e.target.value.replace(/\D/g, "") }))}
                    placeholder="9800000000"
                    maxLength="15"
                  />
                </Field>
                <MessengerField
                  id="dp-whatsapp"
                  label={t("contact.whatsapp")}
                  value={contact.whatsapp}
                  phone={contact.phone}
                  checked={contactChecked}
                  description={t("contact.whatsappHelp")}
                  onChange={(value) => setContact(p => ({ ...p, whatsapp: value }))}
                />
                <MessengerField
                  id="dp-viber"
                  label={t("contact.viber")}
                  value={contact.viber}
                  phone={contact.phone}
                  checked={contactChecked}
                  description={t("contact.viberHelp")}
                  onChange={(value) => setContact(p => ({ ...p, viber: value }))}
                />
                <Field>
                  <FieldLabel htmlFor="dp-website">{t("contact.website")}</FieldLabel>
                  <Input
                    id="dp-website"
                    type="text"
                    className="h-10"
                    value={contact.website}
                    onChange={e => setContact(p => ({ ...p, website: e.target.value }))}
                    onBlur={e => setContact(p => ({ ...p, website: normalizeUrl(e.target.value) }))}
                    placeholder="https://yoursite.com"
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="dp-address">{t("contact.address")}</FieldLabel>
                  <Input
                    id="dp-address"
                    type="text"
                    className="h-10"
                    value={contact.address}
                    onChange={e => setContact(p => ({ ...p, address: e.target.value }))}
                    placeholder="Kathmandu, Nepal"
                  />
                </Field>
              </FieldGroup>
            </EditorSection>

            <PrivacySection {...extraProps("privacy")} />

            {/* Social */}
            <EditorSection
              id="section-social"
              title={t("social.title")}
              dirty={dirty.social}
              pending={pending.social}
              saving={saving.social}
              onSubmit={saveSocial}
            >
              <FieldGroup className="grid gap-5 sm:grid-cols-2">
                {SOCIALS.map(({ key, label, icon: Icon, placeholder }) => (
                  <Field key={key}>
                    <FieldLabel htmlFor={`dp-${key}`}>{label}</FieldLabel>
                    <InputGroup className="h-10">
                      <InputGroupAddon>
                        <Icon />
                      </InputGroupAddon>
                      <InputGroupInput
                        id={`dp-${key}`}
                        type="text"
                        value={social[key]}
                        onChange={e => setSocial(p => ({ ...p, [key]: e.target.value }))}
                        onBlur={e => setSocial(p => ({ ...p, [key]: normalizeUrl(e.target.value) }))}
                        placeholder={placeholder}
                      />
                    </InputGroup>
                  </Field>
                ))}
              </FieldGroup>
            </EditorSection>

            {/* Bio */}
            <EditorSection
              id="section-bio"
              title={t("bio.title")}
              dirty={dirty.bio}
              pending={pending.bio}
              saving={saving.bio}
              onSubmit={saveBio}
            >
              <FieldGroup>
                <div className="flex flex-col gap-3 rounded-xl border bg-muted/40 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 flex-col gap-1 text-sm">
                    <div className="flex items-center gap-2">
                      <Badge>AI</Badge>
                      <span className="font-medium">{t("bio.writeForMe")}</span>
                    </div>
                    {bioBlocked ? (
                      <p className="text-destructive">{t("bio.blocked")}</p>
                    ) : (dirty.basic || pending.basic) && (
                      <p className="text-muted-foreground">{t("bio.unpublished")}</p>
                    )}
                    <PlanRemaining feature="ai_bio" />
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    className="h-9 shrink-0 rounded-full px-4"
                    onClick={generateAIBio}
                    disabled={generatingBio || bioBlocked}
                  >
                    {generatingBio ? <Spinner data-icon="inline-start" /> : <Sparkles data-icon="inline-start" />}
                    {t(generatingBio ? "bio.generating" : "bio.generate")}
                  </Button>
                </div>

                <Field>
                  <FieldLabel htmlFor="dp-bio">{t("bio.label")}</FieldLabel>
                  <Textarea
                    id="dp-bio"
                    rows="6"
                    className="min-h-36"
                    value={bio.bio}
                    onChange={e => setBio({ bio: e.target.value })}
                    placeholder={t("bio.placeholder")}
                    maxLength={500}
                  />
                  <FieldDescription className="flex items-center justify-end gap-3">
                    <span className="tabular-nums">{bio.bio.length} / 500</span>
                  </FieldDescription>
                </Field>
              </FieldGroup>
            </EditorSection>

            <ProfileTypeSection {...extraProps("type")} />

            {extras.type === "BUSINESS" && (
              <BusinessSection
                {...extraProps("business")}
                typeSaved={!extraDirty.type}
                paymentQrUrl={files.paymentQrUrl}
                onPaymentQrChange={(paymentQrUrl) => setFiles(f => ({ ...f, paymentQrUrl }))}
                brochureUrl={files.brochureUrl}
                onBrochureChange={(brochureUrl) => setFiles(f => ({ ...f, brochureUrl }))}
                hasWhatsapp={Boolean(saved.contact.whatsapp)}
              />
            )}
            {extras.type === "STUDENT" && (
              <StudentSection
                {...extraProps("student")}
                typeSaved={!extraDirty.type}
                cvUrl={files.cvUrl}
                onCvChange={(cvUrl) => setFiles(f => ({ ...f, cvUrl }))}
              />
            )}
            {/* Open to Work and who can get the CV: Personal and Student profiles */}
            {extras.type !== "BUSINESS" && (
              <CareerSection
                type={extras.type}
                typeSaved={!extraDirty.type}
                cvUrl={files.cvUrl}
                onCvChange={(cvUrl) => setFiles(f => ({ ...f, cvUrl }))}
              />
            )}
            {/* Never public: saved on its own, outside the draft */}
            <PrivateDetailsSection dateOfBirth={loadedProfile.date_of_birth} gender={loadedProfile.gender} />
          </div>

          {/* Live preview */}
          <Card className={cn(PANEL, "hidden lg:sticky lg:top-20 lg:flex")}>
            <CardHeader>
              <CardTitle className="text-base">{t("preview.title")}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              {preview}
            </CardContent>
          </Card>
        </div>
      </PageBody>

      <Sheet open={previewOpen} onOpenChange={setPreviewOpen}>
        <SheetContent side="bottom" className="max-h-[92svh] overflow-y-auto">
          <SheetHeader>
            <SheetTitle>{t("preview.title")}</SheetTitle>
            <SheetDescription className="sr-only">{t("preview.sheetDescription")}</SheetDescription>
          </SheetHeader>
          <div className="flex flex-col gap-5 px-4 pb-6">
            {preview}
          </div>
        </SheetContent>
      </Sheet>
    </AppShell>
  );
};

export default DigitalProfile;
