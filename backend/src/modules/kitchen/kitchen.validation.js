
import { z } from "zod";

const updateKitchenOrderStatusSchema = z.object({
  status: z.enum(["PREPARING", "READY"]),
});

const bulkUpdateKitchenOrderStatusSchema = z.object({
  orderIds: z
    .array(z.string().uuid("Invalid order ID"))
    .min(1, "Select at least one order")
    .max(100, "Maximum 100 orders can be updated at once")
    .refine(
      (ids) => new Set(ids).size === ids.length,
      "Duplicate order IDs are not allowed"
    ),
  status: z.enum(["PREPARING", "READY"]),
});

export const validateKitchenOrderStatus = (req, res, next) => {
  const result = updateKitchenOrderStatusSchema.safeParse(req.body);

  if (!result.success) {
    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors: result.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
    });
  }

  req.validatedBody = result.data;
  next();
};

export const validateBulkKitchenOrderStatus = (
  req,
  res,
  next
) => {
  const result = bulkUpdateKitchenOrderStatusSchema.safeParse(
    req.body
  );

  if (!result.success) {
    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors: result.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
    });
  }

  req.validatedBody = result.data;
  next();
};
