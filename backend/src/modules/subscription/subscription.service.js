import prisma from "../../config/prisma.js";

const TRIAL_DAYS = 30;
const prices = {
  MONTHLY: { amount: 899, period: "month" },
  YEARLY: { amount: 9999, period: "year" },
};

const serializeSubscription = (subscription) => ({
  id: subscription.id,
  status: subscription.status,
  billingInterval: subscription.billingInterval,
  trialStartedAt: subscription.trialStartedAt,
  trialEndsAt: subscription.trialEndsAt,
  currentPeriodStartedAt: subscription.currentPeriodStartedAt,
  currentPeriodEndsAt: subscription.currentPeriodEndsAt,
  trialDays: TRIAL_DAYS,
  price: prices[subscription.billingInterval],
  setupFee: { amount: 9999, currency: "INR", billing: "one-time, arranged separately" },
});

export async function getRestaurantSubscription(restaurantId) {
  let subscription = await prisma.restaurantSubscription.findUnique({
    where: { restaurantId },
  });

  // Older restaurants predate the subscription flow. Keep them out of the
  // new-trial offer until their commercial status is reviewed.
  if (!subscription) {
    subscription = await prisma.restaurantSubscription.upsert({
      where: { restaurantId },
      create: { restaurantId, status: "LEGACY" },
      update: {},
    });
  }

  if (
    subscription.status === "TRIALING" &&
    subscription.trialEndsAt &&
    subscription.trialEndsAt <= new Date()
  ) {
    subscription = await prisma.restaurantSubscription.update({
      where: { id: subscription.id },
      data: { status: "EXPIRED" },
    });
  }
  if (
    subscription.status === "ACTIVE" &&
    subscription.currentPeriodEndsAt &&
    subscription.currentPeriodEndsAt <= new Date()
  ) {
    subscription = await prisma.restaurantSubscription.update({
      where: { id: subscription.id },
      data: { status: "EXPIRED" },
    });
  }

  return serializeSubscription(subscription);
}

export async function startRestaurantTrial(restaurantId, billingInterval) {
  if (!prices[billingInterval]) throw new Error("INVALID_BILLING_INTERVAL");

  const now = new Date();
  const endsAt = new Date(now.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000);

  const result = await prisma.restaurantSubscription.updateMany({
    where: { restaurantId, status: "NOT_STARTED" },
    data: {
      status: "TRIALING",
      billingInterval,
      trialStartedAt: now,
      trialEndsAt: endsAt,
    },
  });

  if (result.count !== 1) {
    const current = await prisma.restaurantSubscription.findUnique({
      where: { restaurantId },
    });
    if (current?.status === "TRIALING") return serializeSubscription(current);
    throw new Error("TRIAL_NOT_AVAILABLE");
  }

  const subscription = await prisma.restaurantSubscription.findUnique({
    where: { restaurantId },
  });
  return serializeSubscription(subscription);
}
