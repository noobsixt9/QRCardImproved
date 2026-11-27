import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, Navigate, Routes, Route } from "react-router-dom";
import AdminGuard from "./Component/Admin/AdminGuard";
import UserGuard  from "./Component/UserGuard";
import GuestOnly  from "./Component/GuestOnly";
import LandingPage from "./Pages/LandingPage";
import { Toaster } from "@/components/ui/sonner";
import { UpgradePromptHost } from "@/components/app/plans/upgrade-prompt-host";
import { LanguageProvider } from "@/i18n/language-context";
import { useCommonText } from "@/i18n/use-common-text";
import { surfaces, serves } from "@/config/surfaces";
import { adminPath, homePath } from "@/config/surface-routes";
import { SurfaceGate, SurfaceHome } from "@/components/surface/surface-gate";
import { WelcomeTour } from "@/components/app/welcome-tour";
import { PlanSignInGate } from "@/components/app/plans/plan-sign-in-gate";
import { ADMIN_LOADERS, ROUTE_LOADERS } from "@/lib/route-prefetch";

// The admin sign-in page is skipped only for a signed-in admin; anyone else may sign in there.
const adminHome = (role) => (role === "ADMIN" ? adminPath("dashboard") : null);

// Everything past the landing page loads on demand, so first-time visitors
// download only what the landing page needs.
const LocalGoogle = import.meta.env.DEV ? lazy(() => import("./Pages/LocalGoogle")) : null;
const Register        = lazy(() => import("./Pages/Register"));
const Login           = lazy(() => import("./Pages/Login"));
const OTPVerification = lazy(() => import("./Pages/OTPVerification"));
const CheckEmail      = lazy(() => import("./Pages/CheckEmail"));
const ConfirmAccount  = lazy(() => import("./Pages/ConfirmAccount"));
const ConfirmEmail    = lazy(() => import("./Pages/ConfirmEmail"));
const ErrorPage       = lazy(() => import("./Pages/ErrorPage"));
const Dashboard       = lazy(ROUTE_LOADERS["/dashboard"]);
const DigitalProfile  = lazy(ROUTE_LOADERS["/digital-profile"]);
const QRCodes         = lazy(ROUTE_LOADERS["/qr-codes"]);
const CardDesign      = lazy(ROUTE_LOADERS["/card-design"]);
const Orders          = lazy(ROUTE_LOADERS["/orders"]);
const PrintingOrders  = lazy(ROUTE_LOADERS["/printing-order"]);
const PaymentReturn   = lazy(() => import("./Pages/User/PaymentReturn"));
const Plans           = lazy(ROUTE_LOADERS["/plans"]);
const Welcome         = lazy(ROUTE_LOADERS["/welcome"]);
const Settings        = lazy(ROUTE_LOADERS["/settings"]);
const Analytics       = lazy(ROUTE_LOADERS["/analytics"]);
const Contacts        = lazy(ROUTE_LOADERS["/contacts"]);
const Requests        = lazy(ROUTE_LOADERS["/requests"]);
const Links           = lazy(ROUTE_LOADERS["/links"]);
const Appearance      = lazy(ROUTE_LOADERS["/appearance"]);
const Cards           = lazy(ROUTE_LOADERS["/cards"]);
const Teams           = lazy(ROUTE_LOADERS["/team"]);
const EventMode       = lazy(ROUTE_LOADERS["/event-mode"]);
const QueueDisplay    = lazy(() => import("./Pages/User/QueueDisplay"));
const SaveCard        = lazy(() => import("./Pages/User/SaveCard"));
const PublicProfile   = lazy(() => import("./Pages/PublicProfile"));
const VerifyHuman     = lazy(() => import("./Pages/VerifyHuman"));
const TeamInvite      = lazy(() => import("./Pages/TeamInvite"));
const VerifyId        = lazy(() => import("./Pages/VerifyId"));
const Privacy         = lazy(() => import("./Pages/Legal").then((m) => ({ default: m.Privacy })));
const Terms           = lazy(() => import("./Pages/Legal").then((m) => ({ default: m.Terms })));
const AdminLogin          = lazy(() => import("./Pages/Admin/AdminLogin"));
const AdminDashboard      = lazy(ADMIN_LOADERS.dashboard);
const AdminAnalytics      = lazy(ADMIN_LOADERS.analytics);
const AdminUsers          = lazy(ADMIN_LOADERS.users);
const AdminTeams          = lazy(ADMIN_LOADERS.teams);
const AdminPlans          = lazy(ADMIN_LOADERS.plans);
const AdminOrders         = lazy(ADMIN_LOADERS.orders);
const AdminPayments       = lazy(ADMIN_LOADERS.payments);
const AdminVendors        = lazy(ADMIN_LOADERS.vendors);
const AdminCoupons        = lazy(ADMIN_LOADERS.coupons);
const AdminBlog           = lazy(ADMIN_LOADERS.blog);
const Blog                = lazy(() => import("./Pages/Blog"));
const BlogPost            = lazy(() => import("./Pages/BlogPost"));
const Contact             = lazy(() => import("./Pages/Contact"));
const AdminMessages       = lazy(ADMIN_LOADERS.messages);
const AdminSettings       = lazy(ADMIN_LOADERS.settings);
const AdminAuditLog       = lazy(ADMIN_LOADERS["audit-log"]);

