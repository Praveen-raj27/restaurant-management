import prisma from "../../config/prisma.js";
import { withTransactionRetry } from "../../utils/transaction.utils.js";
import { getIO, emitGuestOrderUpdate } from "../../config/socket.js";

const previousStatus = {
  PREPARING: "WAITING",
  READY: "PREPARING",
  PICKED_UP: "READY",
  SERVED: "PICKED_UP",
};

const timestampField = {
  PREPARING: "preparingAt",
  READY: "readyAt",
  PICKED_UP: "pickedUpAt",
  SERVED: "servedAt",
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function aggregateStatus(items) {
  const active = items.filter((item) => item.status !== "CANCELLED");
  if (!active.length) return "CANCELLED";
  if (active.every((item) => item.status === "SERVED")) return "SERVED";
  if (active.every((item) => ["PICKED_UP", "SERVED"].includes(item.status))) return "PICKED_UP";
  if (active.every((item) => ["READY", "PICKED_UP", "SERVED"].includes(item.status))) return "READY";
  if (active.every((item) => item.status === "WAITING")) return "PLACED";
  return "PREPARING";
}

export const progressOrderInclude = {
  items: true,
  table: { select: { id: true, tableNumber: true, name: true } },
  session: { select: { id: true, status: true } },
};

// A row lock serializes updates to different dishes in the same order.
export async function advanceOrderItems({ restaurantId, orderId, itemIds, status, actor, membershipId }) {
  if (!uuid.test(orderId) || (itemIds && (!itemIds.length || itemIds.some((id) => !uuid.test(id))))) {
    throw new Error("INVALID_ITEM_REQUEST");
  }
  const expected = previousStatus[status];
  if (!expected || (["PREPARING", "READY"].includes(status) ? actor !== "KITCHEN" : actor !== "WAITER")) {
    throw new Error("INVALID_ITEM_REQUEST");
  }

  return withTransactionRetry(() => prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId}::uuid AND "restaurantId" = ${restaurantId}::uuid FOR UPDATE`;
    if (!locked.length) throw new Error("ORDER_NOT_FOUND");

    const order = await tx.order.findUnique({ where: { id: orderId }, include: { items: true } });
    if (["CANCELLED", "SERVED"].includes(order.status)) throw new Error("INVALID_ORDER_STATUS_TRANSITION");
    if (!order.waiterConfirmedAt) throw new Error("ORDER_NOT_WAITER_CONFIRMED");
    if (actor === "WAITER" && order.waiterMembershipId !== membershipId) {
      throw new Error("ORDER_NOT_ASSIGNED_OR_READY");
    }

    const candidates = order.items.filter((item) => item.status === expected && !item.cancelledAt &&
      (status !== "SERVED" || item.pickedUpByMembershipId === membershipId));
    const ids = itemIds || candidates.map((item) => item.id);
    if (!ids.length || new Set(ids).size !== ids.length ||
        ids.some((id) => !candidates.some((item) => item.id === id))) {
      throw new Error("INVALID_ORDER_STATUS_TRANSITION");
    }

    const now = new Date();
    await tx.orderItem.updateMany({
      where: { orderId, id: { in: ids }, status: expected, cancelledAt: null },
      data: {
        status,
        [timestampField[status]]: now,
        ...(status === "PICKED_UP" && { pickedUpByMembershipId: membershipId }),
      },
    });

    const items = await tx.orderItem.findMany({ where: { orderId }, select: { status: true } });
    const nextStatus = aggregateStatus(items);
    const data = { status: nextStatus };
    // Keep first milestone times for the existing order timeline and billing flow.
    if (!order[timestampField[status]]) data[timestampField[status]] = now;
    if (status === "PICKED_UP" && !order.pickedUpByMembershipId) data.pickedUpByMembershipId = membershipId;
    if (status === "SERVED") data.servedByMembershipId = membershipId;
    return tx.order.update({ where: { id: orderId }, data, include: progressOrderInclude });
  }, { isolationLevel: "Serializable" }));
}

export function publishItemProgress(restaurantId, order) {
  try {
    const io = getIO();
    io.to(`restaurant:${restaurantId}`).emit("order:updated", order);
    if (order.waiterMembershipId) {
      io.to(`membership:${order.waiterMembershipId}`).emit("waiter:order:updated", order);
    }
    emitGuestOrderUpdate(order);
  } catch (error) {
    console.error("Failed to publish item progress:", error);
  }
}
