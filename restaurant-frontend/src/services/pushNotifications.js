import api from "./api";

export const supportsPush = () =>
  window.isSecureContext &&
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window;

const decodeKey = (key) => {
  const base64 = key.replace(/-/g, "+").replace(/_/g, "/");
  const bytes = atob(base64 + "=".repeat((4 - base64.length % 4) % 4));
  return Uint8Array.from(bytes, (character) => character.charCodeAt(0));
};

export const syncPushSubscription = async () => {
  if (!supportsPush() || Notification.permission !== "granted") return false;
  const registration = await navigator.serviceWorker.getRegistration("/");
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return false;
  await api.post("/push/subscriptions", subscription.toJSON());
  return true;
};

export const enablePushNotifications = async () => {
  if (!supportsPush()) throw new Error("Push notifications are unavailable in this browser.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Allow notifications in your browser or device settings to enable them.");
  }
  const { data } = await api.get("/push/key");
  const registration = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const existing = await registration.pushManager.getSubscription();
  const key = decodeKey(data.data.publicKey);
  const existingKey = existing?.options.applicationServerKey;
  const matchesKey = existingKey &&
    new Uint8Array(existingKey).length === key.length &&
    new Uint8Array(existingKey).every((byte, index) => byte === key[index]);
  if (existing && !matchesKey) await existing.unsubscribe();
  const subscription = matchesKey ? existing : await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key,
  });
  try {
    await api.post("/push/subscriptions", subscription.toJSON());
  } catch (error) {
    await subscription.unsubscribe();
    throw error;
  }
};

export const disablePushNotifications = async () => {
  if (!supportsPush()) return;
  const registration = await navigator.serviceWorker.getRegistration("/");
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  try {
    await api.delete("/push/subscriptions", { data: { endpoint: subscription.endpoint } });
  } finally {
    await subscription.unsubscribe();
  }
};
