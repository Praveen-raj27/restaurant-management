
import axios from "axios";
import { API_BASE_URL } from "./apiConfig";
import { store } from "../app/store";
import {
  setCredentials,
  clearCredentials,
} from "../features/auth/authSlice";

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
  withCredentials: true,
});

// Identify public API requests.
const isPublicRequest = (url = "") =>
  /(?:^|\/)public(?:\/|$)/.test(url);
const isPlatformAdminRequest = (url = "") =>
  /(?:^|\/)platform-admin(?:\/|$)/.test(url);

// Attach staff access token only to non-public requests.
// Never overwrite an explicitly supplied Authorization header.
api.interceptors.request.use((config) => {
  const accessToken = store.getState().auth.accessToken;

  const hasAuthorization =
    config.headers?.Authorization ||
    config.headers?.authorization;

  if (
    !isPublicRequest(config.url) &&
    !isPlatformAdminRequest(config.url) &&
    !hasAuthorization &&
    accessToken
  ) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }

  return config;
});

let refreshPromise = null;

// Share refresh-token rotation between proactive refreshes and API retries.
// The refresh token is single-use, so parallel refresh calls could otherwise
// revoke the same token family as a reuse attack.
export const refreshAuthSession = () => {
  if (!refreshPromise) {
    // Refresh tokens rotate on use. Serialize refreshes across same-origin
    // windows where Web Locks is available, including installed PWA windows.
    const requestRefresh = () => api.post("/auth/refresh");
    const request = navigator.locks?.request
      ? navigator.locks.request("restora-auth-refresh", requestRefresh)
      : requestRefresh();
    refreshPromise = request
      .then((response) => {
        const credentials = response.data.data;
        store.dispatch(setCredentials(credentials));
        return credentials;
      })
      .catch((refreshError) => {
        // Preserve the current session on transient network/server failures.
        // Clear it only when the server says the refresh credential is invalid.
        if ([401, 403].includes(refreshError.response?.status)) {
          store.dispatch(clearCredentials());
        }
        throw refreshError;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }

  return refreshPromise;
};

// Handle expired access tokens.
api.interceptors.response.use(
  (response) => response,

  async (error) => {
    const originalRequest = error.config;

    if (
      error.response?.status !== 401 ||
      !originalRequest ||
      originalRequest._retry ||
      isPublicRequest(originalRequest.url) ||
      isPlatformAdminRequest(originalRequest.url) ||
      /\/auth\/(login|register|refresh|logout)(\?|$)/.test(
        originalRequest.url || ""
      )
    ) {
      return Promise.reject(error);
    }

    originalRequest._retry = true;

    try {
      const credentials = await refreshAuthSession();

      originalRequest.headers.Authorization =
        `Bearer ${credentials.accessToken}`;

      return api(originalRequest);
    } catch (refreshError) {
      return Promise.reject(refreshError);
    }
  }
);

export default api;
