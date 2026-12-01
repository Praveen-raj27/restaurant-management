import { Router } from "express";
import { z } from "zod";

import {
  authenticate,
  authorize,
} from "../../middlewares/auth.middleware.js";

import {
  requestBill,
  listPendingBillRequests,
  generateBill,
} from "./bill-request.controller.js";

import {
  getOutstandingBills,
  getBillUpiQr,
  confirmPayment,
  fetchBillDetails,
  fetchBillReceipt,
  fetchTodayRevenue,
  fetchRevenueOverview
} from "./bill.controller.js";

import { validateCreateBillRequest } from "./bill-request.validation.js";
import { validateConfirmPayment } from "./bill.validation.js";

const router = Router();

const validateUuidParam = (paramName) => (req, res, next) => {
  const result = z.string().uuid().safeParse(req.params[paramName]);

  if (!result.success) {
    return res.status(400).json({
      success: false,
      message: `Invalid ${paramName}`,
    });
  }

  next();
};

router.get(
  "/requests",
  authenticate,
  authorize("billing.view"),
  listPendingBillRequests
);

router.post(
  "/requests",
  authenticate,
  authorize("billing.requests.create"),
  validateCreateBillRequest,
  requestBill
);

router.post(
  "/requests/:requestId/generate",
  authenticate,
  authorize("billing.create"),
  validateUuidParam("requestId"),
  generateBill
);

// Register this before /bills/:billId.
router.get(
  "/bills/outstanding",
  authenticate,
  authorize("billing.view"),
  getOutstandingBills
);

router.get(
  "/bills/:billId",
  authenticate,
  authorize("billing.view"),
  validateUuidParam("billId"),
  fetchBillDetails
);

router.get(
  "/bills/:billId/receipt",
  authenticate,
  authorize("billing.view"),
  validateUuidParam("billId"),
  fetchBillReceipt
);

router.post(
  "/bills/:billId/upi-qr",
  authenticate,
  authorize("billing.view"),
  validateUuidParam("billId"),
  getBillUpiQr
);

router.post(
  "/bills/:billId/confirm-payment",
  authenticate,
  authorize("payments.process"),
  validateUuidParam("billId"),
  validateConfirmPayment,
  confirmPayment
);

router.get(
  "/revenue/today",
  authenticate,
  authorize("billing.view"),
  fetchTodayRevenue
);

router.get(
  "/revenue/overview",
  authenticate,
  authorize("billing.view"),
  fetchRevenueOverview
);

export default router;