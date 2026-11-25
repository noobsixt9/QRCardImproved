/*
 * Where the API lives. Set VITE_API_URL at build time:
 *   - an absolute address when the API is on another host (https://api.example.com/api); this
 *     is what a static host needs, and what all three addresses of a split deployment share
 *   - "/api" when the same host serves or proxies the API (the Vite dev server does)
 * Unset, it is "/api": the site's own host. (It used to fall back to one particular hosted
 * backend, which silently pointed any build without the variable at that server.)
 */
import { readLanguage } from "../i18n/language.js";

export const API_URL = (import.meta.env ?? {}).VITE_API_URL || "/api";

/**
 * The language the page is shown in ("en" | "ne"), sent with every API call as
 * Accept-Language. The server answers in it where it has both wordings (notifications) and
 * writes the email or SMS a request causes in it (a sign-up link, a password-reset code).
 */
export const languageHeader = () => ({ "Accept-Language": readLanguage() });

/** Headers for a JSON call made while signed out (sign-up, log-in, password reset). */
export const publicHeaders = () => ({ "Content-Type": "application/json", ...languageHeader() });

export const getHeaders = (contentType = "application/json") => {
  const token = localStorage.getItem("token");
  const headers = { ...languageHeader() };
  if (contentType) {
    headers["Content-Type"] = contentType;
  }
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  return headers;
};
