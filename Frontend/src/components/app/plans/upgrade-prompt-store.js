import { useSyncExternalStore } from "react"

/*
 * The upgrade prompt: ONE window that any part of the app opens when the server refuses
 * something because of the account's plan. The API client (services/saasApi.js) reports every
 * such refusal here, so a limited feature needs no code of its own to show it.
 *
 * A refusal, as the server sends it (Backend plan.rules.js refusalBody):
 *   { code: PLAN_LIMIT | PLAN_CAP | PLAN_FEATURE, feature, kind: counter | cap | feature,
 *     used, limit, resets_at, plan, plan_key, upgrade: { key, name, name_ne, price_monthly, limit? } | null }
 *
 * This file imports nothing from the app, so the API client can import it.
 */

export const PLAN_REFUSAL_CODES = ["PLAN_LIMIT", "PLAN_CAP", "PLAN_FEATURE"]

/** Is this answer (an error's `body`, or the JSON itself) a refusal because of the plan? */
export const isPlanRefusal = (body) => Boolean(body) && typeof body === "object" && PLAN_REFUSAL_CODES.includes(body.code)

/** Was this thrown error a plan refusal? Pages use it to skip their own error toast: the prompt has said it. */
export const isPlanRefusalError = (err) => isPlanRefusal(err?.body)

const PLAN_KEY = /^[A-Z][A-Z0-9_]{1,23}$/
const count = (value) => (Number.isInteger(value) && value >= 0 ? value : null)
const text = (value, max = 80) => (typeof value === "string" ? value.slice(0, max) : "")

/**
 * A refusal with safe types, or null when `body` is not one. Older answers named the kind only
 * through the code, and a cap through `cap`.
 */
export function readRefusal(body) {
  if (!isPlanRefusal(body)) return null
  const kind = body.code === "PLAN_FEATURE" ? "feature" : body.code === "PLAN_CAP" ? "cap" : "counter"
  const feature = text(body.feature || body.cap, 40)
  const hint = body.upgrade && typeof body.upgrade === "object" && PLAN_KEY.test(body.upgrade.key || "") ? body.upgrade : null
  return {
    code: body.code,
    kind,
    feature,
    used: kind === "feature" ? null : count(body.used),
    limit: kind === "feature" ? null : count(body.limit),
    resets_at: kind === "counter" && typeof body.resets_at === "string" && !Number.isNaN(Date.parse(body.resets_at)) ? body.resets_at : null,
    plan: text(body.plan),
    upgrade: hint
      ? { key: hint.key, name: text(hint.name) || hint.key, name_ne: text(hint.name_ne), limit: hint.limit === null ? null : count(hint.limit), has_limit: "limit" in hint }
      : null,
  }
}

/** Where the prompt's main button leads: the checkout of the suggested plan, or the plans page. */
export const upgradePath = (refusal) => (refusal?.upgrade ? `/plans?plan=${refusal.upgrade.key}` : "/plans")

/**
 * The words of the prompt as text keys of the `plans` namespace with their values, so the
 * window itself only translates:
 *   { title, thing, body: { key, values }, plain, reset: { key } | null, more: { key, values }, action: "upgrade" | "plans" }
 * `thing` is the key of the words for what ran out ("limit.thing.ai_bio"); when the app has no
 * words for a new limit yet, the window says `plain` instead of `body`.
 */
export function promptWords(refusal) {
  if (!refusal) return null
  const thing = `limit.thing.${refusal.feature}`
  const known = refusal.used !== null && refusal.limit !== null
  // `plain` says the same without naming the thing, for a limit the app has no word for yet.
  let body
  let plain
  if (refusal.kind === "feature") {
    body = { key: "limit.prompt.feature", values: {} }
    plain = "limit.prompt.featurePlain"
  } else if (refusal.kind === "cap") {
    plain = "limit.prompt.capPlain"
    body = known ? { key: "limit.prompt.cap", values: { used: refusal.used, limit: refusal.limit } } : { key: plain, values: {} }
  } else {
    plain = "limit.prompt.counterPlain"
    body = known ? { key: "limit.prompt.counter", values: { used: refusal.used, limit: refusal.limit } } : { key: plain, values: {} }
  }

  let more
  if (refusal.upgrade) {
    if (refusal.kind === "feature") more = { key: "limit.prompt.more.feature", values: {} }
    else if (!refusal.upgrade.has_limit) more = { key: "limit.prompt.more.plain", values: {} }
    else if (refusal.upgrade.limit === null) more = { key: "limit.prompt.more.any", values: {} }
    else more = { key: refusal.kind === "counter" ? "limit.prompt.more.counter" : "limit.prompt.more.cap", values: { count: refusal.upgrade.limit } }
  } else {
    more = { key: "limit.prompt.more.none", values: {} }
  }
  return {
    title: { counter: "limit.prompt.title.counter", cap: "limit.prompt.title.cap", feature: "limit.prompt.title.feature" }[refusal.kind],
    thing,
    body,
    plain,
    reset: refusal.kind === "counter" && refusal.resets_at ? { key: "limit.prompt.resets" } : null,
    more,
    action: refusal.upgrade ? "upgrade" : "plans",
  }
}

/** How many uses are left before a hint is shown beside the button. */
export const LOW_ALLOWANCE = 1

/** "none" | "low" | "ok" for an allowance of GET /plans/me ({ limit, remaining }); "" when there is no limit. */
export function allowanceLevel(item) {
  if (!item || item.limit === null || item.limit === undefined || !Number.isInteger(item.remaining)) return ""
  if (item.remaining <= 0) return "none"
  return item.remaining <= LOW_ALLOWANCE ? "low" : "ok"
}

/* ── The store ────────────────────────────────────────────────────────────── */

const CLOSED = { open: false, refusal: null }
let state = CLOSED
const listeners = new Set()

function set(next) {
  state = next
  for (const listener of listeners) listener()
}

/** Opens the prompt for a refusal. Returns true when `body` was one (and so has been explained). */
export function reportPlanRefusal(body) {
  const refusal = readRefusal(body)
  if (!refusal) return false
  set({ open: true, refusal })
  return true
}

/** Closes the prompt. What it said stays until the next one, so the window does not empty while it closes. */
export function closeUpgradePrompt() {
  if (state.open) set({ open: false, refusal: state.refusal })
}

/** For tests. */
export function resetUpgradePrompt() {
  set(CLOSED)
}

export const upgradePromptState = () => state

const subscribe = (listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** { open, refusal } of the one prompt. */
export function useUpgradePrompt() {
  return useSyncExternalStore(subscribe, upgradePromptState, upgradePromptState)
}
