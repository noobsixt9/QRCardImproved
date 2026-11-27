require("dotenv").config();

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const compression = require("compression");
const morgan = require("morgan");
const path = require("path");
const notFound = require("./middleware/notFound");
const errorHandler = require("./middleware/errorHandler");
const { isAllowedOrigin, adminOriginOnly } = require("./config/origins");
const { assertJwtSecret } = require("./config/secrets");
const { assertSurfaces } = require("./config/surfaces");

// In production a missing, short or placeholder JWT_SECRET stops the server here, before it
// can sign a session anyone could forge. Elsewhere it prints one loud warning.
assertJwtSecret();
// The three addresses (SITE_URL / APP_URL / ADMIN_URL): in production a half-configured split
// stops the server here; elsewhere it prints a warning and runs on one address.
assertSurfaces();

const authRoutes = require("./modules/auth/auth.routes");
const profileRoutes = require("./modules/profile/profile.routes");
const qrRoutes = require("./modules/qrcode/qr.routes");
const aiRoutes = require("./modules/ai/ai.routes");
const orderRoutes = require("./modules/orders/order.routes");
const adminRoutes = require("./modules/admin/admin.routes");
const paymentRoutes = require("./modules/payments/payment.routes");
const linksRoutes = require("./modules/links/links.routes");
const contactsRoutes = require("./modules/contacts/contacts.routes");
const analyticsRoutes = require("./modules/analytics/analytics.routes");
const cardsRoutes = require("./modules/cards/cards.routes");
const teamsRoutes = require("./modules/teams/teams.routes");
const notificationRoutes = require("./modules/notifications/notification.routes");
const verificationRoutes = require("./modules/verification/verification.routes");

// The only kinds of file kept in uploads/, and the type each is served as.
const UPLOAD_TYPES = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf" };

const app = express();

// Behind a host's proxy (Render, Railway, Nginx, Cloudflare) every request arrives from the
// proxy's address. Trusting the proxy makes req.ip the visitor's own address, which the rate
// limiters and visitor counting rely on. TRUST_PROXY is the number of proxies in front of the
// app; it defaults to 1 in production and to none locally, where nothing sits in front.
const trustProxy = process.env.TRUST_PROXY ?? (process.env.NODE_ENV === "production" ? "1" : "0");
app.set("trust proxy", /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy);

app.use(helmet());
// gzip/brotli for every response above ~1 KB (JSON API answers, the served frontend, SVG/JSON
// uploads). Responses are keyed by Bearer token, not cookies, and carry no attacker-reflected
// secret, so BREACH does not apply. A handler may opt out with res.setHeader("Content-Encoding"…)
// or by not exceeding the threshold.
app.use(compression());
app.use(
  cors({
    origin(origin, callback) {
      // No Origin header: not a cross-site browser call (same-origin pages, curl, the payment
      // providers' servers). Safe to let through because nothing here signs anyone in by
      // cookie: a caller is only ever who its Authorization header says.
      if (!origin || isAllowedOrigin(origin)) {
        return callback(null, true);
      }
      // Never reflected: an origin that is not on the list gets a refusal, not CORS headers.
      const err = new Error("This origin is not allowed to call the API");
      err.status = 403;
      return callback(err);
    },
    // The API sets no cookies and reads none, so browsers are not asked to send credentials.
    // If cookie sessions are ever added, this must become true together with CSRF protection.
    credentials: false,
  }),
);
// Print orders carry two print renders (about 4.3 MB each as base64 at most), the
// editable design (5 MB at most) and two small previews, so only they get the large
// limit. The per-part limits are in modules/orders/order.schema.js and utils/pdf.js.
const jsonLarge = express.json({ limit: "15mb" });
const jsonDefault = express.json();
app.use((req, res, next) => (req.path.startsWith("/api/orders") ? jsonLarge : jsonDefault)(req, res, next));
app.use(express.urlencoded({ extended: true }));
// The page language of this request ("en" | "ne" from Accept-Language), kept for whatever
// the request sends: its email, its SMS, the notification text it reads (utils/language.js).
app.use(require("./utils/language").rememberRequestLanguage);
// Request log with access tokens removed: they unlock a hidden phone number.
morgan.token("safe-url", (req) =>
  String(req.originalUrl || req.url || "")
    .replace(/([?&]access=)[^&]*/gi, "$1[hidden]")
    .replace(/(\/access-request\/)[^/?]+/gi, "$1[hidden]")
    .replace(/(\/appointments\/public\/[^/?]+\/)[^/?]+/gi, "$1[hidden]")
    // A queue ticket's token is the visitor's place in the line.
    .replace(/(\/queues\/public\/ticket\/)[^/?]+/gi, "$1[hidden]")
    // Team invitation links, and anything that looks like a credential in a query string.
    .replace(/(\/invites\/)[^/?]+/gi, "$1[hidden]")
    .replace(/([?&](?:token|access_token|id_token|credential|code|password|appointment|reset_token)=)[^&]*/gi, "$1[hidden]"),
);
app.use(morgan(":method :safe-url :status :response-time ms - :res[content-length]"));
// Uploaded files are public and are shown by the site on another origin.
// Print files are the exception: they are only handed out by the signed-in order routes.
app.use(
  "/uploads",
  (req, res, next) => {
    let requested = req.path;
    try { requested = decodeURIComponent(requested); } catch { /* judged as sent */ }
    const normalized = path.posix.normalize(requested.replace(/\\/g, "/")).toLowerCase();
    // Print files and payment proofs are private: only the signed-in order routes hand them out.
    if (normalized.startsWith("/print-files") || normalized.startsWith("/payment-proofs")) {
      return res.status(404).json({ success: false, message: "Not found" });
    }
    // Only the kinds of file the app stores are ever served, each as exactly that type.
    const served = UPLOAD_TYPES[path.posix.extname(normalized).slice(1)];
    if (!served) return res.status(404).json({ success: false, message: "Not found" });
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    // A stored file is data, never a page: the browser must not guess another type for it,
    // and if it is ever opened on its own it runs with no script, no forms and no origin.
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; object-src 'none'; sandbox");
    res.setHeader("Content-Disposition", "inline");
    next();
  },
  express.static(path.join(__dirname, "../uploads"), {
    dotfiles: "ignore",
    index: false,
    // Every stored file has a unique name (storageService: random bytes, or user-time-random),
    // so a name never points at new bytes: it may be cached hard and forever.
    maxAge: "1y",
    immutable: true,
    // The type comes from the extension the server itself chose when storing the file.
    setHeaders: (res, filePath) => {
      const type = UPLOAD_TYPES[path.extname(filePath).slice(1).toLowerCase()];
      if (type) res.setHeader("Content-Type", type);
    },
  }),
);

