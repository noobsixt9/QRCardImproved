import { useEffect } from "react"
import { RECAPTCHA_SITE_KEY, RECAPTCHA_V3 } from "@/config/recaptcha"

/**
 * Loads Google reCAPTCHA once. v3 is loaded for this site's key (it has no widget to draw);
 * v2 is loaded for the explicit-render widget.
 */
export function useRecaptchaScript() {
  useEffect(() => {
    if (document.querySelector('script[src*="recaptcha/api.js"]')) return;
    const script = document.createElement("script");
    script.src = `https://www.google.com/recaptcha/api.js?render=${RECAPTCHA_V3 ? encodeURIComponent(RECAPTCHA_SITE_KEY) : "explicit"}`;
    script.async = true;
    script.defer = true;
    document.head.appendChild(script);
  }, []);
}
