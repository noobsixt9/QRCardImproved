/*
 * Which language a person is written to: emails, SMS, receipts and notification text.
 *
 * Two values only, "en" and "ne". English is the default everywhere, so a missing or odd
 * value can never produce a message nobody chose.
 *
 * The rule, in order:
 *   1. the recipient has an account  → `languageOf(user)`: the language stored on it
 *      (User.language, written when they pick a language in the app);
 *   2. the recipient is the visitor making this request (a sign-up, a password reset, a
 *      public form) → `languageOf(null, requestLanguage(req))`: the language of the page
 *      they are on, sent by the browser as `Accept-Language: ne` or `en`;
 *   3. nobody we know anything about (print vendors, the QRCard team inbox) → English.
 *
 * `languageOf`, `asLanguage` and `fromAcceptLanguage` are pure. The request side is one
 * small middleware that keeps the page language for the length of the request, so a mail or
 * SMS sent from deep inside a handler can ask for it without every function in between
 * passing it along (`currentRequestLanguage()`; null outside a request, e.g. the hourly job).
 */
const { AsyncLocalStorage } = require('node:async_hooks')

const LANG_EN = 'en'
const LANG_NE = 'ne'
const LANGUAGES = [LANG_EN, LANG_NE]
const DEFAULT_LANGUAGE = LANG_EN

/** "en" or "ne" for exactly those values (any letter case, surrounding spaces ignored); null for anything else. */
function asLanguage(value) {
  if (typeof value !== 'string') return null
  const text = value.trim().toLowerCase()
  return LANGUAGES.includes(text) ? text : null
}

/**
 * The language to write to `user` in: the one stored on the account, else `fallback`
 * (a language taken from the request, for a visitor with no account), else English.
 * `user` may be null, a User row, or anything with a `language` field.
 */
function languageOf(user, fallback) {
  return asLanguage(user?.language) || asLanguage(fallback) || DEFAULT_LANGUAGE
}

/**
 * The first language named by an Accept-Language header, when it is one of ours:
 * "ne", "ne-NP,ne;q=0.9,en;q=0.8" → "ne"; "en-GB,en" → "en"; anything else → null.
 * Only the first entry counts: it is the reader's first choice.
 */
function fromAcceptLanguage(header) {
  if (typeof header !== 'string' || header.length > 200) return null
  const first = header.split(',')[0].split(';')[0].trim().toLowerCase()
  return asLanguage(first.split('-')[0])
}

/** The page language a request names, or null: its Accept-Language header. */
function requestLanguage(req) {
  return fromAcceptLanguage(req?.headers?.['accept-language'])
}

const store = new AsyncLocalStorage()

/** Express middleware: remembers the request's page language for everything the request does. */
function rememberRequestLanguage(req, res, next) {
  store.run({ lang: requestLanguage(req) }, next)
}

/** The page language of the request being handled right now; null outside a request or when it named none. */
function currentRequestLanguage() {
  return store.getStore()?.lang || null
}

/** Runs `fn` as if a request in `lang` were being handled (tests, and jobs that act for one person). */
function withRequestLanguage(lang, fn) {
  return store.run({ lang: asLanguage(lang) }, fn)
}

module.exports = {
  LANG_EN,
  LANG_NE,
  LANGUAGES,
  DEFAULT_LANGUAGE,
  asLanguage,
  languageOf,
  fromAcceptLanguage,
  requestLanguage,
  rememberRequestLanguage,
  currentRequestLanguage,
  withRequestLanguage,
}
