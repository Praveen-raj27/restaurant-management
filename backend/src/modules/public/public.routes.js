
import { Router } from "express";

import {
  validateQrCode,
  getPublicMenu,
  createGuestOrder,
  getGuestOrderTracking,
  getGuestTableSessionStatusController,
} from "./public.controller.js";

import {
  validateQrRequest,
  validatePublicMenuRequest,
  validateSessionStatusRequest,
  validatePlaceOrderRequest,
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

export default router;
