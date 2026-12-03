import { io } from "socket.io-client";

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ||
  "http://localhost:5001/api/v1";

const SOCKET_URL = new URL(API_BASE_URL).origin;

let guestSocket = null;
let currentCredentialsKey = null;

export const getGuestTrackingSocket = (
  trackingTokens = [],
  sessionCredentials = {},
) => {
  const uniqueTokens = [
    ...new Set(
      trackingTokens.filter(
        (token) => typeof token === "string" && token.length > 0,
      ),
    ),
  ];

  const { qrToken = null, sessionId = null } = sessionCredentials;

  const hasSessionCredentials = Boolean(qrToken && sessionId);

  if (uniqueTokens.length === 0 && !hasSessionCredentials) {
    disconnectGuestTrackingSocket();
    return null;
  }

  const credentialsKey = JSON.stringify({
    trackingTokens: [...uniqueTokens].sort(),
    qrToken,
    sessionId,
  });

  if (
    guestSocket &&
    currentCredentialsKey === credentialsKey
  ) {
    return guestSocket;
  }

  if (guestSocket) {
    guestSocket.disconnect();
    guestSocket = null;
  }

  currentCredentialsKey = credentialsKey;

  guestSocket = io(`${SOCKET_URL}/guest`, {
    auth: {
      trackingTokens: uniqueTokens,
      ...(hasSessionCredentials ? { qrToken, sessionId } : {}),
    },
    withCredentials: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
  });

  return guestSocket;
};

export const disconnectGuestTrackingSocket = () => {
  if (guestSocket) {
    guestSocket.disconnect();
    guestSocket = null;
  }

  currentCredentialsKey = null;
};