const PageLoading = () => {
  const { t } = useCommonText();
  return (
    <div className="flex min-h-svh items-center justify-center bg-background" role="status" aria-label={t("state.loadingPage")}>
      <span className="size-6 animate-spin rounded-full border-2 border-border border-t-signal" />
    </div>
  );
};

// Which surfaces this address serves: all three on one address, exactly one in split mode
// (config/surfaces.js). The value never changes while the page is open.
const ON_SITE = serves("site");
const ON_APP = serves("app");
const ON_ADMIN = serves("admin");

const App = () => {
  // Single source of truth for theme — applied once at the root, persists everywhere
  useEffect(() => {
    const saved = localStorage.getItem("theme") || "light";
    document.documentElement.setAttribute("data-theme", saved);

    const syncTheme = () => {
      const t = localStorage.getItem("theme") || "light";
      document.documentElement.setAttribute("data-theme", t);
    };
    window.addEventListener("storage", syncTheme);
    return () => window.removeEventListener("storage", syncTheme);
  }, []);

  return (
    <LanguageProvider>
    <BrowserRouter>
      <Suspense fallback={<PageLoading />}>
        {/* A path that belongs to another address (split mode) is moved there before any route renders. */}
        <SurfaceGate fallback={<PageLoading />}>
        <Routes>
          {/* ── Site: the landing page, legal pages and public profiles ── */}
          {ON_SITE && (
            <>
              <Route path="/" element={<LandingPage />} />
              {LocalGoogle && <Route path="/local-google" element={<LocalGoogle />} />}
              <Route path="/privacy" element={<Privacy />} />
              <Route path="/terms" element={<Terms />} />
              {/* Short entry addresses. Each shows the same profile at once, notes how the visitor
                  arrived, then becomes /u/:username. Handled here, not by the API, so a printed
                  code still opens the profile when the API is slow.
                  /s = scanned the printed QR code, /n = NFC tap, /v = link inside a saved contact. */}
              <Route path="/s/:username" element={<PublicProfile entry="qr" />} />
              <Route path="/n/:username" element={<PublicProfile entry="nfc" />} />
              <Route path="/v/:username" element={<PublicProfile entry="vcard" />} />
              <Route path="/u/:username" element={<PublicProfile />} />
              <Route path="/verify-human" element={<VerifyHuman />} />
              {/* The public ID check (Verified Staff / student ID): type a code, or open the QR on an ID. */}
              <Route path="/verify-id" element={<VerifyId />} />
              <Route path="/verify-id/:code" element={<VerifyId />} />
              {/* The blog: published articles, managed from the admin panel. */}
              <Route path="/blog" element={<Blog />} />
              <Route path="/blog/:slug" element={<BlogPost />} />
              {/* Write to QRCard itself; the messages are read in the admin panel under Messages. */}
              <Route path="/contact" element={<Contact />} />
            </>
          )}
          {/* A team invitation link. Public: it can be read and declined signed out; accepting asks
              for sign-in, so the app address serves it too. */}
          {(ON_SITE || ON_APP) && <Route path="/team-invite/:token" element={<TeamInvite />} />}

          {/* ── App: sign-in, sign-up and the signed-in user area ── */}
          {ON_APP && (
            <>
              {!ON_SITE && <Route path="/" element={<SurfaceHome signedInPath="/dashboard" signInPath="/login" />} />}
              <Route path="/register" element={<GuestOnly home={homePath}><Register /></GuestOnly>} />
              <Route path="/login" element={<GuestOnly home={homePath}><Login /></GuestOnly>} />
              {/* Password reset: the emailed (or texted) code, then the new password. */}
              <Route path="/verify-otp" element={<OTPVerification />} />
              {/* Email sign-up: "we sent you a link", then the page that link opens. Confirming there
                  creates the account and signs nobody in. */}
              <Route path="/check-email" element={<CheckEmail />} />
              <Route path="/confirm-account" element={<ConfirmAccount />} />
              <Route path="/confirm-email" element={<ConfirmEmail />} />
              <Route path="/dashboard"       element={<UserGuard><Dashboard /></UserGuard>} />
              <Route path="/digital-profile" element={<UserGuard><DigitalProfile /></UserGuard>} />
              <Route path="/qr-codes"        element={<UserGuard><QRCodes /></UserGuard>} />
              <Route path="/ai-bio"          element={<Navigate to="/digital-profile#dp-bio" replace />} />
              <Route path="/card-design"     element={<UserGuard><CardDesign /></UserGuard>} />
              <Route path="/orders"          element={<UserGuard><Orders /></UserGuard>} />
              <Route path="/printing-order"  element={<UserGuard><PrintingOrders /></UserGuard>} />
              {/* Where eSewa and Khalti send the customer back to after paying or giving up */}
              <Route path="/payment/:provider/:outcome/:reference" element={<UserGuard><PaymentReturn /></UserGuard>} />
              <Route path="/settings"        element={<UserGuard><Settings /></UserGuard>} />
              <Route path="/analytics"       element={<UserGuard><Analytics /></UserGuard>} />
              <Route path="/contacts"        element={<UserGuard><Contacts /></UserGuard>} />
              <Route path="/requests"        element={<UserGuard><Requests /></UserGuard>} />
              <Route path="/links"           element={<UserGuard><Links /></UserGuard>} />
              <Route path="/appearance"      element={<UserGuard><Appearance /></UserGuard>} />
              <Route path="/cards"           element={<UserGuard><Cards /></UserGuard>} />
              <Route path="/share-tools"     element={<Navigate to="/qr-codes?tab=share" replace />} />
              <Route path="/team"            element={<UserGuard><Teams /></UserGuard>} />
              {/* Plans & Billing: buying an account plan. Signed out (from a pricing button), the gate remembers the plan and asks for sign-in. */}
              <Route path="/plans"           element={<PlanSignInGate><UserGuard><Plans /></UserGuard></PlanSignInGate>} />
              {/* Shown once, right after sign-up: choose a plan */}
              <Route path="/welcome" element={<UserGuard><Welcome /></UserGuard>} />
              <Route path="/event-mode"      element={<UserGuard><EventMode /></UserGuard>} />
              {/* A queue's numbers in very large type, for a screen facing the waiting room. */}
              <Route path="/queue-display/:queueId" element={<UserGuard><QueueDisplay /></UserGuard>} />
              {/* "Save to My QRCard" from a public profile. It sends a signed-out visitor to sign in and back itself. */}
              <Route path="/save-card/:username" element={<SaveCard />} />
              {/* Split mode only: the owner's preview of unpublished changes. The site address cannot
                  see the owner's session, so the preview is a page of the app. On one address the
                  preview stays /u/:username?preview=1. */}
              {surfaces.split && <Route path="/preview" element={<UserGuard><PublicProfile ownPreview /></UserGuard>} />}
            </>
          )}

          {/* ── Admin: /admin and /admin-… on a shared address, clean paths on its own address ── */}
          {ON_ADMIN && (
            <>
              {!ON_SITE && <Route path="/" element={<SurfaceHome signedInPath={adminPath("dashboard")} signInPath={adminPath("login")} />} />}
              <Route path={adminPath("login")}     element={<GuestOnly home={adminHome}><AdminLogin /></GuestOnly>} />
              <Route path={adminPath("dashboard")} element={<AdminGuard><AdminDashboard /></AdminGuard>} />
              <Route path={adminPath("analytics")} element={<AdminGuard><AdminAnalytics /></AdminGuard>} />
              <Route path={adminPath("users")}     element={<AdminGuard><AdminUsers /></AdminGuard>} />
              <Route path={adminPath("teams")}     element={<AdminGuard><AdminTeams /></AdminGuard>} />
              <Route path={adminPath("plans")}     element={<AdminGuard><AdminPlans /></AdminGuard>} />
              <Route path={adminPath("orders")}    element={<AdminGuard><AdminOrders /></AdminGuard>} />
              <Route path={adminPath("payments")}  element={<AdminGuard><AdminPayments /></AdminGuard>} />
              <Route path={adminPath("vendors")}   element={<AdminGuard><AdminVendors /></AdminGuard>} />
              <Route path={adminPath("coupons")}   element={<AdminGuard><AdminCoupons /></AdminGuard>} />
              <Route path={adminPath("blog")}      element={<AdminGuard><AdminBlog /></AdminGuard>} />
              <Route path={adminPath("messages")}  element={<AdminGuard><AdminMessages /></AdminGuard>} />
              <Route path={adminPath("settings")}  element={<AdminGuard><AdminSettings /></AdminGuard>} />
              <Route path={adminPath("audit-log")} element={<AdminGuard><AdminAuditLog /></AdminGuard>} />
              {/* Older addresses folded into another page. On the admin address the gate above
                  turns every /admin-… path into its clean one, these two included. */}
              {!surfaces.split && <Route path="/admin-profiles" element={<Navigate to={adminPath("users")} replace />} />}
              {!surfaces.split && <Route path="/admin-design-requests" element={<Navigate to={adminPath("orders")} replace />} />}
            </>
          )}

          <Route path="*" element={<ErrorPage />} />
        </Routes>
        </SurfaceGate>
      </Suspense>
      {/* The one "you have reached your plan's limit" window; the API client opens it. */}
      <UpgradePromptHost />
      {/* First-run guided tour: only on the signed-in app surface. Mounted here so it survives
          the navigation between its steps. */}
      {ON_APP && <WelcomeTour />}
      <Toaster position="top-right" closeButton />
    </BrowserRouter>
    </LanguageProvider>
  );
};

export default App;
