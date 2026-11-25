import { useSearchParams } from "react-router-dom";
import { CalendarClock, ClipboardList, ListOrdered, MessageSquareText } from "lucide-react";
import { AppShell } from "@/components/app/app-shell";
import { PageBody, PageHeader } from "@/components/app/page";
import { AppointmentsTab } from "@/components/app/requests/appointments-tab";
import { FeedbackTab } from "@/components/app/requests/feedback-tab";
import { InquiriesTab } from "@/components/app/requests/inquiries-tab";
import { QueueTab } from "@/components/app/requests/queue-tab";
import { useInquiries } from "@/components/app/requests/use-inquiries";
import { useAppointments, useFeedback } from "@/components/app/requests/use-requests";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useFormsText } from "@/i18n/use-forms-text";
import { useQueueText } from "@/i18n/use-queue-text";
import { useRequestsText } from "@/i18n/use-requests-text";

/* The id is what `?tab=` holds in the address. Notifications link straight to either one. */
const TABS = ["appointments", "feedback", "inquiries", "queue"];

/** Requests: what customers sent from a business profile. Appointment requests and private feedback. */
const Requests = () => {
  const { t } = useRequestsText();
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get("tab");
  const tab = TABS.includes(requested) ? requested : "appointments";
  const setTab = (next) => setSearchParams(next === "appointments" ? {} : { tab: next }, { replace: true });

  const appointments = useAppointments();
  const feedback = useFeedback();
  const inquiries = useInquiries();
  const { t: tf } = useFormsText();
  const { t: tq } = useQueueText();

  return (
    <AppShell title={t("page.title")}>
      <PageBody className="max-w-4xl">
        <PageHeader title={t("page.title")} description={t("page.description")} />

        <Tabs value={tab} onValueChange={setTab} className="gap-4">
          <TabsList className="h-auto w-full flex-wrap justify-start sm:w-fit">
            <TabsTrigger value="appointments" className="gap-2 px-3">
              <CalendarClock aria-hidden="true" />
              {t("tabs.appointments")}
              {appointments.pending > 0 && (
                <Badge className="tabular-nums" aria-label={t("tabs.pendingAria", { n: appointments.pending })}>{appointments.pending}</Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="feedback" className="gap-2 px-3">
              <MessageSquareText aria-hidden="true" />
              {t("tabs.feedback")}
              {feedback.unread > 0 && (
                <Badge className="tabular-nums" aria-label={t("tabs.unreadAria", { n: feedback.unread })}>{feedback.unread}</Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="inquiries" className="gap-2 px-3">
              <ClipboardList aria-hidden="true" />
              {tf("tabs.inquiries")}
              {inquiries.unread > 0 && (
                <Badge className="tabular-nums" aria-label={tf("tabs.unreadAria", { n: inquiries.unread })}>{inquiries.unread}</Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="queue" className="gap-2 px-3">
              <ListOrdered aria-hidden="true" />
              {tq("tab.queue")}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="appointments">
            <AppointmentsTab data={appointments} />
          </TabsContent>
          <TabsContent value="feedback">
            <FeedbackTab data={feedback} />
          </TabsContent>
          <TabsContent value="inquiries">
            <InquiriesTab data={inquiries} />
          </TabsContent>
          {/* Queue tokens: the queues and the console that calls people in turn. */}
          <TabsContent value="queue">
            <QueueTab />
          </TabsContent>
        </Tabs>
      </PageBody>
    </AppShell>
  );
};

export default Requests;
