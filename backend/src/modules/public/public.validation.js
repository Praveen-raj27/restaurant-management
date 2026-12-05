
import { z } from "zod";

const qrTokenSchema = z
  .string()
  .length(64, "Invalid QR token format")
  .regex(/^[a-f0-9]{64}$/, "Invalid QR token format");

const validateQrSchema = z.object({
  qrToken: qrTokenSchema,
});

// Menu requests can optionally resume an existing session.
const publicMenuSchema = z.object({
  qrToken: qrTokenSchema,
  sessionId: z.string().uuid("Invalid table session ID").optional(),
});

// Session status requires the exact session ID.
const sessionStatusSchema = z.object({
  qrToken: qrTokenSchema,
  sessionId: z.string().uuid("Invalid table session ID"),
});

const guestPaymentMethodSchema = sessionStatusSchema.extend({
  billId: z.string().uuid("Invalid bill ID"),
  method: z.enum(["CASH", "UPI"]),
});

const guestBillRequestSchema = sessionStatusSchema.extend({
  method: z.enum(["CASH", "UPI"]),
});

const placeOrderSchema = z.object({
  qrToken: qrTokenSchema,

  sessionId: z.string().uuid("Invalid table session ID"),

  items: z
    .array(
      z.object({
        menuItemId: z.string().uuid("Invalid menu item ID"),

        variantId: z
          .string()
          .uuid("Invalid variant ID")
          .nullable()
          .optional(),

        quantity: z
          .number()
          .int("Quantity must be a whole number")
          .min(1, "Quantity must be at least 1")
          .max(99, "Maximum quantity per item is 99"),

        notes: z
          .string()
          .trim()
          .max(250, "Item notes cannot exceed 250 characters")
          .optional(),
      }),
    )
    .min(1, "At least one order item is required")
    .max(50, "Maximum 50 order items are allowed"),

  notes: z
    .string()
    .trim()
    .max(500, "Order notes cannot exceed 500 characters")
    .optional(),
});

const createValidationMiddleware = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.body);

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

export const validateQrRequest =
  createValidationMiddleware(validateQrSchema);

export const validatePublicMenuRequest =
  createValidationMiddleware(publicMenuSchema);

export const validateSessionStatusRequest =
  createValidationMiddleware(sessionStatusSchema);

export const validateGuestWaiterCall =
  createValidationMiddleware(sessionStatusSchema);

export const validateGuestPaymentMethod =
  createValidationMiddleware(guestPaymentMethodSchema);

export const validateGuestBillRequest =
  createValidationMiddleware(guestBillRequestSchema);

export const validatePlaceOrderRequest =
  createValidationMiddleware(placeOrderSchema);
