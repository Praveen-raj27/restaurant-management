import { Router } from "express";
import { authenticate, authorizeOwner } from "../../middlewares/auth.middleware.js";
import { getMine, startTrial } from "./subscription.controller.js";

const router = Router();

router.get("/me", authenticate, getMine);
router.post("/trial/start", authenticate, authorizeOwner, startTrial);

export default router;
