import { Link, useLocation } from "react-router-dom"
import { Separator } from "@/components/ui/separator"
import { useLandingText } from "@/i18n/use-landing-text"
import { Logo } from "./primitives"

/* Text is stored as keys of the `landing` namespace; an email address is shown as it is. */
const COLUMNS = [
  {
    title: "footer.product",
    links: [
      { key: "nav.features", href: "#features" },
      { key: "nav.studio", href: "#studio" },
      { key: "footer.codes", href: "#codes" },
      { key: "nav.pricing", href: "#pricing" },
    ],
  },
  {
    title: "footer.account",
    links: [
      { key: "header.login", to: "/login" },
      { key: "footer.createAccount", to: "/register" },
    ],
  },
  {
    title: "footer.company",
    links: [
      { label: "hello@qrcard.com", href: "mailto:hello@qrcard.com" },
      { key: "nav.faq", href: "#faq" },
      { key: "nav.blog", to: "/blog" },
      { key: "nav.contact", href: "#contact" },
      { key: "footer.privacy", to: "/privacy" },
      { key: "footer.terms", to: "/terms" },
    ],
  },
]

const linkClass = "w-fit text-sm text-muted-foreground transition-colors hover:text-foreground"

export function SiteFooter() {
  const { t } = useLandingText()
  const prefix = useLocation().pathname === "/" ? "" : "/"
  const labelOf = (link) => link.label ?? t(link.key)
  return (
    <footer className="mx-auto flex w-full max-w-6xl flex-col gap-12 px-6 pt-8 pb-12">
      <Separator />
      <div className="grid gap-12 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div className="flex max-w-xs flex-col gap-4">
          <Logo />
          <p className="text-sm text-pretty text-muted-foreground">
            {t("footer.blurb")}
          </p>
        </div>
        {COLUMNS.map((column) => (
          <nav key={column.title} aria-label={t(column.title)} className="flex flex-col gap-3">
            <h3 className="font-sans text-sm font-medium tracking-normal text-foreground">{t(column.title)}</h3>
            {column.links.map((link) =>
              link.to ? (
                <Link key={link.to} to={link.to} className={linkClass}>{labelOf(link)}</Link>
              ) : (
                <a key={link.href} href={link.href.startsWith("#") ? prefix + link.href : link.href} className={linkClass}>{labelOf(link)}</a>
              ),
            )}
          </nav>
        ))}
      </div>
      <div className="flex flex-col justify-between gap-2 text-xs text-muted-foreground sm:flex-row">
        <p>{t("footer.rights")}</p>
        <p>{t("footer.madeIn")}</p>
      </div>
    </footer>
  )
}
