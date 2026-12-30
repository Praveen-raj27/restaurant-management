import { Router } from "express";
import rateLimit from "express-rate-limit";
import { register, login, refresh, logout, verifyEmail, resendVerification } from "./auth.controller.js";
import { validateRegister, validateLogin, validateBody, verifyEmailSchema, resendVerificationSchema } from "./auth.validation.js";
import { authenticate, authorize } from "../../middlewares/auth.middleware.js";

const router = Router();
const verificationResendLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
});

router.post("/register", validateRegister, register);
router.post("/login", validateLogin, login);
router.post("/verify-email", validateBody(verifyEmailSchema), verifyEmail);
router.post("/verification/resend", verificationResendLimit, validateBody(resendVerificationSchema), resendVerification);
router.post("/refresh", refresh);
router.post("/logout", logout);
router.get("/me", authenticate, (req, res) => {
  return res.status(200).json({
    success: true,
    message: "Authenticated user",
    data: req.user,
  });
});
router.get(
  "/test/employees",
  authenticate,
  authorize("employees.manage"),
  (req, res) => {
    res.status(200).json({
      success: true,
      message: "You have permission to manage employees",
      role: req.user.role,
    });
  }
);
export default router;
