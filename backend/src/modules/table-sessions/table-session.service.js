
import prisma from "../../config/prisma.js";
import { withTransactionRetry } from "../../utils/transaction.utils.js";
import {
  emitGuestTableSessionClosed,
  emitRestaurantTableUpdated,
} from "../../config/socket.js";

// Staff manually opens a table session.
export const openTableSession = async ({
  restaurantId,
  tableId,
  openedById,
}) => {
  const session = await withTransactionRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const table = await tx.restaurantTable.findFirst({
          where: {
            id: tableId,
            restaurantId,
            isActive: true,
          },
          select: {
            id: true,
            status: true,
            tableNumber: true,
          },
        });

        if (!table) throw new Error("TABLE_NOT_FOUND");
        if (table.status === "RESERVED") {
          throw new Error("TABLE_IS_RESERVED");
        }

        const existingSession = await tx.tableSession.findFirst({
          where: {
            tableId: table.id,
            restaurantId,
            status: "OPEN",
          },
          select: { id: true },
        });

        if (existingSession) {
          throw new Error("TABLE_SESSION_ALREADY_OPEN");
        }

        if (table.status !== "AVAILABLE") {
          throw new Error("TABLE_NOT_AVAILABLE");
        }

        const tableUpdate = await tx.restaurantTable.updateMany({
          where: {
            id: table.id,
            restaurantId,
            isActive: true,
            status: "AVAILABLE",
          },
          data: { status: "OCCUPIED" },
        });

        if (tableUpdate.count === 0) {
          throw new Error("TABLE_NOT_AVAILABLE");
        }

        return tx.tableSession.create({
          data: {
            restaurantId,
            tableId: table.id,
            openedById,
          },
          include: {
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
      { isolationLevel: "Serializable" }
    )
  );

  emitRestaurantTableUpdated({ restaurantId, tableId, action: "session-opened" });
  return session;
};

// QR guest opens a session automatically or reuses an existing one.
export const getOrOpenTableSession = async ({
  restaurantId,
  tableId,
}) => {
  let createdSession = false;
  const session = await withTransactionRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const table = await tx.restaurantTable.findFirst({
          where: {
            id: tableId,
            restaurantId,
            isActive: true,
          },
          select: {
            id: true,
            status: true,
            tableNumber: true,
          },
        });

        if (!table) throw new Error("TABLE_NOT_FOUND");

        if (table.status === "RESERVED") {
          throw new Error("TABLE_IS_RESERVED");
        }

        // Reuse the session if staff or another guest already opened it.
        const existingSession = await tx.tableSession.findFirst({
          where: {
            tableId: table.id,
            restaurantId,
            status: "OPEN",
          },
          include: {
            table: {
              select: {
                id: true,
                tableNumber: true,
                name: true,
              },
            },
          },
        });

        if (existingSession) {
          return existingSession;
        }

        if (table.status !== "AVAILABLE") {
          throw new Error("TABLE_NOT_AVAILABLE");
        }

        // Atomically claim the table before creating the session.
        const tableUpdate = await tx.restaurantTable.updateMany({
          where: {
            id: table.id,
            restaurantId,
            isActive: true,
            status: "AVAILABLE",
          },
          data: {
            status: "OCCUPIED",
          },
        });

        if (tableUpdate.count === 0) {
          throw new Error("TABLE_NOT_AVAILABLE");
        }

        createdSession = true;
        return tx.tableSession.create({
          data: {
            restaurantId,
            tableId: table.id,
            openedById: null,
          },
          include: {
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
      { isolationLevel: "Serializable" }
    )
  );

  if (createdSession) {
    emitRestaurantTableUpdated({ restaurantId, tableId, action: "session-opened" });
  }

  return session;
};

// Staff closes a table session only after all orders are billed
// and all generated bills are fully paid.
export const closeTableSession = async ({
  restaurantId,
  tableId,
  sessionId,
  closedById,
}) => {
  const closedSession = await withTransactionRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const session = await tx.tableSession.findFirst({
          where: {
            restaurantId,
            ...(sessionId ? { id: sessionId } : { tableId }),
            status: "OPEN",
          },
          include: {
            table: {
              select: {
                id: true,
                status: true,
                isActive: true,
              },
            },
          },
        });

        if (!session) {
          throw new Error("OPEN_SESSION_NOT_FOUND");
        }

        // 1. Prevent closure while orders are still being processed.
        const unfinishedOrder = await tx.order.findFirst({
          where: {
            restaurantId,
            sessionId: session.id,
            status: {
              in: [
                "PLACED",
                "PREPARING",
                "READY",
                "PICKED_UP",
              ],
            },
          },
          select: {
            id: true,
            status: true,
          },
        });

        if (unfinishedOrder) {
          throw new Error("SESSION_HAS_UNFINISHED_ORDERS");
        }

        // 2. Every SERVED order must belong to a bill.
        // Cancelled orders are intentionally excluded.
        const unbilledServedOrder = await tx.order.findFirst({
          where: {
            restaurantId,
            sessionId: session.id,
            status: "SERVED",
            billOrder: {
              is: null,
            },
          },
          select: {
            id: true,
          },
        });

        if (unbilledServedOrder) {
          throw new Error("SESSION_HAS_UNBILLED_SERVED_ORDERS");
        }

        // 3. Do not close while a customer bill request is pending.
        const pendingBillRequest = await tx.billRequest.findFirst({
          where: {
            restaurantId,
            sessionId: session.id,
            status: "PENDING",
          },
          select: {
            id: true,
          },
        });

        if (pendingBillRequest) {
          throw new Error("SESSION_HAS_PENDING_BILL_REQUESTS");
        }

        // 4. Every generated bill must be fully paid or cancelled.
        const unpaidBill = await tx.bill.findFirst({
          where: {
            restaurantId,
            sessionId: session.id,
            status: {
              in: [
                "AWAITING_PAYMENT",
                "PARTIALLY_PAID",
              ],
            },
          },
          select: {
            id: true,
            billNumber: true,
            status: true,
          },
        });

        if (unpaidBill) {
          throw new Error("SESSION_HAS_UNPAID_BILLS");
        }

        // All checks passed. Close the session and release
        // its waiter assignment.
        const sessionUpdate = await tx.tableSession.updateMany({
          where: {
            id: session.id,
            restaurantId,
            status: "OPEN",
          },
          data: {
            status: "CLOSED",
            closedAt: new Date(),
            closedById,
            assignedWaiterMembershipId: null,
          },
        });

        if (sessionUpdate.count !== 1) {
          throw new Error("OPEN_SESSION_NOT_FOUND");
        }

        // Make the table available for the next customer.
        await tx.restaurantTable.update({
          where: {
            id: session.table.id,
          },
          data: {
            status: "AVAILABLE",
          },
        });

        return tx.tableSession.findUnique({
          where: {
            id: session.id,
          },
        });
      },
      {
        isolationLevel: "Serializable",
      }
    )
  );
    emitGuestTableSessionClosed({
    sessionId: closedSession.id,
    closedAt: closedSession.closedAt,
  });

  emitRestaurantTableUpdated({
    restaurantId,
    tableId: closedSession.tableId,
    action: "session-closed",
  });

  return closedSession;
};
