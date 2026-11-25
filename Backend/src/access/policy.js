/*
 * The access policy: who may call each route of the API. One place, read by people and by tests.
 *
 * Every route the server answers must be covered here, and its middleware must really enforce
 * what is written. Two tests hold that true:
 *
 *   access.policy.test.js        (every `node --test` run, no database) walks the live Express
 *                                app and fails when a route has no rule, has two, or lacks the
 *                                sign-in / role middleware its class needs.
 *   access.integration.test.js   (RUN_DB_TESTS=1) calls every route as each kind of caller and
 *                                checks the answers against this file.
 *
 * So a route cannot be added without saying here who it is for, and it cannot say one thing
 * here and do another.
 *
 * ── Classes ─────────────────────────────────────────────────────────────────────────────────
 *
 *   public             No sign-in. `protect` says what keeps it safe (see PROTECTIONS).
 *   identity           A valid sign-in token, but the account may not exist yet (first sign-in).
 *   user               Any signed-in, active account: USER or ADMIN.
 *   owner-of-resource  Signed in AND the record named in the address or body must belong to the
 *                      caller. `resource` names it, `check` says where ownership is decided.
 *                      Somebody else's record is answered 404, the same as one that does not
 *                      exist, so its existence is not confirmed.
 *   team-owner         Signed in AND the caller owns the team named in the address or body.
 *                      A member of that team, or an outsider, gets 404.
 *   team-member        Signed in; acts on the caller's own membership only (never on an id).
 *   admin              ADMIN only.
 *
 * ── Rules that hold everywhere ──────────────────────────────────────────────────────────────
 *
 *  - Sign-in is middleware/auth.js. It reads the account's role, active flag and token version
 *    from the database on EVERY request (the rule itself is utils/session.js). A deactivated
 *    account is refused (403). A token issued under another token version (the password was
 *    changed or reset, "sign out everywhere", an admin deactivated the account or changed its
 *    role) or under a role the account no longer has is refused (401): the person signs in
 *    again and is then judged by the role in the database. Nothing trusts a role sent by the
 *    client.
 *  - The role check is middleware/requireRole.js, and both run before any handler, upload or
 *    body validation. Only a rate limiter may come before the sign-in check.
 *  - An ADMIN may use every ordinary user route, for their own account's data only: admins are
 *    people with a card of their own too. Being an admin gives no access to other people's
 *    records through user routes; those are reached only through /api/admin.
 *  - Anything that reads or changes other people's data, vendors, coupons, plans or site-wide
 *    numbers lives under /api/admin, which is ADMIN only as a whole.
 *  - Under a signed-in area, a route with a `:param` in its address must be listed by name
 *    below (it almost always names a record, which needs an ownership check). The prefix rule
 *    alone does not cover it.
 *  - Private files (print files, payment proofs) are never served from /uploads; only the
 *    order routes and the plan purchase routes below hand them out, to the owner or an admin.
 *
 * ── Three addresses (split mode: SITE_URL, APP_URL and ADMIN_URL all different) ─────────────
 *
 * Everything above still holds; two rules are added on top, and neither exists on one address
 * (config/surfaces.js, config/origins.js; held by the "split mode" cases of the matrix test):
 *
 *  - /api/admin answers a browser only from the admin address. A request that carries an
 *    Origin header naming any other address is refused (403 ADMIN_ORIGIN_REQUIRED) before the
 *    sign-in is even looked at. Requests with no Origin (curl, the server's own tools) are
 *    left to the sign-in and role checks.
 *  - A session belongs to the address it was signed in on (the `surface` claim, written at
 *    sign-in from the request's Origin). A session from the app address is refused under
 *    /api/admin even for an ADMIN account, and a session from the admin address is refused
 *    on every user route (403 SESSION_WRONG_SURFACE), except the few the admin panel itself
 *    uses: /api/auth/* and reading or saving its own GET|PUT /api/profile. So the sentence
 *    "an ADMIN may use every ordinary user route" above means, in split mode, "when signed in
 *    on the app address". The admin address signs in ADMIN accounts only; anyone else gets
 *    the answer a wrong password gets.
 */

