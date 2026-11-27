import { useEffect } from "react";
import { MotionConfig } from "motion/react";
import Lenis from "lenis";
import "lenis/dist/lenis.css";
import { SiteHeader } from "@/components/landing/site-header";
import { Hero, CardScene } from "@/components/landing/hero";
import { TrustStrip, Statement, Features, UseCases, Studio, SignalTest, Compare, Process, Testimonials, Pricing, Faq, FinalCta } from "@/components/landing/sections";
import { ContactSection } from "@/components/landing/contact-section";
import { SiteFooter } from "@/components/landing/site-footer";
import { useLandingText } from "@/i18n/use-landing-text";

const LandingPage = () => {
  const { t } = useLandingText();
  // Eased, inertial scrolling for this page only. It drives the hero scene,
  // so the card glides instead of stepping with each wheel notch.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const lenis = new Lenis({
      autoRaf: true,
      lerp: 0.085,
      // Menu links take one second however far away the section is, so a jump
      // from the top to Pricing does not crawl through the card scene on the way.
      anchors: { offset: -72, duration: 1, easing: (t) => (t < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2) },
    });
    return () => lenis.destroy();
  }, []);

  // Arriving from another page with a section in the address (/#pricing).
  useEffect(() => {
    if (!window.location.hash) return;
    const id = setTimeout(() => document.querySelector(window.location.hash)?.scrollIntoView(), 150);
    return () => clearTimeout(id);
  }, []);

  return (
  <MotionConfig reducedMotion="user">
    <div className="min-h-svh bg-background font-sans text-foreground antialiased selection:bg-signal selection:text-signal-foreground">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:bg-background focus:px-4 focus:py-2 focus:text-foreground focus:ring-2 focus:ring-signal">{t("skip.main")}</a>
      <SiteHeader />
      <main id="main-content" tabIndex={-1}>
        <Hero />
        <TrustStrip />
        <CardScene />
        <Statement />
        <Features />
        <UseCases />
        <Studio />
        <SignalTest />
        <Compare />
        <Process />
        <Testimonials />
        <Pricing />
        <Faq />
        <ContactSection />
        <FinalCta />
      </main>
      <SiteFooter />
    </div>
  </MotionConfig>
  );
};

export default LandingPage;
