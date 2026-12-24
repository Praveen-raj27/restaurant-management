import { Router } from "express";
import { authenticate } from "../../middlewares/auth.middleware.js";
import { getPushPublicKey, savePushSubscription, removePushSubscription } from "./push.service.js";

const router = Router();
router.use(authenticate);

router.get("/key", (req, res) => {
  const publicKey = getPushPublicKey();
  if (!publicKey) return res.status(503).json({ success: false, message: "Push notifications are not configured" });
  return res.json({ success: true, data: { publicKey } });
});

router.post("/subscriptions", async (req, res, next) => {
  try {
    if (!getPushPublicKey()) return res.status(503).json({ success: false, message: "Push notifications are not configured" });
    await savePushSubscription({ membershipId: req.user.membershipId, subscription: req.body });
    return res.status(201).json({ success: true });
  } catch (error) {
    if (error.message === "INVALID_PUSH_SUBSCRIPTION") {
      return res.status(400).json({ success: false, message: "Invalid push subscription" });
    }
    next(error);
  }
});

router.delete("/subscriptions", async (req, res, next) => {
  try {
    await removePushSubscription({ membershipId: req.user.membershipId, endpoint: req.body?.endpoint });
    return res.json({ success: true });
  } catch (error) {
    if (error.message === "INVALID_PUSH_SUBSCRIPTION") {
      return res.status(400).json({ success: false, message: "Invalid push subscription" });
    }
    next(error);
  }
});

export default router;