const USER_ROLES = ['USER', 'ADMIN']
const ADMIN_ROLES = ['ADMIN']

const CLASSES = ['public', 'identity', 'user', 'owner-of-resource', 'team-owner', 'team-member', 'admin']

// What may protect a public route. 'rate-limit' is checked against the route's middleware.
const PROTECTIONS = [
  'rate-limit', // express-rate-limit in the chain
  'recaptcha', // verifyRecaptcha where the site has it switched on
  'credentials', // the caller must know a password, a one-time code or a reset token
  'google-token', // a Google ID token issued to this site (auth/google.identity.js)
  'firebase-token', // middleware/auth.js verifies the token; no account is needed yet
  'unguessable-token', // 24+ random bytes in the address, tied to one record and one profile
  'public-data', // answers only what the profile's owner has made public
  'write-only', // stores what the visitor sends for one profile; reads nothing back but their own entry
]

const owned = (resource, check) => ({ class: 'owner-of-resource', resource, check })
const teamOwned = (check = 'ownedTeam(): team.findFirst({ id, owner_id: caller }) before anything else (teams.routes.js)') => ({
  class: 'team-owner',
  resource: 'Team (and its TeamMember rows)',
  check,
})

const RULES = [
  /* ── Public ─────────────────────────────────────────────────────────────────────────────── */
  {
    class: 'public',
    reason: 'Health check: says only that the server is up.',
    protect: ['public-data'],
    routes: ['GET /health'],
  },
  {
    class: 'public',
    reason: 'Signing up, signing in and resetting a password happen before there is a session.',
    protect: ['rate-limit', 'credentials', 'recaptcha'],
    routes: [
      'POST /api/auth/login',
      'POST /api/auth/forgot-password',
      'POST /api/auth/reset-password',
      'POST /api/auth/verify-otp',
      'POST /api/auth/resend-otp',
    ],
  },
  {
    class: 'public',
    reason: 'Signing up with an email address. The form asks for a confirmation link to be emailed (limited per network address and per mailbox, behind reCAPTCHA); asking again answers the same whether or not a sign-up is waiting. The account is made only by POSTing the link\'s token (32 random bytes, stored as a keyed hash, single use, 24 hours) from the confirmation page, and that answer carries no session. No route makes an account from a typed code, and none of these answers a GET.',
    protect: ['rate-limit', 'recaptcha', 'unguessable-token'],
    routes: [
      'POST /api/auth/register/request-link',
      'POST /api/auth/register/resend-link',
      'POST /api/auth/register/link-preview',
      'POST /api/auth/register/confirm',
    ],
  },
  {
    class: 'public',
    reason: 'Signing up and signing in with a mobile number and a code sent by SMS. Asking for a code is limited per network address and per number (auth.phone.codes.js), and answers the same whether or not the number has an account.',
    protect: ['rate-limit', 'credentials', 'recaptcha'],
    routes: [
      'POST /api/auth/register/phone/request-otp',
      'POST /api/auth/register/phone/verify-otp',
      'POST /api/auth/login/phone/request-otp',
      'POST /api/auth/login/phone/verify-otp',
    ],
  },
  {
    class: 'public',
    reason: 'Google sign-in. Only a token Google issued to this site, for a verified address, is accepted.',
    protect: ['rate-limit', 'google-token'],
    routes: ['POST /api/auth/google'],
  },
  {
    class: 'public',
    reason: 'The sign-in page asks whether an address has an account. It answers yes/no only, and is rate limited because that is still worth something to a stranger.',
    protect: ['rate-limit'],
    routes: ['POST /api/auth/google-check'],
  },
  {
    class: 'public',
    reason: 'The sign-up pages ask whether a username can be taken. It answers yes, or no with the rule that refuses it (utils/identity.js, the same check sign-up makes). Usernames are public already (every card is at /u/<username>); it never reads or mentions an email address or a mobile number.',
    protect: ['rate-limit', 'public-data'],
    routes: ['GET /api/auth/username-available'],
  },
  {
    class: 'public',
    reason: 'A public card: what the owner chose to show, and counting a visit to it. Hidden details open only with the visitor\'s own approved request token.',
    protect: ['rate-limit', 'public-data'],
    routes: [
      'GET /api/profile/public/:username',
      'POST /api/profile/public/:username/view',
      'POST /api/profile/public/:username/event',
      'GET /api/plans/public',
      'GET /api/preview/:kind(u|s|n|v)/:username',
    ],
  },
  {
    class: 'public',
    reason: 'Link-preview pages served by the site itself when FRONTEND_DIST is set (same content as /api/preview).',
    protect: ['rate-limit', 'public-data'],
    optional: true,
    routes: ['GET /:kind(u|s|n|v)/:username'],
  },
  {
    class: 'public',
    reason: 'The site\'s blog: published posts only (a draft answers 404 like an unknown slug), their tags, the sitemap of public pages, and the link-preview tags for /blog addresses.',
    protect: ['rate-limit', 'public-data'],
    routes: ['GET /api/blog', 'GET /api/blog/tags', 'GET /api/blog/:slug', 'GET /api/site/sitemap.xml', 'GET /api/preview/blog', 'GET /api/preview/blog/:slug'],
  },
  {
    class: 'public',
    reason: 'robots.txt: a fixed text that tells search engines which pages they may crawl (the public site) and which they may not (the app, the admin panel, the API, one-time links). It reads nothing from the database and repeats nothing the caller sent; which of the two fixed texts is sent depends only on the Host asked for, or on ?surface=.',
    protect: ['rate-limit', 'public-data'],
    routes: ['GET /robots.txt', 'GET /api/site/robots.txt'],
  },
  {
    class: 'public',
    reason: 'Blog pages served by the site itself when FRONTEND_DIST is set (same tags as /api/preview/blog).',
    protect: ['rate-limit', 'public-data'],
    optional: true,
    routes: ['GET /blog', 'GET /blog/:slug'],
  },
  {
    class: 'public',
    reason: 'The site\'s Contact page: a visitor writes to QRCard itself. It stores one message (length-capped, strict fields, a hidden field that catches scripts, the same message kept once a day) and answers with a confirmation only; nothing stored is read back. Two limits per network address: 20 requests in 10 minutes and 5 accepted messages an hour. Messages are read only under /api/admin/site-messages.',
    protect: ['rate-limit', 'recaptcha', 'write-only'],
    routes: ['POST /api/site/contact'],
  },
  {
    class: 'public',
    reason: 'Forms a visitor fills in on someone\'s card: share a contact, ask for the number or CV, ask for an appointment, leave feedback. Each stores an entry for that one profile and reads nothing of the owner\'s.',
    protect: ['rate-limit', 'write-only'],
    routes: [
      'POST /api/contacts/public/:username',
      'POST /api/profile/public/:username/access-request',
      'POST /api/appointments/public/:username',
      'POST /api/feedback/public/:username',
      'POST /api/inquiries/public/:username',
    ],
  },
  {
    class: 'public',
    reason: 'The visitor follows up their own request with the random token they were given. The token is looked up together with the profile, so it works nowhere else.',
    protect: ['rate-limit', 'unguessable-token'],
    routes: [
      'GET /api/profile/public/:username/access-request/:token',
      'GET /api/appointments/public/:username/:token',
      'POST /api/appointments/public/:username/:token/accept',
      'POST /api/appointments/public/:username/:token/decline',
      'POST /api/appointments/public/:username/:token/cancel',
    ],
  },
  {
    class: 'public',
    reason: 'Split mode: the owner\'s browser hands in the one-use, 5-minute marker the signed-in app gave it and gets a token that only says "do not count my own visits to this profile". It reads and changes nothing.',
    protect: ['rate-limit', 'credentials'],
    routes: ['POST /api/profile/public/:username/owner-token'],
  },
  {
    class: 'public',
    reason: 'A team invitation is read or declined with the link alone (no account needed to say no). The token is random, stored hashed, and stops working once answered or replaced.',
    protect: ['rate-limit', 'unguessable-token'],
    routes: ['GET /api/teams/invites/:token', 'POST /api/teams/invites/:token/decline'],
  },

  {
    class: 'public',
    reason: 'The public ID check (Verified Staff / student ID): the record behind the code printed on a member\'s card, for a team whose owner switched the check on. It answers the company, the member\'s name, job title, status and last valid day, and nothing else (team.verify.rules.js publicRecord); an unknown code, a malformed one, a team with the check off and a hidden former member all get the same 404. The code is 50 random bits and the lookup is limited to 30 per 10 minutes per network address, hits and misses alike.',
    protect: ['rate-limit', 'public-data'],
    routes: ['GET /api/teams/verify/:code'],
  },
  {
    class: 'public',
    reason: 'A business\'s open queues as anyone in the waiting room may see them: the queue\'s name, the number being served, how many are waiting and an estimated wait. Numbers and counts only, never a name, a phone or a ticket token.',
    protect: ['rate-limit', 'public-data'],
    routes: ['GET /api/queues/public/:username'],
  },
  {
    class: 'public',
    reason: 'A visitor takes a number in one queue of one business. It stores their ticket (an optional name and phone) and answers only that ticket; it is refused for a closed or full queue and for a card that is switched off.',
    protect: ['rate-limit', 'write-only'],
    routes: ['POST /api/queues/public/:username/:queueId/join'],
  },
  {
    class: 'public',
    reason: 'The visitor follows or gives up their own place in a queue with the random token of their ticket (24 random bytes, unique, kept in their browser). It answers that one ticket and the queue\'s public counts.',
    protect: ['rate-limit', 'unguessable-token'],
    routes: ['GET /api/queues/public/ticket/:token', 'POST /api/queues/public/ticket/:token/leave'],
  },

  {
    class: 'public',
    reason: 'The code step of a two-step sign-in. The caller holds the challenge the password, Google or SMS step gave it (32 random bytes, stored as a keyed hash, 5 minutes, single use, bound to the account and to the address it was asked on) and a code from the authenticator app or a recovery code. The challenge is never accepted as a session anywhere. Wrong codes are limited per network address and, in the database, per account with a growing wait.',
    protect: ['rate-limit', 'credentials', 'unguessable-token'],
    routes: ['POST /api/auth/2fa/verify'],
  },
  {
    class: 'public',
    reason: 'The link that completes a change of email address, opened from the NEW mailbox: the page asks what the link would do, then confirms with a POST (never a GET). The token is 32 random bytes, stored as a keyed hash, single use, 24 hours. Confirming signs nobody in: it ends every session of the account.',
    protect: ['rate-limit', 'unguessable-token'],
    routes: ['POST /api/auth/email-change/preview', 'POST /api/auth/email-change/confirm'],
  },

  /* ── Identity: a verified token, before the account exists ──────────────────────────────── */
  {
    class: 'identity',
    reason: 'First sign-in with Firebase creates the account. Joining an existing account by email needs an address the provider has verified.',
    protect: ['firebase-token'],
    routes: ['POST /api/auth/sync'],
  },

  /* ── The signed-in account itself ───────────────────────────────────────────────────────── */
  {
    class: 'user',
    reason: 'The caller\'s own account. Changing the password and deleting the account also ask for the current password (or, for Google-only accounts, the username).',
    routes: [
      'GET /api/auth/me', 'POST /api/auth/plan-prompt-done', 'POST /api/auth/change-password', 'POST /api/auth/logout-all', 'DELETE /api/auth/delete-account',
      // The caller's own mobile number: add or change it with a code sent to the new number, or remove it.
      'POST /api/auth/phone/request-otp', 'POST /api/auth/phone/verify-otp', 'DELETE /api/auth/phone',
    ],
  },

  {
    class: 'user',
    reason: 'The caller\'s own sign-in security and identity (modules/account), always by the caller\'s id and never by an id in the request: two-step sign-in, changing the email address (a username is permanent: nothing changes it), downloading the account\'s data, its language. Every change asks for the current password, and the code when two-step sign-in is on, in the same request; is limited per network address and per account; and tells the account by email.',
    routes: [
      'GET /api/auth/2fa', 'POST /api/auth/2fa/setup', 'POST /api/auth/2fa/enable', 'POST /api/auth/2fa/disable', 'POST /api/auth/2fa/recovery-codes',
      'GET /api/auth/email-change', 'POST /api/auth/email-change', 'POST /api/auth/email-change/resend', 'DELETE /api/auth/email-change',
      'POST /api/auth/export', 'PUT /api/auth/language',
    ],
  },

  /* ── Signed-in areas: everything is the caller's own, keyed by req.user.id ──────────────── */
  { class: 'user', prefix: '/api/profile', reason: 'The caller\'s own profile, draft and files (always looked up by the caller\'s id).' },
  { class: 'user', prefix: '/api/qr', reason: 'The caller\'s own QR codes.' },
  { class: 'user', prefix: '/api/ai', reason: 'Writing help for the caller\'s own profile; rate limited and metered by plan.' },
  { class: 'user', prefix: '/api/orders', reason: 'Placing and listing the caller\'s own print orders. Prices are worked out on the server.' },
  { class: 'user', prefix: '/api/payments', reason: 'Which payment providers are switched on.' },
  { class: 'user', prefix: '/api/links', reason: 'The caller\'s own links.' },
  { class: 'user', prefix: '/api/contacts', reason: 'The caller\'s own contacts.' },
  { class: 'user', prefix: '/api/analytics', reason: 'Numbers for the caller\'s own card.' },
  { class: 'user', prefix: '/api/cards', reason: 'The caller\'s own cards.' },
  { class: 'user', prefix: '/api/teams', reason: 'The team the caller owns (found by owner id), or creating one.' },
  { class: 'user', prefix: '/api/notifications', reason: 'The caller\'s own notifications and email switches.' },
  { class: 'user', prefix: '/api/verification', reason: 'The caller\'s own verified-email badges.' },
  { class: 'user', prefix: '/api/rewards', reason: 'The caller\'s own referral code and credit.' },
  { class: 'user', prefix: '/api/plans', reason: 'The caller\'s own plan and usage, the plans on sale, a price quote (POST /quote: the caller\'s own change credit, store credit and a typed coupon, rate limited), ending the caller\'s own plan (POST /end-now), and starting and listing the caller\'s own plan purchases. Amounts are worked out on the server; none of these takes another account\'s id.' },
  { class: 'user', prefix: '/api/appointments', reason: 'Appointment requests sent to the caller.' },
  { class: 'user', prefix: '/api/feedback', reason: 'Feedback sent to the caller.' },
  { class: 'user', prefix: '/api/queues', reason: 'The caller\'s own queues (found by the caller\'s id), and creating one.' },
  { class: 'user', prefix: '/api/inquiries', reason: 'Inquiries visitors sent to the caller through their inquiry form, and the CSV of them.' },

  // Addresses with a parameter that is not a record id.
  {
    class: 'user',
    reason: 'The parameter is a kind (ONLINE/OFFLINE, WORK/STUDY), not a record id: the row is found by the caller\'s id and that kind.',
    routes: ['DELETE /api/qr/:type', 'DELETE /api/verification/:kind'],
  },
  {
    class: 'user',
    reason: 'Any signed-in account may accept an invitation it holds the link to; the token (random, hashed, single use) is the proof, and joining with another email needs an explicit confirmation.',
    routes: ['POST /api/teams/invites/:token/accept'],
  },

  /* ── Records that must belong to the caller ─────────────────────────────────────────────── */
  {
    ...owned('AccessRequest', 'profile.service: accessRequest where { id, user_id: caller } for both the read and the write'),
    reason: 'Requests visitors sent to the caller for their number or CV.',
    routes: ['PATCH /api/profile/access-requests/:id', 'DELETE /api/profile/access-requests/:id'],
  },
  {
    ...owned('PrintingOrder (and its print file, receipt and payment proof)', 'order.service getUserOrder(): printingOrder.findFirst({ id, user_id: caller }) runs first in every one of these, before any file is read, stored or deleted'),
    reason: 'One of the caller\'s own orders. The files are private: not under /uploads, only here.',
    routes: [
      'GET /api/orders/:id',
      'GET /api/orders/:id/reorder',
      'GET /api/orders/:id/events',
      'GET /api/orders/:id/print-file',
      'GET /api/orders/:id/receipt',
      'GET /api/orders/:id/payment-proof',
      'POST /api/orders/:id/payment-proof',
      'PATCH /api/orders/:id/cancel',
    ],
  },
  {
    ...owned('PrintingOrder / PlanPurchase / Payment named in the body (order_id, plan_purchase_id, reference)', 'payment.service findOwnOrder() / findOwnPurchase() / findOwnPayment(): where { ..., user_id: caller }, before the provider is called'),
    reason: 'Paying for one of the caller\'s own orders or plan purchases (exactly one of the two per request). The amount comes from the order or the purchase, never from the request.',
    routes: ['POST /api/payments/initiate', 'POST /api/payments/esewa/verify', 'POST /api/payments/khalti/verify', 'POST /api/payments/recheck'],
  },
  {
    ...owned('PlanPurchase (and its receipt and transfer slip)', 'plan.purchase.service findOwn() / getOwnPaidPurchase(): planPurchase.findFirst({ id, user_id: caller }) runs first in every one of these, before any file is read, stored or deleted'),
    reason: 'One of the caller\'s own plan purchases. The transfer slip is private: not under /uploads, only here and under /api/admin. Paying one online goes through POST /api/payments/initiate, where payment.service findOwnPurchase() applies the same check.',
    routes: [
      'PATCH /api/plans/purchases/:id/cancel',
      'GET /api/plans/purchases/:id/receipt',
      'GET /api/plans/purchases/:id/payment-proof',
      'POST /api/plans/purchases/:id/payment-proof',
    ],
  },
  {
    ...owned('ProfileLink', 'links.routes: where { id, user_id: caller } on every read and write (reorder skips ids that are not the caller\'s)'),
    reason: 'One of the caller\'s own links.',
    routes: ['PUT /api/links/reorder', 'PUT /api/links/:id', 'DELETE /api/links/:id'],
  },
  {
    ...owned('Contact', 'contacts.routes: where { id, user_id: caller } on every read and write (bulk skips ids that are not the caller\'s)'),
    reason: 'One of the caller\'s own contacts.',
    routes: ['POST /api/contacts/bulk', 'PATCH /api/contacts/:id', 'DELETE /api/contacts/:id'],
  },
  {
    ...owned('UserCard', 'cards.routes ownCard(): userCard.findFirst({ id, user_id: caller }) before anything else, and the write is scoped to the caller again'),
    reason: 'One of the caller\'s own cards: its content, its address (claimed under the username lock, cards/card.store.js), its page on or off, its two QR codes.',
    routes: ['PATCH /api/cards/:id', 'POST /api/cards/:id/activate', 'GET /api/cards/:id/qr', 'DELETE /api/cards/:id'],
  },
  {
    ...owned('Notification', 'notification.service findOwn(): where { id, user_id: caller }'),
    reason: 'One of the caller\'s own notifications.',
    routes: ['PATCH /api/notifications/:id/read', 'DELETE /api/notifications/:id'],
  },
  {
    ...owned('Appointment', 'appointment.service findOwn(): where { id, user_id: caller }'),
    reason: 'An appointment request sent to the caller.',
    routes: ['PATCH /api/appointments/:id', 'DELETE /api/appointments/:id'],
  },
  {
    ...owned('Feedback', 'feedback.service findOwn(): where { id, user_id: caller }'),
    reason: 'Feedback sent to the caller.',
    routes: ['PATCH /api/feedback/:id/read', 'PATCH /api/feedback/:id/publish', 'DELETE /api/feedback/:id'],
  },
  {
    ...owned('Inquiry', 'inquiry.service findOwn(): where { id, user_id: caller }'),
    reason: 'An inquiry a visitor sent to the caller.',
    routes: ['GET /api/inquiries/:id', 'PATCH /api/inquiries/:id', 'DELETE /api/inquiries/:id'],
  },

  {
    ...owned('Queue (and its QueueTicket rows)', 'queue.service: queue.findFirst / updateMany / deleteMany where { id, user_id: caller }; the console actions lock that row first and only ever touch tickets of that queue'),
    reason: 'One of the caller\'s own queues: its console, its settings, adding a walk-in and calling people.',
    routes: ['GET /api/queues/:id', 'PATCH /api/queues/:id', 'DELETE /api/queues/:id', 'POST /api/queues/:id/tickets', 'POST /api/queues/:id/action'],
  },

  /* ── Teams ──────────────────────────────────────────────────────────────────────────────── */
  {
    ...teamOwned(),
    reason: 'Running a team: branding and locks, the dashboard, inviting, switching a member\'s card off or on, removing a member. Owner only; a member row is also matched to that team.',
    routes: [
      'PATCH /api/teams/:id',
      'POST /api/teams/:id/logo',
      'GET /api/teams/:id/dashboard',
      'POST /api/teams/:id/members',
      'POST /api/teams/:id/members/bulk',
      'POST /api/teams/:id/members/:memberId/invite',
      'PATCH /api/teams/:id/members/:memberId',
      'DELETE /api/teams/:id/members/:memberId',
    ],
  },
  {
    ...teamOwned('team.verify.routes ownedTeam(): team.findFirst({ id, owner_id: caller }) before anything else; member rows are matched to that team in the read and in the write'),
    reason: 'The public ID check of the caller\'s own team: switching it on or off, the team\'s kind, each member\'s staff number, last valid day and code. Owner only.',
    routes: [
      'GET /api/teams/:id/verify',
      'PATCH /api/teams/:id/verify',
      'POST /api/teams/:id/verify/validity',
      'PATCH /api/teams/:id/verify/members/:memberId',
      'POST /api/teams/:id/verify/members/:memberId/regenerate',
      'GET /api/teams/:id/verify/members/:memberId/card',
    ],
  },
  {
    ...teamOwned('plan.team.routes ownedTeam(): team.findFirst({ id, owner_id: caller }) before anything is read, priced or created'),
    reason: 'The team\'s plan: what it is on, its seats, the price of a team plan or of extra seats, and starting a purchase for the team. Owner only: a member sees the plan and the seats read-only through GET /api/teams/membership and cannot buy. The purchase belongs to the owner\'s account and is paid through the plan purchase routes.',
    routes: ['GET /api/teams/:id/plan', 'POST /api/teams/:id/plan/quote', 'GET /api/teams/:id/plan/purchases', 'POST /api/teams/:id/plan/purchases'],
  },
  {
    ...teamOwned('order.service planTeamOrder(): team.findFirst({ id: body.team_id, owner_id: caller }) and members matched to that team, before pricing or placing'),
    reason: 'Ordering cards for the team\'s members: the team\'s owner only.',
    routes: ['POST /api/orders/team/quote', 'POST /api/orders/team'],
  },
  {
    class: 'team-member',
    resource: 'The caller\'s own TeamMember row',
    check: 'team.public loadMembership(caller): found by the caller\'s id, never by an id in the request',
    reason: 'A member sees their own membership and may leave. The owner cannot leave their own team.',
    routes: ['GET /api/teams/membership', 'GET /api/teams/membership/id', 'POST /api/teams/leave'],
  },

  /* ── Admin ──────────────────────────────────────────────────────────────────────────────── */
  {
    class: 'admin',
    prefix: '/api/admin',
    reason: 'The admin panel: every account, order, payment, vendor, coupon, plan and team, and site-wide numbers. The whole router sits behind auth + requireRole(\'ADMIN\'), including routers mounted from other modules (coupons, plans). GET /api/admin/plans/readiness is read-only and reports set up / not set up only: no key, secret or account detail. /api/admin/notifications/* and /api/admin/notification-preferences (admin.alerts.routes.js) are the calling admin\'s own bell and switches: every read and write is for req.user.id and type ADMIN only, so another admin\'s notification id is a 404.',
  },
]

module.exports = { RULES, CLASSES, PROTECTIONS, USER_ROLES, ADMIN_ROLES }
