
import { Prisma } from "@prisma/client";
import prisma from "../../config/prisma.js";
import { withTransactionRetry } from "../../utils/transaction.utils.js";
import { notifyKitchenOfOrder } from "../push/push.service.js";
import {
  getIO,
  emitGuestOrderUpdate,
  emitGuestBillingStatusUpdated,
} from "../../config/socket.js";

const emitWaiterOrderUpdate = ({ restaurantId, order }) => {
  try {
    const io = getIO();

    // Notify all restaurant clients.
    io.to(`restaurant:${restaurantId}`).emit("order:updated", order);

    // Notify the assigned waiter privately.
    if (order.waiterMembershipId) {
      io.to(`membership:${order.waiterMembershipId}`).emit(
        "waiter:order:updated",
        order,
      );
    }
  } catch (error) {
    console.error("Failed to emit waiter order update:", error);
  }

  // Notify guests when confirmation or a guest-visible status changes.
  if (
    ["PICKED_UP", "SERVED", "CANCELLED"].includes(order?.status) ||
    (order?.status === "PLACED" && order?.waiterConfirmedAt)
  ) {
    try {
      emitGuestOrderUpdate(order);
    } catch (error) {
      console.error(
        `Failed to emit guest order update for ${order.id}:`,
        error,
      );
    }
  }
};

// Shared include for orders updated through bulk operations.
const waiterOrderInclude = {
  items: {
    select: {
      id: true,
      itemName: true,
      variantName: true,
      quantity: true,
      notes: true,
      cancelledAt: true,
    },
  },
  table: {
    select: {
      id: true,
      tableNumber: true,
      name: true,
    },
  },
  session: {
    select: {
      id: true,
      status: true,
    },
  },
};

export const getWaiters = async ({ restaurantId }) => {
  return prisma.restaurantMembership.findMany({
    where: {
      restaurantId,
      status: "ACTIVE",
      role: {
        is: {
          name: "WAITER",
        },
      },
    },
    select: {
      id: true,
      status: true,
      waiterAvailability: true,
      availabilityUpdatedAt: true,
      createdAt: true,
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
        },
      },
    },
    orderBy: {
      createdAt: "desc",
    },
  });
};

export const updateWaiterAvailability = async ({
  restaurantId,
  membershipId,
  availability,
  actorRole,
  actorMembershipId,
}) => {
  const waiter = await prisma.restaurantMembership.findFirst({
    where: {
      id: membershipId,
      restaurantId,
      status: "ACTIVE",
      role: {
        is: {
          name: "WAITER",
        },
      },
    },
  });

  if (!waiter) {
    throw new Error("WAITER_NOT_FOUND");
  }

  // Waiters can update only themselves; managers can update any waiter.
  if (
    (actorRole === "WAITER" && waiter.id !== actorMembershipId) ||
    !["WAITER", "MANAGER"].includes(actorRole)
  ) {
    throw new Error("FORBIDDEN");
  }

  const updatedWaiter = await prisma.restaurantMembership.update({
    where: {
      id: waiter.id,
    },
    data: {
      waiterAvailability: availability,
      availabilityUpdatedAt: new Date(),
    },
    select: {
      id: true,
      waiterAvailability: true,
      availabilityUpdatedAt: true,
      user: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  });

  try {
    getIO().to(`restaurant:${restaurantId}`).emit(
      "waiter:availability:updated",
      updatedWaiter,
    );
  } catch (error) {
    console.error("Failed to emit waiter availability update:", error);
  }

  return updatedWaiter;
};

// Assign or reassign a waiter to an open table session.
export const assignWaiterToSession = async ({
  restaurantId,
  sessionId,
  waiterMembershipId,
}) => {
  const result = await withTransactionRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const restaurant = await tx.restaurant.findUnique({
          where: { id: restaurantId },
          select: {
            waiterAssignmentMode: true,
          },
        });

        if (!restaurant) {
          throw new Error("RESTAURANT_NOT_FOUND");
        }

        if (restaurant.waiterAssignmentMode !== "ASSIGNED") {
          throw new Error("ASSIGNED_MODE_REQUIRED");
        }

        const session = await tx.tableSession.findFirst({
          where: {
            id: sessionId,
            restaurantId,
            status: "OPEN",
          },
          select: {
            id: true,
            assignedWaiterMembershipId: true,
            table: {
              select: {
                id: true,
                tableNumber: true,
                name: true,
              },
            },
          },
        });

        if (!session) {
          throw new Error("OPEN_SESSION_NOT_FOUND");
        }

        const waiter = await tx.restaurantMembership.findFirst({
          where: {
            id: waiterMembershipId,
            restaurantId,
            status: "ACTIVE",
            waiterAvailability: {
              in: ["AVAILABLE", "BUSY"],
            },
            role: {
              is: {
                name: "WAITER",
              },
            },
          },
          select: {
            id: true,
            waiterAvailability: true,
            user: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        });

        if (!waiter) {
          throw new Error("WAITER_NOT_AVAILABLE");
        }

        const updatedSession = await tx.tableSession.update({
          where: {
            id: session.id,
          },
          data: {
            assignedWaiterMembershipId: waiter.id,
          },
          select: {
            id: true,
            assignedWaiterMembershipId: true,
            table: {
              select: {
                id: true,
                tableNumber: true,
                name: true,
              },
            },
          },
        });

        await tx.order.updateMany({
          where: {
            restaurantId,
            sessionId: session.id,
            status: {
              in: ["PLACED", "PREPARING", "READY"],
            },
          },
          data: {
            waiterMembershipId: waiter.id,
          },
        });

        return {
          ...updatedSession,
          previousWaiterMembershipId: session.assignedWaiterMembershipId,
          assignedWaiter: waiter,
        };
      },
      {
        isolationLevel: "Serializable",
      },
    ),
  );

  // Notify clients only after the transaction commits.
  try {
    const io = getIO();

    if (
      result.previousWaiterMembershipId &&
      result.previousWaiterMembershipId !== result.assignedWaiterMembershipId
    ) {
      io.to(`membership:${result.previousWaiterMembershipId}`).emit(
        "waiter:session:unassigned",
        result,
      );
    }

    io.to(`membership:${result.assignedWaiterMembershipId}`).emit(
      "waiter:session:assigned",
      result,
    );

    io.to(`restaurant:${restaurantId}`).emit("waiter:session:updated", result);
    emitGuestBillingStatusUpdated({ sessionId: result.id });
  } catch (error) {
    console.error("Failed to emit waiter assignment update:", error);
  }

  return result;
};

