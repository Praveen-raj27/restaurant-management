const configuredApiUrl = import.meta.env.VITE_API_BASE_URL;
const defaultApiUrl = import.meta.env.DEV
  ? "http://localhost:5001/api/v1"
  : "/api/v1";

export const API_BASE_URL = new URL(
  configuredApiUrl || defaultApiUrl,
  window.location.origin,
).href.replace(/\/+$/, "");

export const SOCKET_URL = new URL(API_BASE_URL).origin;
