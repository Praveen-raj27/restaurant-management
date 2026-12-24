
import {
  getWaiters,
  updateWaiterAvailability as updateAvailability,
  assignWaiterToSession as assignSessionWaiter,
  getWaiterOrders as fetchWaiterOrders,
  getWaiterCalls as fetchWaiterCalls,
  markWaiterCallHandled,
  claimWaiterOrder as claimOrder,
  cancelWaiterOrder as cancelOrder,
  cancelWaiterOrderItem as cancelOrderItem,
  pickupWaiterOrder as pickupOrder,
  serveWaiterOrder as serveOrder,
  bulkClaimWaiterOrders as bulkClaimOrders,
  bulkPickupWaiterOrders as bulkPickupOrders,
  bulkServeWaiterOrders as bulkServeOrders,
} from "./waiter.service.js";

export const listWaiters = async (req, res, next) => {
  try {
    const waiters = await getWaiters({
      restaurantId: req.user.restaurantId,
    });

    return res.status(200).json({
      success: true,
      message: "Waiters retrieved successfully",
      data: waiters,
    });
  } catch (error) {
    next(error);
  }
};

export const changeWaiterAvailability = async (req, res, next) => {
  try {
    const membershipId = req.params.membershipId || req.user.membershipId;

    const waiter = await updateAvailability({
      restaurantId: req.user.restaurantId,
      membershipId,
      availability: req.validatedBody.availability,
      actorRole: req.user.role,
      actorMembershipId: req.user.membershipId,
    });

    return res.status(200).json({
      success: true,
      message: "Waiter availability updated successfully",
      data: waiter,
    });
  } catch (error) {
    if (error.message === "WAITER_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        message: "Active waiter not found",
      });
    }

    if (error.message === "FORBIDDEN") {
      return res.status(403).json({
        success: false,
        message: "You can only update your own availability",
      });
    }

    next(error);
  }
};

export const assignWaiter = async (req, res, next) => {
  try {
    const result = await assignSessionWaiter({
      restaurantId: req.user.restaurantId,
      sessionId: req.params.sessionId,
      waiterMembershipId: req.validatedBody.waiterMembershipId,
    });

    return res.status(200).json({
      success: true,
      message: "Waiter assigned to table session successfully",
      data: result,
    });
  } catch (error) {
    const errors = {
      RESTAURANT_NOT_FOUND: [404, "Restaurant not found"],
      ASSIGNED_MODE_REQUIRED: [
        409,
        "Waiter assignment requires ASSIGNED mode",
      ],
      OPEN_SESSION_NOT_FOUND: [404, "Open table session not found"],
      WAITER_NOT_AVAILABLE: [
        409,
        "Waiter is inactive, unavailable, or not a waiter",
      ],
    };

    const result = errors[error.message];

    if (result) {
      return res.status(result[0]).json({
        success: false,
        message: result[1],
      });
    }

    next(error);
  }
};

export const listWaiterOrders = async (req, res, next) => {
  try {
    const orders = await fetchWaiterOrders({
      restaurantId: req.user.restaurantId,
      membershipId: req.user.membershipId,
    });

    return res.status(200).json({
      success: true,
      message: "Waiter orders retrieved successfully",
      data: orders,
    });
  } catch (error) {
    next(error);
  }
};

export const listWaiterCalls = async (req, res, next) => {
  try {
    const calls = await fetchWaiterCalls({
      restaurantId: req.user.restaurantId,
      membershipId: req.user.membershipId,
    });
    return res.status(200).json({
      success: true,
      message: "Waiter calls retrieved successfully",
      data: calls,
    });
  } catch (error) {
    next(error);
  }
};

export const handleWaiterCall = async (req, res, next) => {
  try {
    const call = await markWaiterCallHandled({
      restaurantId: req.user.restaurantId,
      membershipId: req.user.membershipId,
      callId: req.params.callId,
    });
    return res.status(200).json({
      success: true,
      message: "Guest call marked as handled",
      data: call,
    });
  } catch (error) {
    if (error.message === "WAITER_CALL_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        message: "This guest call is no longer pending.",
      });
    }
    next(error);
  }
};

// Shared response for bulk waiter actions.
const sendBulkOrderResponse = (res, result, action) => {
  const { updatedOrders, rejectedIds } = result;

  const updatedCount = updatedOrders.length;
  const rejectedCount = rejectedIds.length;

  return res.status(200).json({
    success: true,
    message: `${updatedCount} order(s) ${action}. ${rejectedCount} order(s) skipped.`,
    data: {
      updatedOrders,
      rejectedIds,
      updatedCount,
      rejectedCount,
    },
  });
};

