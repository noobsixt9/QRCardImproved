/*
 * reCAPTCHA settings.
 *
 * Three modes, chosen with VITE_RECAPTCHA_MODE to match the kind of key created at
 * google.com/recaptcha/admin (a key of one kind does not work in another mode):
 *  - "v3" (the default): no box and no puzzle. Google scores each sign-in, sign-up and
 *    password-reset request in the background and the server refuses a low score
 *    (Backend/src/config/recaptcha.js, RECAPTCHA_MIN_SCORE).
 *  - "invisible": a v2 Invisible key. No box; Google may show a picture challenge.
 *    (The older VITE_RECAPTCHA_INVISIBLE=true still selects this.)
 *  - "checkbox": a v2 Checkbox key, the visible "I'm not a robot" box.
 * The backend needs the matching secret key in RECAPTCHA_SECRET_KEY.
 *
 * The site key is public (it is sent to every visitor). Its domain list at Google must name
 * every address a protected form is served from: the app and admin addresses (sign-in), the
 * site address (the Contact form), and localhost for local work.
 */
const env = import.meta.env ?? {}

export const RECAPTCHA_SITE_KEY = env.VITE_RECAPTCHA_SITE_KEY || "6LelNi4uAAAAAKvj2ovqaPu-o_v_hAR03YIlKpDc"

const MODES = ["v3", "invisible", "checkbox"]
const asked = String(env.VITE_RECAPTCHA_MODE || "").toLowerCase()
export const RECAPTCHA_MODE = MODES.includes(asked) ? asked : env.VITE_RECAPTCHA_INVISIBLE === "true" ? "invisible" : "v3"

export const RECAPTCHA_V3 = RECAPTCHA_MODE === "v3"
/** True when there is no visible box (v3 and v2 Invisible): the page shows Google's notice instead. */
export const RECAPTCHA_INVISIBLE = RECAPTCHA_MODE !== "checkbox"

/**
 * The action sent with a v3 request, by the widget's name on the page. The server checks the
 * token was issued for the action of the route it arrives on (auth.routes.js).
 */
export const RECAPTCHA_ACTIONS = {
  login: "LOGIN",
  "admin-login": "LOGIN",
  forgot: "FORGOT_PASSWORD",
  "admin-forgot": "FORGOT_PASSWORD",
  register: "SIGNUP",
  otp: "VERIFY_OTP",
  // The site's Contact form (Backend/src/modules/site/site.rules.js).
  contact: "CONTACT",
}
export const recaptchaActionOf = (widgetKey) => RECAPTCHA_ACTIONS[widgetKey] || "SUBMIT"

/** What to tell someone when no token came back. */
export const RECAPTCHA_MISSING = RECAPTCHA_INVISIBLE
  ? "We could not confirm you are human. Please try again."
  : "Please check the reCAPTCHA box to verify you are human."
