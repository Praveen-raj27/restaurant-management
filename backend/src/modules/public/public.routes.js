
import { Router } from "express";

import {
  validateQrCode,
  getPublicMenu,
  createGuestOrder,
  getGuestOrderTracking,
  getGuestTableSessionStatusController,
  createGuestBillRequest,
  setGuestBillPaymentMethod,
  createGuestWaiterCall,
} from "./public.controller.js";

import {
  validateQrRequest,
  validatePublicMenuRequest,
  validateSessionStatusRequest,
  validatePlaceOrderRequest,
  validateGuestPaymentMethod,
  validateGuestBillRequest,
  validateGuestWaiterCall,
} from "./public.validation.js";

const router = Router();

// Public table QR validation
router.post(
  "/tables/validate-qr",
  validateQrRequest,
  validateQrCode,
);

// Public menu retrieval.
// Optional sessionId resumes the exact previous session.
router.post(
  "/tables/menu",
  validatePublicMenuRequest,
  getPublicMenu,
);

// Guest order placement
router.post(
  "/orders",
  validatePlaceOrderRequest,
  createGuestOrder,
);

// Guest tracking using order-specific signed access token
router.post(
  "/orders/track",
  getGuestOrderTracking,
);

// Guest session status
router.post(
  "/tables/session-status",
  validateSessionStatusRequest,
  getGuestTableSessionStatusController,
);

router.post(
  "/tables/waiter-call",
  validateGuestWaiterCall,
  createGuestWaiterCall,
);

router.post(
  "/tables/bill-request",
  validateGuestBillRequest,
  createGuestBillRequest,
);

router.post(
  "/bills/payment-method",
  validateGuestPaymentMethod,
  setGuestBillPaymentMethod,
);

export default router;
