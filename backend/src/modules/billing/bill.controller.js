import {
  generateBillUpiQr,
  getBillDetails,
  getBillReceipt,
  getOutstandingBills as findOutstandingBills,
  getTodayRevenue as findTodayRevenue,
  getRevenueOverview as findRevenueOverview,
} from "./bill.service.js";

import { confirmBillPayment } from "./payment.service.js";
import {
  emitGuestBillingStatusUpdated,
  emitRestaurantTableUpdated,
} from "../../config/socket.js";
import { closeTableSession } from "../table-sessions/table-session.service.js";

export const getOutstandingBills = async (req, res) => {
  try {
    const bills = await findOutstandingBills({
      restaurantId: req.user.restaurantId,
    });

    return res.status(200).json({
      success: true,
      message: "Outstanding bills retrieved successfully",
      data: bills,
    });
  } catch (error) {
    console.error("Fetch outstanding bills error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch outstanding bills",
    });
  }
};

export const getBillUpiQr = async (req, res) => {
  try {
    const result = await generateBillUpiQr({
      billId: req.params.billId,
      restaurantId: req.user.restaurantId,
    });

    return res.status(200).json({
      success: true,
      message: "UPI QR generated successfully",
      data: result,
    });
  } catch (error) {
    const errors = {
      BILL_NOT_FOUND: [404, "Bill not found"],
      BILL_ALREADY_PAID: [409, "This bill has already been paid"],
      BILL_CANCELLED: [409, "Cannot generate QR for a cancelled bill"],
      UNSUPPORTED_PAYMENT_CURRENCY: [
        409,
        "UPI payments are currently supported only in INR",
      ],
      RESTAURANT_UPI_NOT_CONFIGURED: [
        409,
        "Restaurant UPI details are not configured or enabled",
      ],
      NO_OUTSTANDING_AMOUNT: [409, "This bill has no outstanding amount"],
      INVALID_BILL_STATUS: [409, "Bill is not in a payable state"],
      INVALID_RESTAURANT_UPI_ID: [
        409,
        "Restaurant UPI ID is not configured correctly",
      ],
    };

    const knownError = errors[error.message];

    if (knownError) {
      return res.status(knownError[0]).json({
        success: false,
        message: knownError[1],
      });
    }

    console.error("Generate UPI QR error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to generate UPI QR",
    });
  }
};

