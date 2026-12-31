
import { Router } from "express";
import { addEmployee, listEmployees, editEmployee, deleteEmployee } from "./employee.controller.js";
import { validateCreateEmployee, validateListEmployees, validateUpdateEmployee } from "./employee.validation.js";
import {
  authenticate,
  authorize,
} from "../../middlewares/auth.middleware.js";
import { requireCurrentSubscription } from "../../middlewares/subscription.middleware.js";

const router = Router();

router.post(
  "/",
  authenticate,
  authorize("employees.manage"),
  requireCurrentSubscription,
  validateCreateEmployee,
  addEmployee
);

router.get(
  "/",
  authenticate,
  authorize("employees.view"),
  validateListEmployees,
  listEmployees
);

router.patch(
  "/:id",
  authenticate,
  authorize("employees.manage"),
  requireCurrentSubscription,
  validateUpdateEmployee,
  editEmployee
);

router.delete(
  "/:id",
  authenticate,
  authorize("employees.manage"),
  requireCurrentSubscription,
  deleteEmployee
);

export default router;
