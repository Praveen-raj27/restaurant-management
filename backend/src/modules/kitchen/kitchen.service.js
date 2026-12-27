
import prisma from "../../config/prisma.js";
import { advanceOrderItems, publishItemProgress } from "../orders/order-item-progress.service.js";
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
      course: true, categoryName: true, status: true, preparingAt: true, readyAt: true, pickedUpAt: true, servedAt: true,
    },
  },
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


export const updateKitchenOrderStatus = async ({ restaurantId, orderId, status, itemIds }) => {
  const order = await advanceOrderItems({ restaurantId, orderId, status, itemIds, actor: "KITCHEN" });
  publishItemProgress(restaurantId, order);
  if (order.waiterMembershipId) {
    const movedItems = itemIds
      ? order.items.filter((item) => itemIds.includes(item.id))
      : order.items.filter((item) => item.status === status);
    const itemNames = movedItems.map((item) => item.itemName).join(", ");
    const table = order.table?.tableNumber != null ? `Table ${order.table.tableNumber}` : "Your table";
    void notifyStaffPush({
      restaurantId,
      membershipIds: [order.waiterMembershipId],
      roles: ["WAITER"],
      title: status === "PREPARING" ? "Kitchen started a dish" : "A dish is ready for pickup",
      body: `${table}: ${itemNames || "An order item"} ${status === "PREPARING" ? "is being prepared." : "is ready."}`,
      url: "/waiter/orders",
      tag: `waiter-item-${order.id}-${status}-${Date.now()}`,
    });
  }
  return order;
};

export const bulkUpdateKitchenOrderStatus = async ({ restaurantId, orderIds, status }) => {
  const updatedOrders = [];
  const rejectedIds = [];
  for (const orderId of orderIds) {
    try {
      updatedOrders.push(await updateKitchenOrderStatus({ restaurantId, orderId, status }));
    } catch (error) {
      if (!["ORDER_NOT_FOUND", "INVALID_ORDER_STATUS_TRANSITION", "ORDER_NOT_WAITER_CONFIRMED"].includes(error.message)) throw error;
      rejectedIds.push(orderId);
    }
  }
  return { updatedOrders, rejectedIds };
};
