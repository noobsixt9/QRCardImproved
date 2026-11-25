import { useState } from "react";
import { Navigate } from "react-router-dom";

/**
 * Wraps the sign-in and sign-up pages. Someone who is already signed in is sent to `home`
 * before the page (or even its code) is loaded, so the form never flashes on screen.
 *
 * `home` is given the stored role (upper case, "" when unknown) and returns the path to open,
 * or null to show the page after all (the admin sign-in page, to a signed-in non-admin).
 *
 * The check is made once, when the page opens: signing in on the page itself stores the
 * session and then chooses its own destination (the plan chooser, a remembered page).
 */
const GuestOnly = ({ home, children }) => {
  const [to] = useState(() => {
    try {
      if (!localStorage.getItem("token")) return null;
      return home((localStorage.getItem("userRole") || "").toUpperCase()) || null;
    } catch {
      return null; // storage blocked: signed out
    }
  });
  return to ? <Navigate to={to} replace /> : children;
};

export default GuestOnly;
