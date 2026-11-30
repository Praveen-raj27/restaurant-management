
import { z } from "zod";

const createBillRequestSchema = z.object({
  sessionId: z.string().uuid("Invalid table session ID"),
});

export const validateCreateBillRequest = (req, res, next) => {
  const result = createBillRequestSchema.safeParse(req.body);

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
