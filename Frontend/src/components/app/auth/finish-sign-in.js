/*
 * The last step of every sign-in and sign-up page: where the account goes now.
 * The rule itself is lib/after-signup.js (pure, tested); this does what the rule says with
 * the browser's remembered destination and tells the server when the plan question is settled.
 */
import { surfaces } from "@/config/surfaces"
import { forgetPlanChoice, landingAfterSignIn, peekNext, rememberNext, takeNext } from "@/lib/after-signup"
import { signupApi } from "@/services/saasApi"

/** The plan chooser was answered (chose Free, skipped, or went to pay): say so, here and on the server. */
export function answerPlanChoice() {
  forgetPlanChoice()
  // If this does not reach the server, the next sign-in simply asks again.
  return signupApi.planPromptDone().catch(() => {})
}

/**
 * Call after storeSession(). Returns the path to navigate to.
 *   user   the signed-in user the server returned (carries `needs_plan_choice`)
 *   home   the account's ordinary landing page
 *   from   the page a guard sent the visitor away from (router state), if any
 */
export function finishSignIn({ user, home, from = null }) {
  const landing = landingAfterSignIn({ user, next: from || peekNext(), home, adminSurface: surfaces.current === "admin" })
  if (landing.keepNext) {
    // The plan chooser comes first; it sends the account on to this afterwards.
    if (from) rememberNext(from)
  } else if (!from) {
    takeNext()
  }
  if (landing.planChosen) answerPlanChoice()
  return landing.to
}
