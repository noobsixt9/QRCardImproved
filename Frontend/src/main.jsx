import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import "./index.css";
import { GoogleOAuthProvider } from "@react-oauth/google";
import { installSessionWatch } from "@/lib/session";
import { adoptHandoff, surfaces } from "@/config/surfaces";
import { adoptOwnerMarker } from "@/lib/owner-mark";
import { API_URL } from "@/config/api";
import { initPwa } from "@/lib/pwa";

// Split mode: a link from another of the three addresses may carry the visitor's language and
// theme (?lang=ne&theme=dark). Stored for this address and removed from the address bar before
// anything renders or reads the query string.
adoptHandoff();
// Split mode: the owner opening their own public profile from the app arrives with a one-use
// marker (?own=…). It is taken out of the address and traded for the "do not count my own
// visits" token before the page reports its visit (lib/owner-mark.js).
adoptOwnerMarker({ apiUrl: API_URL, enabled: surfaces.split });
if (surfaces.problem) console.warn(`QRCard addresses: ${surfaces.problem}`);

// Before anything is fetched: a session the server refuses (expired, signed out everywhere,
// deactivated) is noticed here, on any request, and the sign-in page opens with a message.
installSessionWatch();

// The installable app and its offline card: a service worker in production builds on the app
// address (or a shared one), never on the admin address; VITE_PWA=off removes it (lib/pwa.js).
initPwa({ env: import.meta.env, surface: surfaces.current });

const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;

if (!clientId || clientId.includes("your_google_client_id")) {
  console.warn(
    "⚠️ Google OAuth Client ID is missing or invalid in Frontend/.env. " +
    "Please set VITE_GOOGLE_CLIENT_ID to your Google Cloud Console Client ID to enable Google Sign-In."
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <GoogleOAuthProvider clientId={clientId || ""}>
      <App />
    </GoogleOAuthProvider>
  </React.StrictMode>
);