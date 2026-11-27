# Deploying QRCard

This guide assumes nothing. It covers the two stages you will go through:

- **Stage 1: one address.** No domain yet. Everything (landing page, app, admin panel) lives on
  the one address your host gives you. This is how the product has always run.
- **Stage 2: three addresses.** You own a domain. The landing page, the app and the admin
  panel each get their own address. No code changes between the stages: you fill in a few
  settings and rebuild.

There are two things to deploy, and that never changes:

| What | Folder | Kind of host | Example |
|---|---|---|---|
| The **site** (everything people see) | `Frontend/` | a static host: Netlify, Vercel, Cloudflare Pages | `https://qrcard.dev` |
| The **API** (data, sign-in, emails, payments) | `Backend/` | a Node host: Render, Railway, a VPS | `https://api.qrcard.dev` |

The site is **one build, deployed once**. In Stage 2 that single deployment simply answers on
three hostnames.

---

## 1. How the three addresses work

| Address | Production | On your machine | What it serves | Opens on |
|---|---|---|---|---|
| **site** | `https://qrcard.dev` | `http://localhost:5173` | Landing page, pricing, Privacy and Terms, every public profile (`/u/name` and the short forms `/s/`, `/n/`, `/v/`), the "verify human" page, team invitation links | the landing page |
| **app** | `https://app.qrcard.dev` | `http://app.localhost:5173` | Log in, sign up, the emailed-code pages, and the whole signed-in user area (dashboard, profile editor, orders, settings) | `/login`, or `/dashboard` when signed in |
| **admin** | `https://admin.qrcard.dev` | `http://admin.localhost:5173` | The admin sign-in page and the admin panel, nothing else | `/login`, or `/dashboard` when signed in |

What happens when someone opens a page on the wrong address: the site sends them to the right
one, keeping the path, the query string and the `#` part.

- An admin page opened on the site or the app goes to the admin address.
- Log in, sign up or any user-area page opened on the site goes to the app.
- A public profile, Privacy, Terms opened on the app or admin address goes to the site.
- Anything else shows that address's own "Page Not Found".

Things worth knowing:

- **Admin paths are shorter on the admin address**: `/orders`, `/users`, `/settings` instead of
  `/admin-orders`, `/admin-users`, `/admin-settings`. Old `/admin-…` links keep working: they
  are redirected, with everything after the `?` intact.
- **Each address has its own sign-in.** A browser keeps what it stores per address, so being
  signed in on the app does not sign you in on the admin panel. An admin who wants to edit
  their own card signs in on the app; to run the platform they sign in on the admin address.
  The server enforces this too (see "What the API does differently" below).
- **The landing page always offers Log In and Get Started** (it cannot see whether you are
  signed in on the app). They open the app in a new tab; if you are already signed in there,
  the app's log-in page takes you straight to your dashboard.
- **Language and theme follow you.** A link from one address to another carries `?lang=ne`
  and/or `?theme=dark` when they are not the defaults; the receiving page stores them and
  removes them from the address bar.
- **Your own visits are not counted.** "View My Profile" in the app opens your public profile
  with a one-time marker; your browser then remembers (for 180 days, for that profile only)
  that it is the owner's, and those visits are left out of your analytics. If you open your
  profile some other way on a new browser, that visit is counted like anyone's.
- **Preview of unpublished changes** is a page of the app in Stage 2 (`/preview`); in Stage 1
  it stays `/u/yourname?preview=1`.

### What the API does differently in Stage 2

Only when the three addresses are all different:

1. A browser may call `/api/admin/…` only from the admin address. From anywhere else it gets
   `403 ADMIN_ORIGIN_REQUIRED`.
2. A sign-in is tied to the address it was made on. A session from the app is refused by the
   admin API even for an admin account, and a session from the admin panel is refused by the
   user area (`403 SESSION_WRONG_SURFACE`).
3. The admin address signs in administrators only. Anyone else gets the same answer as a
   wrong password.

In Stage 1 none of these three rules exist.

---

## 2. Stage 1: one address (no domain yet)

You have one address for the site (say `https://qrcard.netlify.app`) and one for the API (say
`https://qrcard-api.onrender.com`).

### Backend settings (on the Node host)

```
NODE_ENV=production
SITE_URL=https://qrcard.netlify.app
APP_BASE_URL=https://qrcard-api.onrender.com
JWT_SECRET=<a long random value, see the table in section 5>
DATABASE_URL=<your Postgres connection string>
```

Do **not** set `APP_URL` or `ADMIN_URL`. (If your host still has `CLIENT_BASE_URL` from before,
it keeps working as `SITE_URL`; rename it when convenient.)

Everything else (mail, storage, payments, Google sign-in, reCAPTCHA) is in the table in
section 5.

### Frontend settings (on the static host, as build environment variables)

```
VITE_API_URL=https://qrcard-api.onrender.com/api
VITE_GOOGLE_CLIENT_ID=<your Google client id>
VITE_RECAPTCHA_SITE_KEY=<your reCAPTCHA v3 site key>
```

Do **not** set `VITE_SITE_URL`, `VITE_APP_URL` or `VITE_ADMIN_URL`.

Build command `npm run build`, publish folder `dist`, base folder `Frontend`. The file
`Frontend/public/_redirects` (`/* /index.html 200`) makes every page address load the site on
Netlify and Cloudflare Pages; on Vercel add the equivalent rewrite (section 3, step 3).

> **Changed:** a build with `VITE_API_URL` unset used to call one particular hosted backend.
> It now calls `/api` on the site's own host. So always set `VITE_API_URL` on a static host.
> (`Frontend/.env.production` already sets it for this project: check it holds your API's
> address.)

### What to expect

Exactly what you had before: `/login`, `/dashboard`, `/admin`, `/admin-orders`, `/u/name` all on
the one address.

### Check it works