// Get orders assigned to a waiter.
export const getWaiterOrders = async ({ restaurantId, membershipId }) => {
  const [restaurant, waiter] = await Promise.all([
    prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: {
        waiterAssignmentMode: true,
      },
    }),

    prisma.restaurantMembership.findFirst({
      where: {
        id: membershipId,
        restaurantId,
        status: "ACTIVE",
        role: {
          is: {
            name: "WAITER",
          },
        },
      },
      select: {
        id: true,
        waiterAvailability: true,
      },
    }),
  ]);

  if (!restaurant) {
    throw new Error("RESTAURANT_NOT_FOUND");
  }

  if (!waiter) {
    throw new Error("WAITER_NOT_FOUND");
  }

  const includeUnclaimedOrders =
    restaurant.waiterAssignmentMode === "OPEN" &&
    waiter.waiterAvailability === "AVAILABLE";

  return prisma.order.findMany({
    where: {
      restaurantId,
      OR: [
        {
          waiterMembershipId: membershipId,
          status: {
            in: ["PLACED", "PREPARING", "READY", "PICKED_UP"],
          },
        },
        {
          waiterMembershipId: membershipId,
          status: "SERVED",
          session: {
            is: {
              status: "OPEN",
            },
          },
          billOrder: {
            is: null,
          },
        },

        ...(includeUnclaimedOrders
          ? [
              {
                waiterMembershipId: null,
                status: {
                  in: ["PLACED", "PREPARING", "READY"],
                },
              },
            ]
          : []),
      ],
    },

    orderBy: {
      createdAt: "asc",
    },

    include: {
      items: {
        select: {
          id: true,
          itemName: true,
          variantName: true,
          quantity: true,
          notes: true,
          cancelledAt: true,
        },
      },

      table: {
        select: {
          id: true,
          tableNumber: true,
          name: true,
        },
      },

      session: {
        select: {
          id: true,
          status: true,
          billRequests: {
            where: { status: "PENDING" },
            take: 1,
            select: { id: true },
          },
        },
      },
    },
  });
};

export const getWaiterCalls = async ({ restaurantId, membershipId }) => {
  return prisma.waiterCall.findMany({
    where: {
      restaurantId,
      waiterMembershipId: membershipId,
      status: "PENDING",
      session: { is: { status: "OPEN" } },
    },
    orderBy: { requestedAt: "asc" },
    select: {
      id: true,
      sessionId: true,
      requestedAt: true,
      session: {
        select: {
          table: { select: { tableNumber: true, name: true } },
        },
      },
    },
  });
};

