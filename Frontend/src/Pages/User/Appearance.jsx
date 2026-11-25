import { useId } from "react";
import { Lock, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { AccentPicker } from "@/components/app/appearance/accent-picker";
import { accentKey, contrast } from "@/components/app/appearance/colour";
import { ThemeCard } from "@/components/app/appearance/theme-card";
import { AppShell } from "@/components/app/app-shell";
import { PreviewButton, PreviewColumn } from "@/components/app/links/profile-preview";
import { useProfilePreview } from "@/components/app/links/use-profile-preview";
import { PageBody, PANEL } from "@/components/app/page";
import { ProfileWorkspaceHeader } from "@/components/app/profile/profile-workspace";
import { TeamCardOffNotice } from "@/components/app/teams/team-notice";
import { lockedByTeam, useTeamMembership } from "@/components/app/teams/use-team-membership";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldSeparator, FieldTitle } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { THEMES } from "@/data/sample";
import { useDraft } from "@/data/draft-store";
import { useAppearance, useLinks } from "@/data/store";
import { resolveTheme } from "@/data/theme";
import { useProfileText } from "@/i18n/use-profile-text";
import { useTeamsText } from "@/i18n/use-teams-text";

/* Each style's name is the dictionary key "appearance.style.<value>", with ".hint" and ".word" (the name inside a sentence) beside it. */
const BUTTON_STYLES = ["filled", "outline", "soft"];