1. `https://qrcard-api.onrender.com/health` shows `{"success":true,...}`.
2. Open the site: the landing page loads, and the pricing section shows plans (that is an API
   call: if it stays empty, see "CORS errors" in section 6).
3. Sign up, sign in, open your public profile.
4. Open `/admin` and sign in as the admin.

---

## 3. Stage 2: three addresses (you have a domain)

Do the steps in this order. Until the last step, the site keeps working on its old address.

### Step 1: DNS records

At your domain registrar or DNS provider, create these (your static host shows the exact
values to use when you add each domain in step 2; use those):

| Name | Type | Points to | Becomes |
|---|---|---|---|
| `@` (the bare domain) | `A` / `ALIAS` / `CNAME`-flattening, as your host says | the static host | `https://qrcard.dev` |
| `app` | `CNAME` | the static host | `https://app.qrcard.dev` |
| `admin` | `CNAME` | the static host | `https://admin.qrcard.dev` |

Optional but recommended: `api` as a `CNAME` to your Node host, so the API is
`https://api.qrcard.dev` (add that custom domain on the Node host too). And `www` pointing to
the static host, set there to **redirect** to the bare domain.

### Step 2: add the three domains to the ONE site project

In the same project that already serves the site, add all three as custom domains and wait
until each shows a valid HTTPS certificate.

- **Netlify:** Site configuration → Domain management → Add a domain. Add `qrcard.dev`, then
  `app.qrcard.dev` and `admin.qrcard.dev` as *domain aliases*. `_redirects` already handles
  page addresses.
- **Vercel:** Project → Settings → Domains → add the three. For page addresses add a
  `vercel.json` in `Frontend/` with
  `{ "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }] }` (Vercel does not read
  `_redirects`).
- **Cloudflare Pages:** Project → Custom domains → add the three. `_redirects` is read as is.

Do not create three projects: that would be three builds to keep in step.

### Step 3: backend settings

On the Node host set, then restart:

```
SITE_URL=https://qrcard.dev
APP_URL=https://app.qrcard.dev
ADMIN_URL=https://admin.qrcard.dev
```

Remove `CLIENT_BASE_URL` if it is still there. If the site also answers on `www`, either
redirect `www` at the host (recommended) or add `CORS_ALLOWED_ORIGINS=https://www.qrcard.dev`.

With `NODE_ENV=production` the server **refuses to start** when these are half filled in (for
example `ADMIN_URL` without `APP_URL`), when two are the same and the third differs, when one
is not `https://`, or when one has a path after the host. The log line says which.

### Step 4: frontend settings, then REBUILD

On the static host set the same three values plus the API address, then trigger a new deploy
(these are read at build time):

```
VITE_API_URL=https://api.qrcard.dev/api
VITE_SITE_URL=https://qrcard.dev
VITE_APP_URL=https://app.qrcard.dev
VITE_ADMIN_URL=https://admin.qrcard.dev
```

### Step 5: the services that keep a list of your addresses

- **Google sign-in** (Google Cloud Console → Credentials → your OAuth client → Authorized
  JavaScript origins): add `https://app.qrcard.dev`. (The admin page signs in with a password.)
- **reCAPTCHA** (google.com/recaptcha/admin → your v3 key → Domains): add `qrcard.dev` (this
  covers `app.` and `admin.` too).
- **eSewa / Khalti:** payments now come back to `https://app.qrcard.dev/payment/…`. If your
  merchant account lists allowed return addresses, add the app address.
- **Security header for the admin panel:** on the static host, add the response header
  `Content-Security-Policy: frame-ancestors 'none'` (or `X-Frame-Options: DENY`) so the site
  cannot be shown inside another page. It must be a real header: this one rule is ignored in
  the `<meta>` policy the build adds. On Netlify and Cloudflare Pages that is a `_headers`
  file in `Frontend/public/`:
  ```
  /*
    Content-Security-Policy: frame-ancestors 'none'
    X-Frame-Options: DENY
  ```
  On Vercel it is a `headers` entry in `vercel.json`.

### Step 6: regenerate the QR codes (only if the site address changed)

Printed and saved QR codes hold the site address. If the site moved (for example from
`qrcard.netlify.app` to `qrcard.dev`), run once from `Backend/`:

```
node prisma/regenerate-qr.js --dry-run     # shows what would change
node prisma/regenerate-qr.js
```

Keep the old address redirecting to the new one for cards already printed.

### Verify each address

| Open | You should see |
|---|---|
| `https://qrcard.dev/` | The landing page. Log In and Get Started open `https://app.qrcard.dev/…` in a new tab. |
| `https://qrcard.dev/u/<a username>` | That public profile. |
| `https://qrcard.dev/login` | Lands on `https://app.qrcard.dev/login`. |
| `https://qrcard.dev/admin` | Lands on `https://admin.qrcard.dev/login`. |
| `https://app.qrcard.dev/` | `/login`, or `/dashboard` when signed in. |
| `https://app.qrcard.dev/dashboard` (signed in) | Your dashboard. "View My Profile" opens `https://qrcard.dev/u/you` and the `?own=…` part disappears from the address bar at once. |
| `https://app.qrcard.dev/u/<a username>` | Lands on `https://qrcard.dev/u/<a username>`. |
| `https://app.qrcard.dev/admin-orders?queue=to_send` | Lands on `https://admin.qrcard.dev/orders?queue=to_send`. |
| `https://admin.qrcard.dev/` | The admin sign-in page; after signing in, `/dashboard`. |
| `https://admin.qrcard.dev/login` with an ordinary account | "Invalid email/username or password": only admins sign in here. |
| `https://admin.qrcard.dev/admin-users?user=<id>` | Becomes `/users?user=<id>` with that user's panel open. |
| `https://admin.qrcard.dev/privacy` | Lands on `https://qrcard.dev/privacy`. |
| Sign out on the app / on the admin panel | That address's own `/login`. |

