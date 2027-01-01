
import prisma from "../../config/prisma.js";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { getOrOpenTableSession } from "../table-sessions/table-session.service.js";
import { Prisma } from "@prisma/client";
import { withTransactionRetry } from "../../utils/transaction.utils.js";
import { emitGuestBillingStatusUpdated, getIO } from "../../config/socket.js";
import { createBillRequest } from "../billing/bill-request.service.js";
import { notifyStaffPush } from "../push/push.service.js";

const hashQrToken = (qrToken) =>
  crypto.createHash("sha256").update(qrToken).digest("hex");

const getGuestTrackingSecret = () => {
  const secret = process.env.GUEST_ORDER_TRACKING_SECRET;

  if (!secret || secret.length < 32) {
    throw new Error(
      "GUEST_ORDER_TRACKING_SECRET must be configured with at least 32 characters",
    );
  }

  return secret;
};

// Generate a tracking token that grants access to exactly one order.
const createGuestOrderTrackingToken = (order) => {
  return jwt.sign(
    {
      purpose: "guest-order-tracking",
      orderId: order.id,
      sessionId: order.sessionId,
      restaurantId: order.restaurantId,
    },
    getGuestTrackingSecret(),
    {
      subject: order.id,
      issuer: "restora-api",
      audience: "restora-guest-order-tracking",
      expiresIn: "7d",
      algorithm: "HS256",
    },
  );
};

// Verify the tracking token and its intended purpose.
const verifyGuestOrderTrackingToken = (trackingToken) => {
  if (
    !trackingToken ||
    typeof trackingToken !== "string" ||
    trackingToken.length > 2048
  ) {
    throw new Error("INVALID_TRACKING_TOKEN");
  }

  try {
    const decoded = jwt.verify(
      trackingToken,
      getGuestTrackingSecret(),
      {
        algorithms: ["HS256"],
        issuer: "restora-api",
        audience: "restora-guest-order-tracking",
      },
    );

    if (
      typeof decoded !== "object" ||
      decoded.purpose !== "guest-order-tracking" ||
      !decoded.orderId ||
      !decoded.sessionId ||
      !decoded.restaurantId ||
      decoded.sub !== decoded.orderId
    ) {
      throw new Error("INVALID_TRACKING_TOKEN");
    }

    return decoded;
  } catch {
    throw new Error("INVALID_TRACKING_TOKEN");
  }
};

// Preserve existing order response fields and add trackingToken.
const buildGuestOrderResponse = (order) => ({
  ...order,
  trackingToken: createGuestOrderTrackingToken(order),
});

const findTableByQrToken = async (qrToken) => {
  if (!qrToken || typeof qrToken !== "string") {
    throw new Error("INVALID_QR_TOKEN");
  }

  const qrTokenHash = hashQrToken(qrToken);

  const table = await prisma.restaurantTable.findFirst({
    where: {
      qrTokenHash,
      isActive: true,
      restaurant: {
        status: "ACTIVE",
      },
    },
    select: {
      id: true,
      tableNumber: true,
      name: true,
      capacity: true,
      status: true,
      restaurant: {
        select: {
          id: true,
          name: true,
          slug: true,
          currency: true,
          timezone: true,
          nativeLanguage: true, // Add this
        },
      },
    },
  });

  if (!table) {
    throw new Error("INVALID_QR_TOKEN");
  }

  return table;
};

export const validateTableQrToken = async (qrToken) => {
  const table = await findTableByQrToken(qrToken);

  return {
    restaurant: table.restaurant,
    table: {
      id: table.id,
      tableNumber: table.tableNumber,
      name: table.name,
      capacity: table.capacity,
      status: table.status,
    },
  };
};