const Appearance = () => {
  const id = useId();
  const { t, tOr } = useProfileText();
  // Live look with the unpublished draft on top. Setting it saves to the draft, never to the live page.
  const [appearance, setAppearance] = useAppearance();
  const [links] = useLinks();
  const { effective } = useDraft();
  const { profile: liveProfile, loading, username } = useProfilePreview();
  // The preview shows drafted details too, so it matches what Publish will put live.
  const profile = effective || liveProfile;

  // A team that locks the theme decides the theme, accent and button style; the member keeps the show/hide switches.
  const { membership } = useTeamMembership();
  const { t: teamText } = useTeamsText();
  const themeTeam = lockedByTeam(membership, "theme");
  const look = themeTeam
    ? { ...appearance, themeId: membership.team.theme_id, accent: membership.team.brand_color, button: null }
    : appearance;

  const base = THEMES.find((theme) => theme.id === look?.themeId) || THEMES[0];
  const theme = resolveTheme(look);
  const showAvatar = appearance?.showAvatar !== false;
  const showBio = appearance?.showBio !== false;
  const customised = Boolean(appearance?.accent || appearance?.button) || !showAvatar || !showBio;
  const lowContrast = contrast(theme.accent, theme.background) < 1.6;
  // Theme and accent names as shown in the chosen language
  const themeName = (item) => tOr(`theme.${item.id}`, item.name);
  const accentLabel = (hex) => tOr(accentKey(hex), hex);
  const baseName = themeName(base);

  const preview = { profile, loading, username, links, theme, options: { showAvatar, showBio } };

  const save = (next) =>
    Promise.resolve(setAppearance(next)).catch(() => toast.error(t("appearance.saveFailed")));

  const update = (patch) => save({ ...appearance, ...patch });

  function chooseTheme(next) {
    if (next.id === base.id) return;
    update({ themeId: next.id });
    toast.success(t("appearance.themeSet", { theme: themeName(next) }), { id: "appearance-theme" });
  }

  function chooseAccent(hex) {
    if ((hex || null) === (appearance?.accent || null)) return;
    update({ accent: hex });
    toast.success(hex ? t("appearance.accentSet", { accent: accentLabel(hex) }) : t("appearance.accentDefault", { theme: baseName }), { id: "appearance-accent" });
  }

  function chooseButton(value) {
    if (!value || value === theme.button) return;
    update({ button: value });
    toast.success(t("appearance.buttonSet", { style: t(`appearance.style.${value}`) }), { id: "appearance-button" });
  }

  function reset() {
    const before = appearance;
    const next = { themeId: base.id, accent: null, button: null, showAvatar: true, showBio: true };
    save(next);
    toast.success(t("appearance.resetDone", { theme: baseName }), {
      id: "appearance-reset",
      action: {
        label: t("appearance.undo"),
        onClick: () => { save(before); },
      },
    });
  }

  return (
    <AppShell title={t("workspace.title")}>
      <PageBody>
        <ProfileWorkspaceHeader description={t("appearance.description")}>
          <PreviewButton preview={preview} />
          <Button variant="outline" className="h-9 rounded-full px-4" onClick={reset} disabled={!customised || Boolean(themeTeam)}>
            <RotateCcw data-icon="inline-start" />
            {t("appearance.reset")}
          </Button>
        </ProfileWorkspaceHeader>

        <TeamCardOffNotice membership={membership} />

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_21rem] xl:gap-10">
          <div className="flex min-w-0 flex-col gap-6">

            {themeTeam && (
              <Alert>
                <Lock />
                <AlertTitle>{teamText("notice.themeLockedTitle", { team: themeTeam })}</AlertTitle>
                <AlertDescription>{teamText("notice.themeLockedBody", { team: themeTeam })}</AlertDescription>
              </Alert>
            )}

            <Card className={PANEL}>
              <CardHeader>
                <CardTitle className="text-base">{t("appearance.themeTitle")}</CardTitle>
              </CardHeader>
              <CardContent>
                <div role="group" aria-label={t("appearance.themeTitle")} inert={Boolean(themeTeam)} className={`grid grid-cols-2 gap-3 sm:grid-cols-3${themeTeam ? " opacity-60" : ""}`}>
                  {THEMES.map((item) => (
                    <ThemeCard key={item.id} theme={item} selected={item.id === base.id} onSelect={chooseTheme} />
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card className={PANEL}>
              <CardHeader>
                <CardTitle className="text-base">{t("appearance.colourTitle")}</CardTitle>
              </CardHeader>
              <CardContent inert={Boolean(themeTeam)} className={themeTeam ? "opacity-60" : undefined}>
                <FieldGroup>
                  <Field>
                    <FieldTitle id={`${id}-accent`}>{t("appearance.accent")}</FieldTitle>
                    <AccentPicker
                      labelledBy={`${id}-accent`}
                      value={look?.accent || null}
                      themeAccent={base.accent}
                      themeName={baseName}
                      onChange={chooseAccent}
                    />
                    {lowContrast && (
                      <FieldDescription>
                        {t("appearance.accentLowContrast", { accent: accentLabel(theme.accent), theme: baseName })}
                      </FieldDescription>
                    )}
                  </Field>

                  <FieldSeparator />

                  <Field>
                    <FieldTitle id={`${id}-button`}>{t("appearance.buttonStyle")}</FieldTitle>
                    <ToggleGroup
                      type="single"
                      variant="outline"
                      value={theme.button}
                      onValueChange={chooseButton}
                      aria-labelledby={`${id}-button`}
                      className="w-full sm:w-fit"
                    >
                      {BUTTON_STYLES.map((style) => (
                        <ToggleGroupItem key={style} value={style} className="flex-1 px-4 data-[state=on]:border-foreground/40 sm:flex-none">
                          {t(`appearance.style.${style}`)}
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                  </Field>
                </FieldGroup>
              </CardContent>
            </Card>

            <Card className={PANEL}>
              <CardHeader>
                <CardTitle className="text-base">{t("appearance.contentTitle")}</CardTitle>
              </CardHeader>
              <CardContent>
                <FieldGroup>
                  <Field orientation="horizontal">
                    <FieldContent>
                      <FieldLabel htmlFor={`${id}-photo`}>{t("appearance.showPhoto")}</FieldLabel>
                    </FieldContent>
                    <Switch
                      id={`${id}-photo`}
                      checked={showAvatar}
                      onCheckedChange={(checked) => {
                        update({ showAvatar: checked });
                        toast.success(t(checked ? "appearance.photoShown" : "appearance.photoHidden"), { id: "appearance-photo" });
                      }}
                    />
                  </Field>
                  <FieldSeparator />
                  <Field orientation="horizontal">
                    <FieldContent>
                      <FieldLabel htmlFor={`${id}-bio`}>{t("appearance.showBio")}</FieldLabel>
                      {!loading && profile && !profile.bio && (
                        <FieldDescription>{t("appearance.noBio")}</FieldDescription>
                      )}
                    </FieldContent>
                    <Switch
                      id={`${id}-bio`}
                      checked={showBio}
                      onCheckedChange={(checked) => {
                        update({ showBio: checked });
                        toast.success(t(checked ? "appearance.bioShown" : "appearance.bioHidden"), { id: "appearance-bio" });
                      }}
                    />
                  </Field>
                </FieldGroup>
              </CardContent>
            </Card>
          </div>

          <PreviewColumn preview={preview} />
        </div>
      </PageBody>
    </AppShell>
  );
};

export default Appearance;