export const markWaiterCallHandled = async ({
  restaurantId,
  membershipId,
  callId,
}) => {
  const call = await prisma.waiterCall.findFirst({
    where: {
      id: callId,
      restaurantId,
      waiterMembershipId: membershipId,
      status: "PENDING",
    },
    select: { id: true, sessionId: true },
  });
  if (!call) throw new Error("WAITER_CALL_NOT_FOUND");

  const updated = await prisma.waiterCall.update({
    where: { id: call.id },
    data: {
      status: "HANDLED",
      activeSessionId: null,
      handledByMembershipId: membershipId,
      handledAt: new Date(),
    },
    select: { id: true, sessionId: true, status: true, handledAt: true },
  });

  try {
    emitGuestBillingStatusUpdated({ sessionId: call.sessionId });
    getIO().to(`restaurant:${restaurantId}`).emit("waiter:call:updated", {
      sessionId: call.sessionId,
    });
  } catch (error) {
    console.error("Failed to emit waiter call handled update:", error);
  }

  return updated;
};

// Shared bulk update implementation.
//
// Only orders matching the eligibility conditions are updated.
// Orders that do not match are returned in rejectedIds.
const bulkUpdateWaiterOrders = async ({
  restaurantId,
  membershipId,
  orderIds,
  where,
  data,
  beforeUpdate,
}) => {
  const result = await withTransactionRetry(() =>
    prisma.$transaction(
      async (tx) => {
        // Run action-specific checks inside the transaction.
        const actionContext = beforeUpdate
          ? await beforeUpdate(tx)
          : undefined;

        const updatedRows = await tx.order.updateManyAndReturn({
          where: {
            restaurantId,
            id: {
              in: orderIds,
            },
            ...(typeof where === "function"
              ? where(actionContext)
              : where),
          },
          data: typeof data === "function" ? data(actionContext) : data,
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
                restaurantId,
                id: {
                  in: updatedIds,
                },
              },
              include: waiterOrderInclude,
            })
          : [];

        return {
          updatedOrders,
          rejectedIds,
        };
      },
      {
        isolationLevel: "Serializable",
      },
    ),
  );

  // Emit events only after the transaction commits.
  result.updatedOrders.forEach((order) => {
    emitWaiterOrderUpdate({
      restaurantId,
      order,
    });
  });

  return result;
};

// Bulk claim unassigned orders.
export const bulkClaimWaiterOrders = async ({
  restaurantId,
  membershipId,
  orderIds,
}) => {
  const result = await bulkUpdateWaiterOrders({
    restaurantId,
    membershipId,
    orderIds,

    where: (assignmentMode) => ({
      status: {
        in: ["PLACED", "PREPARING", "READY"],
      },
      waiterMembershipId:
        assignmentMode === "OPEN" ? null : membershipId,
    }),

    data: {
      waiterMembershipId: membershipId,
      waiterConfirmedAt: new Date(),
    },

    beforeUpdate: async (tx) => {
      const restaurant = await tx.restaurant.findUnique({
        where: {
          id: restaurantId,
        },
        select: {
          waiterAssignmentMode: true,
        },
      });

      if (!restaurant) {
        throw new Error("RESTAURANT_NOT_FOUND");
      }

      if (!["OPEN", "ASSIGNED"].includes(restaurant.waiterAssignmentMode)) {
        throw new Error("INVALID_ASSIGNMENT_MODE");
      }

      const waiter = await tx.restaurantMembership.findFirst({
        where: {
          id: membershipId,
          restaurantId,
          status: "ACTIVE",
          waiterAvailability: "AVAILABLE",
          role: {
            is: {
              name: "WAITER",
            },
          },
        },
        select: {
          id: true,
        },
      });

      if (!waiter) {
        throw new Error("WAITER_NOT_AVAILABLE");
      }

      return restaurant.waiterAssignmentMode;
    },
  });
  result.updatedOrders.filter((order) => order.status === "PLACED")
    .forEach(notifyKitchenOfOrder);
  return result;
};

// Bulk pick up orders assigned to the current waiter.
export const bulkPickupWaiterOrders = async ({
  restaurantId,
  membershipId,
  orderIds,
}) => {
  const timestamp = new Date();

  return bulkUpdateWaiterOrders({
    restaurantId,
    membershipId,
    orderIds,

    where: {
      status: "READY",
      waiterMembershipId: membershipId,
    },

    data: {
      status: "PICKED_UP",
      pickedUpByMembershipId: membershipId,
      pickedUpAt: timestamp,
    },
  });
};

