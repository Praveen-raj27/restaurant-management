
import { Prisma } from "@prisma/client";
import prisma from "../../config/prisma.js";
import { withTransactionRetry } from "../../utils/transaction.utils.js";
import { notifyKitchenOfOrder } from "../push/push.service.js";


export const createOrder = async ({
  restaurantId,
  tableId,
  createdById = null,
  source = "STAFF",
  data,
}) => {
  const order = await withTransactionRetry(() =>
    prisma.$transaction(
      async (tx) => {
        // 1. Verify table belongs to this restaurant and is active.
        const table = await tx.restaurantTable.findFirst({
          where: {
            id: tableId,
            restaurantId,
            isActive: true,
          },
        });

        if (!table) {
          throw new Error("TABLE_NOT_FOUND");
        }

        if (table.status === "RESERVED") {
          throw new Error("TABLE_RESERVED");
        }

        // 2. Get restaurant waiter assignment configuration.
        const restaurant = await tx.restaurant.findUnique({
          where: { id: restaurantId },
          select: {
            waiterAssignmentMode: true,
          },
        });

        if (!restaurant) {
          throw new Error("RESTAURANT_NOT_FOUND");
        }

        // 3. Resolve the active table session.
        const session = await tx.tableSession.findFirst({
          where: {
            tableId: table.id,
            restaurantId,
            status: "OPEN",
          },
          select: {
            id: true,
            assignedWaiterMembershipId: true,
          },
        });

        if (!session) {
          throw new Error("ACTIVE_TABLE_SESSION_REQUIRED");
        }

        // 4. Resolve waiter assignment based on restaurant mode.
        let waiterMembershipId = null;

        if (
          restaurant.waiterAssignmentMode === "ASSIGNED" &&
          session.assignedWaiterMembershipId
        ) {
          const waiter = await tx.restaurantMembership.findFirst({
            where: {
              id: session.assignedWaiterMembershipId,
              restaurantId,
              status: "ACTIVE",
              waiterAvailability: {
                in: ["AVAILABLE", "BUSY"],
              },
              role: {
                name: "WAITER",
              },
            },
            select: {
              id: true,
            },
          });

          waiterMembershipId = waiter?.id ?? null;
        }

        // 5. Load menu items from this restaurant.
        const menuItemIds = [
          ...new Set(data.items.map((item) => item.menuItemId)),
        ];

        const menuItems = await tx.menuItem.findMany({
          where: {
            id: { in: menuItemIds },
            restaurantId,
            isActive: true,
            isAvailable: true,
          },
          include: {
            variants: true,
            category: { select: { name: true } },
          },
        });

        const menuItemMap = new Map(
          menuItems.map((item) => [item.id, item]),
        );

        // 6. Validate items and calculate prices from database values.
        const orderItems = data.items.map((item) => {
          const menuItem = menuItemMap.get(item.menuItemId);

          if (!menuItem) {
            throw new Error("MENU_ITEM_NOT_AVAILABLE");
          }

          const hasVariants = menuItem.variants.length > 0;
          let selectedVariant = null;
          let unitPrice = Number(menuItem.price);

          if (hasVariants) {
            if (!item.variantId) {
              throw new Error("VARIANT_REQUIRED");
            }

            selectedVariant = menuItem.variants.find(
              (variant) =>
                variant.id === item.variantId && variant.isActive,
            );

            if (!selectedVariant) {
              throw new Error("INVALID_OR_UNAVAILABLE_VARIANT");
            }

            unitPrice = Number(selectedVariant.price);
          } else if (item.variantId) {
            throw new Error("VARIANT_NOT_ALLOWED");
          }

          if (!Number.isFinite(unitPrice) || unitPrice < 0) {
            throw new Error("MENU_ITEM_PRICE_NOT_CONFIGURED");
          }

          const quantity = item.quantity;
          const totalPrice = unitPrice * quantity;

          return {
            menuItemId: menuItem.id,
            variantId: selectedVariant?.id || null,
            itemName: menuItem.name,
            foodType: menuItem.foodType,
            course: menuItem.course,
            categoryName: menuItem.category?.name || null,
            variantName: selectedVariant?.name || null,
            quantity,
            unitPrice,
            totalPrice,
            notes: item.notes || null,
          };
        });

        // 7. Calculate totals.
        const subtotal = orderItems.reduce(
          (sum, item) => sum + item.totalPrice,
          0,
        );

        const taxAmount = 0;
        const discountAmount = 0;
        const totalAmount = subtotal + taxAmount - discountAmount;

        // 8. Create order linked to the active table session.
        const order = await tx.order.create({
          data: {
            restaurantId,
            tableId,
            sessionId: session.id,
            waiterMembershipId,
            createdById,
            source,
            status: "PLACED",
            waiterConfirmedAt: source === "STAFF" ? new Date() : null,
            subtotal,
            taxAmount,
            discountAmount,
            totalAmount,
            currency: "INR",
            notes: data.notes || null,
            items: {
              create: orderItems,
            },
          },
          include: {
            items: true,
            table: {
              select: {
                id: true,
                tableNumber: true,
                name: true,
              },
            },
          },
        });

        // 9. Ensure the table remains occupied.
        await tx.restaurantTable.update({
          where: { id: table.id },
          data: { status: "OCCUPIED" },
        });

        return order;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    ),
  );
  if (source === "STAFF") notifyKitchenOfOrder(order);
  return order;
};

export const markOrderAsServed = async ({
  restaurantId,
  orderId,
}) => {
  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({
      where: {
        id: orderId,
        restaurantId,
      },
    });

    if (!order) {
      throw new Error("ORDER_NOT_FOUND");
    }

    if (order.status !== "READY") {
      throw new Error("ORDER_NOT_READY");
    }

    return tx.order.update({
      where: { id: order.id },
      data: {
        status: "SERVED",
        servedAt: new Date(),
      },
      include: {
        items: true,
        table: {
          select: {
            id: true,
            tableNumber: true,
            name: true,
          },
        },
      },
    });
  });
};

