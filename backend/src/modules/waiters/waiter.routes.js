
import { Router } from "express";

import {
  authenticate,
  authorize,
} from "../../middlewares/auth.middleware.js";

import {
  listWaiters,
  changeWaiterAvailability,
  assignWaiter,
  listWaiterOrders,
  listWaiterCalls,
  handleWaiterCall,
  claimOrderForWaiter,
  cancelOrderForWaiter,
  cancelOrderItemForWaiter,
  pickupOrderForWaiter,
  serveOrderForWaiter,
  bulkClaimOrdersForWaiter,
  bulkPickupOrdersForWaiter,
  bulkServeOrdersForWaiter,
} from "./waiter.controller.js";

import {
  validateUpdateAvailability,
  validateAssignWaiter,
  validateBulkWaiterOrders,
} from "./waiter.validation.js";

import { itemProgressHandler } from "../orders/order-item-progress.controller.js";
import { advanceWaiterItems } from "./waiter.service.js";

const router = Router();

const allowRoles = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user?.role)) {
    return res.status(403).json({
      success: false,
      message: "You do not have permission to update waiter availability",
    });
  }

  next();
};

router.get(
  "/",
  authenticate,
  authorize("waiters.view"),
  listWaiters
);

// Waiter updates their own availability.
router.patch(
  "/availability",
  authenticate,
  allowRoles("WAITER"),
  authorize("waiters.availability.update"),
  validateUpdateAvailability,
  changeWaiterAvailability
);

// Manager updates a specific waiter's availability.
router.patch(
  "/:membershipId/availability",
  authenticate,
  allowRoles("MANAGER"),
  authorize("waiters.availability.update"),
  validateUpdateAvailability,
  changeWaiterAvailability
);

router.patch(
  "/sessions/:sessionId/assign",
  authenticate,
  authorize("waiters.manage"),
  validateAssignWaiter,
  assignWaiter
);

router.get(
  "/orders",
  authenticate,
  authorize("waiters.orders.view"),
  listWaiterOrders
);

router.get(
  "/calls",
  authenticate,
  authorize("waiters.orders.view"),
  listWaiterCalls,
);

router.patch(
  "/calls/:callId/handle",
  authenticate,
  authorize("waiters.orders.serve"),
  handleWaiterCall,
);

// Bulk order actions.
// Keep these routes before the individual order routes.
router.patch(
  "/orders/bulk/claim",
  authenticate,
  authorize("waiters.orders.claim"),
  validateBulkWaiterOrders,
  bulkClaimOrdersForWaiter
);

router.patch(
  "/orders/bulk/pickup",
  authenticate,
  authorize("waiters.orders.pickup"),
  validateBulkWaiterOrders,
  bulkPickupOrdersForWaiter
);

router.patch(
  "/orders/bulk/serve",
  authenticate,
  authorize("waiters.orders.serve"),
  validateBulkWaiterOrders,
  bulkServeOrdersForWaiter
);

// Individual order actions.
router.patch(
  "/orders/:orderId/claim",
  authenticate,
  authorize("waiters.orders.claim"),
  claimOrderForWaiter
);

router.patch(
  "/orders/:orderId/items/pickup",
  authenticate,
  authorize("waiters.orders.pickup"),
  itemProgressHandler(advanceWaiterItems, ["PICKED_UP"])
);

router.patch(
  "/orders/:orderId/items/serve",
  authenticate,
  authorize("waiters.orders.serve"),
  itemProgressHandler(advanceWaiterItems, ["SERVED"])
);

router.patch(
  "/orders/:orderId/items/:itemId/cancel",
  authenticate,
  authorize("waiters.orders.claim"),
  cancelOrderItemForWaiter
);

router.patch(
  "/orders/:orderId/cancel",
  authenticate,
  authorize("waiters.orders.claim"),
  cancelOrderForWaiter
);

router.patch(
  "/orders/:orderId/pickup",
  authenticate,
  authorize("waiters.orders.pickup"),
  pickupOrderForWaiter
);

router.patch(
  "/orders/:orderId/serve",
  authenticate,
  authorize("waiters.orders.serve"),
  serveOrderForWaiter
);

export default router;