// Bulk serve orders picked up by the current waiter.
export const bulkServeWaiterOrders = async ({
  restaurantId,
  membershipId,
  orderIds,
}) => {
  const timestamp = new Date();

  return bulkUpdateWaiterOrders({
    restaurantId,
    membershipId,
    orderIds,

    where: {
      status: "PICKED_UP",
      pickedUpByMembershipId: membershipId,
    },

    data: {
      status: "SERVED",
      servedByMembershipId: membershipId,
      servedAt: timestamp,
    },
  });
};

// Claim one unassigned order.
export const claimWaiterOrder = async ({
  restaurantId,
  orderId,
  membershipId,
}) => {
  const updatedOrder = await withTransactionRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const restaurant = await tx.restaurant.findUnique({
          where: { id: restaurantId },
          select: { waiterAssignmentMode: true },
        });

        if (!restaurant) {
          throw new Error("RESTAURANT_NOT_FOUND");
        }

        const waiter = await tx.restaurantMembership.findFirst({
          where: {
            id: membershipId,
            restaurantId,
            status: "ACTIVE",
            waiterAvailability: "AVAILABLE",
            role: {
              is: { name: "WAITER" },
            },
          },
          select: { id: true },
        });

        if (!waiter) {
          throw new Error("WAITER_NOT_AVAILABLE");
        }

        const claimableStatuses = [
          "PLACED",
          "PREPARING",
          "READY",
        ];

        const order = await tx.order.findFirst({
          where: {
            id: orderId,
            restaurantId,
            status: {
              in: claimableStatuses,
            },
          },
          select: {
            id: true,
            waiterMembershipId: true,
            status: true,
            waiterConfirmedAt: true,
          },
        });

        if (!order) {
          throw new Error("ORDER_NOT_CLAIMABLE");
        }

        const alreadyAssignedToThisWaiter =
          order.waiterMembershipId === membershipId;

        if (order.waiterMembershipId && !alreadyAssignedToThisWaiter) {
          throw new Error("ORDER_ALREADY_ASSIGNED");
        }

        if (!alreadyAssignedToThisWaiter && restaurant.waiterAssignmentMode !== "OPEN") {
          throw new Error("OPEN_MODE_REQUIRED");
        }

        const result = await tx.order.updateMany({
          where: {
            id: order.id,
            restaurantId,
            status: {
              in: claimableStatuses,
            },
            waiterMembershipId: alreadyAssignedToThisWaiter ? membershipId : null,
          },
          data: {
            waiterMembershipId: membershipId,
            ...(order.status === "PLACED" && {
              waiterConfirmedAt: order.waiterConfirmedAt || new Date(),
            }),
          },
        });

        if (result.count !== 1) {
          throw new Error("ORDER_ALREADY_ASSIGNED");
        }

        return tx.order.findUnique({
          where: { id: order.id },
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
      },
      {
        isolationLevel: "Serializable",
      },
    ),
  );

  emitWaiterOrderUpdate({ restaurantId, order: updatedOrder });
  emitGuestBillingStatusUpdated({ sessionId: updatedOrder.sessionId });
  if (updatedOrder.status === "PLACED") notifyKitchenOfOrder(updatedOrder);

  return updatedOrder;
};

export const cancelWaiterOrder = async ({ restaurantId, orderId, membershipId }) => {
  const updatedOrder = await prisma.$transaction(async (tx) => {
    const result = await tx.order.updateMany({
      where: {
        id: orderId,
        restaurantId,
        status: "PLACED",
        OR: [
          { waiterMembershipId: membershipId },
          { waiterMembershipId: null },
        ],
      },
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
      },
    });

    if (result.count !== 1) {
      throw new Error("ORDER_NOT_CANCELLABLE");
    }

    return tx.order.findUnique({
      where: { id: orderId },
      include: waiterOrderInclude,
    });
  });

  emitWaiterOrderUpdate({ restaurantId, order: updatedOrder });
  return updatedOrder;
};

