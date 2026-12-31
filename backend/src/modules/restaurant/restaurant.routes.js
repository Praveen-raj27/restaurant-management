import { Router } from "express";

import {
  getRestaurantSettings,
  updateRestaurantUpi,
  updateRestaurantNativeLanguage,
} from "./restaurant.controller.js";

import {
  validateUpdateUpi,
  validateUpdateNativeLanguage,
} from "./restaurant.validation.js";

import {
  authenticate,
  authorizeOwner,
} from "../../middlewares/auth.middleware.js";
import { requireCurrentSubscription } from "../../middlewares/subscription.middleware.js";

const router = Router();

// Get restaurant settings (OWNER only)
router.get(
  "/settings",
  authenticate,
  authorizeOwner,
  getRestaurantSettings
);

// Update restaurant UPI configuration (OWNER only)
router.patch(
  "/settings/upi",
  authenticate,
  authorizeOwner,
  requireCurrentSubscription,
  validateUpdateUpi,
  updateRestaurantUpi
);

// Update restaurant native language (OWNER only)
router.patch(
  "/settings/language",
  authenticate,
  authorizeOwner,
  requireCurrentSubscription,
  validateUpdateNativeLanguage,
  updateRestaurantNativeLanguage
);

export default router;
