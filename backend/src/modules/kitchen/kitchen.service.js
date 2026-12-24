
import prisma from "../../config/prisma.js";
import {
  getIO,
  emitGuestOrderUpdate,
} from "../../config/socket.js";
import { notifyStaffPush } from "../push/push.service.js";

const orderInclude = {
  table: {
    select: {
      id: true,
      tableNumber: true,
      name: true,
    },
  },
  items: {
    select: {
      id: true,
      menuItemId: true,
      itemName: true,
      variantName: true,
      foodType: true,
      quantity: true,
      notes: true,
      cancelledAt: true,
    },
  },
};

const emitKitchenOrderUpdates = (restaurantId, orders) => {
  try {
    const io = getIO();

    orders.forEach((order) => {
      // Preserve the existing staff event contract.
      io.to(`restaurant:${restaurantId}`).emit(
        "order:updated",
        order
      );

      // Send a separate, sanitized event to the guest.
      try {
        emitGuestOrderUpdate(order);
      } catch (error) {
        console.error(
          `Failed to emit guest update for order ${order.id}:`,
          error
        );
      }
    });
  } catch (error) {
    console.error("Failed to emit kitchen order updates:", error);
  }
};

// Notify only the assigned waiter after a successful kitchen transition.
const notifyWaitersOfKitchenUpdates = (restaurantId, orders) => {
  for (const order of orders) {
    if (!order?.waiterMembershipId || !["PREPARING", "READY"].includes(order.status)) continue;

    const table = order.table?.tableNumber != null ? `Table ${order.table.tableNumber}` : "Your order";
    void notifyStaffPush({
      restaurantId,
      membershipIds: [order.waiterMembershipId],
      roles: ["WAITER"],
      title: order.status === "PREPARING" ? "Order is being prepared" : "Order ready to serve",
      body: order.status === "PREPARING"
        ? `${table}: kitchen has started preparing the order.`
        : `${table}: the order is ready to serve.`,
      url: "/waiter/orders",
      tag: `waiter-kitchen-${order.id}-${order.status}`,
    });
  }
};

export const getKitchenOrders = async ({ restaurantId }) => {
  const orders = await prisma.order.findMany({
    where: {
      restaurantId,
      status: {
        in: ["PLACED", "PREPARING", "READY"],
      },
      OR: [
        { source: "STAFF" },
        { status: { in: ["PREPARING", "READY"] } },
        { waiterConfirmedAt: { not: null } },
      ],
    },
    include: orderInclude,
    orderBy: {
      placedAt: "asc",
    },
    take: 100,
  });

  return orders;
};

export const updateKitchenOrderStatus = async ({
  restaurantId,
  orderId,
  status,
}) => {
  const updatedOrder = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({
      where: {
        id: orderId,
        restaurantId,
      },
      select: {
        id: true,
        status: true,
        waiterConfirmedAt: true,
      },
    });

    if (!order) {
      throw new Error("ORDER_NOT_FOUND");
    }

    const allowedTransitions = {
      PLACED: "PREPARING",
      PREPARING: "READY",
    };

    if (allowedTransitions[order.status] !== status) {
      throw new Error("INVALID_ORDER_STATUS_TRANSITION");
    }

    if (status === "PREPARING" && !order.waiterConfirmedAt) {
      throw new Error("ORDER_NOT_WAITER_CONFIRMED");
    }

    const timestamp = new Date();

    const result = await tx.order.updateMany({
      where: {
        id: orderId,
        restaurantId,
        status: order.status,
        ...(status === "PREPARING" && {
          waiterConfirmedAt: { not: null },
        }),
      },
      data: {
        status,
        ...(status === "PREPARING" && {
          preparingAt: timestamp,
        }),
        ...(status === "READY" && {
          readyAt: timestamp,
        }),
      },
    });

    if (result.count === 0) {
      throw new Error("INVALID_ORDER_STATUS_TRANSITION");
    }

    return tx.order.findUnique({
      where: {
        id: orderId,
      },
      include: orderInclude,
    });
  });

  // Both staff and guest events are emitted only after the transaction commits.
  emitKitchenOrderUpdates(restaurantId, [updatedOrder]);
  notifyWaitersOfKitchenUpdates(restaurantId, [updatedOrder]);

  return updatedOrder;
};

// Bulk update orders with the same expected status transition.
export const bulkUpdateKitchenOrderStatus = async ({
  restaurantId,
  orderIds,
  status,
}) => {
  const expectedStatus = {
    PREPARING: "PLACED",
    READY: "PREPARING",
  }[status];

  if (!expectedStatus) {
    throw new Error("INVALID_ORDER_STATUS_TRANSITION");
  }

  const timestamp = new Date();

  const result = await prisma.$transaction(async (tx) => {
    // A single conditional database update prevents stale
    // selections from overwriting another employee's changes.
    const updatedRows = await tx.order.updateManyAndReturn({
      where: {
        id: {
          in: orderIds,
        },
        restaurantId,
        status: expectedStatus,
        ...(status === "PREPARING" && {
          waiterConfirmedAt: { not: null },
        }),
      },
      data: {
        status,
        ...(status === "PREPARING" && {
          preparingAt: timestamp,
        }),
        ...(status === "READY" && {
          readyAt: timestamp,
        }),
      },
      select: {
        id: true,
      },
    });

    const updatedIds = updatedRows.map((order) => order.id);
    const updatedIdSet = new Set(updatedIds);

    const rejectedIds = orderIds.filter(
      (id) => !updatedIdSet.has(id)
    );

    const updatedOrders = updatedIds.length
      ? await tx.order.findMany({
          where: {
            id: {
              in: updatedIds,
            },
            restaurantId,
          },
          include: orderInclude,
        })
      : [];

    return {
      updatedOrders,
      rejectedIds,
    };
  });

  // Preserve existing staff events and notify each affected guest.
  emitKitchenOrderUpdates(restaurantId, result.updatedOrders);
  notifyWaitersOfKitchenUpdates(restaurantId, result.updatedOrders);

  return result;
};
