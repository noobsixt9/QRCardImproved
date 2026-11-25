import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, Bell, CircleAlert, Eye, KeyRound, Palette, Trash2, TriangleAlert, UserRound } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { PageBody, PageHeader, PANEL } from "@/components/app/page";
import { SettingList, SettingRow } from "@/components/app/account/setting-row";
import { useMediaQuery } from "@/components/app/account/use-media-query";
import { PasswordLastChanged, SignedInDevicesCard } from "@/components/app/account/session-security";
import { EmailPreferencesCard } from "@/components/app/notifications/email-preferences-card";
import { ReferEarnCard } from "@/components/app/rewards/refer-earn-card";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useTheme } from "@/hooks/use-theme";
import { useSessionText } from "@/i18n/use-session-text";
import { usePhoneText } from "@/i18n/use-phone-text";
import { MobileNumberRow } from "@/components/app/auth/phone-settings-row";
import { DownloadDataCard } from "@/components/app/security/download-data-card";
import { EmailChangeRow } from "@/components/app/security/email-change-row";
import { TwoStepCard } from "@/components/app/security/two-step-card";
import { UsernameRow } from "@/components/app/security/username-row";
import { replaceToken, signOut } from "@/lib/session";
import { cn } from "@/lib/utils";
import { API_URL, getHeaders } from "../../config/api";
import { invalidate, CACHE } from "../../utils/cache";

const SECTIONS = [
  { key: "account",       label: "Account",       icon: UserRound },
  { key: "security",      label: "Security",      icon: KeyRound },
  { key: "privacy",       label: "Privacy",       icon: Eye },
  { key: "notifications", label: "Notifications", icon: Bell },
  { key: "appearance",    label: "Appearance",    icon: Palette },
  { key: "danger",        label: "Danger Zone",   icon: TriangleAlert },
];

