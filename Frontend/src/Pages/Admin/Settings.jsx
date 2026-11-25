import { useEffect, useState } from "react";
import { CircleAlert } from "lucide-react";
import { toast } from "sonner";
import { PasswordLastChanged, SignedInDevicesCard } from "@/components/app/account/session-security";
import { AdminNotificationsCard } from "@/components/app/admin/admin-notifications-card";
import { AdminTwoStepCard } from "@/components/app/admin/admin-two-step";
import { AppShell } from "@/components/app/app-shell";
import { PageBody, PageHeader, PANEL } from "@/components/app/page";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useTheme } from "@/hooks/use-theme";
import { replaceToken } from "@/lib/session";
import { API_URL, getHeaders } from "../../config/api";

const AdminSettings = () => {
  const [loading, setLoading]   = useState(true);
  // Why the saved profile could not be read. The form is then blank, not the admin's real details.
  const [loadError, setLoadError] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  // Profile fields
  const [profile, setProfile] = useState({
    adminName: "", email: "", phone: "", company: "",
  });

  // Password change
  const [passwords, setPasswords] = useState({
    currentPassword: "", newPassword: "", confirmPassword: "",
  });
  const [pwLoading, setPwLoading] = useState(false);
  // "Password last changed" after a change made on this page (otherwise the server's date).
  const [passwordChangedAt, setPasswordChangedAt] = useState(null);

  // Preferences. Dark mode lives in localStorage("theme") and on <html data-theme>.
  const { theme, toggle: toggleTheme } = useTheme();
  const [prefs, setPrefs] = useState({
    isPublic:   true,
  });

  useEffect(() => {
    (async () => {
      try {
        const res    = await fetch(`${API_URL}/profile`, { headers: getHeaders() });
        const result = await res.json();
        if (res.ok) {
          const p = result.data?.profile || result.data || {};
          setProfile({
            adminName: p.full_name    || "",
            email:     p.public_email || "",
            phone:     p.phone        || "",
            company:   p.company      || "",
          });
          setPrefs(prev => ({ ...prev, isPublic: p.is_public !== false }));
        } else {
          setLoadError(result.message || `Request failed (${res.status})`);
        }
      } catch (err) { setLoadError(err.message || "The server could not be reached."); }
      finally { setLoading(false); }
    })();
  }, []);

  const saveProfile = async (e) => {
    e.preventDefault();
    if (savingProfile) return;
    setSavingProfile(true);
    try {
      const res    = await fetch(`${API_URL}/profile`, {
        method: "PUT", headers: getHeaders(),
        body: JSON.stringify({
          full_name:    profile.adminName.trim(),
          public_email: profile.email.trim(),
          phone:        profile.phone.trim(),
          company:      profile.company.trim(),
        }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.message || "Failed to save profile");
      toast.success("Profile saved.");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSavingProfile(false);
    }
  };

  const savePassword = async (e) => {
    e.preventDefault();
    const { currentPassword, newPassword, confirmPassword } = passwords;
    if (!currentPassword || !newPassword || !confirmPassword) {
      toast.error("Fill all three password fields."); return;
    }
    if (newPassword.length < 8) {
      toast.error("New password must be at least 8 characters."); return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("New passwords do not match."); return;
    }
    try {
      setPwLoading(true);
      const res    = await fetch(`${API_URL}/auth/change-password`, {
        method: "POST", headers: getHeaders(),
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.message || "Failed to change password");
      // The server ended every session of the account and sent this device a new token.
      replaceToken(result.data?.token);
      setPasswordChangedAt(result.data?.password_changed_at || new Date().toISOString());
      setPasswords({ currentPassword: "", newPassword: "", confirmPassword: "" });
      toast.success("Password changed. Your other devices have been signed out; this device is still signed in.");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setPwLoading(false);
    }
  };

  const togglePublicProfile = async () => {
    const next = !prefs.isPublic;
    setPrefs(p => ({ ...p, isPublic: next }));
    try {
      const res = await fetch(`${API_URL}/profile`, {
        method: "PUT", headers: getHeaders(),
        body: JSON.stringify({ is_public: next }),
      });
      if (!res.ok) {
        setPrefs(p => ({ ...p, isPublic: !next }));
        toast.error("Failed to update profile visibility.");
      } else {
        toast.success(next ? "Admin profile is now public." : "Admin profile is now private.");
      }
    } catch {
      setPrefs(p => ({ ...p, isPublic: !next }));
      toast.error("Failed to update profile visibility.");
    }
  };

  return (
    <AppShell admin title="Settings">
      <PageBody>
        <PageHeader
          eyebrow="Admin"
          title="Settings"
          description="Manage your administrator profile, password, two-step verification, and alert preferences."
        />

        {loadError && (
          <Alert variant="destructive">
            <CircleAlert aria-hidden="true" />
            <AlertTitle>Your Profile Did Not Load</AlertTitle>
            <AlertDescription>
              <p>{loadError}</p>
              <p>The fields below are blank, not your saved details. Reload the page before saving.</p>
            </AlertDescription>
          </Alert>
        )}

        {loading ? (
          <SettingsSkeleton />
        ) : (
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
            {/* ── Profile + Password ── */}
            <div className="flex flex-col gap-4">
              <Card className={PANEL}>
                <CardHeader>
                  <CardTitle className="text-xl tracking-tight">Account Profile</CardTitle>
                </CardHeader>
                <form onSubmit={saveProfile} className="flex flex-col gap-(--card-spacing)">
                  <CardContent>
                    <FieldGroup className="grid gap-4 sm:grid-cols-2">
                      <Field>
                        <FieldLabel htmlFor="admin-name">Admin Name</FieldLabel>
                        <Input id="admin-name" type="text" className="h-10" value={profile.adminName}
                          onChange={e => setProfile(p => ({ ...p, adminName: e.target.value }))} required />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="admin-email">Public Email</FieldLabel>
                        <Input id="admin-email" type="email" className="h-10" value={profile.email}
                          onChange={e => setProfile(p => ({ ...p, email: e.target.value }))} />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="admin-phone">Phone Number</FieldLabel>
                        <Input id="admin-phone" type="tel" className="h-10" maxLength="15" value={profile.phone}
                          onChange={e => setProfile(p => ({ ...p, phone: e.target.value.replace(/\D/g, "") }))} />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="admin-company">Company / System Name</FieldLabel>
                        <Input id="admin-company" type="text" className="h-10" value={profile.company}
                          onChange={e => setProfile(p => ({ ...p, company: e.target.value }))} />
                      </Field>
                    </FieldGroup>
                  </CardContent>
                  <CardFooter>
                    <Button type="submit" className="h-10 rounded-full px-4" disabled={savingProfile || Boolean(loadError)}>
                      {savingProfile ? "Saving…" : "Save Profile"}
                    </Button>
                  </CardFooter>
                </form>
              </Card>

              {/* What the admin panel's bell tells this admin about; the bell's settings link opens it. */}
              <AdminNotificationsCard />

              <Card className={PANEL}>
                <CardHeader>
                  <CardTitle className="text-xl tracking-tight">Change Password</CardTitle>
                </CardHeader>
                <form onSubmit={savePassword} className="flex flex-col gap-(--card-spacing)">
                  <CardContent>
                    <FieldGroup className="grid gap-4 sm:grid-cols-2">
                      <Field>
                        <FieldLabel htmlFor="current-password">Current Password</FieldLabel>
                        <Input id="current-password" type="password" className="h-10" autoComplete="current-password"
                          value={passwords.currentPassword}
                          onChange={e => setPasswords(p => ({ ...p, currentPassword: e.target.value }))} />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="new-password">New Password</FieldLabel>
                        <Input id="new-password" type="password" className="h-10" autoComplete="new-password"
                          placeholder="Min. 8 characters"
                          value={passwords.newPassword}
                          onChange={e => setPasswords(p => ({ ...p, newPassword: e.target.value }))} />
                      </Field>
                      <Field className="sm:col-span-2">
                        <FieldLabel htmlFor="confirm-password">Confirm New Password</FieldLabel>
                        <Input id="confirm-password" type="password" className="h-10" autoComplete="new-password"
                          value={passwords.confirmPassword}
                          onChange={e => setPasswords(p => ({ ...p, confirmPassword: e.target.value }))} />
                      </Field>
                    </FieldGroup>
                  </CardContent>
                  <CardFooter className="flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <Button type="submit" className="h-10 rounded-full px-4" disabled={pwLoading}>
                      {pwLoading ? "Changing…" : "Change Password"}
                    </Button>
                    <PasswordLastChanged changedAt={passwordChangedAt} />
                  </CardFooter>
                </form>
              </Card>

              <SignedInDevicesCard />
              {/* Recommended for every administrator; required when REQUIRE_ADMIN_2FA is on. */}
              <AdminTwoStepCard />
            </div>

            {/* ── Appearance + Visibility ── */}
            <div className="flex flex-col gap-4">
              <Card className={PANEL}>
                <CardHeader>
                  <CardTitle className="text-xl tracking-tight">Appearance</CardTitle>
                </CardHeader>
                <CardContent>
                  <Field orientation="horizontal">
                    <FieldContent>
                      <FieldLabel htmlFor="dark-mode">Dark Mode</FieldLabel>
                    </FieldContent>
                    <Switch id="dark-mode" checked={theme === "dark"} onCheckedChange={toggleTheme} />
                  </Field>
                </CardContent>
              </Card>

              <Card className={PANEL}>
                <CardHeader>
                  <CardTitle className="text-xl tracking-tight">Profile Visibility</CardTitle>
                </CardHeader>
                <CardContent>
                  <Field orientation="horizontal">
                    <FieldContent>
                      <FieldLabel htmlFor="public-profile">Public Profile</FieldLabel>
                      <FieldDescription>Allow others to view your admin profile page.</FieldDescription>
                    </FieldContent>
                    <Switch id="public-profile" checked={prefs.isPublic} onCheckedChange={togglePublicProfile} />
                  </Field>
                </CardContent>
              </Card>
            </div>
          </div>
        )}
      </PageBody>
    </AppShell>
  );
};

function SettingsSkeleton() {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]" role="status" aria-label="Loading settings">
      <div className="flex flex-col gap-4">
        <Skeleton className="h-72 rounded-3xl" />
        <Skeleton className="h-72 rounded-3xl" />
      </div>
      <div className="flex flex-col gap-4">
        <Skeleton className="h-32 rounded-3xl" />
        <Skeleton className="h-32 rounded-3xl" />
      </div>
    </div>
  );
}

export default AdminSettings;
