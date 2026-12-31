import { Router } from "express";
import { authenticate, authorizeOwner } from "../../middlewares/auth.middleware.js";
import { getMine, startTrial } from "./subscription.controller.js";

const router = Router();

router.use(authenticate, authorizeOwner);
router.get("/me", getMine);
router.post("/trial/start", startTrial);

export default router;