// Bulk claim orders.
export const bulkClaimOrdersForWaiter = async (req, res, next) => {
  try {
    const result = await bulkClaimOrders({
      restaurantId: req.user.restaurantId,
      membershipId: req.user.membershipId,
      orderIds: req.validatedBody.orderIds,
    });

    return sendBulkOrderResponse(res, result, "claimed");
  } catch (error) {
    const errors = {
      RESTAURANT_NOT_FOUND: [
        404,
        "Restaurant not found",
      ],
      OPEN_MODE_REQUIRED: [
        409,
        "Order claiming is only available in OPEN assignment mode",
      ],
      WAITER_NOT_AVAILABLE: [
        409,
        "Your waiter account is not available to claim orders",
      ],
    };

    const result = errors[error.message];

    if (result) {
      return res.status(result[0]).json({
        success: false,
        message: result[1],
      });
    }

    next(error);
  }
};

// Bulk pick up orders.
export const bulkPickupOrdersForWaiter = async (req, res, next) => {
  try {
    const result = await bulkPickupOrders({
      restaurantId: req.user.restaurantId,
      membershipId: req.user.membershipId,
      orderIds: req.validatedBody.orderIds,
    });

    return sendBulkOrderResponse(res, result, "picked up");
  } catch (error) {
    next(error);
  }
};

// Bulk serve orders.
export const bulkServeOrdersForWaiter = async (req, res, next) => {
  try {
    const result = await bulkServeOrders({
      restaurantId: req.user.restaurantId,
      membershipId: req.user.membershipId,
      orderIds: req.validatedBody.orderIds,
    });

    return sendBulkOrderResponse(res, result, "served");
  } catch (error) {
    next(error);
  }
};

export const claimOrderForWaiter = async (req, res, next) => {
  try {
    const order = await claimOrder({
      restaurantId: req.user.restaurantId,
      orderId: req.params.orderId,
      membershipId: req.user.membershipId,
    });

    return res.status(200).json({
      success: true,
      message: "Order claimed successfully",
      data: order,
    });
  } catch (error) {
    const errors = {
      RESTAURANT_NOT_FOUND: [404, "Restaurant not found"],
      OPEN_MODE_REQUIRED: [
        409,
        "Order claiming is only available in OPEN assignment mode",
      ],
      WAITER_NOT_AVAILABLE: [
        409,
        "Your waiter account is not available to claim orders",
      ],
      ORDER_NOT_CLAIMABLE: [
        409,
        "This order is no longer available to claim",
      ],
      ORDER_ALREADY_ASSIGNED: [
        409,
        "This order has already been claimed",
      ],
    };

    const result = errors[error.message];

    if (result) {
      return res.status(result[0]).json({
        success: false,
        message: result[1],
      });
    }

    next(error);
  }
};

export const cancelOrderForWaiter = async (req, res, next) => {
  try {
    const order = await cancelOrder({
      restaurantId: req.user.restaurantId,
      orderId: req.params.orderId,
      membershipId: req.user.membershipId,
    });
    return res.status(200).json({ success: true, message: "Order cancelled successfully", data: order });
  } catch (error) {
    if (error.message === "ORDER_NOT_CANCELLABLE") {
      return res.status(409).json({ success: false, message: "Only placed orders can be cancelled before preparation begins" });
    }
    next(error);
  }
};

export const cancelOrderItemForWaiter = async (req, res, next) => {
  try {
    const order = await cancelOrderItem({
      restaurantId: req.user.restaurantId,
      orderId: req.params.orderId,
      itemId: req.params.itemId,
      membershipId: req.user.membershipId,
    });

    return res.status(200).json({
      success: true,
      message: "Order item cancelled successfully",
      data: order,
    });
  } catch (error) {
    if (error.message === "ORDER_ITEM_NOT_CANCELLABLE") {
      return res.status(409).json({
        success: false,
        message: "This item can no longer be cancelled",
      });
    }
    next(error);
  }
};

export const pickupOrderForWaiter = async (req, res, next) => {
  try {
    const order = await pickupOrder({
      restaurantId: req.user.restaurantId,
      orderId: req.params.orderId,
      membershipId: req.user.membershipId,
    });

    return res.status(200).json({
      success: true,
      message: "Order picked up successfully",
      data: order,
    });
  } catch (error) {
    const errors = {
      ORDER_NOT_ASSIGNED_OR_READY: [
        409,
        "Order is not ready or is not assigned to you",
      ],
      ORDER_PICKUP_CONFLICT: [
        409,
        "Order pickup could not be completed because its status changed",
      ],
    };

    const result = errors[error.message];

    if (result) {
      return res.status(result[0]).json({
        success: false,
        message: result[1],
      });
    }

    next(error);
  }
};

export const serveOrderForWaiter = async (req, res, next) => {
  try {
    const order = await serveOrder({
      restaurantId: req.user.restaurantId,
      orderId: req.params.orderId,
      membershipId: req.user.membershipId,
    });

    return res.status(200).json({
      success: true,
      message: "Order served successfully",
      data: order,
    });
  } catch (error) {
    const errors = {
      ORDER_NOT_PICKED_UP_BY_YOU: [
        409,
        "You must pick up this order before serving it",
      ],
      ORDER_SERVE_CONFLICT: [
        409,
        "Order serving could not be completed because its status changed",
      ],
    };

    const result = errors[error.message];

    if (result) {
      return res.status(result[0]).json({
        success: false,
        message: result[1],
      });
    }

    next(error);
  }
};
