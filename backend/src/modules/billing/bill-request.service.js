
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";

import prisma from "../../config/prisma.js";
import { withTransactionRetry } from "../../utils/transaction.utils.js";
import { notifyStaffPush } from "../push/push.service.js";

export const createBillRequest = async ({
  restaurantId,
  sessionId,
  requestedByMembershipId,
  requestedPaymentMethod = null,
}) => {
  const request = await withTransactionRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const session = await tx.tableSession.findFirst({
          where: {
            id: sessionId,
            restaurantId,
            status: "OPEN",
          },
          select: {
            id: true,
          },
        });

        if (!session) {
          throw new Error("OPEN_SESSION_NOT_FOUND");
        }

        const servedUnbilledOrder = await tx.order.findFirst({
          where: {
            restaurantId,
            sessionId,
            status: "SERVED",
            billOrder: { is: null },
          },
          select: { id: true },
        });

        if (!servedUnbilledOrder) {
          throw new Error("NO_BILLABLE_ORDERS");
        }

        const existingRequest = await tx.billRequest.findFirst({
          where: {
            restaurantId,
            sessionId,
            status: "PENDING",
          },
          select: {
            id: true,
          },
        });

        if (existingRequest) {
          throw new Error("BILL_REQUEST_ALREADY_PENDING");
        }

        return tx.billRequest.create({
          data: {
            restaurantId,
            sessionId,
            requestedByMembershipId,
            requestedPaymentMethod,
            status: "PENDING",
            requestedAt: new Date(),
          },
          select: {
            id: true,
            status: true,
            requestedPaymentMethod: true,
            requestedAt: true,
            sessionId: true,
          },
        });
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      }
    )
  );
  void notifyStaffPush({
    restaurantId,
    roles: ["CASHIER", "OWNER", "MANAGER"],
    title: "Bill requested",
    body: "A table has requested its bill.",
    url: "/cashier",
    tag: `bill-request-${request.id}`,
  });
  return request;
};

export const getPendingBillRequests = async ({ restaurantId }) => {
  const requests = await prisma.billRequest.findMany({
    where: {
      restaurantId,
      status: "PENDING",
      session: {
        is: {
          restaurantId,
          status: "OPEN",
        },
      },
    },
    orderBy: {
      requestedAt: "asc",
    },
    select: {
      id: true,
      status: true,
      requestedPaymentMethod: true,
      requestedAt: true,

      requestedBy: {
        select: {
          id: true,
          user: {
            select: {
              name: true,
            },
          },
        },
      },

      session: {
        select: {
          id: true,
          openedAt: true,
          table: {
            select: {
              id: true,
              tableNumber: true,
              name: true,
            },
          },
          orders: {
            where: {
              status: "SERVED",
              billOrder: {
                is: null,
              },
            },
            select: {
              id: true,
              totalAmount: true,
              currency: true,
            },
          },
        },
      },
    },
  });

  return requests.map((request) => {
    const eligibleOrders = request.session.orders;

    const currencies = [
      ...new Set(eligibleOrders.map((order) => order.currency)),
    ];

    const hasMixedCurrencies = currencies.length > 1;

    const eligibleOrderTotal = hasMixedCurrencies
      ? null
      : eligibleOrders.reduce(
          (total, order) => total.plus(order.totalAmount),
          new Prisma.Decimal(0)
        );

    return {
      id: request.id,
      status: request.status,
      requestedPaymentMethod: request.requestedPaymentMethod,
      requestedAt: request.requestedAt,

      requestedBy: request.requestedBy
        ? {
            membershipId: request.requestedBy.id,
            name: request.requestedBy.user.name,
          }
        : null,

      session: {
        id: request.session.id,
        openedAt: request.session.openedAt,
        table: request.session.table,
      },

      eligibleOrderCount: eligibleOrders.length,

      eligibleOrderTotal:
        eligibleOrderTotal === null
          ? null
          : Number(eligibleOrderTotal.toFixed(2)),

      currency: currencies.length === 1 ? currencies[0] : null,

      hasMixedCurrencies,

      canGenerateBill:
        eligibleOrders.length > 0 && !hasMixedCurrencies,
    };
  });
};

const calculateOrderTotals = (orders) => {
  return orders.reduce(
    (totals, order) => ({
      subtotal: totals.subtotal.plus(order.subtotal),
      taxAmount: totals.taxAmount.plus(order.taxAmount),
      discountAmount: totals.discountAmount.plus(order.discountAmount),
      totalAmount: totals.totalAmount.plus(order.totalAmount),
    }),
    {
      subtotal: new Prisma.Decimal(0),
      taxAmount: new Prisma.Decimal(0),
      discountAmount: new Prisma.Decimal(0),
      totalAmount: new Prisma.Decimal(0),
    }
  );
};

