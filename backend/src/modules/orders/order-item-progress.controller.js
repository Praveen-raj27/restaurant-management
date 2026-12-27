import { z } from "zod";

export function itemProgressHandler(action, allowedStatuses) {
  const paramsSchema = z.object({ orderId: z.string().uuid() });
  const bodySchema = z.object({
    itemIds: z.array(z.string().uuid()).min(1).max(100)
      .refine((ids) => new Set(ids).size === ids.length),
    status: z.enum(allowedStatuses),
  });

  return async (req, res, next) => {
    const params = paramsSchema.safeParse(req.params);
    const body = bodySchema.safeParse(req.body);
    if (!params.success || !body.success) {
      return res.status(400).json({ success: false, message: "Invalid item progress request" });
    }
    try {
      const order = await action({
        restaurantId: req.user.restaurantId,
        membershipId: req.user.membershipId,
        orderId: params.data.orderId,
        ...body.data,
      });
      return res.json({ success: true, message: "Item progress updated", data: order });
    } catch (error) {
      const codes = {
        INVALID_ITEM_REQUEST: 400,
        ORDER_NOT_FOUND: 404,
        INVALID_ORDER_STATUS_TRANSITION: 409,
        ORDER_NOT_WAITER_CONFIRMED: 409,
        ORDER_NOT_ASSIGNED_OR_READY: 409,
      };
      if (codes[error.message]) {
        return res.status(codes[error.message]).json({
          success: false,
          message: error.message === "INVALID_ORDER_STATUS_TRANSITION"
            ? "These items have already changed or cannot move to this stage."
            : error.message.replaceAll("_", " ").toLowerCase(),
        });
      }
      next(error);
    }
  };
}
