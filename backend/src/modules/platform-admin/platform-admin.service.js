import prisma from "../../config/prisma.js";

const subscriptionPrice = (billingInterval) => billingInterval === "YEARLY"
  ? { amount: 9999, currency: "INR", interval: "year" }
  : { amount: 899, currency: "INR", interval: "month" };

export async function listRestaurants() {
  const restaurants = await prisma.restaurant.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      slug: true,
      createdAt: true,
      status: true,
      memberships: {
        where: { status: "ACTIVE", role: { name: "OWNER" } },
        take: 1,
        select: {
          user: { select: { name: true, email: true, phone: true } },
        },
      },
      subscription: true,
    },
  });

  return restaurants.map((restaurant) => {
    const subscription = restaurant.subscription;
    const billingInterval = subscription?.billingInterval || "MONTHLY";
    const expired = subscription?.status === "TRIALING"
      ? Boolean(subscription.trialEndsAt && subscription.trialEndsAt <= new Date())
      : subscription?.status === "ACTIVE"
        ? Boolean(subscription.currentPeriodEndsAt && subscription.currentPeriodEndsAt <= new Date())
        : false;
    return {
      id: restaurant.id,
      name: restaurant.name,
      slug: restaurant.slug,
      status: restaurant.status,
      createdAt: restaurant.createdAt,
      owner: restaurant.memberships[0]?.user || null,
      subscription: subscription
        ? {
            ...subscription,
            status: expired ? "EXPIRED" : subscription.status,
            price: subscriptionPrice(billingInterval),
          }
        : {
            status: "LEGACY",
            billingInterval,
            trialStartedAt: null,
            trialEndsAt: null,
            currentPeriodStartedAt: null,
            currentPeriodEndsAt: null,
            activatedAt: null,
            activatedByEmail: null,
            manualPaymentReference: null,
            price: subscriptionPrice(billingInterval),
          },
    };
  });
}

const addBillingInterval = (date, billingInterval) => {
  const result = new Date(date);
  if (billingInterval === "YEARLY") {
    result.setFullYear(result.getFullYear() + 1);
  } else {
    const day = result.getDate();
    result.setMonth(result.getMonth() + 1);
    if (result.getDate() < day) result.setDate(0);
  }
  return result;
};

export async function activateRestaurantSubscription({ restaurantId, adminEmail, paymentReference }) {
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
    select: { id: true },
  });
  if (!restaurant) throw new Error("RESTAURANT_NOT_FOUND");

  let existing = await prisma.restaurantSubscription.findUnique({
    where: { restaurantId },
  });
  if (!existing) {
    existing = await prisma.restaurantSubscription.upsert({
      where: { restaurantId },
      create: { restaurantId, status: "LEGACY" },
      update: {},
    });
  }

  const now = new Date();
  if (existing.status === "ACTIVE" && existing.currentPeriodEndsAt > now) {
    throw new Error("SUBSCRIPTION_ALREADY_ACTIVE");
  }

  const currentPeriodStartedAt = now;
  const currentPeriodEndsAt = addBillingInterval(currentPeriodStartedAt, existing.billingInterval);

  return prisma.restaurantSubscription.update({
    where: { restaurantId },
    data: {
      status: "ACTIVE",
      activatedAt: now,
      activatedByEmail: adminEmail,
      manualPaymentReference,
      currentPeriodStartedAt,
      currentPeriodEndsAt,
    },
  });
}
