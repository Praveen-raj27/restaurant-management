import { Router } from "express";
import rateLimit from "express-rate-limit";
import { authenticatePlatformAdmin } from "./platform-admin.auth.js";
import { activateSubscription, getRestaurants, login } from "./platform-admin.controller.js";
import { activateSubscriptionSchema, adminLoginSchema } from "./platform-admin.validation.js";
import { validateBody } from "../auth/auth.validation.js";

const router = Router();
const loginLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
});

router.post("/login", loginLimit, validateBody(adminLoginSchema), login);
router.use(authenticatePlatformAdmin);
router.get("/restaurants", getRestaurants);
router.post(
  "/restaurants/:restaurantId/activate",
  validateBody(activateSubscriptionSchema),
  activateSubscription,
);

export default router;
