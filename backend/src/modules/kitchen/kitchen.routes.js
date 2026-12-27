
import { Router } from "express";

import {
  authenticate,
  authorize,
} from "../../middlewares/auth.middleware.js";

import {
  listKitchenOrders,
  changeKitchenOrderStatus,
  bulkChangeKitchenOrderStatus,
} from "./kitchen.controller.js";

import {
  validateKitchenOrderStatus,
  validateBulkKitchenOrderStatus,
} from "./kitchen.validation.js";

import { itemProgressHandler } from "../orders/order-item-progress.controller.js";
import { updateKitchenOrderStatus } from "./kitchen.service.js";

const router = Router();

// Retrieve active kitchen orders.
router.get(
  "/orders",
  authenticate,
  authorize("kitchen.view"),
  listKitchenOrders
);

// Bulk update kitchen orders.
router.patch(
  "/orders/bulk-status",
  authenticate,
  authorize("kitchen.manage"),
  validateBulkKitchenOrderStatus,
  bulkChangeKitchenOrderStatus
);

router.patch(
  "/orders/:orderId/items/status",
  authenticate,
  authorize("kitchen.manage"),
  itemProgressHandler(updateKitchenOrderStatus, ["PREPARING", "READY"])
);

// Update an individual kitchen order.
router.patch(
  "/orders/:orderId/status",
  authenticate,
  authorize("kitchen.manage"),
  validateKitchenOrderStatus,
  changeKitchenOrderStatus
);

export default router;
