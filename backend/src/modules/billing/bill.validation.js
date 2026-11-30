
import { z } from "zod";

const confirmPaymentSchema = z
  .object({
    method: z.enum(["UPI", "CASH", "CARD"]),

    amount: z
      .union([z.string(), z.number().finite()])
      .transform((value) => String(value).trim())
      .refine(
        (value) => /^\d+(\.\d{1,2})?$/.test(value),
        "Enter a valid amount with up to two decimal places"
      )
      .refine(
        (value) => Number.isFinite(Number(value)),
        "Payment amount must be a valid number"
      )
      .refine(
        (value) => Number(value) > 0,
        "Payment amount must be greater than zero"
      ),

    transactionReference: z
      .string()
      .trim()
      .max(100, "Transaction reference is too long")
      .optional()
      .nullable(),

    notes: z
      .string()
      .trim()
      .max(500, "Notes cannot exceed 500 characters")
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (
      (data.method === "UPI" || data.method === "CARD") &&
      !data.transactionReference
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["transactionReference"],
        message:
          "Transaction reference is required for UPI and card payments",
      });
    }
  });

export const validateConfirmPayment = (req, res, next) => {
  const result = confirmPaymentSchema.safeParse(req.body);

  if (!result.success) {
    return res.status(400).json({
      success: false,
      message: "Invalid payment details",
      errors: result.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
    });
  }

  req.validatedBody = result.data;
  next();
};