const generateBillNumber = () => {
  const date = new Date();

  const datePart = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("");

  return `BILL-${datePart}-${randomUUID()
    .slice(0, 8)
    .toUpperCase()}`;
};

const generateBillTransaction = async ({
  tx,
  requestId,
  restaurantId,
  cashierMembershipId,
}) => {
  const billRequest = await tx.billRequest.findFirst({
    where: {
      id: requestId,
      restaurantId,
    },
    include: {
      bill: {
        select: {
          id: true,
          billNumber: true,
        },
      },
      session: {
        select: {
          id: true,
          status: true,
          restaurantId: true,
          assignedWaiterMembershipId: true,
          table: {
            select: {
              id: true,
              tableNumber: true,
              name: true,
            },
          },
        },
      },
    },
  });

  if (!billRequest) {
    throw new Error("BILL_REQUEST_NOT_FOUND");
  }

  if (billRequest.status !== "PENDING" || billRequest.bill) {
    throw new Error("BILL_REQUEST_ALREADY_HANDLED");
  }

  if (
    billRequest.session.restaurantId !== restaurantId ||
    billRequest.session.status !== "OPEN"
  ) {
    throw new Error("OPEN_SESSION_NOT_FOUND");
  }

  // Only served orders from this exact session that have
  // not already been included in another bill are eligible.
  const eligibleOrders = await tx.order.findMany({
    where: {
      restaurantId,
      sessionId: billRequest.sessionId,
      status: "SERVED",
      billOrder: {
        is: null,
      },
    },
    include: {
      items: {
        where: { cancelledAt: null },
      },
    },
    orderBy: {
      createdAt: "asc",
    },
  });

  if (eligibleOrders.length === 0) {
    throw new Error("NO_BILLABLE_ORDERS");
  }

  // Never combine orders with different currencies.
  const currencies = [
    ...new Set(eligibleOrders.map((order) => order.currency)),
  ];

  if (currencies.length !== 1) {
    throw new Error("MIXED_ORDER_CURRENCY");
  }

  const totals = calculateOrderTotals(eligibleOrders);

  const bill = await tx.bill.create({
    data: {
      restaurantId,
      sessionId: billRequest.sessionId,
      billRequestId: billRequest.id,
      billNumber: generateBillNumber(),

      subtotal: totals.subtotal,
      taxAmount: totals.taxAmount,
      discountAmount: totals.discountAmount,
      totalAmount: totals.totalAmount,

      currency: currencies[0],
      status: "AWAITING_PAYMENT",
      selectedPaymentMethod: billRequest.requestedPaymentMethod,
      createdByMembershipId: cashierMembershipId,

      orders: {
        create: eligibleOrders.map((order) => ({
          order: {
            connect: {
              id: order.id,
            },
          },
        })),
      },

      // Preserve historical item details independently of
      // future menu or order-item changes.
      items: {
        create: eligibleOrders.flatMap((order) =>
          order.items.map((item) => ({
            sourceOrderItemId: item.id,
            itemName: item.itemName,
            variantName: item.variantName,
            foodType: item.foodType,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            totalPrice: item.totalPrice,
            notes: item.notes,
          }))
        ),
      },
    },
    include: {
      items: true,
      orders: {
        include: {
          order: {
            select: {
              id: true,
              status: true,
              totalAmount: true,
              currency: true,
            },
          },
        },
      },
    },
  });

  await tx.billRequest.update({
    where: {
      id: billRequest.id,
    },
    data: {
      status: "BILL_GENERATED",
      handledByMembershipId: cashierMembershipId,
      handledAt: new Date(),
    },
  });

  return {
    ...bill,
    table: billRequest.session.table,
    requestedPaymentMethod: billRequest.requestedPaymentMethod,
    deliveryWaiterMembershipIds: [
      ...new Set([
        billRequest.session.assignedWaiterMembershipId,
        ...eligibleOrders.map((order) => order.waiterMembershipId),
      ].filter(Boolean)),
    ],
  };
};

export const generateBillFromRequest = async ({
  requestId,
  restaurantId,
  cashierMembershipId,
}) => {
  const maxAttempts = 3;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await prisma.$transaction(
        (tx) =>
          generateBillTransaction({
            tx,
            requestId,
            restaurantId,
            cashierMembershipId,
          }),
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        }
      );
    } catch (error) {
      if (error.code === "P2034" && attempt < maxAttempts) {
        continue;
      }

      if (error.code === "P2002") {
        throw new Error("BILL_GENERATION_CONFLICT");
      }

      throw error;
    }
  }

  throw new Error("BILL_GENERATION_FAILED");
};