export const getPublicMenuByQrToken = async (qrToken, sessionId = null) => {
  const table = await findTableByQrToken(qrToken);

  let session;

  if (sessionId) {
    // Reload: retrieve the exact session previously assigned to this guest.
    // Never create a new session when resuming an existing one.
    session = await prisma.tableSession.findFirst({
      where: {
        id: sessionId,
        tableId: table.id,
        restaurantId: table.restaurant.id,
      },
      select: {
        id: true,
        status: true,
      },
    });

    if (!session) {
      throw new Error("INVALID_SESSION");
    }
  } else {
    // Fresh QR scan: reuse an OPEN session or create a new one.
    session = await getOrOpenTableSession({
      restaurantId: table.restaurant.id,
      tableId: table.id,
    });
  }

  const hasOpenSession = session.status === "OPEN";

  const categories = await prisma.menuCategory.findMany({
    where: {
      restaurantId: table.restaurant.id,
      isActive: true,
      menuItems: {
        some: {
          isActive: true,
        },
      },
    },
    orderBy: {
      displayOrder: "asc",
    },
    select: {
      id: true,
      name: true,
      description: true,
      displayOrder: true,
      menuItems: {
        where: {
          isActive: true,
        },
        orderBy: {
          name: "asc",
        },
        select: {
          id: true,
          name: true,
          description: true,
          imageUrl: true,
          foodType: true,
          isAvailable: true,
          price: true,
          preparationTime: true,
          variants: {
            where: {
              isActive: true,
            },
            orderBy: {
              displayOrder: "asc",
            },
            select: {
              id: true,
              name: true,
              price: true,
              isAvailable: true,
              displayOrder: true,
            },
          },
        },
      },
    },
  });

  return {
    restaurant: table.restaurant,
    table: {
      id: table.id,
      tableNumber: table.tableNumber,
      name: table.name,
      capacity: table.capacity,
      status: hasOpenSession ? "OCCUPIED" : table.status,
      hasOpenSession,
      sessionId: session.id,
    },
    categories,
  };
};

// Retrieve tracking details for exactly one authorized order.
export const getGuestOrderTrackingDetails = async (trackingToken) => {
  const decoded = verifyGuestOrderTrackingToken(trackingToken);

  const order = await prisma.order.findFirst({
    where: {
      id: decoded.orderId,
      sessionId: decoded.sessionId,
      restaurantId: decoded.restaurantId,
    },
    select: {
      id: true,
      status: true,
      source: true,
      placedAt: true,
      createdAt: true,
      waiterConfirmedAt: true,
      preparingAt: true,
      readyAt: true,
      pickedUpAt: true,
      servedAt: true,
      cancelledAt: true,
      totalAmount: true,
      currency: true,
      table: {
        select: {
          tableNumber: true,
          name: true,
        },
      },
      items: {
        select: {
          id: true, itemName: true, variantName: true, quantity: true,
          course: true, categoryName: true, status: true, preparingAt: true, readyAt: true,
          pickedUpAt: true, servedAt: true, cancelledAt: true,
        },
      },
    },
  });

  if (!order) {
    throw new Error("TRACKED_ORDER_NOT_FOUND");
  }

  return order;
};

