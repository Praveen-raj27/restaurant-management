
import {
  createBillRequest,
  getPendingBillRequests,
  generateBillFromRequest,
} from "./bill-request.service.js";

import { emitGuestBillingStatusUpdated, getIO } from "../../config/socket.js";

export const requestBill = async (req, res) => {
  try {
    const billRequest = await createBillRequest({
      restaurantId: req.user.restaurantId,
      sessionId: req.validatedBody.sessionId,
      requestedByMembershipId: req.user.membershipId,
    });

    // Notify connected users in this restaurant.
    // The Cashier page will fetch the latest pending requests.
    try {
      getIO()
        .to(`restaurant:${req.user.restaurantId}`)
        .emit("bill:request:new", {
          id: billRequest.id,
          sessionId: billRequest.sessionId,
          requestedAt: billRequest.requestedAt,
        });
    } catch (socketError) {
      // A socket failure should not invalidate a successfully
      // created bill request.
      console.error(
        "Unable to emit new bill request event:",
        socketError
      );
    }

    return res.status(201).json({
      success: true,
      message: "Bill request created successfully",
      data: billRequest,
    });
  } catch (error) {
    const errors = {
      OPEN_SESSION_NOT_FOUND: [
        404,
        "Active table session not found",
      ],
      BILL_REQUEST_ALREADY_PENDING: [
        409,
        "A bill request is already pending for this session",
      ],
      P2034: [
        409,
        "Unable to create the bill request due to a concurrent update. Please try again",
      ],
    };

    const knownError = errors[error.code || error.message];

    if (knownError) {
      return res.status(knownError[0]).json({
        success: false,
        message: knownError[1],
      });
    }

    console.error("Request bill error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to create bill request",
    });
  }
};

export const listPendingBillRequests = async (req, res) => {
  try {
    const requests = await getPendingBillRequests({
      restaurantId: req.user.restaurantId,
    });

    return res.status(200).json({
      success: true,
      data: requests,
    });
  } catch (error) {
    console.error("List pending bill requests error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch pending bill requests",
    });
  }
};

export const generateBill = async (req, res) => {
  try {
    const bill = await generateBillFromRequest({
      requestId: req.params.requestId,
      restaurantId: req.user.restaurantId,
      cashierMembershipId: req.user.membershipId,
    });

    emitGuestBillingStatusUpdated({ sessionId: bill.sessionId });

    try {
      const io = getIO();
      const deliveryNotice = {
        billId: bill.id,
        billNumber: bill.billNumber,
        sessionId: bill.sessionId,
        tableNumber: bill.table?.tableNumber,
        paymentMethod: bill.selectedPaymentMethod,
      };
      const waiterMembershipIds = bill.deliveryWaiterMembershipIds || [];

      const targetRooms = waiterMembershipIds.length > 0
        ? waiterMembershipIds.map((membershipId) => `membership:${membershipId}`)
        : [`restaurant:${req.user.restaurantId}`];

      targetRooms.forEach((room) => {
        io.to(room).emit("bill:ready-for-delivery", deliveryNotice);
      });
    } catch (socketError) {
      console.error("Unable to notify waiters that the bill is ready:", socketError);
    }

    return res.status(201).json({
      success: true,
      message: "Bill generated successfully",
      data: bill,
    });
  } catch (error) {
    const errors = {
      BILL_REQUEST_NOT_FOUND: [
        404,
        "Bill request not found",
      ],
      BILL_REQUEST_ALREADY_HANDLED: [
        409,
        "This bill request has already been handled",
      ],
      OPEN_SESSION_NOT_FOUND: [
        409,
        "The table session is no longer open",
      ],
      NO_BILLABLE_ORDERS: [
        409,
        "There are no served, unbilled orders in this session",
      ],
      MIXED_ORDER_CURRENCY: [
        409,
        "Orders with different currencies cannot be combined",
      ],
      BILL_GENERATION_CONFLICT: [
        409,
        "One or more orders may already have been billed",
      ],
      BILL_GENERATION_FAILED: [
        409,
        "Unable to generate the bill due to a concurrent update",
      ],
      P2034: [
        409,
        "Unable to generate the bill due to a concurrent update. Please try again",
      ],
    };

    const knownError = errors[error.code || error.message];

    if (knownError) {
      return res.status(knownError[0]).json({
        success: false,
        message: knownError[1],
      });
    }

    console.error("Generate bill error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to generate bill",
    });
  }
};
