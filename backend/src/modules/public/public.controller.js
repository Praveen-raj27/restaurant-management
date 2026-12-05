
import {
  validateTableQrToken,
  getPublicMenuByQrToken,
  placeGuestOrder,
  getGuestOrderTrackingDetails,
  getGuestTableSessionStatus,
  requestGuestBill,
  selectGuestBillPaymentMethod,
  requestGuestWaiterCall,
} from "./public.service.js";

const handlePublicError = (error, res, next) => {
  const errors = {
    INVALID_QR_TOKEN: {
      status: 404,
      message: "Invalid or inactive QR code",
    },
    TABLE_NOT_OCCUPIED: {
      status: 409,
      message: "Table is not currently occupied",
    },
    OPEN_SESSION_NOT_FOUND: {
      status: 409,
      message: "No open table session found. Please scan the QR code again.",
    },
    SESSION_CLOSED: {
      status: 409,
      message:
        "This table session has ended. Please scan the QR code again to continue.",
    },
    INVALID_OR_UNAVAILABLE_MENU_ITEM: {
      status: 400,
      message: "One or more menu items are unavailable",
    },
    VARIANT_REQUIRED: {
      status: 400,
      message: "Please select a variant for every applicable item",
    },
    INVALID_OR_UNAVAILABLE_VARIANT: {
      status: 400,
      message: "Selected variant is unavailable",
    },
    INVALID_VARIANT_FOR_MENU_ITEM: {
      status: 400,
      message: "Invalid variant selection",
    },
    MENU_ITEM_PRICE_NOT_CONFIGURED: {
      status: 409,
      message: "Price is not configured for one or more menu items",
    },
    INVALID_IDEMPOTENCY_KEY: {
      status: 400,
      message: "A valid idempotency key is required.",
    },
    INVALID_SESSION: {
      status: 409,
      message: "Invalid table session. Please scan the QR code again.",
    },
    INVALID_TRACKING_TOKEN: {
      status: 401,
      message: "Invalid or expired order tracking access.",
    },
    TRACKED_ORDER_NOT_FOUND: {
      status: 404,
      message: "Tracked order not found.",
    },
    BILL_REQUEST_ALREADY_PENDING: {
      status: 409,
      message: "A bill has already been requested for this table session.",
    },
    NO_BILLABLE_ORDERS: {
      status: 409,
      message: "A bill can be requested after an order has been served.",
    },
    BILL_NOT_PAYABLE: {
      status: 409,
      message: "This bill is no longer awaiting payment.",
    },
    PAYMENT_METHOD_ALREADY_SELECTED: {
      status: 409,
      message: "The guest has already selected a payment method for this bill.",
    },
    WAITER_NOT_ASSIGNED: {
      status: 409,
      message: "A waiter needs to accept an order before you can call them.",
    },
    P2034: {
      status: 409,
      message: "The table was updated at the same time. Please try again.",
    },
  };

  const knownError = errors[error.message] || errors[error.code];

  if (knownError) {
    return res.status(knownError.status).json({
      success: false,
      message: knownError.message,
    });
  }

  return next(error);
};

export const createGuestBillRequest = async (req, res, next) => {
  try {
    const { qrToken, sessionId, method } = req.validatedBody;
    const result = await requestGuestBill(qrToken, sessionId, method);
    return res.status(201).json({
      success: true,
      message: "Bill request sent to the cashier",
      data: result,
    });
  } catch (error) {
    return handlePublicError(error, res, next);
  }
};

export const createGuestWaiterCall = async (req, res, next) => {
  try {
    const { qrToken, sessionId } = req.validatedBody;
    const result = await requestGuestWaiterCall(qrToken, sessionId);
    return res.status(201).json({
      success: true,
      message: "Your waiter has been notified",
      data: result,
    });
  } catch (error) {
    return handlePublicError(error, res, next);
  }
};

export const setGuestBillPaymentMethod = async (req, res, next) => {
  try {
    const result = await selectGuestBillPaymentMethod(req.validatedBody);
    return res.status(200).json({
      success: true,
      message: "Payment method saved",
      data: result,
    });
  } catch (error) {
    return handlePublicError(error, res, next);
  }
};

export const validateQrCode = async (req, res, next) => {
  try {
    const { qrToken } = req.validatedBody;
    const result = await validateTableQrToken(qrToken);

    return res.status(200).json({
      success: true,
      message: "QR code validated successfully",
      data: result,
    });
  } catch (error) {
    return handlePublicError(error, res, next);
  }
};

export const getPublicMenu = async (req, res, next) => {
  try {
    const { qrToken, sessionId } = req.validatedBody;

    const result = await getPublicMenuByQrToken(qrToken, sessionId);

    return res.status(200).json({
      success: true,
      message: "Menu retrieved successfully",
      data: result,
    });
  } catch (error) {
    return handlePublicError(error, res, next);
  }
};

export const createGuestOrder = async (req, res, next) => {
  try {
    const result = await placeGuestOrder({
      ...req.validatedBody,
      idempotencyKey: req.get("Idempotency-Key"),
    });

    return res.status(201).json({
      success: true,
      message: "Order placed successfully",
      data: result,
    });
  } catch (error) {
    return handlePublicError(error, res, next);
  }
};

// Guest retrieves only the order authorized by their tracking token.
export const getGuestOrderTracking = async (req, res, next) => {
  try {
    const authorization = req.get("Authorization");

    const trackingToken = authorization?.startsWith("Bearer ")
      ? authorization.slice(7).trim()
      : null;

    const result = await getGuestOrderTrackingDetails(trackingToken);

    return res.status(200).json({
      success: true,
      message: "Order tracking details retrieved successfully",
      data: result,
    });
  } catch (error) {
    return handlePublicError(error, res, next);
  }
};

export const getGuestTableSessionStatusController = async (
  req,
  res,
  next,
) => {
  try {
    const { qrToken, sessionId } = req.validatedBody;

    const result = await getGuestTableSessionStatus(qrToken, sessionId);

    return res.status(200).json({
      success: true,
      message: "Table session status retrieved successfully",
      data: result,
    });
  } catch (error) {
    return handlePublicError(error, res, next);
  }
};
