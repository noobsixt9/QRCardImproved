import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { API_URL, getHeaders } from "@/config/api";
import { clearSession as forgetSession } from "@/lib/session";
import { adminPath } from "@/config/surface-routes";

const storedSession = () => {
  try {
    return { token: localStorage.getItem("token"), role: (localStorage.getItem("userRole") || "").toUpperCase() };
  } catch {
    return { token: null, role: "" };
  }
};

// The admin's unfinished work stays for when they log in again; everything cached goes.
const clearSession = () => forgetSession({ keepDrafts: true });

/**
 * Wraps admin pages. Without a token and the ADMIN role in the browser it goes to the admin
 * sign-in page (/admin on a shared address, /login on the admin panel's own address).
 *
 * What the browser remembers can be out of date: the token expires, and an account can be
 * deactivated or lose its admin role. So the session is also checked with the server once
 * for each page. When the server no longer accepts it (401 or 403) or says the account is
 * not an admin, the remembered session is removed and the admin is sent to log in again,
 * instead of being left on a page where every request fails with "Invalid token".
 * A server that cannot be reached changes nothing: the page shows its own error.
 */
const AdminGuard = ({ children }) => {
  const navigate = useNavigate();
  const { token, role } = storedSession();
  const allowed = Boolean(token) && role === "ADMIN";

  useEffect(() => {
    if (!allowed) {
      navigate(adminPath("login"), { replace: true });
      return undefined;
    }
    let live = true;
    const signOut = (reason) => {
      if (!live) return;
      clearSession();
      navigate(adminPath("login"), { replace: true, state: { reason } });
    };
    fetch(`${API_URL}/auth/me`, { headers: getHeaders(null) })
      .then(async (res) => {
        if (res.status === 401) return signOut("Your session has expired. Log in again.");
        if (res.status === 403) return signOut("This account can no longer use the admin panel.");
        if (!res.ok) return undefined;
        const json = await res.json().catch(() => ({}));
        if (json?.data && json.data.role !== "ADMIN") signOut("This account is not an administrator.");
        return undefined;
      })
      .catch(() => { /* offline: the page reports it */ });
    return () => { live = false; };
  }, [navigate, allowed]);

  // Render nothing until the effect has run (avoids flash of admin content)
  if (!allowed) return null;

  return children;
};

export default AdminGuard;
