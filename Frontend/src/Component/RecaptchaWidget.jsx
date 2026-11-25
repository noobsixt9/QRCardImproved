import { useEffect, useRef, forwardRef, useImperativeHandle } from "react";
import { RECAPTCHA_INVISIBLE, RECAPTCHA_SITE_KEY, RECAPTCHA_V3, recaptchaActionOf } from "../config/recaptcha";

// v3 has no widget: a token is asked for at the moment of submitting, for one named action.
// Waits a few seconds for Google's script (it is loaded when the page mounts).
function v3Token(action) {
  return new Promise((resolve) => {
    let tries = 0;
    const ask = () => {
      const api = window.grecaptcha;
      if (api?.ready && api?.execute) {
        try {
          api.ready(() => {
            Promise.resolve(api.execute(RECAPTCHA_SITE_KEY, { action }))
              .then((token) => resolve(typeof token === "string" && token ? token : null))
              .catch(() => resolve(null));
          });
        } catch { resolve(null); }
        return;
      }
      if (tries++ < 40) setTimeout(ask, 200);
      else resolve(null);
    };
    ask();
  });
}

const RecaptchaWidget = forwardRef(({ widgetKey = "default" }, ref) => {
  const containerRef = useRef(null);
  const widgetIdRef  = useRef(null);
  const tokenRef     = useRef(null);
  const pendingRef   = useRef(null); // resolves the promise from getTokenAsync in invisible mode

  const doReset = () => {
    tokenRef.current = null;
    if (widgetIdRef.current !== null && window.grecaptcha) {
      try { window.grecaptcha.reset(widgetIdRef.current); } catch { /* the widget is already gone */ }
    }
  };

  const settle = (token) => {
    const resolve = pendingRef.current;
    pendingRef.current = null;
    resolve?.(token);
  };

  useImperativeHandle(ref, () => ({
    // Consume the token and immediately reset the widget so it requires re-check
    getToken: () => {
      const token = tokenRef.current;
      if (token) doReset(); // single-use: reset as soon as the token is read
      return token;
    },
    // Works in both modes. Checkbox: the token from the ticked box, or null.
    // Invisible: asks Google now and waits for the answer.
    // v3: asks Google for a fresh token for this form's action; nothing is shown.
    getTokenAsync: () => {
      if (RECAPTCHA_V3) return v3Token(recaptchaActionOf(widgetKey));
      if (!RECAPTCHA_INVISIBLE) {
        const token = tokenRef.current;
        if (token) doReset();
        return Promise.resolve(token);
      }
      return new Promise((resolve) => {
        if (widgetIdRef.current === null || !window.grecaptcha?.execute) { resolve(null); return; }
        settle(null); // give up on any earlier request
        pendingRef.current = resolve;
        try {
          window.grecaptcha.reset(widgetIdRef.current);
          window.grecaptcha.execute(widgetIdRef.current);
        } catch { settle(null); return; }
        // Google may show a picture challenge; if it is abandoned, stop waiting.
        setTimeout(() => { if (pendingRef.current === resolve) settle(null); }, 120000);
      });
    },
    reset: doReset,
  }));

  useEffect(() => {
    if (RECAPTCHA_V3) return undefined; // nothing to draw
    let attempts = 0;
    const maxAttempts = 50;

    const tryRender = () => {
      if (window.grecaptcha?.render && containerRef.current && widgetIdRef.current === null) {
        try {
          widgetIdRef.current = window.grecaptcha.render(containerRef.current, {
            sitekey: RECAPTCHA_SITE_KEY,
            size: RECAPTCHA_INVISIBLE ? "invisible" : "normal",
            // Match the page: the box is drawn by Google and cannot be styled.
            theme: document.documentElement.dataset.theme === "dark" ? "dark" : "light",
            callback: (token) => { tokenRef.current = token; settle(token); },
            "expired-callback": () => {
              tokenRef.current = null;
              try { window.grecaptcha.reset(widgetIdRef.current); } catch { /* the widget is already gone */ }
            },
            "error-callback": () => {
              tokenRef.current = null;
              settle(null);
            },
          });
        } catch { /* the widget is already gone */ }
        return;
      }
      if (attempts++ < maxAttempts) setTimeout(tryRender, 200);
    };

    tryRender();

    return () => {
      widgetIdRef.current = null;
      tokenRef.current    = null;
    };
  }, [widgetKey]);

  // v3 draws nothing: the token is asked for when the form is submitted.
  if (RECAPTCHA_V3) return null;
  return <div ref={containerRef} />;
});

RecaptchaWidget.displayName = "RecaptchaWidget";
export default RecaptchaWidget;