From a terminal:

```bash
# The admin API refuses a page that is not on the admin address:
curl -s -H "Origin: https://app.qrcard.dev" https://api.qrcard.dev/api/admin/dashboard
#   {"success":false,"message":"The admin panel is only available on its own address.","code":"ADMIN_ORIGIN_REQUIRED"}
# ...and gets as far as the sign-in check from the admin address:
curl -s -H "Origin: https://admin.qrcard.dev" https://api.qrcard.dev/api/admin/dashboard
#   {"success":false,"message":"Authorization token required"}
# An address that is not yours is refused outright:
curl -s -o /dev/null -w "%{http_code}\n" -H "Origin: https://example.com" https://api.qrcard.dev/health
#   403
```

### Going back

Remove `APP_URL` and `ADMIN_URL` on the backend, remove the three `VITE_…_URL` values on the
static host, rebuild. Everything is on one address again.

---

## 4. Link previews (WhatsApp, Viber, Messenger, Facebook)

How previews work, and the two ways to wire them up, are in **README.md, section "Link
Previews"**. What changes with three addresses:

- Public profiles live on the **site** address only, so the crawler rule (the Nginx `location`,
  edge function or worker that sends `/u/…`, `/s/…`, `/n/…`, `/v/…` requests from chat-app
  crawlers to `https://<api>/api/preview/…`) belongs on the **site** hostname only. The app and
  admin hostnames never serve a profile and need no rule.
- The blog lives on the **site** address too. The same rule should also cover `/blog` and
  `/blog/*`: send those crawler requests to `https://<api>/api/preview/blog` and
  `https://<api>/api/preview/blog/<slug>` (the README has the Nginx lines). Only published
  articles get tags of their own.
- The preview's canonical address is always built on `SITE_URL` (`https://qrcard.dev/u/name`),
  whichever host the crawler's request reached.
- "Style 2" in the README (`FRONTEND_DIST`, one server for the site and the API) fits Stage 1.
  With three addresses on a static host, use "Style 1".

Check it:

```bash
curl -s -A "WhatsApp/2.23" https://api.qrcard.dev/api/preview/u/<a username> | grep -i 'og:title\|canonical'
curl -s -A "WhatsApp/2.23" https://api.qrcard.dev/api/preview/blog/<a published slug> | grep -i 'og:title\|og:type\|canonical'
```

### The blog and the sitemap

The blog (`/blog`, `/blog/<slug>`) is part of the site and is written in the admin panel
(**Blog**; on the admin address its page is `/posts`, on a shared address `/admin-blog`).
Images uploaded for articles are stored in the public `blog` folder of the file storage, next
to the other uploads, so nothing new needs configuring. An image no article uses any more is
not deleted automatically.

The site is a static single-page app and has no `sitemap.xml` of its own. The API produces one:

```
GET https://<api>/api/site/sitemap.xml
```

It lists the landing page, `/blog`, `/privacy`, `/terms` and every **published** article, all
on `SITE_URL`. Public profiles are deliberately not listed. To expose it where search engines
look for it, add a rewrite (a proxy, not a redirect) on the **site** hostname:

```nginx
# Example to adapt.
location = /sitemap.xml {
  proxy_pass https://your-api.onrender.com/api/site/sitemap.xml;
}
```

On Netlify the same thing is one line in `Frontend/public/_redirects`, placed ABOVE the
catch-all `/*` line (status `200` makes it a rewrite):

```
/sitemap.xml  https://your-api.onrender.com/api/site/sitemap.xml  200
```

With "Style 2" (`FRONTEND_DIST`) the same server answers `/api/site/sitemap.xml`; put a
reverse-proxy rule for `/sitemap.xml` in front of it the same way. Search engines are told
about the sitemap by `robots.txt`: see the next section.

### robots.txt and what search engines may index

There are two texts (`Backend/src/modules/site/robots.js`):

- the **site** text: public pages may be crawled (the landing page, the blog, public
  profiles); the app's and the admin panel's pages, `/api/`, the owner's `/preview`, sign-in
  pages and every page opened with a one-time link or code (`/confirm-…`, `/team-invite/`,
  `/payment/`, `/verify-human`, …) may not. It ends with `Sitemap: <SITE_URL>/sitemap.xml`;
- the **private** text, `Disallow: /`, for the app address, the admin address and the API's
  own host.

Where each is served:

| How the site is hosted | What answers `/robots.txt` | What you do |
| --- | --- | --- |
| "Style 2": this server also serves the built site (`FRONTEND_DIST`), or a reverse proxy sends the site's hosts to it | The API itself, at `/robots.txt`, chosen by the `Host` asked for: the host of `SITE_URL` gets the site text; the hosts of `APP_URL` and `ADMIN_URL` and any other host get the private text | Set `SITE_URL` (and in Stage 2 `APP_URL`, `ADMIN_URL`). Behind a proxy, forward the original `Host` (`X-Forwarded-Host`) and keep `TRUST_PROXY` right. If no site address is configured at all the server cannot tell its hosts apart and answers the site text everywhere |
| A static host, **one address** (Stage 1) | The file `Frontend/public/robots.txt` (the site text without the `Sitemap:` line), shipped with the build | Nothing is required. To add the `Sitemap:` line, forward the file to the API with one line in `_redirects`, above the catch-all: `/robots.txt  https://your-api.onrender.com/api/site/robots.txt  200!` |
| A static host, **three addresses** (Stage 2) | The same static file on all three hosts unless you add per-host rules | Add the rules below so the app and admin hosts answer `Disallow: /` |
| The API's own host (`api.qrcard.dev`) | The API, at `/robots.txt`: the private text | Nothing |

Per-host rules for Stage 2 on a static host (replace the addresses with yours; the `!` forces
the rule over the static file):