const Settings = () => {

  // Read-only identity from localStorage
  const [storedUser] = useState(() => {
    try {
      const u = JSON.parse(localStorage.getItem("user") || "null");
      if (u) return { username: u.username || "", email: u.email || "" };
    } catch { /* unreadable entry: fall through to blanks */ }
    return { username: "", email: "" };
  });

  // Password change
  const [passwords, setPasswords] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });

  const [preferences, setPreferences] = useState(() => ({
    publicProfile: true,
    leadCapture: true,
  }));

  // Display only
  const [section, setSection] = useState("account");
  // Other pages can link straight to a section: /settings?section=notifications
  const [params, setParams] = useSearchParams();
  const linkedSection = SECTIONS.some((s) => s.key === params.get("section")) ? params.get("section") : null;
  const changeSection = (value) => {
    setSection(value);
    if (params.has("section")) setParams({}, { replace: true });
  };
  const [visibility, setVisibility] = useState("loading"); // loading | ready | error
  // Side list on wide screens, a scrolling row of tabs below that
  const vertical = useMediaQuery("(min-width: 1024px)");

  // Dark mode lives in the shared theme hook: localStorage("theme") + <html data-theme>
  const { theme, toggle: toggleTheme } = useTheme();
  // Set once the form is submitted with a password problem
  const [passwordChecked, setPasswordChecked] = useState(false);
  // "Password last changed" after a change made on this page (otherwise the server's date).
  const [passwordChangedAt, setPasswordChangedAt] = useState(null);
  const sessionText = useSessionText();
  const phoneText = usePhoneText();

  const [loading, setLoading]       = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState({ mode: "password", value: "", error: "" });
  const [deleting, setDeleting] = useState(false);

  // Load user identity + current is_public from the API
  useEffect(() => {
    // Fetch current profile to get is_public value
    (async () => {
      try {
        const res = await fetch(`${API_URL}/profile`, { headers: getHeaders() });
        if (res.ok) {
          const result = await res.json();
          const profile = result.data?.profile || result.data || {};
          setPreferences(p => ({
            ...p,
            publicProfile: profile.is_public !== false, // default true
            leadCapture: profile.lead_capture_enabled !== false,
          }));
          setVisibility("ready");
        } else {
          setVisibility("error");
        }
      } catch { setVisibility("error"); /* keep the default */ }
    })();
  }, []);

  const togglePreference = async (key) => {
    const newVal = !preferences[key];
    setPreferences((p) => ({ ...p, [key]: newVal }));

    // Immediately persist publicProfile / leadCapture to the backend
    if (key === "publicProfile" || key === "leadCapture") {
      const body = key === "publicProfile" ? { is_public: newVal } : { lead_capture_enabled: newVal };
      try {
        const res = await fetch(`${API_URL}/profile`, {
          method: "PUT",
          headers: getHeaders(),
          body: JSON.stringify(body),
        });
        const result = await res.json();
        if (!res.ok) {
          setPreferences((p) => ({ ...p, [key]: !newVal }));
          toast.error(result.message || "Failed to update privacy setting.");
          return;
        }
        invalidate(CACHE.PROFILE);
        toast.success(
          key === "publicProfile"
            ? (newVal ? "Profile is now public." : "Profile is now private.")
            : (newVal ? "Contact exchange enabled on your profile." : "Contact exchange hidden on your profile."),
        );
      } catch {
        setPreferences((p) => ({ ...p, [key]: !newVal }));
        toast.error("Network error. Could not update privacy setting.");
      }
    }
  };

  const handlePasswordChange = (e) => {
    const { name, value } = e.target;
    setPasswords((p) => ({ ...p, [name]: value }));
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();

    const { currentPassword, newPassword, confirmPassword } = passwords;
    const anyPasswordField = currentPassword || newPassword || confirmPassword;

    setPasswordChecked(Boolean(anyPasswordField));
    if (anyPasswordField) {
      if (!currentPassword || !newPassword || !confirmPassword) {
        toast.error("Please fill all three password fields.");
        return;
      }
      if (newPassword.length < 8) {
        toast.error("New password must be at least 8 characters.");
        return;
      }
      if (newPassword !== confirmPassword) {
        toast.error("New password and confirm password do not match.");
        return;
      }

      // Call the backend change-password endpoint
      try {
        setLoading(true);
        const res = await fetch(`${API_URL}/auth/change-password`, {
          method: "POST",
          headers: getHeaders(),
          body: JSON.stringify({ currentPassword, newPassword }),
        });
        const result = await res.json();
        if (!res.ok) throw new Error(result.message || "Failed to change password.");
        // The server ended every session of the account and sent this device a new token.
        replaceToken(result.data?.token);
        setPasswordChangedAt(result.data?.password_changed_at || new Date().toISOString());
        setPasswords({ currentPassword: "", newPassword: "", confirmPassword: "" });
        setPasswordChecked(false);
        toast.success(sessionText.t("password.changedOthersSignedOut"), sessionText.toastOptions);
      } catch (err) {
        toast.error(err.message);
      } finally {
        setLoading(false);
      }
      return;
    }

    // Persist is_public to backend
    try {
      setLoading(true);
      const res = await fetch(`${API_URL}/profile`, {
        method: "PUT",
        headers: getHeaders(),
        body: JSON.stringify({ is_public: preferences.publicProfile }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.message || "Failed to save preferences.");
      invalidate(CACHE.PROFILE);
      toast.success("Preferences saved.");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  const openDeleteModal = (open) => {
    setShowDeleteModal(open);
    setDeleteConfirm((c) => ({ ...c, value: "", error: "" }));
  };

  // The server decides what proves it is you: the current password, or for an account
  // that only signs in with Google, the username typed out.
  const handleConfirmDelete = async (e) => {
    e.preventDefault();
    const value = deleteConfirm.value;
    if (!value.trim()) {
      setDeleteConfirm((c) => ({ ...c, error: c.mode === "username" ? "Type your username to continue." : "Enter your current password to continue." }));
      return;
    }
    try {
      setDeleting(true);
      const res = await fetch(`${API_URL}/auth/delete-account`, {
        method: "DELETE",
        headers: getHeaders(),
        body: JSON.stringify(deleteConfirm.mode === "username" ? { username: value.trim() } : { password: value }),
      });
      if (res.ok) {
        // Nothing of the deleted account stays in this browser, in storage or in memory.
        localStorage.clear();
        signOut();
        return;
      }
      const r = await res.json().catch(() => ({}));
      if (r.code === "USERNAME_REQUIRED" && deleteConfirm.mode !== "username") {
        setDeleteConfirm({ mode: "username", value: "", error: "" });
      } else {
        setDeleteConfirm((c) => ({ ...c, error: r.message || "Account deletion is not available right now." }));
      }
    } catch {
      setDeleteConfirm((c) => ({ ...c, error: "Account deletion is not available right now." }));
    } finally {
      setDeleting(false);
    }
  };

  const { currentPassword, newPassword, confirmPassword } = passwords;
  const showPasswordErrors = passwordChecked && Boolean(currentPassword || newPassword || confirmPassword);
  const currentInvalid = showPasswordErrors && !currentPassword;
  const newInvalid = showPasswordErrors && newPassword.length < 8;
  const confirmInvalid = showPasswordErrors && (!confirmPassword || newPassword !== confirmPassword);

  const anyPassword = Boolean(currentPassword || newPassword || confirmPassword);
  // Under the delete field: the error, or for an account without a password what to type.
  const deleteHelp = deleteConfirm.error
    || (deleteConfirm.mode === "username" ? (storedUser.email ? "Type your username to confirm." : phoneText.t("delete.usernameHelp")) : "");

  return (
    <AppShell title="Settings">
      <PageBody>
        <PageHeader title="Settings" description="Manage your account details, security, profile visibility, and notifications." />

        {/* One form, as before: every Save button submits it, and it changes the password when the password fields are filled, otherwise it saves profile visibility. */}
        <form onSubmit={handleSaveSettings}>
          <Tabs
            value={linkedSection || section}
            onValueChange={changeSection}
            orientation={vertical ? "vertical" : "horizontal"}
            className={vertical ? "items-start gap-8" : "gap-4"}
          >
            <div className={vertical ? "sticky top-20 w-52 shrink-0" : "-mx-4 overflow-x-auto px-4 [scrollbar-width:none]"}>
              <TabsList
                aria-label="Settings sections"
                className={vertical ? "w-full items-stretch gap-1 bg-transparent p-0" : "w-max group-data-horizontal/tabs:h-10"}
              >
                {SECTIONS.map(({ key, label, icon: Icon }) => (
                  <TabsTrigger
                    key={key}
                    value={key}
                    className={vertical ? "h-9 flex-none gap-2.5 px-3 has-data-[icon=inline-start]:pl-3 data-active:bg-muted group-data-[variant=default]/tabs-list:data-active:shadow-none" : "flex-none px-3 has-data-[icon=inline-start]:pl-2.5"}
                  >
                    <Icon data-icon="inline-start" />
                    {label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>

            {/* Account */}
            <TabsContent value="account" className="flex min-w-0 flex-col gap-6">
              <Card className={PANEL}>
                <CardHeader>
                  <CardTitle className="text-base">Account</CardTitle>
                </CardHeader>
                <CardContent>
                  <SettingList>
                    {/* A username is permanent. Changing the email asks for the password (and the code with two-step sign-in): components/app/security. */}
                    <UsernameRow username={storedUser.username} />
                    <EmailChangeRow email={storedUser.email} />
                    <MobileNumberRow />
                    <SettingRow title="Profile Details">
                      <Button asChild variant="outline" className="h-9 rounded-full px-4">
                        <Link to="/digital-profile">
                          Edit Profile
                          <ArrowRight data-icon="inline-end" />
                        </Link>
                      </Button>
                    </SettingRow>
                  </SettingList>
                </CardContent>
              </Card>
              <ReferEarnCard />
            </TabsContent>

            {/* Security */}
            <TabsContent value="security" className="flex min-w-0 flex-col gap-6">
              <Card className={PANEL}>
                <CardHeader>
                  <CardTitle className="text-base">Password</CardTitle>
                </CardHeader>
                <CardContent>
                  <FieldGroup className="max-w-md">
                    <Field data-invalid={currentInvalid || undefined}>
                      <FieldLabel htmlFor="current-password">Current Password</FieldLabel>
                      <Input
                        id="current-password"
                        type="password"
                        name="currentPassword"
                        className="h-10"
                        value={currentPassword}
                        onChange={handlePasswordChange}
                        placeholder="Enter current password"
                        autoComplete="current-password"
                        aria-invalid={currentInvalid || undefined}
                      />
                    </Field>
                    <Field data-invalid={newInvalid || undefined}>
                      <FieldLabel htmlFor="new-password">New Password</FieldLabel>
                      <Input
                        id="new-password"
                        type="password"
                        name="newPassword"
                        className="h-10"
                        value={newPassword}
                        onChange={handlePasswordChange}
                        placeholder="Min. 8 characters"
                        autoComplete="new-password"
                        aria-invalid={newInvalid || undefined}
                      />
                    </Field>
                    <Field data-invalid={confirmInvalid || undefined}>
                      <FieldLabel htmlFor="confirm-password">Confirm New Password</FieldLabel>
                      <Input
                        id="confirm-password"
                        type="password"
                        name="confirmPassword"
                        className="h-10"
                        value={confirmPassword}
                        onChange={handlePasswordChange}
                        placeholder="Repeat new password"
                        autoComplete="new-password"
                        aria-invalid={confirmInvalid || undefined}
                      />
                    </Field>
                  </FieldGroup>
                </CardContent>
                <CardFooter className="flex-col items-start justify-between gap-3 border-t border-border/60 sm:flex-row sm:items-center">
                  <PasswordLastChanged changedAt={passwordChangedAt} />
                  <Button type="submit" className="h-9 shrink-0 rounded-full px-4" disabled={loading || !anyPassword}>
                    {loading && <Spinner data-icon="inline-start" />}
                    {loading ? "Saving…" : "Update Password"}
                  </Button>
                </CardFooter>
              </Card>
              <TwoStepCard account={storedUser.email || storedUser.username} />
              <SignedInDevicesCard />
            </TabsContent>

            {/* Privacy */}
            <TabsContent value="privacy" className="flex min-w-0 flex-col gap-6">
              <Card className={PANEL}>
                <CardHeader>
                  <CardTitle className="text-base">Profile Visibility</CardTitle>
                </CardHeader>
                <CardContent>
                  <SettingList>
                    <SettingRow
                      title="Public Profile"
                      htmlFor="s-public-profile"
                      badge={visibility === "loading" ? null : <Badge variant={preferences.publicProfile ? "secondary" : "outline"}>{preferences.publicProfile ? "Public" : "Private"}</Badge>}
                      description="Anyone with your link or QR can view it."
                    >
                      {visibility === "loading" ? (
                        <Skeleton className="h-5 w-9 rounded-full" />
                      ) : (
                        <Switch
                          id="s-public-profile"
                          checked={preferences.publicProfile}
                          onCheckedChange={() => togglePreference("publicProfile")}
                        />
                      )}
                    </SettingRow>
                    <SettingRow
                      title="Allow Contact Exchange"
                      htmlFor="s-lead-capture"
                      badge={visibility === "loading" ? null : <Badge variant={preferences.leadCapture ? "secondary" : "outline"}>{preferences.leadCapture ? "Enabled" : "Off"}</Badge>}
                      description="Let visitors send you their details."
                    >
                      {visibility === "loading" ? (
                        <Skeleton className="h-5 w-9 rounded-full" />
                      ) : (
                        <Switch
                          id="s-lead-capture"
                          checked={preferences.leadCapture}
                          onCheckedChange={() => togglePreference("leadCapture")}
                        />
                      )}
                    </SettingRow>
                  </SettingList>
                  {visibility === "error" && (
                    <p className="mt-4 flex items-start gap-2 text-sm text-destructive">
                      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                      The current setting could not be loaded, so the switch shows the default. Reload to see your saved value.
                    </p>
                  )}
                </CardContent>
              </Card>
              <DownloadDataCard />
            </TabsContent>

            {/* Notifications */}
            <TabsContent value="notifications" className="flex min-w-0 flex-col gap-6">
              <EmailPreferencesCard />
            </TabsContent>

            {/* Appearance */}
            <TabsContent value="appearance" className="flex min-w-0 flex-col gap-6">
              <Card className={PANEL}>
                <CardHeader>
                  <CardTitle className="text-base">Appearance</CardTitle>
                </CardHeader>
                <CardContent>
                  <SettingList>
                    <SettingRow title="Dark Mode" htmlFor="s-dark-mode">
                      <Switch id="s-dark-mode" checked={theme === "dark"} onCheckedChange={toggleTheme} />
                    </SettingRow>
                    <SettingRow title="Public Profile Theme">
                      <Button asChild variant="outline" className="h-9 rounded-full px-4">
                        <Link to="/appearance">
                          Open Appearance
                          <ArrowRight data-icon="inline-end" />
                        </Link>
                      </Button>
                    </SettingRow>
                  </SettingList>
                </CardContent>
              </Card>
            </TabsContent>

            {/* Danger zone */}
            <TabsContent value="danger" className="flex min-w-0 flex-col gap-6">
              <Card className={cn(PANEL, "ring-destructive/30")}>
                <CardHeader>
                  <CardTitle className="text-base text-destructive">Danger Zone</CardTitle>
                </CardHeader>
                <CardContent>
                  <SettingList>
                    <SettingRow
                      title="Delete Account"
                      description="Permanently removes your profile, QR codes, designs and orders, and signs you out."
                    >
                      <Button type="button" variant="destructive" className="h-9 rounded-full px-4" onClick={() => openDeleteModal(true)}>
                        <Trash2 data-icon="inline-start" />
                        Delete Account
                      </Button>
                    </SettingRow>
                  </SettingList>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </form>
      </PageBody>

      <AlertDialog open={showDeleteModal} onOpenChange={(open) => { if (!deleting) openDeleteModal(open); }}>
        <AlertDialogContent className="font-sans">
          <form onSubmit={handleConfirmDelete} className="flex flex-col gap-4" noValidate>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete Account</AlertDialogTitle>
              <AlertDialogDescription>
                This will permanently delete your profile, QR codes, card designs and all orders. This action cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <Field data-invalid={deleteConfirm.error ? true : undefined}>
              <FieldLabel htmlFor="delete-confirm">
                {deleteConfirm.mode === "username" ? "Your Username" : "Current Password"}
              </FieldLabel>
              <Input
                key={deleteConfirm.mode}
                id="delete-confirm"
                type={deleteConfirm.mode === "username" ? "text" : "password"}
                autoComplete={deleteConfirm.mode === "username" ? "off" : "current-password"}
                className="h-10"
                autoFocus
                value={deleteConfirm.value}
                aria-invalid={deleteConfirm.error ? true : undefined}
                aria-describedby={deleteHelp ? "delete-confirm-help" : undefined}
                onChange={(e) => setDeleteConfirm((c) => ({ ...c, value: e.target.value, error: "" }))}
              />
              {deleteHelp && (
                <FieldDescription id="delete-confirm-help" className={deleteConfirm.error ? "text-destructive" : undefined}>
                  {deleteHelp}
                </FieldDescription>
              )}
            </Field>
            <AlertDialogFooter>
              <AlertDialogCancel type="button" disabled={deleting}>Cancel</AlertDialogCancel>
              <Button type="submit" variant="destructive" disabled={deleting || !deleteConfirm.value.trim()}>
                {deleting && <Spinner data-icon="inline-start" />}
                Delete Account
              </Button>
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>

    </AppShell>
  );
};

export default Settings;
