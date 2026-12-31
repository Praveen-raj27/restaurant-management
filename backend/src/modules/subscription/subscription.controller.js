import {
  getRestaurantSubscription,
  startRestaurantTrial,
} from "./subscription.service.js";

export async function getMine(req, res, next) {
  try {
    const subscription = await getRestaurantSubscription(req.user.restaurantId);
    return res.status(200).json({ success: true, data: subscription });
  } catch (error) {
    return next(error);
  }
}

export async function startTrial(req, res, next) {
  try {
    const subscription = await startRestaurantTrial(
      req.user.restaurantId,
      req.body.billingInterval,
    );
    return res.status(200).json({
      success: true,
      message: "Your 30-day RESTORA trial has started.",
      data: subscription,
    });
  } catch (error) {
    if (error.message === "INVALID_BILLING_INTERVAL") {
      return res.status(400).json({ success: false, message: "Choose monthly or yearly billing." });
    }
    if (error.message === "TRIAL_NOT_AVAILABLE") {
      return res.status(409).json({ success: false, message: "This restaurant's free trial has already been used." });
    }
    return next(error);
  }
}