```
# Netlify: Frontend/public/_redirects, ABOVE the catch-all "/*" line
https://app.qrcard.dev/robots.txt    https://your-api.onrender.com/api/site/robots.txt?surface=app    200!
https://admin.qrcard.dev/robots.txt  https://your-api.onrender.com/api/site/robots.txt?surface=admin  200!
/robots.txt                          https://your-api.onrender.com/api/site/robots.txt                200!
```

On Vercel use three `rewrites` in `vercel.json` with a `has: [{ "type": "host", "value":
"app.qrcard.dev" }]` condition on the first two; on Cloudflare Pages `_redirects` cannot match
a host, so use a Transform/Redirect Rule (or a Pages Function at `functions/robots.txt.js`)
that fetches the same three API addresses by hostname. Without these rules the app and admin
hosts serve the site text, which still closes every page they have (those pages are all in
its `Disallow` list); the rules are what makes them a plain `Disallow: /`.

Three more layers do not depend on the host at all:

- every answer under `/api` carries `X-Robots-Tag: noindex, nofollow`, except the sitemap,
  `robots.txt` and the link-preview pages (they stand in for public pages);
- the app itself puts `<meta name="robots" content="noindex">` on every page of the app and
  admin addresses, on sign-in and one-time-link pages, on the owner's preview and on a public
  profile address whose card is switched off, not claimed yet or missing
  (`Frontend/src/config/robots-meta.js`);
- in "Style 2" the same pages are also sent with an `X-Robots-Tag: noindex` header.

Check it:

```
curl -s https://qrcard.dev/robots.txt | head -5            # Allow: / … and a Sitemap: line
curl -s https://app.qrcard.dev/robots.txt                  # User-agent: *  /  Disallow: /
curl -s https://admin.qrcard.dev/robots.txt                # the same
curl -sI https://api.qrcard.dev/api/plans/public | grep -i x-robots-tag
```

