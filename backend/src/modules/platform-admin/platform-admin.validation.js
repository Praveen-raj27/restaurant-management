import { z } from "zod";

export const adminLoginSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(1).max(200),
});

export const activateSubscriptionSchema = z.object({
  paymentReference: z.string().trim().min(3, "Enter the payment reference or an internal payment note.").max(160),
});
