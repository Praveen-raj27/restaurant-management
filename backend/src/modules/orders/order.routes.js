
import { Router } from "express";

import { authenticate, authorize } from "../../middlewares/auth.middleware.js";

import {
  addOrder,
  getOrderCount,
  listRecentOrders,
  listPopularMenuItems
} from "./order.controller.js";

import { validateCreateOrder } from "./order.validation.js";

const router = Router();

// Create a staff order.
router.post(
  "/",
  authenticate,
  authorize("orders.create"),
  validateCreateOrder,
  addOrder,
);


// Retrieve total restaurant orders.
router.get(
  "/count",
  authenticate,
  authorize("orders.view"),
  getOrderCount,
);

// Retrieve the five most recent restaurant orders.
router.get(
  "/recent",
  authenticate,
  authorize("orders.view"),
  listRecentOrders,
);

// Retrieve this week's most popular menu items.
router.get(
  "/popular-items",
  authenticate,
  authorize("orders.view"),
  listPopularMenuItems,
);

export default router;