After changing a page's address or adding a page, run `node --test
src/modules/site/robots.test.js` in `Backend/`: it reads the app's real route table and fails
when a signed-in or admin page is crawlable or a public page is not, and when
`Frontend/public/robots.txt` no longer matches (rewrite it with
`node -e "require('fs').writeFileSync('../Frontend/public/robots.txt', require('./src/modules/site/robots').buildRobots('site'))"`).

The first three articles come from `Backend/prisma/blog-seed.js` (`node prisma/blog-seed.js`,
safe to run twice, refuses to run with `NODE_ENV=production`). On a production database, write
or paste articles in the admin panel instead.

---

## 5. Every setting

"Required" means the product does not work properly without it in production.

### Backend (`Backend/.env` locally; the host's environment variables in production)

| Name | Required? | Example | Without it |
|---|---|---|---|
| `NODE_ENV` | yes | `production` | Runs in development mode: weak-secret and address mistakes only warn, `localhost` origins are trusted, emails can be redirected. |
| `PORT` | host sets it | `5000` | Listens on 5000. |
| `DATABASE_URL` | yes | `postgresql://…` | The server cannot read or write anything. |
| `DIRECT_URL` | for Prisma migrations with a pooled database | `postgresql://…:5432/…` | Migrations fail on a pooler connection. |
| `JWT_SECRET` | yes | 64 random characters | In production the server refuses to start when it is missing, shorter than 32 characters or a placeholder. Generate: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `JWT_EXPIRES_IN` | no | `7d` | Ordinary sessions last 7 days (never more than 30). |
| `ADMIN_JWT_EXPIRES_IN` | no | `12h` | Admin sessions last 12 hours (never more than 24). |
| `LEGACY_TOKENS_UNTIL` | no | `2026-12-01` | Sessions from before the session update are accepted until they expire. |
| `VISITOR_KEY_SECRET` | no | random value | Visitor counting uses a key made from `JWT_SECRET`; rotating that secret counts everyone as new once. |
| `SITE_URL` | yes | `https://qrcard.dev` | QR codes, saved-contact links, emails and link previews hold a broken address; the site's own origin is not allowed to call the API (CORS). |
| `APP_URL` | Stage 2 only | `https://app.qrcard.dev` | One address (Stage 1). Set together with `ADMIN_URL` or not at all. |
| `ADMIN_URL` | Stage 2 only | `https://admin.qrcard.dev` | One address (Stage 1). Set together with `APP_URL` or not at all. |
| `CLIENT_BASE_URL` | deprecated | | Old name for `SITE_URL`; still read when `SITE_URL` is unset. |
| `CORS_ALLOWED_ORIGINS` | no | `https://www.qrcard.dev` | Only the three addresses above may call the API from a browser. |
| `CORS_ALLOW_LOCALHOST` | no | `true` | In production a site on `http://localhost` cannot call the API (as it should be; switch on only while debugging against the live API). |
| `APP_BASE_URL` | yes without R2 | `https://api.qrcard.dev` | Links to uploaded files stored on the server are broken. |
| `TRUST_PROXY` | no | `1` | Defaults to 1 in production, 0 locally. Wrong value: rate limits and visitor counting see the proxy's address instead of the visitor's. |
| `DISABLE_PAYMENT_RECONCILIATION` | no | unset | Set to `1` only if another worker checks open eSewa/Khalti attempts. The API checks up to 25 open attempts every hour, starting two minutes after launch. |
| `GOOGLE_CLIENT_ID` | for Google sign-in | `…apps.googleusercontent.com` | "Continue with Google" is refused. Must equal the site's `VITE_GOOGLE_CLIENT_ID`. |
| `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` (or `FIREBASE_SERVICE_ACCOUNT_JSON`, or `GOOGLE_APPLICATION_CREDENTIALS`) | only if Firebase sign-in is used | | Firebase tokens are not accepted; password and Google sign-in are unaffected. |
| `ADMIN_FIREBASE_UID`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_USERNAME` | only for the seed / create-admin scripts | | The scripts use their defaults. Change the admin password after the first sign-in. |
| `RECAPTCHA_SITE_KEY`, `RECAPTCHA_SECRET_KEY` | recommended | a reCAPTCHA **v3** pair | With either missing, the bot check on sign-in, sign-up, password reset and the site's Contact form is skipped. The key's domain list at Google must include the **site** address as well as the app and admin addresses: the Contact form is on the site. |
| `RECAPTCHA_MIN_SCORE` | no | `0.5` | Requests scoring below 0.5 are refused. |
| `RESEND_API_KEY` | for any email | `re_…` | No emails: sign-up confirmation links, password resets, team invitations and notifications are not sent. **Nobody can sign up with an email address without it**: the account is created only from the emailed link (Google and mobile-number sign-up are unaffected). |
| `EMAIL_FROM` | with Resend | `noreply@qrcard.dev` | Resend refuses to send. |
| `EMAIL_REDIRECT_TO` | development only | `delivered@resend.dev` | Emails go to the real recipient. Ignored in production. |
| `LOG_SIGNUP_LINKS` | development only | `1` | Unset: the confirmation link of an email sign-up exists only in the email. Set to `1` (and `NODE_ENV` not `production`), the server writes each link to its log as `[signup-link] <address> <link>`, so a sign-up can be finished locally without a mail provider. Ignored in production: the link creates an account. |
| `REQUIRE_ADMIN_2FA` | optional | `1` | Default off. Two-step sign-in (authenticator app) is offered to every account in Settings and recommended to administrators. Set to `1` to require it for administrators: an admin account without it is refused under `/api/admin` (403 `ADMIN_TWO_STEP_REQUIRED`) and the panel sends it to its Settings page to turn it on. Turn it on for your own admin account BEFORE setting this. The two-step secrets are encrypted with a key derived from `JWT_SECRET`: changing `JWT_SECRET` makes every stored secret unreadable, so those accounts need "Reset Two-Step Sign-In" from the admin panel (or the column cleared) afterwards. `LOG_SIGNUP_LINKS=1` (development only) also logs the confirmation link of an email change as `[email-change-link] <new address> <link>`. After deploying this version run `node prisma/backfill-email-key.js` (dry run), then with `--apply`, once. |
| `CONTACT_INBOX_EMAIL` | recommended | `hello@qrcard.dev` (one address) | Nobody is emailed when a visitor uses the site's Contact page. Messages are still stored and shown in the admin panel under Messages, which also says whether this is set. A value that is not one plain address is treated as unset. |
| `SMS_PROVIDER` | for sign-in by mobile number | `sparrow` | Unset (or `log`): in production every request for an SMS code answers 503 "SMS is not set up" (sign-up, sign-in and password reset by mobile number do not work; email and Google sign-in are unaffected). In development the code is written to the server log instead. |
| `SPARROW_SMS_TOKEN`, `SMS_FROM` | with `SMS_PROVIDER=sparrow` | the token and sender identity from the Sparrow SMS dashboard | SMS is treated as not set up (503). **The Sparrow integration has not been tested against the live service**: confirm the endpoint and the `token` / `from` / `to` / `text` parameter names in Sparrow's current API documentation and send yourself a code before going live. |
| `SPARROW_SMS_URL` | no | `https://api.sparrowsms.com/v2/sms/` | The default endpoint is used. Must be `https`. |
| `NOTIFY_EMAIL_DRY_RUN` | no | `1` | Notification emails are sent for real. With `1` they are built and logged only. |
| `DISABLE_NOTIFICATION_JOB` | no | `1` | The hourly reminders / daily summaries job runs. Set `1` on extra copies of the server. |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_URL` | for file storage in production | | Uploads (photos, CVs, print files) fail or are kept on the server's own disk, which most hosts wipe on every deploy. |
| `MINIO_ENDPOINT`, `MINIO_ACCESS_KEY`, `MINIO_SECRET_KEY`, `MINIO_BUCKET_NAME` | local storage only | `http://localhost:9000` | Local uploads use the built-in defaults. |
| `GROQ_API_KEY` | for AI features | | Bio writer, follow-up drafts and "Scan Paper Card" are unavailable. |
| `GROQ_TEXT_MODEL`, `GROQ_VISION_MODEL` | no | | The built-in default models are used. |
| `GEMINI_API_KEY` | no | | Only the older Gemini-backed helper is unavailable; the AI features above use Groq. |
| `ESEWA_MODE`, `ESEWA_PRODUCT_CODE`, `ESEWA_SECRET_KEY` | for eSewa | `test` / `live` | eSewa shows as "Not Set Up Yet". |
| `ESEWA_FORM_URL`, `ESEWA_STATUS_URL` | going live with eSewa | | The addresses the mode picks are used; confirm the live status address with eSewa first. |
| `KHALTI_MODE`, `KHALTI_SECRET_KEY` | for Khalti | `test` / `live` | Khalti shows as "Not Set Up Yet". |
| `KHALTI_BASE_URL` | no | | The address the mode picks is used. |
| `BANK_NAME`, `BANK_ACCOUNT_NAME`, `BANK_ACCOUNT_NUMBER`, `BANK_BRANCH` | for bank transfer | | Bank transfer shows as "Not Set Up Yet". |
| `FONEPAY_QR_URL` | no | `https://…/qr.png` | No Fonepay QR is shown next to the bank details. |
| `ENFORCE_PLAN_LIMITS` | no | `true` | Plan limits are counted and shown but nothing is refused. |
| `ANALYTICS_TIMEZONE` | no | `Asia/Kathmandu` | Days in analytics are cut in Nepal time. |
| `FRONTEND_DIST` | no (Stage 1, one server) | `../Frontend/dist` | The API does not serve the site; use a static host. |

### Frontend (build-time; `Frontend/.env.local` locally, the static host's build variables in production)

