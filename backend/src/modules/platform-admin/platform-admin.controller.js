import { loginPlatformAdmin } from "./platform-admin.auth.js";
import { activateRestaurantSubscription, listRestaurants } from "./platform-admin.service.js";

export async function login(req, res, next) {
  try {
    const result = await loginPlatformAdmin(req.validatedBody);
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    if (error.message === "PLATFORM_ADMIN_NOT_CONFIGURED") {
      return res.status(503).json({ success: false, message: "Platform admin sign-in is not configured." });
    }
    if (error.message === "INVALID_PLATFORM_ADMIN_CREDENTIALS") {
      return res.status(401).json({ success: false, message: "Email or password is incorrect." });
    }
    return next(error);
  }
}

export async function getRestaurants(req, res, next) {
  try {
    const restaurants = await listRestaurants();
    return res.status(200).json({ success: true, data: restaurants });
  } catch (error) {
    return next(error);
  }
}

export async function activateSubscription(req, res, next) {
  try {
    const subscription = await activateRestaurantSubscription({
      restaurantId: req.params.restaurantId,
      adminEmail: req.platformAdmin.email,
      paymentReference: req.validatedBody.paymentReference,
    });
    return res.status(200).json({
      success: true,
      message: "Subscription activated.",
      data: subscription,
    });
  } catch (error) {
    if (error.message === "RESTAURANT_NOT_FOUND") {
      return res.status(404).json({ success: false, message: "Restaurant not found." });
    }
    if (error.message === "SUBSCRIPTION_ALREADY_ACTIVE") {
      return res.status(409).json({ success: false, message: "This subscription is already active." });
    }
    if (error.message === "LEGACY_SUBSCRIPTION") {
      return res.status(409).json({ success: false, message: "Subscription activation is unavailable for legacy accounts." });
    }
    return next(error);
  }
}
