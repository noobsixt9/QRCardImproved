import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { API_URL } from "@/config/api";
import { checkSessionOnce } from "@/lib/session";

/**
 * Wraps user-only pages — redirects to /login if no token.
 * Renders null instantly (no flash) until auth is confirmed.
 */
const UserGuard = ({ children }) => {
  const navigate = useNavigate();

  const token = localStorage.getItem("token");

  useEffect(() => {
    if (!token) {
      navigate("/login", { replace: true });
      return;
    }
    // What the browser remembers can be out of date (expired, signed out everywhere,
    // deactivated). Asked once per page load, not once per page; when the server refuses,
    // lib/session.js signs the person out and opens the sign-in page with a message.
    checkSessionOnce(API_URL);
  }, [navigate, token]);

  // Render nothing until authenticated — prevents content flash
  if (!token) return null;

  return children;
};

export default UserGuard;