All of these are public. Never put a secret in a `VITE_` variable.

| Name | Required? | Example | Without it |
|---|---|---|---|
| `VITE_API_URL` | yes on a static host | `https://api.qrcard.dev/api` | The site calls `/api` on its own host: every request fails unless that host forwards `/api` to the backend. |
| `VITE_SITE_URL`, `VITE_APP_URL`, `VITE_ADMIN_URL` | Stage 2 only (all three) | `https://qrcard.dev`, `https://app.qrcard.dev`, `https://admin.qrcard.dev` | One address. With only one or two set, or two the same, they are ignored (the browser console says why). |
| `VITE_GOOGLE_CLIENT_ID` | for Google sign-in | `…apps.googleusercontent.com` | The Google button does not work. |
| `VITE_RECAPTCHA_SITE_KEY` | recommended | the v3 site key | The key built into the code is used; with a different secret on the backend every sign-in is refused. Keep the two in step. |
| `VITE_RECAPTCHA_MODE` | no | `v3` | `v3`. Use `invisible` or `checkbox` only with a v2 key of that kind. |
| `VITE_CSP` | no | `off` | The build adds a Content-Security-Policy to `index.html`. |
| `VITE_PWA` | no | `off` | The build registers the service worker that makes the app installable and shows the saved offline card (section 10). `off` is the kill switch: no worker, and one left by an earlier build is unregistered and its caches deleted. |

---

## 6. Common mistakes

**Mixed `http` and `https`.** A page on `https://` cannot call an API on `http://`: the browser
blocks it silently and the page looks empty. Every production address starts with `https://`,
and in production the backend refuses to start if `SITE_URL`, `APP_URL` or `ADMIN_URL` does
not.

**Trailing slashes and paths.** Write `https://qrcard.dev`, not `https://qrcard.dev/` and never
`https://qrcard.dev/app`. `VITE_API_URL` is the one exception: it ends in `/api`
(`https://api.qrcard.dev/api`).

**Changed a `VITE_…` value and nothing happened.** They are baked into the site when it is
built. Trigger a new deploy (or restart `npm run dev` locally). Backend variables only need a
restart of the server.

**The two sides disagree.** `SITE_URL` / `APP_URL` / `ADMIN_URL` on the backend and
`VITE_SITE_URL` / `VITE_APP_URL` / `VITE_ADMIN_URL` on the site must be the same three values.
If the site is split and the backend is not, everything works but the admin isolation rules
are off. If the backend is split and the site is not, the admin panel on the single address is
refused by the API.

**"CORS error" in the browser console, pages load but stay empty.** The API answered "This
origin is not allowed to call the API". The address in the browser's address bar is not one
the backend knows. Check, in this order: `SITE_URL` (and in Stage 2 `APP_URL`, `ADMIN_URL`)
spelled exactly as the address bar shows, including `https://` and without `www` unless the
bar shows it; the backend was restarted after the change; for a `www` or preview address, add
it to `CORS_ALLOWED_ORIGINS`. Since this version no address is built into the code, so an
older deployment that relied on that must set `SITE_URL`.

**The admin page loads but is blank or says the panel "is only available on its own
address".** In Stage 2 the admin API only answers the admin address. Either you opened the
admin pages on another host (a preview deployment, the `www` address), or `ADMIN_URL` on the
backend is not the address you are on, or the site was rebuilt without `VITE_ADMIN_URL`.

**Signed in on the app, but the admin panel asks me to sign in again.** That is correct: each
address keeps its own sign-in.

**Google sign-in fails on the app address.** The app address is not in the Google client's
"Authorized JavaScript origins" (section 3, step 5). The admin sign-in page uses a password
only.

**The server will not start after I added `ADMIN_URL`.** Read the log line: it names the
problem (usually `APP_URL` is missing, or two of the three are the same).

