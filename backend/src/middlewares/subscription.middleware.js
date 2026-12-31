import prisma from "../config/prisma.js";

// Legacy restaurants keep their existing access. New accounts must have an
// active trial or paid period before they can change restaurant setup.
export const requireCurrentSubscription = async (req, res, next) => {
  try {
    let subscription = await prisma.restaurantSubscription.findUnique({
      where: { restaurantId: req.user.restaurantId },
      select: {
        id: true,
        status: true,
        trialEndsAt: true,
        currentPeriodEndsAt: true,
      },
    });

    // No row is how older, pre-subscription restaurants are represented.
    if (!subscription || subscription.status === "LEGACY") return next();

    const now = new Date();
    const expired = subscription.status === "TRIALING"
      ? Boolean(subscription.trialEndsAt && subscription.trialEndsAt <= now)
      : subscription.status === "ACTIVE"
        ? Boolean(subscription.currentPeriodEndsAt && subscription.currentPeriodEndsAt <= now)
        : false;

    if (expired) {
      subscription = await prisma.restaurantSubscription.update({
        where: { id: subscription.id },
        data: { status: "EXPIRED" },
        select: { status: true },
      });
    }

    if (subscription.status !== "TRIALING" && subscription.status !== "ACTIVE") {
      return res.status(403).json({
        success: false,
        code: "SUBSCRIPTION_INACTIVE",
        message: "Start your free trial or contact Restora to activate your subscription before making changes.",
      });
    }

    return next();
  } catch (error) {
    return next(error);
  }
};