export const getTotalOrders = async ({ restaurantId }) => {
  return prisma.order.count({
    where: {
      restaurantId,
    },
  });
};


export const getRecentOrders = async ({ restaurantId }) => {
  return prisma.order.findMany({
    where: {
      restaurantId,
    },
    orderBy: {
      createdAt: "desc",
    },
    take: 10,
    include: {
      items: {
        select: {
          itemName: true,
          quantity: true,
        },
      },
      table: {
        select: {
          tableNumber: true,
          name: true,
        },
      },
    },
  });
};



const getIndiaDateKey = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );

  return `${values.year}-${values.month}-${values.day}`;
};

const getIndiaDateStart = (dateKey) => {
  const [year, month, day] = dateKey.split("-").map(Number);

  return new Date(
    Date.UTC(year, month - 1, day) - 330 * 60 * 1000
  );
};

export const getPopularMenuItems = async ({ restaurantId, period = "week" }) => {
  const todayKey = getIndiaDateKey();
  const [year, month, day] = todayKey.split("-").map(Number);

  const todayUtc = new Date(Date.UTC(year, month - 1, day));

  let periodStart = todayUtc;
  if (period === "month") {
    periodStart = new Date(Date.UTC(year, month - 1, 1));
  } else {
    // Find Monday of the current week.
    const daysSinceMonday = (todayUtc.getUTCDay() + 6) % 7;
    periodStart = new Date(todayUtc);
    periodStart.setUTCDate(periodStart.getUTCDate() - daysSinceMonday);
  }

  const startDate = getIndiaDateStart(periodStart.toISOString().slice(0, 10));

  const endDate = getIndiaDateStart(todayKey) ;
  const tomorrowDate = new Date(endDate.getTime() + 24 * 60 * 60 * 1000);

  const orderItems = await prisma.orderItem.findMany({
    where: {
      order: {
        is: {
          restaurantId,
          status: {
            not: "CANCELLED",
          },
          placedAt: {
            gte: startDate,
            lt: tomorrowDate,
          },
        },
      },
    },
    select: {
      menuItemId: true,
      itemName: true,
      quantity: true,
      totalPrice: true,
      order: {
        select: {
          id: true,
        },
      },
      menuItem: {
        select: {
          category: {
            select: {
              name: true,
            },
          },
        },
      },
    },
  });

  const itemMap = new Map();

  for (const item of orderItems) {
    // Keep deleted/unlinked menu items grouped by their snapshot name.
    const key = item.menuItemId || item.itemName.trim().toLowerCase();

    if (!itemMap.has(key)) {
      itemMap.set(key, {
        name: item.itemName,
        category: item.menuItem?.category?.name || "Uncategorized",
        orders: new Set(),
        revenue: 0,
      });
    }

    const popularItem = itemMap.get(key);

    popularItem.orders.add(item.order.id);
    popularItem.revenue += Number(item.totalPrice);
  }

  const items = Array.from(itemMap.values())
    .map((item) => ({
      name: item.name,
      category: item.category,
      orders: item.orders.size,
      revenue: Number(item.revenue.toFixed(2)),
    }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 4);

  const highestRevenue = items[0]?.revenue || 0;

  return items.map((item) => ({
    ...item,
    percentage:
      highestRevenue > 0
        ? Math.round((item.revenue / highestRevenue) * 100)
        : 0,
  }));
};
