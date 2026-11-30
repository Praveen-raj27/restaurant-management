
import { Router } from "express";

import {
  getRestaurantSettings,
  updateRestaurantUpi,
} from "./restaurant.controller.js";

import { validateUpdateUpi } from "./restaurant.validation.js";

import {
  authenticate,
  authorizeOwner,
} from "../../middlewares/auth.middleware.js";

const router = Router();

// Get restaurant settings (OWNER only)
router.get(
  "/settings",
  authenticate,
  authorizeOwner,
  getRestaurantSettings,
);

// Update restaurant UPI configuration (OWNER only)
router.patch(
  "/settings/upi",
  authenticate,
  authorizeOwner,
  validateUpdateUpi,
  updateRestaurantUpi,
);

export default router;