**reCAPTCHA says "We could not confirm you are human".** The site key's domain list at Google
does not include the address you are on, or the site's `VITE_RECAPTCHA_SITE_KEY` and the
backend's `RECAPTCHA_SECRET_KEY` are not a pair, or one is a v2 key and the other v3. The
server log names the reason (low score, wrong action, or Google's own error).

**Old QR codes open the old address.** A printed code cannot change. Keep the old address
redirecting to the new one, and run `regenerate-qr.js` (section 3, step 6) for the codes shown
in the app.

---

## 7. On your own machine

Nothing to configure. Start the backend (`npm run dev` in `Backend/`, port 5001) and the site
(`npm run dev` in `Frontend/`, port 5173), then open:

- `http://localhost:5173` for the site
- `http://app.localhost:5173` for the app
- `http://admin.localhost:5173` for the admin panel

Chrome, Edge and Firefox open `*.localhost` addresses without any setup. If Safari cannot,
add `127.0.0.1 app.localhost admin.localhost` to `/etc/hosts`.

Opening `http://localhost:5173/login` or `/admin` still works: it takes you to the right
address. A tunnel address (ngrok) or `http://127.0.0.1:5173` runs everything on one address.

Locally the **site** is split but the **API** runs with the Stage 1 rules unless you also set
`SITE_URL`, `APP_URL` and `ADMIN_URL` in `Backend/.env` (the local example is in
`Backend/.env.example`). Set them when you want to try the admin isolation rules.

To run the site on plain `http://localhost:5173` only (for example because Google sign-in is
only set up for `localhost`), set the three `VITE_…_URL` values to `http://localhost:5173` in
`Frontend/.env.local` and restart the dev server.

---

## 8. Putting plans on sale

Plans are counted from day one but nothing is refused, and nothing can be bought, until the
steps below are done. The admin panel's **Plans** page has a read-only panel, **Ready to Sell
Plans?**, that shows where each step stands (it never shows a key or an account number).

1. **Check what each plan gives.** Admin panel, Plans: open the default plan (Free) and each plan
   you will sell, and look at its monthly allowances, caps and switches. A limit left empty means
   "no limit"; a switch left on means the feature is included. The pricing cards' feature lines
   are free text: make sure they promise only what the limits and switches really give.
2. **Set up at least one payment method** in the backend's environment (section 5) and restart:
   - eSewa: `ESEWA_MODE`, `ESEWA_PRODUCT_CODE`, `ESEWA_SECRET_KEY`
   - Khalti: `KHALTI_MODE`, `KHALTI_SECRET_KEY`
   - Bank transfer: `BANK_NAME`, `BANK_ACCOUNT_NUMBER` (and `BANK_ACCOUNT_NAME`, `BANK_BRANCH`)

   The checkout only offers the methods that are set up. With none, the upgrade buttons say that
   payment is not set up yet instead of opening a checkout. The panel shows each method as Set Up
   or Not Set Up, and Test Mode or Live Mode.
3. **Set up mail** (`RESEND_API_KEY`, `EMAIL_FROM`): receipts and expiry reminders are emails.
4. **Remove "Coming Soon" from the plan.** Admin panel, Plans, edit the plan, set its badge to
   none. A plan is on sale when it is an active account plan, billed monthly, with a monthly
   price, not the default plan, and not marked Coming Soon. The panel lists the plans on sale.
5. **Test a purchase** while the payment methods are still in test mode: sign in as an ordinary
   account, open Plans & Billing, Upgrade Account, buy the plan, and check that the account shows
   the plan with its end date, that the receipt downloads, and that the purchase appears in the
   purchases list on the admin panel's Plans page. For a bank transfer, upload a slip and mark it paid as admin.
   There is no automatic renewal: a purchase buys a fixed number of months.
6. **Switch enforcement on:** set `ENFORCE_PLAN_LIMITS=true` in the backend's environment and
   restart. From then on an account over its plan is refused (admins never are), the app shows
   the upgrade prompt naming the cheapest plan on sale that lifts the limit, and an account whose
   paid plan has ended is back on the default plan's limits. At start the server prints one
   `[plans] WARNING` line for every limit or switch that neither the default plan nor a plan on
   sale sets (such a limit restricts nobody); the same lines are on the readiness panel.
7. **Check it as a customer:** on a free account, use an allowance up (for example the AI bio
   writer) and confirm the prompt appears with "Upgrade to …" leading to the checkout.
8. **Go live:** change `ESEWA_MODE` / `KHALTI_MODE` to `live` with the live credentials (for
   eSewa, confirm the live status address first: see `ESEWA_STATUS_URL` in section 5), restart,
   and confirm the panel says Live Mode.

**Team plans and seats.** A team plan is a team entry of the Plans page priced Per Member and
not marked Coming Soon; a team's owner buys it from the Team Plan tab of their Teams page (seats
× months, the same payment methods, no automatic renewal). Its transfer slips arrive in the same
purchases list, marked Team with the team's name and seats. A Custom (enterprise) entry is never
sold online: set it on a team from the admin panel's Teams page, Set Team Plan (your own password
is asked). `ENFORCE_PLAN_LIMITS` also switches the seat limit on: with it on, a team cannot have
more active members and open invitations than the seats of its running team plan, or than 5
(`FREE_TEAM_SEATS` in `Backend/src/modules/plans/plan.team.rules.js`) with no team plan or a
lapsed one. Nobody is ever removed or switched off by a limit; a team over it only cannot add.

To stop enforcing, set `ENFORCE_PLAN_LIMITS=false` and restart: counting continues, nothing is
refused. To take a plan off sale, mark it Coming Soon again: accounts that already bought it
keep it until their months end. Do not deactivate a plan people have paid for: an inactive plan
stops applying at once, and its accounts are on the default plan until it is activated again.

---

## 9. The admin audit log and order history

### Audit log

Every change made in the admin panel, every export and download, every failed confirmation
(a wrong password on a guarded action) and every admin sign-in, successful or not, is written
to the `AdminAuditLog` table and shown on the admin panel's **Audit Log** page (`/audit-log`
on the admin address, `/admin-audit-log` on a shared one). A line holds who did it (account id
and email), what and to which record, the before and after where there is one, the IP address
(as `TRUST_PROXY` lets the server see it) and the browser. It never holds a password, a token,
a code or a hash: keys with such names are dropped before a line is written, and long values
are cut.

The log is append-only: the API has no route that edits or deletes a line, and no code does.
Nothing deletes old lines automatically either. A suggested retention policy, to carry out by
hand (or with a scheduled job you write) and to write down in your privacy notice:

| Kind of line | Keep for | Why |
| --- | --- | --- |
| Money and power: refunds, payments marked by hand, credit adjustments, role changes, account deactivations, plan assignments | 7 years | The same period accounting records are usually kept for in Nepal; check with your accountant |
| Exports and downloads of personal data (users, orders, the log itself) | 2 years | Long enough to answer "who took a copy of this?" |
| Everything else (blog, coupons, vendors, notes, tracking) | 2 years | |
| Sign-ins and failed confirmations | 1 year | They hold IP addresses, which are personal data; keep them only as long as they help investigate misuse |

Before deleting anything, export the period from the Audit Log page (the export is itself
logged) and keep the file with your backups. Deleting is a database operation done by whoever
administers the database, on purpose, never by the application:

```sql
-- Example only. Take a backup first.
DELETE FROM "AdminAuditLog"
WHERE created_at < now() - interval '1 year' AND action IN ('ADMIN_SIGN_IN', 'ADMIN_SIGN_IN_FAILED', 'STEP_UP_FAILED', 'STEP_UP_LOCKED');
```

The database role the application connects with needs only `INSERT` and `SELECT` on this
table; where your host lets you set table privileges, revoking `UPDATE` and `DELETE` from it
makes the log tamper-resistant even against a bug.