// Nothing that carries a sign-in, or that can answer with one, is ever stored by a browser or
// a proxy: every reply to a request with an Authorization header, and everything under
// /api/auth. A handler that sets its own Cache-Control afterwards (file downloads) keeps it.
app.use("/api", (req, res, next) => {
  if (req.headers.authorization || req.path.startsWith("/auth")) res.setHeader("Cache-Control", "no-store");
  next();
});
// API answers are data, never search results: X-Robots-Tag: noindex on all of /api except the
// sitemap, robots.txt and the link-preview pages. /robots.txt itself is answered by the Host
// that was asked for (modules/site/robots.js).
const robots = require("./modules/site/robots");
app.use("/api", robots.noindexApi);
app.get("/robots.txt", robots.robotsLimiter, robots.robotsByHost);

app.get("/health", (_req, res) => {
  res.json({ success: true, message: "QRCard API is running" });
});

app.use("/api/auth", authRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/qr", qrRoutes);
app.use("/api/ai", aiRoutes);
app.use("/api/orders", orderRoutes);
// Split mode: a browser may only reach the admin API from the admin address (config/origins.js).
// The sign-in, role and session-surface checks inside the router still apply to every request.
app.use("/api/admin", adminOriginOnly, adminRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/links", linksRoutes);
app.use("/api/contacts", contactsRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/cards", cardsRoutes);
app.use("/api/teams", teamsRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/verification", verificationRoutes);
app.use("/api/rewards", require("./modules/rewards/rewards.routes"));
app.use("/api/plans", require("./modules/plans/plan.routes"));
// Appointment requests and private feedback for Business profiles (modules/appointments).
app.use("/api/appointments", require("./modules/appointments/appointments.routes"));
app.use("/api/feedback", require("./modules/appointments/feedback.routes"));
// Queue tokens for Business profiles: the owner's console and the visitor's ticket (modules/queues).
app.use("/api/queues", require("./modules/queues/queues.routes"));
// Custom inquiry forms for Business profiles (modules/inquiries).
app.use("/api/inquiries", require("./modules/inquiries/inquiry.routes"));
// The public blog (published posts only) and the sitemap (modules/blog).
app.use("/api/blog", require("./modules/blog/blog.routes"));
app.use("/api/site", require("./modules/blog/blog.routes").siteRouter);
// The site's Contact page: a visitor writes to QRCard itself (modules/site).
app.use("/api/site", require("./modules/site/site.routes"));

// Link previews for shared profile addresses (README: "Link Previews"). The second line does
// nothing unless FRONTEND_DIST is set; it must stay after every /api route.
app.use("/api/preview", require("./modules/preview/preview.routes"));
require("./modules/preview/preview.frontend").mountFrontend(app);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
