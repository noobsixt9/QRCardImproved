import { useEffect } from "react";
import { MotionConfig } from "motion/react";
import { Link } from "react-router-dom";
import { Languages } from "lucide-react";
import { SiteHeader } from "@/components/landing/site-header";
import { SiteFooter } from "@/components/landing/site-footer";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { LANG_EN } from "@/i18n/language";
import { useLegalText } from "@/i18n/use-legal-text";
import { LEGAL_CONTACT_EMAIL, legalOutline } from "@/lib/legal-sections";

/*
 * The Privacy Policy and the Terms of Service. The sections and their order come from
 * lib/legal-sections.js and the words from the `legal` namespace, so English and Nepali
 * always show the same sections. English is the authoritative version: the Nepali page says
 * so at the top and offers the English text.
 */
function LegalPage({ page }) {
  const { t, isNepali, setLang, containerProps } = useLegalText();
  const title = t(`${page}.title`);

  useEffect(() => {
    const previous = document.title;
    document.title = `${title} — QRCard`;
    return () => { document.title = previous; };
  }, [title]);

  // Start at the top when the page is opened, not each time the language changes.
  useEffect(() => { window.scrollTo(0, 0); }, [page]);

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-svh bg-background font-sans text-foreground antialiased selection:bg-signal selection:text-signal-foreground">
        <SiteHeader />
        <main className="mx-auto w-full max-w-3xl px-6 pt-36 pb-24" {...containerProps()}>
          <p className="text-sm font-medium text-signal">{t("updated", { date: t("updatedDate") })}</p>
          <h1 className="text-fade mt-4 font-sans text-5xl font-medium tracking-tighter sm:text-6xl">{title}</h1>
          <p className="mt-6 text-lg text-pretty text-muted-foreground">{t(`${page}.intro`)}</p>

          {isNepali && (
            <Alert className="mt-8">
              <Languages aria-hidden="true" />
              <AlertDescription className="flex flex-col items-start gap-3">
                <span className="text-pretty">{t("notice.translation")}</span>
                <Button type="button" variant="outline" size="sm" lang="en" onClick={() => setLang(LANG_EN)}>
                  {t("notice.readEnglish")}
                </Button>
              </AlertDescription>
            </Alert>
          )}

          <div className="mt-14 flex flex-col gap-12">
            {legalOutline(page).map((section) => (
              <section key={section.id} id={section.id} className="flex scroll-mt-28 flex-col gap-4">
                <h2 className="font-sans text-2xl font-medium tracking-tight">{t(section.heading)}</h2>
                <ul className="flex flex-col gap-3 text-base leading-relaxed text-pretty text-muted-foreground">
                  {section.lines.map((line) => (
                    <li key={line.key} className="flex gap-3">
                      <span aria-hidden="true" className="mt-2.5 size-1.5 shrink-0 rounded-full bg-signal" />
                      <span>
                        {t(line.key, { email: LEGAL_CONTACT_EMAIL })}
                        {/* The one line that ends with a link to the Contact page. */}
                        {line.after && <> <Link to="/contact" className="font-medium text-foreground underline underline-offset-4">{t("contactLink")}</Link>{t(line.after)}</>}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </main>
        <SiteFooter />
      </div>
    </MotionConfig>
  );
}

export const Privacy = () => <LegalPage page="privacy" />;

export const Terms = () => <LegalPage page="terms" />;
