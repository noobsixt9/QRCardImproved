import { CircleHelp, Mail, MapPin, MessagesSquare } from "lucide-react"
import { useContactText } from "@/i18n/use-contact-text"
import { CONTACT_EMAIL } from "./contact-rules"

const LINK = "font-medium text-foreground underline underline-offset-4 outline-none hover:text-signal focus-visible:ring-3 focus-visible:ring-ring/50"

function Row({ icon: Icon, label, children }) {
  return (
    <div className="flex gap-4">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-signal">
        <Icon className="size-4.5" aria-hidden="true" />
      </span>
      <div className="flex min-w-0 flex-col gap-0.5">
        <dt className="text-sm font-medium">{label}</dt>
        <dd className="text-sm text-pretty text-muted-foreground [overflow-wrap:anywhere]">{children}</dd>
      </div>
    </div>
  )
}

/**
 * How else to reach QRCard. Only what exists: the address the footer and the legal pages
 * give, that QRCard is made in Nepal (the footer says so), and how replies come. No office
 * address, phone number, map or opening hours: there are none to give.
 */
export function ContactDetails() {
  const { t } = useContactText()
  return (
    <section aria-labelledby="contact-details-title" className="flex flex-col gap-5">
      <h2 id="contact-details-title" className="font-sans text-base font-semibold tracking-tight">{t("details.title")}</h2>
      <dl className="flex flex-col gap-5">
        <Row icon={Mail} label={t("details.email")}>
          <a href={`mailto:${CONTACT_EMAIL}`} className={LINK}>{CONTACT_EMAIL}</a>
        </Row>
        <Row icon={MessagesSquare} label={t("details.replies")}>{t("details.repliesBody")}</Row>
        <Row icon={MapPin} label={t("details.where")}>{t("details.whereBody")}</Row>
        <Row icon={CircleHelp} label={t("details.faq")}>
          {t("details.faqBody")}{" "}
          <a href="/#faq" className={LINK}>{t("details.faqLink")}</a>
        </Row>
      </dl>
    </section>
  )
}