export const confirmPayment = async (req, res) => {
  try {
    const { method, amount, transactionReference, notes } = req.validatedBody;

    const result = await confirmBillPayment({
      billId: req.params.billId,
      restaurantId: req.user.restaurantId,
      cashierMembershipId: req.user.membershipId,
      method,
      amount,
      transactionReference,
      notes,
    });

    emitGuestBillingStatusUpdated({ sessionId: result.bill.sessionId });

    let sessionClosed = false;
    let sessionClosureMessage = null;

    if (result.bill.status === "PAID" && result.bill.sessionId) {
      emitRestaurantTableUpdated({
        restaurantId: req.user.restaurantId,
        action: "session-payment-confirmed",
      });

      try {
        await closeTableSession({
          restaurantId: req.user.restaurantId,
          sessionId: result.bill.sessionId,
          closedById: req.user.id,
        });
        sessionClosed = true;
      } catch (closureError) {
        const closureMessages = {
          SESSION_HAS_UNFINISHED_ORDERS:
            "There are still orders being prepared or served.",
          SESSION_HAS_UNBILLED_SERVED_ORDERS:
            "Some served orders still need to be added to a bill.",
          SESSION_HAS_PENDING_BILL_REQUESTS:
            "There is still a pending bill request for this table.",
          SESSION_HAS_UNPAID_BILLS:
            "Other bills for this table still have a balance.",
        };

        sessionClosureMessage = closureMessages[closureError.message]
          ? `Payment confirmed, but the session remains open. ${closureMessages[closureError.message]}`
          : "Payment confirmed, but the session could not be closed automatically. Please close it manually.";

        if (!closureMessages[closureError.message]) {
          console.error("Unable to close table session after payment:", closureError);
        }
      }
    }

    return res.status(200).json({
      success: true,
      message:
        result.bill.status === "PAID"
          ? "Payment confirmed. Bill is fully paid"
          : "Payment confirmed. Bill has an outstanding balance",
      data: {
        ...result,
        sessionClosed,
        sessionClosureMessage,
      },
    });
  } catch (error) {
    const errors = {
      BILL_NOT_FOUND: [404, "Bill not found"],
      BILL_ALREADY_PAID: [409, "This bill has already been fully paid"],
      BILL_CANCELLED: [409, "Cannot confirm payment for a cancelled bill"],
      INVALID_BILL_STATUS: [409, "Bill is not in a payable state"],
      INVALID_PAYMENT_METHOD: [400, "Unsupported payment method"],
      PAYMENT_METHOD_MISMATCH: [409, "Use the payment method selected by the guest"],
      INVALID_PAYMENT_AMOUNT: [
        400,
        "Enter a valid positive payment amount with up to two decimal places",
      ],
      TRANSACTION_REFERENCE_REQUIRED: [
        400,
        "Transaction reference is required for card payments",
      ],
      DUPLICATE_TRANSACTION_REFERENCE: [
        409,
        "This transaction reference has already been recorded",
      ],
      PAYMENT_EXCEEDS_REMAINING_AMOUNT: [
        409,
        "Payment amount exceeds the outstanding bill amount",
      ],
      PAYMENT_CONFIRMATION_FAILED: [
        409,
        "Unable to confirm payment due to a concurrent update",
      ],
    };

    const knownError = errors[error.message];

    if (knownError) {
      return res.status(knownError[0]).json({
        success: false,
        message: knownError[1],
      });
    }

    console.error("Confirm payment error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to confirm payment",
    });
  }
};

export const fetchBillDetails = async (req, res) => {
  try {
    const bill = await getBillDetails({
      billId: req.params.billId,
      restaurantId: req.user.restaurantId,
    });

    return res.status(200).json({
      success: true,
      data: bill,
    });
  } catch (error) {
    if (error.message === "BILL_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        message: "Bill not found",
      });
    }

    console.error("Fetch bill details error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch bill details",
    });
  }
};

export const fetchBillReceipt = async (req, res) => {
  try {
    const receipt = await getBillReceipt({
      billId: req.params.billId,
      restaurantId: req.user.restaurantId,
    });

    return res.status(200).json({
      success: true,
      message: "Receipt retrieved successfully",
      data: receipt,
    });
  } catch (error) {
    if (error.message === "BILL_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        message: "Bill not found",
      });
    }

    if (error.message === "BILL_NOT_FULLY_PAID") {
      return res.status(409).json({
        success: false,
        message: "Receipt is available only after full payment",
      });
    }

    console.error("Fetch bill receipt error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch receipt",
    });
  }
};

export const fetchTodayRevenue = async (req, res) => {
  try {
    const revenue = await findTodayRevenue({
      restaurantId: req.user.restaurantId,
    });

    return res.status(200).json({
      success: true,
      message: "Today's revenue retrieved successfully",
      data: revenue,
    });
  } catch (error) {
    console.error("Fetch today's revenue error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch today's revenue",
    });
  }
};

export const fetchRevenueOverview = async (req, res) => {
  try {
    const { period = "week" } = req.query;

    if (!["week", "month"].includes(period)) {
      return res.status(400).json({
        success: false,
        message: "Period must be either week or month",
      });
    }

    const data = await findRevenueOverview({
      restaurantId: req.user.restaurantId,
      period,
    });

    return res.status(200).json({
      success: true,
      message: "Revenue overview retrieved successfully",
      data,
    });
  } catch (error) {
    console.error("Fetch revenue overview error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch revenue overview",
    });
  }
};
