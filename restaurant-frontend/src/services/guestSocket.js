
import { io } from "socket.io-client";

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ||
  "http://localhost:5001/api/v1";

const SOCKET_URL = new URL(API_BASE_URL).origin;

let guestSocket = null;
let currentTrackingTokensKey = null;

export const getGuestTrackingSocket = (trackingTokens = []) => {
  const uniqueTokens = [
    ...new Set(
      trackingTokens.filter(
        (token) => typeof token === "string" && token.length > 0
      )
    ),
  ];

  if (uniqueTokens.length === 0) {
    disconnectGuestTrackingSocket();
    return null;
  }

  // Reuse the connection when the authorized order tokens are unchanged.
  const tokensKey = JSON.stringify([...uniqueTokens].sort());

  if (
    guestSocket &&
    currentTrackingTokensKey === tokensKey
  ) {
    return guestSocket;
  }

  // Replace the connection when the tracked order list changes.
  if (guestSocket) {
    guestSocket.disconnect();
    guestSocket = null;
  }

  currentTrackingTokensKey = tokensKey;

  guestSocket = io(`${SOCKET_URL}/guest`, {
    auth: {
      trackingTokens: uniqueTokens,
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

  currentTrackingTokensKey = null;
};
