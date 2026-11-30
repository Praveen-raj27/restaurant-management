
import { z } from "zod";

const upiIdPattern =
  /^[A-Za-z0-9][A-Za-z0-9._-]*@[A-Za-z0-9.-]+$/;

export const updateUpiSchema = z
  .object({
    upiId: z
      .string()
      .trim()
      .max(255, "UPI ID is too long")
      .regex(upiIdPattern, "Enter a valid UPI ID"),

    upiPayeeName: z
      .string()
      .trim()
      .min(2, "Payee name must contain at least 2 characters")
      .max(100, "Payee name is too long"),

    upiEnabled: z.boolean(),
  })
  .superRefine((data, ctx) => {
    if (data.upiEnabled && (!data.upiId || !data.upiPayeeName)) {
      ctx.addIssue({
        code: "custom",
        message: "UPI ID and payee name are required to enable UPI payments",
        path: ["upiEnabled"],
      });
    }
  });

export const validateUpdateUpi = (req, res, next) => {
  const result = updateUpiSchema.safeParse(req.body);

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
