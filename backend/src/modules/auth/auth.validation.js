
import { z } from "zod";

const upiIdPattern =
  /^[A-Za-z0-9][A-Za-z0-9._-]*@[A-Za-z0-9.-]+$/;

export const registerSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Name must contain at least 2 characters")
      .max(100),

    email: z
      .string()
      .trim()
      .email("Enter a valid email address")
      .max(255)
      .transform((value) => value.toLowerCase()),

    password: z
      .string()
      .min(8, "Password must contain at least 8 characters")
      .max(72, "Password must not exceed 72 characters"),

    restaurantName: z
      .string()
      .trim()
      .min(2, "Restaurant name must contain at least 2 characters")
      .max(150),

    upiId: z.string().trim().max(100).optional().default(""),

    upiPayeeName: z
      .string()
      .trim()
      .max(150)
      .optional()
      .default(""),

    upiEnabled: z.boolean().optional().default(false),
    billingInterval: z.enum(["MONTHLY", "YEARLY"]).optional().default("MONTHLY"),
  })
  .superRefine((data, ctx) => {
    const hasUpiId = data.upiId.length > 0;
    const hasPayeeName = data.upiPayeeName.length > 0;

    if (hasUpiId !== hasPayeeName) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [hasUpiId ? "upiPayeeName" : "upiId"],
        message: "Both UPI ID and payee name are required",
      });
    }

    if (data.upiEnabled && (!hasUpiId || !hasPayeeName)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["upiEnabled"],
        message:
          "Enter your UPI ID and payee name to enable UPI payments",
      });
    }

    if (hasUpiId && !upiIdPattern.test(data.upiId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["upiId"],
        message: "Enter a valid UPI ID",
      });
    }
  });

export const validateRegister = (req, res, next) => {
  const result = registerSchema.safeParse(req.body);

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

  req.body = result.data;
  next();
};

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .email("Enter a valid email address")
    .transform((value) => value.toLowerCase()),

  password: z.string().min(1, "Password is required"),
});

export const validateLogin = (req, res, next) => {
  const result = loginSchema.safeParse(req.body);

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

  req.body = result.data;
  next();
};

export const verifyEmailSchema = z.object({
  token: z.string().trim().min(32).max(256),
});

export const resendVerificationSchema = z.object({
  email: z.string().trim().email("Enter a valid email address").max(255)
    .transform((value) => value.toLowerCase()),
});

export const validateBody = (schema) => (req, res, next) => {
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
