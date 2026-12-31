import { Router } from "express";
import {
  createTable,
  listTables,
  getTable,
  editTable,
  removeTable,
  regenerateTableQr,
  updateTableStatus,
  updateFloorRows,
} from "./table.controller.js";
import {
  validateCreateTable,
  validateListTables,
  validateUpdateTable,
  validateUpdateTableStatus,
  validateUpdateFloorRows,
} from "./table.validation.js";
import { authenticate, authorize } from "../../middlewares/auth.middleware.js";
import { requireCurrentSubscription } from "../../middlewares/subscription.middleware.js";

const router = Router();

router.patch(
  "/layout/rows",
  authenticate,
  authorize("tables.manage"),
  requireCurrentSubscription,
  validateUpdateFloorRows,
  updateFloorRows,
);

// Create a restaurant table
router.post(
  "/",
  authenticate,
  authorize("tables.manage"),
  requireCurrentSubscription,
  validateCreateTable,
  createTable,
);

router.get(
  "/",
  authenticate,
  authorize("tables.view"),
  validateListTables,
  listTables,
);

router.get("/:id", authenticate, authorize("tables.view"), getTable);

// Update table operational status
router.patch(
  "/:id/status",
  authenticate,
  authorize("tables.status.update"),
  requireCurrentSubscription,
  validateUpdateTableStatus,
  updateTableStatus,
);

// Update a table
router.patch(
  "/:id",
  authenticate,
  authorize("tables.manage"),
  requireCurrentSubscription,
  validateUpdateTable,
  editTable,
);

// Soft delete (deactivate) a table
router.delete("/:id", authenticate, authorize("tables.manage"), requireCurrentSubscription, removeTable);

// Regenerate table QR token
router.post(
  "/:id/qr/regenerate",
  authenticate,
  authorize("tables.manage"),
  requireCurrentSubscription,
  regenerateTableQr,
);

export default router;
