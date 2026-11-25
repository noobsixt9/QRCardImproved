/*
 * The shape of the two legal pages: which sections each has, in which order, and how many
 * lines each section holds. The words are in the `legal` namespace (src/i18n/legal.en.js and
 * legal.ne.js) under keys built from this shape:
 *
 *   <page>.<section>.heading        the section's heading
 *   <page>.<section>.<n>            its lines, numbered from 1
 *   <page>.<section>.<n>.after      only for the one line that ends with a link to the
 *                                   Contact page: the words after the link
 *
 * Both languages are rendered from this one list, so they cannot have different sections or
 * a different order; legal-sections.test.js checks that every key exists in both and that
 * neither dictionary has a line the other lacks.
 *
 * English is the authoritative version. The Nepali page is a translation for convenience and
 * says so (legal.ne.js, "notice.translation").
 */

/** The address questions go to. Not translated. */
export const LEGAL_CONTACT_EMAIL = "hello@qrcard.com"

export const LEGAL_PAGES = {
  privacy: [
    { id: "collect", lines: 6 },
    { id: "public", lines: 3 },
    { id: "use", lines: 3 },
    { id: "share", lines: 4 },
    { id: "keep", lines: 2 },
    { id: "changes", lines: 2, contactLine: 2 },
  ],
  terms: [
    { id: "service", lines: 2 },
    { id: "account", lines: 2 },
    { id: "content", lines: 3 },
    { id: "ai", lines: 1 },
    { id: "print", lines: 3 },
    { id: "availability", lines: 2 },
    { id: "changes", lines: 3, contactLine: 3 },
  ],
}

/**
 * One page as the keys to look up: [{ id, heading, lines: [{ key, after? }] }].
 * `after` is set on the line that ends with the Contact page link.
 */
export function legalOutline(page) {
  return (LEGAL_PAGES[page] || []).map((section) => ({
    id: section.id,
    heading: `${page}.${section.id}.heading`,
    lines: Array.from({ length: section.lines }, (_, index) => {
      const key = `${page}.${section.id}.${index + 1}`
      return section.contactLine === index + 1 ? { key, after: `${key}.after` } : { key }
    }),
  }))
}

/** Every dictionary key the two pages need, in page order. */
export function legalKeys() {
  const shared = ["updated", "updatedDate", "contactLink", "notice.translation", "notice.readEnglish"]
  const pages = Object.keys(LEGAL_PAGES).flatMap((page) => [
    `${page}.title`,
    `${page}.intro`,
    ...legalOutline(page).flatMap((section) => [section.heading, ...section.lines.flatMap((line) => (line.after ? [line.key, line.after] : [line.key]))]),
  ])
  return [...shared, ...pages]
}