export const placeGuestOrder = async ({
  qrToken,
  sessionId,
  items,
  notes,
  idempotencyKey,
}) => {
  if (!qrToken || typeof qrToken !== "string") {
    throw new Error("INVALID_QR_TOKEN");
  }

  if (!sessionId || typeof sessionId !== "string") {
    throw new Error("INVALID_SESSION");
  }

  if (
    !idempotencyKey ||
    typeof idempotencyKey !== "string" ||
    idempotencyKey.length > 100
  ) {
    throw new Error("INVALID_IDEMPOTENCY_KEY");
  }

  const qrTokenHash = hashQrToken(qrToken);

  const orderInclude = {
    items: true,
    table: {
      select: {
        id: true,
        tableNumber: true,
        name: true,
      },
    },
  };

  // Resolve the QR token before checking idempotency.
  // This prevents someone with another guest's idempotency key
  // from obtaining that guest's tracking token.
  const requestTable = await findTableByQrToken(qrToken);

  // 1. Check whether this checkout request was already processed.
  // Preserve idempotency even if the session has subsequently closed.
  const existingOrder = await prisma.order.findUnique({
    where: {
      idempotencyKey,
    },
    include: orderInclude,
  });

  if (existingOrder) {
    if (
      existingOrder.tableId !== requestTable.id ||
      existingOrder.sessionId !== sessionId
    ) {
      throw new Error("INVALID_IDEMPOTENCY_KEY");
    }

    return buildGuestOrderResponse(existingOrder);
  }

  let order;

  try {
    // 2. Create the order transactionally.
    order = await withTransactionRetry(() =>
      prisma.$transaction(
        async (tx) => {
          const table = await tx.restaurantTable.findFirst({
            where: {
              qrTokenHash,
              isActive: true,
              restaurant: {
                status: "ACTIVE",
              },
            },
            select: {
              id: true,
              restaurantId: true,
              tableNumber: true,
              status: true,
              restaurant: {
                select: {
                  currency: true,
                  waiterAssignmentMode: true,
                },
              },
            },
          });

          if (!table) {
            throw new Error("INVALID_QR_TOKEN");
          }

          if (table.status !== "OCCUPIED") {
            throw new Error("TABLE_NOT_OCCUPIED");
          }

          // 3. Validate the exact session supplied by the guest.
          const session = await tx.tableSession.findFirst({
            where: {
              id: sessionId,
              restaurantId: table.restaurantId,
              tableId: table.id,
            },
            select: {
              id: true,
              status: true,
              assignedWaiterMembershipId: true,
            },
          });

          if (!session) {
            throw new Error("INVALID_SESSION");
          }

          if (session.status !== "OPEN") {
            throw new Error("SESSION_CLOSED");
          }

          // 4. Resolve waiter assignment based on restaurant mode. Once a
          // waiter has confirmed an order in this table session, later guest
          // orders can go straight to the kitchen under that same waiter.
          let waiterMembershipId = null;

          if (
            table.restaurant.waiterAssignmentMode === "ASSIGNED" &&
            session.assignedWaiterMembershipId
          ) {
            const waiter = await tx.restaurantMembership.findFirst({
              where: {
                id: session.assignedWaiterMembershipId,
                restaurantId: table.restaurantId,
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

          const previouslyConfirmedOrder = await tx.order.findFirst({
            where: {
              sessionId: session.id,
              waiterConfirmedAt: { not: null },
              waiterMembershipId: { not: null },
            },
            orderBy: { placedAt: "desc" },
            select: { waiterMembershipId: true },
          });

          if (previouslyConfirmedOrder) {
            const continuedWaiterMembershipId =
              session.assignedWaiterMembershipId ||
              previouslyConfirmedOrder.waiterMembershipId;
            const continuedWaiter = await tx.restaurantMembership.findFirst({
              where: {
                id: continuedWaiterMembershipId,
                restaurantId: table.restaurantId,
                status: "ACTIVE",
                waiterAvailability: { in: ["AVAILABLE", "BUSY"] },
                role: { is: { name: "WAITER" } },
              },
              select: { id: true },
            });
            waiterMembershipId = continuedWaiter?.id ?? null;
          }

          // 5. Load menu items from this restaurant.
          const menuItemIds = [
            ...new Set(items.map((item) => item.menuItemId)),
          ];

          const menuItems = await tx.menuItem.findMany({
            where: {
              id: {
                in: menuItemIds,
              },
              restaurantId: table.restaurantId,
              isActive: true,
              isAvailable: true,
              category: {
                isActive: true,
              },
            },
            include: {
              variants: {
                select: {
                  id: true,
                  name: true,
                  price: true,
                  isActive: true,
                  isAvailable: true,
                },
              },
              category: { select: { name: true } },
            },
          });

          if (menuItems.length !== menuItemIds.length) {
            throw new Error("INVALID_OR_UNAVAILABLE_MENU_ITEM");
          }

          const menuItemMap = new Map(
            menuItems.map((item) => [item.id, item]),
          );

          let subtotal = new Prisma.Decimal(0);

          const orderItems = items.map((requestedItem) => {
            const menuItem = menuItemMap.get(
              requestedItem.menuItemId,
            );

            if (!menuItem) {
              throw new Error("INVALID_OR_UNAVAILABLE_MENU_ITEM");
            }

            let selectedVariant = null;
            let unitPrice;

            if (menuItem.variants.length > 0) {
              if (!requestedItem.variantId) {
                throw new Error("VARIANT_REQUIRED");
              }

              selectedVariant = menuItem.variants.find(
                (variant) =>
                  variant.id === requestedItem.variantId,
              );

              if (
                !selectedVariant ||
                !selectedVariant.isActive ||
                !selectedVariant.isAvailable
              ) {
                throw new Error("INVALID_OR_UNAVAILABLE_VARIANT");
              }

              unitPrice = selectedVariant.price;
            } else {
              if (requestedItem.variantId) {
                throw new Error("INVALID_VARIANT_FOR_MENU_ITEM");
              }

              if (menuItem.price === null) {
                throw new Error("MENU_ITEM_PRICE_NOT_CONFIGURED");
              }

              unitPrice = menuItem.price;
            }

            const totalPrice = new Prisma.Decimal(
              unitPrice.toString(),
            ).mul(requestedItem.quantity);

            subtotal = subtotal.add(totalPrice);

            return {
              menuItemId: menuItem.id,
              variantId: selectedVariant?.id ?? null,
              itemName: menuItem.name,
              variantName: selectedVariant?.name ?? null,
              foodType: menuItem.foodType,
              course: menuItem.course,
              categoryName: menuItem.category?.name || null,
              quantity: requestedItem.quantity,
              unitPrice,
              totalPrice,
              notes: requestedItem.notes || null,
            };
          });

          // 6. Create order linked to the validated session.
          const createdOrder = await tx.order.create({
            data: {
              restaurantId: table.restaurantId,
              tableId: table.id,
              sessionId: session.id,
              waiterMembershipId,
              source: "QR",
              status: "PLACED",
              waiterConfirmedAt:
                previouslyConfirmedOrder && waiterMembershipId
                  ? new Date()
                  : null,
              idempotencyKey,
              subtotal,
              taxAmount: new Prisma.Decimal(0),
              discountAmount: new Prisma.Decimal(0),
              totalAmount: subtotal,
              currency: table.restaurant.currency,
              notes: notes || null,
              items: {
                create: orderItems,
              },
            },
            include: orderInclude,
          });

          return createdOrder;
        },
        {
          isolationLevel: "Serializable",
        },
      ),
    );
  } catch (error) {
    // 7. Another simultaneous request may have created this order.
    // Recover the original order only for the same QR table and session.
    try {
      const duplicateOrder = await prisma.order.findUnique({
        where: {
          idempotencyKey,
        },
        include: orderInclude,
      });

      if (duplicateOrder) {
        if (
          duplicateOrder.tableId !== requestTable.id ||
          duplicateOrder.sessionId !== sessionId
        ) {
          throw new Error("INVALID_IDEMPOTENCY_KEY");
        }

        return buildGuestOrderResponse(duplicateOrder);
      }
    } catch (lookupError) {
      if (lookupError.message === "INVALID_IDEMPOTENCY_KEY") {
        throw lookupError;
      }

      console.error(
        "Failed to recover idempotent guest order:",
        lookupError,
      );
    }

    throw error;
  }

  // 8. Emit only for a newly created order, after transaction commit.
  void notifyStaffPush({
    restaurantId: order.restaurantId,
    ...(order.waiterMembershipId
      ? { membershipIds: [order.waiterMembershipId] }
      : { roles: ["WAITER"], availableWaitersOnly: true }),
    title: "New guest order",
    body: `Table ${requestTable.tableNumber} has placed an order.`,
    url: "/waiter/orders",
    tag: `waiter-order-${order.id}`,
  });
  try {
    getIO()
      .to(`restaurant:${order.restaurantId}`)
      .emit("order:new", order);
  } catch (error) {
    console.error("Failed to emit new order event:", error);
  }

  // 9. Return the order with its order-specific tracking token.
  return buildGuestOrderResponse(order);
};



export const getGuestTableSessionStatus = async (qrToken, sessionId) => {
  if (!sessionId || typeof sessionId !== "string") {
    throw new Error("INVALID_SESSION");
  }

  const table = await findTableByQrToken(qrToken);

  const session = await prisma.tableSession.findFirst({
    where: {
      id: sessionId,
      tableId: table.id,
      restaurantId: table.restaurant.id,
    },
    select: {
      id: true,
      status: true,
      assignedWaiterMembershipId: true,
      billRequests: {
        where: { status: "PENDING" },
        orderBy: { requestedAt: "desc" },
        take: 1,
        select: {
          id: true,
          status: true,
          requestedPaymentMethod: true,
          requestedAt: true,
        },
      },
      bills: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          billNumber: true,
          status: true,
          selectedPaymentMethod: true,
          totalAmount: true,
          currency: true,
          createdAt: true,
        },
      },
      waiterCalls: {
        where: { status: "PENDING" },
        orderBy: { requestedAt: "desc" },
        take: 1,
        select: { id: true, status: true, requestedAt: true },
      },
    },
  });

  const [servedUnbilledOrder, assignedOrder] = await Promise.all([
    session?.status === "OPEN"
      ? prisma.order.findFirst({
        where: {
          restaurantId: table.restaurant.id,
          sessionId,
          status: "SERVED",
          billOrder: { is: null },
        },
        select: { id: true },
      })
      : null,
    session?.status === "OPEN"
      ? prisma.order.findFirst({
        where: {
          restaurantId: table.restaurant.id,
          sessionId,
          waiterMembershipId: { not: null },
          status: { in: ["PLACED", "PREPARING", "READY", "PICKED_UP", "SERVED"] },
        },
        orderBy: { updatedAt: "desc" },
        select: { id: true },
      })
      : null,
  ]);
  const hasServedUnbilledOrders = Boolean(servedUnbilledOrder);

  return {
    sessionId,
    hasOpenSession: session?.status === "OPEN",
    hasServedUnbilledOrders,
    hasAssignedWaiter: Boolean(session?.assignedWaiterMembershipId || assignedOrder),
    activeWaiterCall: session?.waiterCalls?.[0] || null,
    activeBillRequest: session?.billRequests?.[0] || null,
    bills: (session?.bills || []).map((bill) => ({
      ...bill,
      totalAmount: Number(bill.totalAmount),
    })),
  };
};

export const requestGuestWaiterCall = async (qrToken, sessionId) => {
  const table = await findTableByQrToken(qrToken);
  const session = await prisma.tableSession.findFirst({
    where: {
      id: sessionId,
      tableId: table.id,
      restaurantId: table.restaurant.id,
      status: "OPEN",
    },
    select: {
      id: true,
      assignedWaiterMembershipId: true,
      waiterCalls: {
        where: { status: "PENDING" },
        take: 1,
        select: { id: true, waiterMembershipId: true, requestedAt: true },
      },
    },
  });

  if (!session) throw new Error("SESSION_CLOSED");

  let waiterMembershipId = session.assignedWaiterMembershipId;
  if (!waiterMembershipId) {
    const acceptedOrder = await prisma.order.findFirst({
      where: {
        restaurantId: table.restaurant.id,
        sessionId,
        waiterMembershipId: { not: null },
        status: { in: ["PLACED", "PREPARING", "READY", "PICKED_UP", "SERVED"] },
      },
      orderBy: { updatedAt: "desc" },
      select: { waiterMembershipId: true },
    });
    waiterMembershipId = acceptedOrder?.waiterMembershipId;
  }
  if (!waiterMembershipId) throw new Error("WAITER_NOT_ASSIGNED");

  let call = session.waiterCalls[0];
  let isNewCall = false;
  if (!call) {
    try {
      call = await prisma.waiterCall.create({
        data: {
          restaurantId: table.restaurant.id,
          sessionId,
          waiterMembershipId,
          activeSessionId: sessionId,
        },
        select: { id: true, sessionId: true, waiterMembershipId: true, requestedAt: true },
      });
      isNewCall = true;
    } catch (error) {
      if (error.code !== "P2002") throw error;
      call = await prisma.waiterCall.findFirst({
        where: { activeSessionId: sessionId },
        select: { id: true, sessionId: true, waiterMembershipId: true, requestedAt: true },
      });
    }
  }

  if (!call) throw new Error("WAITER_CALL_FAILED");

  if (isNewCall) {
    void notifyStaffPush({
      restaurantId: table.restaurant.id,
      membershipIds: [call.waiterMembershipId],
      title: "Guest needs a waiter",
      body: `Table ${table.tableNumber} is calling you.`,
      url: "/waiter/orders",
      tag: `waiter-call-${call.id}`,
    });
    try {
      getIO().to(`membership:${call.waiterMembershipId}`).emit("waiter:call:new", {
        id: call.id,
        sessionId,
        tableNumber: table.tableNumber,
        tableName: table.name,
        requestedAt: call.requestedAt,
      });
      getIO().to(`restaurant:${table.restaurant.id}`).emit("waiter:call:updated", { sessionId });
      emitGuestBillingStatusUpdated({ sessionId });
    } catch (error) {
      console.error("Failed to emit guest waiter call:", error);
    }
  }

  return {
    id: call.id,
    sessionId: call.sessionId,
    status: "PENDING",
    requestedAt: call.requestedAt,
  };
};

export const requestGuestBill = async (qrToken, sessionId, method) => {
  const table = await findTableByQrToken(qrToken);
  const session = await prisma.tableSession.findFirst({
    where: {
      id: sessionId,
      tableId: table.id,
      restaurantId: table.restaurant.id,
      status: "OPEN",
    },
    select: { id: true },
  });

  if (!session) throw new Error("SESSION_CLOSED");

  const request = await createBillRequest({
    restaurantId: table.restaurant.id,
    sessionId: session.id,
    requestedByMembershipId: null,
    requestedPaymentMethod: method,
  });

  try {
    getIO().to(`restaurant:${table.restaurant.id}`).emit("bill:request:new", {
      id: request.id,
      sessionId: request.sessionId,
      requestedAt: request.requestedAt,
    });
  } catch (error) {
    console.error("Unable to emit guest bill request:", error);
  }

  emitGuestBillingStatusUpdated({ sessionId: session.id });

  return request;
};

export const selectGuestBillPaymentMethod = async ({
  qrToken,
  sessionId,
  billId,
  method,
}) => {
  const table = await findTableByQrToken(qrToken);
  const bill = await prisma.bill.findFirst({
    where: {
      id: billId,
      sessionId,
      session: {
        tableId: table.id,
        restaurantId: table.restaurant.id,
        status: "OPEN",
      },
      status: { in: ["AWAITING_PAYMENT", "PARTIALLY_PAID"] },
    },
    select: { id: true, sessionId: true, restaurantId: true, selectedPaymentMethod: true },
  });
  if (!bill) throw new Error("BILL_NOT_PAYABLE");
  if (bill.selectedPaymentMethod && bill.selectedPaymentMethod !== method) {
    throw new Error("PAYMENT_METHOD_ALREADY_SELECTED");
  }

  const updateResult = await prisma.bill.updateMany({
    where: {
      id: bill.id,
      status: { in: ["AWAITING_PAYMENT", "PARTIALLY_PAID"] },
      session: { status: "OPEN" },
    },
    data: { selectedPaymentMethod: method },
  });
  if (updateResult.count === 0) throw new Error("BILL_NOT_PAYABLE");

  const updatedBill = await prisma.bill.findUnique({
    where: { id: bill.id },
    select: { id: true, selectedPaymentMethod: true },
  });

  try {
    getIO().to(`restaurant:${bill.restaurantId}`).emit("bill:payment-method:selected", {
      billId: bill.id,
      method,
    });
  } catch (error) {
    console.error("Unable to emit selected guest payment method:", error);
  }

  emitGuestBillingStatusUpdated({ sessionId: bill.sessionId });

  return updatedBill;
};
