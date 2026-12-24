import * as webpush from "web-push";
import prisma from "../../config/prisma.js";

const pushHosts = [
  "fcm.googleapis.com",
  "push.services.mozilla.com",
  "push.apple.com",
  "notify.windows.com",
];

// Subscriptions are sent to browser push services. Reject arbitrary URLs.
export const isPushEndpoint = (endpoint) => {
  if (typeof endpoint !== "string" || endpoint.length > 2048) return false;
  try {
    const url = new URL(endpoint);
    return url.protocol === "https:" && !url.username && !url.password &&
      (!url.port || url.port === "443") &&
      pushHosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
};

export const getPushPublicKey = () => {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  return VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY && VAPID_SUBJECT
    ? VAPID_PUBLIC_KEY
    : null;
};

export const savePushSubscription = async ({ membershipId, subscription }) => {
  const { endpoint, keys } = subscription || {};
  const validKey = (value, length) =>
    typeof value === "string" && /^[A-Za-z0-9_-]+={0,2}$/.test(value) &&
    Buffer.from(value, "base64url").length === length;
  if (!isPushEndpoint(endpoint) || !validKey(keys?.p256dh, 65) || !validKey(keys?.auth, 16)) {
    throw new Error("INVALID_PUSH_SUBSCRIPTION");
  }
  return prisma.pushSubscription.upsert({
    where: { endpoint },
    create: { membershipId, endpoint, p256dh: keys.p256dh, auth: keys.auth },
    update: { membershipId, p256dh: keys.p256dh, auth: keys.auth },
    select: { id: true },
  });
};

export const removePushSubscription = ({ membershipId, endpoint }) => {
  if (!isPushEndpoint(endpoint)) throw new Error("INVALID_PUSH_SUBSCRIPTION");
  return prisma.pushSubscription.deleteMany({ where: { membershipId, endpoint } });
};

// Push failures must never undo an order or bill that was already saved.
export const notifyStaffPush = async ({
  restaurantId, roles, membershipIds, availableWaitersOnly, title, body, url, tag,
}) => {
  if (!getPushPublicKey()) return;
  try {
    webpush.setVapidDetails(
      process.env.VAPID_SUBJECT,
      process.env.VAPID_PUBLIC_KEY,
      process.env.VAPID_PRIVATE_KEY,
    );
    const subscriptions = await prisma.pushSubscription.findMany({
      where: {
        membership: {
          restaurantId,
          status: "ACTIVE",
          user: { isActive: true },
          restaurant: { status: "ACTIVE" },
          ...(availableWaitersOnly ? { waiterAvailability: "AVAILABLE" } : {}),
          ...(membershipIds ? { id: { in: membershipIds } } : {}),
          ...(roles ? { role: { name: { in: roles } } } : {}),
        },
      },
      select: { id: true, endpoint: true, p256dh: true, auth: true },
    });
    await Promise.allSettled(subscriptions.map(async (subscription) => {
      try {
        await webpush.sendNotification({
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth },
        }, JSON.stringify({ title, body, url, tag }), { TTL: 300, timeout: 10000 });
      } catch (error) {
        if ([404, 410].includes(error.statusCode)) {
          await prisma.pushSubscription.deleteMany({ where: { id: subscription.id } });
        } else {
          console.error("Restora push delivery failed", error.statusCode || error.code || "unknown");
        }
      }
    }));
  } catch (error) {
    console.error("Restora push dispatch failed", error.code || error.message);
  }
};

export const notifyKitchenOfOrder = (order) => {
  void notifyStaffPush({
    restaurantId: order.restaurantId,
    roles: ["KITCHEN_STAFF"],
    title: "Order ready for kitchen",
    body: order.table?.tableNumber != null ? `Table ${order.table.tableNumber} has an order to prepare.` : "A new order is ready to prepare.",
    url: "/kitchen",
    tag: `kitchen-order-${order.id}`,
  });
};