export const cancelWaiterOrderItem = async ({
  restaurantId,
  orderId,
  itemId,
  membershipId,
}) => {
  const updatedOrder = await withTransactionRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const order = await tx.order.findFirst({
          where: {
            id: orderId,
            restaurantId,
            status: { in: ["PLACED", "PREPARING"] },
            OR: [
              { waiterMembershipId: membershipId },
              { waiterMembershipId: null },
            ],
            billOrder: { is: null },
          },
          select: {
            id: true,
            status: true,
            subtotal: true,
            taxAmount: true,
            discountAmount: true,
            sessionId: true,
          },
        });

        if (!order) {
          throw new Error("ORDER_ITEM_NOT_CANCELLABLE");
        }

        const item = await tx.orderItem.findFirst({
          where: {
            id: itemId,
            orderId,
            cancelledAt: null,
            billItem: { is: null },
          },
          select: { id: true },
        });

        if (!item) {
          throw new Error("ORDER_ITEM_NOT_CANCELLABLE");
        }

        const now = new Date();
        const result = await tx.orderItem.updateMany({
          where: {
            id: item.id,
            orderId,
            cancelledAt: null,
            billItem: { is: null },
          },
          data: {
            cancelledAt: now,
            cancelledByMembershipId: membershipId,
          },
        });

        if (result.count !== 1) {
          throw new Error("ORDER_ITEM_NOT_CANCELLABLE");
        }

        const remainingItems = await tx.orderItem.findMany({
          where: { orderId, cancelledAt: null },
          select: { totalPrice: true },
        });

        const subtotal = remainingItems.reduce(
          (total, remainingItem) => total.plus(remainingItem.totalPrice),
          new Prisma.Decimal(0),
        );
        const previousSubtotal = new Prisma.Decimal(order.subtotal);
        const ratio = previousSubtotal.isZero()
          ? new Prisma.Decimal(0)
          : subtotal.div(previousSubtotal);
        const taxAmount = new Prisma.Decimal(order.taxAmount).mul(ratio);
        const discountAmount = new Prisma.Decimal(order.discountAmount).mul(ratio);
        const totalAmount = subtotal.plus(taxAmount).minus(discountAmount);
        const allItemsCancelled = remainingItems.length === 0;

        return tx.order.update({
          where: { id: orderId },
          data: {
            subtotal,
            taxAmount,
            discountAmount,
            totalAmount,
            ...(allItemsCancelled && {
              status: "CANCELLED",
              cancelledAt: now,
            }),
          },
          include: waiterOrderInclude,
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    ),
  );

  emitWaiterOrderUpdate({ restaurantId, order: updatedOrder });
  emitGuestBillingStatusUpdated({ sessionId: updatedOrder.sessionId });
  return updatedOrder;
};

// Pick up one assigned order.
export const pickupWaiterOrder = async ({
  restaurantId,
  orderId,
  membershipId,
}) => {
  const updatedOrder = await withTransactionRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const order = await tx.order.findFirst({
          where: {
            id: orderId,
            restaurantId,
            status: "READY",
            waiterMembershipId: membershipId,
          },
          select: { id: true },
        });

        if (!order) {
          throw new Error("ORDER_NOT_ASSIGNED_OR_READY");
        }

        const result = await tx.order.updateMany({
          where: {
            id: order.id,
            restaurantId,
            status: "READY",
            waiterMembershipId: membershipId,
          },
          data: {
            status: "PICKED_UP",
            pickedUpByMembershipId: membershipId,
            pickedUpAt: new Date(),
          },
        });

        if (result.count !== 1) {
          throw new Error("ORDER_PICKUP_CONFLICT");
        }

        return tx.order.findUnique({
          where: { id: order.id },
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
      },
      {
        isolationLevel: "Serializable",
      },
    ),
  );

  emitWaiterOrderUpdate({ restaurantId, order: updatedOrder });

  return updatedOrder;
};

// Serve one picked-up order.
export const serveWaiterOrder = async ({
  restaurantId,
  orderId,
  membershipId,
}) => {
  const updatedOrder = await withTransactionRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const order = await tx.order.findFirst({
          where: {
            id: orderId,
            restaurantId,
            status: "PICKED_UP",
            pickedUpByMembershipId: membershipId,
          },
          select: { id: true },
        });

        if (!order) {
          throw new Error("ORDER_NOT_PICKED_UP_BY_YOU");
        }

        const result = await tx.order.updateMany({
          where: {
            id: order.id,
            restaurantId,
            status: "PICKED_UP",
            pickedUpByMembershipId: membershipId,
          },
          data: {
            status: "SERVED",
            servedByMembershipId: membershipId,
            servedAt: new Date(),
          },
        });

        if (result.count !== 1) {
          throw new Error("ORDER_SERVE_CONFLICT");
        }

        return tx.order.findUnique({
          where: { id: order.id },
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
      },
      {
        isolationLevel: "Serializable",
      },
    ),
  );

  emitWaiterOrderUpdate({ restaurantId, order: updatedOrder });

  return updatedOrder;
};
