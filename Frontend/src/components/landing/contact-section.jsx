import { useSearchParams } from "react-router-dom"
import { ContactDetails } from "@/components/contact/contact-details"
import { ContactForm } from "@/components/contact/contact-form"
import { topicFromParam } from "@/components/contact/contact-rules"
import { useContactText } from "@/i18n/use-contact-text"
import { Reveal, Section, SectionIntro } from "./primitives"

/**
 * "Contact" on the landing page: write to QRCard itself (plans, teams, support, printing,
 * partnerships). It is a section, not a page of its own: /contact leads here (Pages/Contact.jsx),
 * and /?topic=teams#contact (or sales, support, printing, partnership) opens with that
 * topic chosen.
 */
export function ContactSection() {
  const { t, containerProps } = useContactText()
  const [params] = useSearchParams()
  const topic = topicFromParam(params.get("topic"))

  return (
    <Section id="contact" className="grid gap-12 lg:grid-cols-[1fr_1.1fr] lg:gap-16">
      <div className="flex flex-col gap-10" {...containerProps()}>
        <SectionIntro eyebrow={t("page.eyebrow")} title={t("page.title")} description={t("page.lede")} />
        <Reveal delay={0.15}>
          <ContactDetails />
        </Reveal>
      </div>
      <Reveal delay={0.1} className="rounded-3xl bg-card p-5 ring-1 ring-foreground/8 sm:p-8" {...containerProps()}>
        {/* A link to another topic while the page is open starts the form on that topic. */}
        <ContactForm key={topic} initialTopic={topic} />
      </Reveal>
    </Section>
  )
}
