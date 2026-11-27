import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Armchair, Check, IdCard, Link2, Mail, Nfc, QrCode, Send, Smartphone, Store, Video } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { useProfilePreview } from "@/components/app/links/use-profile-preview";
import { PageBody, PageHeader } from "@/components/app/page";
import { PlanFeatureGate } from "@/components/app/plans/plan-feature-gate";
import { CounterStandTab } from "@/components/app/share/counter-stand-tab";
import { DeviceTab } from "@/components/app/share/device-tab";
import { EmailSignatureTab } from "@/components/app/share/email-signature-tab";
import { EventBadgesTab } from "@/components/app/share/event-badges-tab";
import { LockScreenTab } from "@/components/app/share/lock-screen-tab";
import { MeetingBackgroundTab } from "@/components/app/share/meeting-background-tab";
import { QrCodesTab } from "@/components/app/share/qr-codes-tab";
import { ShareLinksTab } from "@/components/app/share/share-links-tab";
import { DEFAULT_DESIGN } from "@/components/app/share/qr-design";
import { sharePerson } from "@/components/app/share/share-person";
import { TableQrTab } from "@/components/app/share/table-qr-tab";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCommonText } from "@/i18n/use-common-text";
import { useCardsText } from "@/i18n/use-cards-text";
import { useShareText } from "@/i18n/use-share-text";

/* The tabs in order. The id is what `?tab=` holds in the address; the name is `tab.<id>` in the share text. */
const TABS = [
  { id: "codes", icon: QrCode },
  { id: "stand", icon: Store },
  { id: "tables", icon: Armchair },
  { id: "lock", icon: Smartphone },
  { id: "share", icon: Send },
  { id: "signature", icon: Mail },
  { id: "meeting", icon: Video },
  { id: "badges", icon: IdCard },
  // Write an NFC tag, install the app, keep the card for offline use. Its name is in the `cards` text.
  { id: "device", icon: Nfc, cardsText: "share.tab" },
];

const QRCodes = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { profile, username } = useProfilePreview();
  const [copied, setCopied] = useState(false);
  const { t } = useShareText();
  const { t: tc } = useCommonText();
  const { t: tCards } = useCardsText();

  useEffect(() => {
    if (!localStorage.getItem("user")) navigate("/login");
  }, [navigate]);

  const requested = searchParams.get("tab");
  const tab = TABS.some((item) => item.id === requested) ? requested : "codes";
  const setTab = (next) => {
    setSearchParams(next === "codes" ? {} : { tab: next }, { replace: true });
  };

  const person = sharePerson(profile, username);
  // The account's saved QR style, shared by every surface that draws the code. Null (the plain
  // code) until a style has been set on the QR Codes tab.
  const design = profile?.qr_design ? { ...DEFAULT_DESIGN, ...profile.qr_design } : null;

  const handleCopyLink = () => {
    if (!username) return;
    navigator.clipboard.writeText(person.profileUrl).then(() => {
      setCopied(true);
      toast.success(t("page.toast.linkCopied"));
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => toast.error(t("page.toast.linkCopyFailed")));
  };

  return (
    <AppShell title={t("page.title")}>
      <PageBody>
        <PageHeader
          title={t("page.title")}
          description={t("page.description")}
        >
          <Button type="button" variant="secondary" className="h-9 rounded-full px-4" onClick={handleCopyLink}>
            {copied ? <Check data-icon="inline-start" /> : <Link2 data-icon="inline-start" />}
            {copied ? tc("action.copied") : t("page.copyProfileLink")}
          </Button>
        </PageHeader>

        <Tabs value={tab} onValueChange={setTab} className="gap-6">
          <TabsList className="h-auto w-full flex-wrap justify-start sm:w-fit">
            {TABS.map((item) => (
              <TabsTrigger key={item.id} value={item.id} className="gap-2">
                <item.icon className="size-4" aria-hidden="true" />
                {item.cardsText ? tCards(item.cardsText) : t(`tab.${item.id}`)}
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value="codes">
            <QrCodesTab profileUrl={person.profileUrl} copied={copied} onCopyLink={handleCopyLink} />
          </TabsContent>
          <TabsContent value="stand">
            <PlanFeatureGate feature="counter_stand"><CounterStandTab person={person} profile={profile} design={design} /></PlanFeatureGate>
          </TabsContent>
          <TabsContent value="tables">
            <TableQrTab person={person} profile={profile} design={design} />
          </TabsContent>
          <TabsContent value="lock">
            <LockScreenTab person={person} design={design} />
          </TabsContent>
          <TabsContent value="share">
            <ShareLinksTab person={person} copied={copied} onCopyLink={handleCopyLink} />
          </TabsContent>
          <TabsContent value="signature">
            <EmailSignatureTab person={person} />
          </TabsContent>
          <TabsContent value="meeting">
            <MeetingBackgroundTab person={person} design={design} />
          </TabsContent>
          <TabsContent value="device">
            <DeviceTab />
          </TabsContent>
          <TabsContent value="badges">
            <PlanFeatureGate feature="event_badges"><EventBadgesTab person={person} design={design} /></PlanFeatureGate>
          </TabsContent>
        </Tabs>
      </PageBody>
    </AppShell>
  );
};

export default QRCodes;