A new admin route is logged automatically, and `node --test
src/modules/admin/admin.audit.test.js` fails until it is named in `AUDIT_ROUTES`
(`Backend/src/modules/admin/admin.audit.js`).

### Order history

Each order keeps a history (`OrderEvent`): placed, payments, the transfer slip, every status,
the vendor, tracking, the refund and admin notes, each written in the same transaction as the
change. The customer sees the public lines on their order (in their language; an admin's or
vendor's name is never shown, only "QRCard"); admins see every line in the order panel and can
add a note there, private unless **Show to Customer** is ticked.

Orders placed before this existed have no history. Give them a minimal one, rebuilt from the
dates the order already holds and marked as rebuilt, once after deploying:

```
cd Backend
node prisma/backfill-order-events.js            # dry run: only reports
node prisma/backfill-order-events.js --apply    # writes; safe to run again
```

With `NODE_ENV=production` it also needs `--i-understand-production`. It never changes an
order and never touches one that already has a line.

---

## 10. Cards, ID check, NFC, and the installable app

### Usernames are permanent

An account's username is chosen at sign-up and cannot be changed afterwards, by its owner or
by an administrator: the card's address, its QR codes and every printed card are built from
it. There is no route for it (`Backend/src/modules/account/username.permanent.test.js` fails
if one is added). The `User.username_changed_at` column is unused. The address of an
ADDITIONAL card is separate: its owner can change it, and the address of a deleted card is
kept from everyone else for 90 days.

### Additional cards

Each additional card is a public page at `/u/<card username>`. Nothing to configure. One
thing to do ONCE on a database that already had extra cards before this release (they had no
pages and their "active" flag meant something else):

```sql
UPDATE "UserCard" SET is_active = false WHERE is_primary = false;
```

Owners then switch on the cards they want from All Cards. A card whose stored address does
not pass the username rules (a hyphen, a reserved word) never opens, with or without this
step; the page tells its owner to give it a new address.

There is no plan limit for the number of cards yet: the product's own ceiling is 10 per
account (`MAX_CARDS` in `Backend/src/modules/cards/card.rules.js`).

### Public ID check (Verified Staff / student ID)

`/verify-id` on the site address. Nothing to configure. The lookup is limited to 30 per 10
minutes per network address, so the backend must see the visitor's real address: keep
`TRUST_PROXY` set as described for the other rate limits.

### Writing NFC tags

Works only in Chrome on Android, and only over https. Everywhere else the page says so and
offers the address to copy into any NFC writer app. Nothing to configure.

### Installable app and offline card

A production build registers `public/sw.js` on the app address (`surface=app`) or on the one
shared address (`surface=all`). It is never registered on the admin address or the site
address; a worker found there is unregistered. It needs https (browsers refuse it otherwise).

What the host must do:

- Serve `/sw.js` and `/sw-routing.js` with `Cache-Control: no-cache` (most static hosts do
  this for unhashed files; check once). A browser then picks up a new worker on the next visit.
- Serve `/manifest.webmanifest` as `application/manifest+json` (or `application/json`).
- Do not rewrite `/sw.js`, `/sw-routing.js`, `/offline-card.html`, `/offline-card.js`,
  `/offline-card.css`, `/manifest.webmanifest` or `/icons/*` to `index.html`.

What it keeps: only the offline page's own files (versioned cache `qrcard-shell-v1`; bump
`VERSION` in `public/sw-routing.js` when those files change) and, when the owner switches on
"Make My Card Available Offline", one copy of their PUBLIC card (cache `qrcard-offline-card`).
It never stores an answer from `/api`, any request with an `Authorization` header, or any
page of the site, so a new deployment is always what loads. Signing out deletes both caches.

The icons in `public/icons/` are drawn from `public/favicon.svg`: after changing the logo,
run `node scripts/make-icons.mjs` from `Frontend/` (it uses the backend's `sharp`).

**Kill switch.** Either of:

1. Rebuild with `VITE_PWA=off` and publish. Every browser that opens the site removes the
   worker and its caches.
2. Without rebuilding: publish the content of `public/sw-kill.js` AS `/sw.js`. On its next
   check each browser installs it; it deletes every QRCard cache, unregisters itself and
   reloads the open pages. Put the real `sw.js` back only when you want the worker again.

## 11. Nepali: emails, SMS, notifications and receipts

There is nothing to switch on and no new variable. What decides the language:

- **The person has an account**: the language stored on it (`User.language`, "en" or "ne").
  Notification emails, the follow-up digest and the print-order confirmation use it.
- **The person is the one making the request** (sign-up link, password-reset code, SMS code,
  the verified-email code): the language of the page they are on. The site sends it with every
  API call as `Accept-Language: ne` or `en`; a request without it, or with any other value,
  is answered in English.
- **Print vendors and the `CONTACT_INBOX_EMAIL` inbox** are always written to in English.

Two things to keep in mind when deploying:

- **`Backend/assets/fonts/` must be deployed with the backend.** It holds the two Devanagari
  font files (Mukta, SIL Open Font License; the licence is beside them) that the Nepali
  payment receipt PDF is drawn with. If the folder is missing the server still starts and
  every receipt is drawn in English: Nepali is never printed with a font that cannot shape it.
  `node --test src/utils/pdfText.test.js` fails when the files are not there.
- **SMS in Nepali is sent as Unicode**: 70 characters a part instead of 160. The code message
  is 65 or 66 characters, one part. Check with the SMS provider that the sender identity is
  allowed to send Unicode text before turning the provider on; if it is not, Nepali readers
  must be sent the English text (`codeMessage(code, minutes, 'en')` in `utils/smsService.js`).

To find English that is still written straight into customer-facing pages:
`cd Frontend && node scripts/find-english.mjs --summary` (the card designer is the large
remaining one).
