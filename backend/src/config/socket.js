
import { Server } from "socket.io";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import prisma from "./prisma.js";
import { isAllowedOrigin } from "./cors.js";

let io;
let guestNamespace;

const authenticateSocket = async (socket, next) => {
  try {
    const accessToken = socket.handshake.auth?.accessToken;

    if (!accessToken) {
      return next(new Error("Access token is required"));
    }

    const decoded = jwt.verify(
      accessToken,
      process.env.JWT_ACCESS_SECRET
    );

    const membership = await prisma.restaurantMembership.findFirst({
      where: {
        id: decoded.membershipId,
        userId: decoded.sub,
        restaurantId: decoded.restaurantId,
        status: "ACTIVE",
        user: {
          isActive: true,
        },
        restaurant: {
          status: "ACTIVE",
        },
      },
      include: {
        role: {
          include: {
            permissions: {
              include: {
                permission: true,
              },
            },
          },
        },
      },
    });

    if (!membership) {
      return next(new Error("Invalid restaurant membership"));
    }

    const permissions = membership.role.permissions.map(
      (item) => item.permission.key
    );

    const isOwner = membership.role.name === "OWNER";

    const canAccessRealtimeUpdates =
      isOwner ||
      permissions.includes("employees.view") ||
      permissions.includes("kitchen.view") ||
      permissions.includes("waiters.orders.view") ||
      permissions.includes("billing.view") ||
      permissions.includes("tables.view");

    if (!canAccessRealtimeUpdates) {
      return next(
        new Error("You do not have permission to access real-time updates")
      );
    }

    socket.data.user = {
      userId: decoded.sub,
      membershipId: membership.id,
      restaurantId: membership.restaurantId,
      role: membership.role.name,
      permissions,
    };

    next();
  } catch (error) {
    console.error("Socket authentication failed:", error.message);
    next(new Error("Invalid or expired access token"));
  }
};

// Guest authentication is completely separate from staff authentication.

// Guest authentication is separate from staff authentication.
// A guest can connect using order tracking tokens, a QR/session pair,
// or both.
const authenticateGuestSocket = async (socket, next) => {
  try {
    const secret = process.env.GUEST_ORDER_TRACKING_SECRET;

    const trackingTokens = socket.handshake.auth?.trackingTokens || [];
    const qrToken = socket.handshake.auth?.qrToken;
    const sessionId = socket.handshake.auth?.sessionId;

    if (!Array.isArray(trackingTokens) || trackingTokens.length > 50) {
      return next(new Error("Invalid order tracking access"));
    }

    const uniqueTokens = [...new Set(trackingTokens)];

    if (
      uniqueTokens.some(
        (token) =>
          typeof token !== "string" ||
          token.length === 0 ||
          token.length > 2048,
      )
    ) {
      return next(new Error("Invalid order tracking access"));
    }

    const hasSessionCredentials = Boolean(qrToken && sessionId);

    if (Boolean(qrToken) !== Boolean(sessionId)) {
      return next(new Error("QR token and session ID are both required"));
    }

    if (uniqueTokens.length === 0 && !hasSessionCredentials) {
      return next(new Error("Guest socket credentials are required"));
    }

    // Validate existing order-tracking credentials.
    let verifiedOrders = [];

    if (uniqueTokens.length > 0) {
      if (!secret || secret.length < 32) {
        throw new Error("Guest tracking secret is not configured correctly");
      }

      verifiedOrders = await Promise.all(
        uniqueTokens.map(async (trackingToken) => {
          const decoded = jwt.verify(trackingToken, secret, {
            algorithms: ["HS256"],
            issuer: "restora-api",
            audience: "restora-guest-order-tracking",
          });

          if (
            typeof decoded !== "object" ||
            decoded.purpose !== "guest-order-tracking" ||
            !decoded.orderId ||
            !decoded.sessionId ||
            !decoded.restaurantId ||
            decoded.sub !== decoded.orderId
          ) {
            throw new Error("Invalid order tracking access");
          }

          const order = await prisma.order.findFirst({
            where: {
              id: decoded.orderId,
              sessionId: decoded.sessionId,
              restaurantId: decoded.restaurantId,
            },
            select: {
              id: true,
            },
          });

          if (!order) {
            throw new Error("Tracked order not found");
          }

          return order.id;
        }),
      );
    }

    socket.data.guestOrderIds = [...new Set(verifiedOrders)];

    // Validate QR token and exact table session.
    if (hasSessionCredentials) {
      if (
        typeof qrToken !== "string" ||
        !/^[a-f0-9]{64}$/i.test(qrToken) ||
        typeof sessionId !== "string"
      ) {
        return next(new Error("Invalid table session access"));
      }

      const qrTokenHash = crypto
        .createHash("sha256")
        .update(qrToken)
        .digest("hex");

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
          restaurantId: true,
        },
      });

      if (!table) {
        return next(new Error("Invalid table QR code"));
      }

      const session = await prisma.tableSession.findFirst({
        where: {
          id: sessionId,
          tableId: table.id,
          restaurantId: table.restaurantId,
        },
        select: {
          id: true,
          status: true,
        },
      });

      if (!session) {
        return next(new Error("Invalid table session access"));
      }

      socket.data.guestSession = {
        sessionId: session.id,
        status: session.status,
        restaurantId: table.restaurantId,
      };
    }

    next();
  } catch (error) {
    console.error("Guest socket authentication failed:", error.message);
    next(new Error("Invalid or expired guest socket access"));
  }
};

export const initializeSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (isAllowedOrigin(origin)) {
          return callback(null, true);
        }

        console.error(`Socket CORS blocked for origin: ${origin}`);

        return callback(
          new Error(`Socket CORS blocked for origin: ${origin}`)
        );
      },
      credentials: true,
      methods: ["GET", "POST"],
    },
  });

  // Existing staff namespace authentication.
  io.use(authenticateSocket);

  io.on("connection", (socket) => {
    const {
      restaurantId,
      userId,
      membershipId,
    } = socket.data.user;

    socket.join(`restaurant:${restaurantId}`);
    socket.join(`membership:${membershipId}`);

    console.log(
      `Socket connected: ${socket.id}, User: ${userId}, Restaurant: ${restaurantId}`
    );

    socket.on("disconnect", (reason) => {
      console.log(
        `Socket disconnected: ${socket.id}, Reason: ${reason}`
      );
    });
  });

  // Independent guest namespace.
  guestNamespace = io.of("/guest");

  guestNamespace.use(authenticateGuestSocket);

  guestNamespace.on("connection", async (socket) => {
  const orderIds = socket.data.guestOrderIds || [];
  const guestSession = socket.data.guestSession;

  orderIds.forEach((orderId) => {
    socket.join(`guest:order:${orderId}`);
  });

  if (guestSession?.sessionId) {
    const room = `guest:session:${guestSession.sessionId}`;

    socket.join(room);

    if (guestSession.restaurantId) {
      socket.join(`guest:restaurant:${guestSession.restaurantId}`);
    }

    // Recheck after joining the room. This avoids missing a closure
    // that happened between authentication and room subscription.
    const session = await prisma.tableSession.findUnique({
      where: {
        id: guestSession.sessionId,
      },
      select: {
        id: true,
        status: true,
        closedAt: true,
      },
    });

    if (!session || session.status === "CLOSED") {
      socket.emit("table-session:closed", {
        sessionId: guestSession.sessionId,
        closedAt: session?.closedAt || null,
      });
    }
  }

  console.log(
    `Guest socket connected: ${socket.id}, Tracked orders: ${orderIds.length}, Session: ${guestSession?.sessionId || "none"}`,
  );

  socket.on("disconnect", (reason) => {
    console.log(
      `Guest socket disconnected: ${socket.id}, Reason: ${reason}`,
    );
  });
});

  return io;
};

export const getIO = () => {
  if (!io) {
    throw new Error("Socket.IO has not been initialized");
  }

  return io;
};

export const emitEmployeeEmailVerified = ({ userId, emailVerifiedAt, restaurantIds }) => {
  if (!io || !userId || !Array.isArray(restaurantIds)) return;

  const payload = { userId, emailVerifiedAt };
  for (const restaurantId of new Set(restaurantIds)) {
    if (!restaurantId) continue;
    io.to(`restaurant:${restaurantId}`).emit("employee:email:verified", payload);
  }
};

export const emitRestaurantTableUpdated = ({ restaurantId, tableId, action }) => {
  if (!io || !restaurantId) return;

  io.to(`restaurant:${restaurantId}`).emit("table:updated", {
    tableId: tableId || null,
    action: action || "changed",
  });
};

export const emitGuestMenuItemAvailabilityUpdated = ({
  restaurantId,
  menuItemId,
  isAvailable,
}) => {
  if (!guestNamespace || !restaurantId || !menuItemId) return;

  guestNamespace
    .to(`guest:restaurant:${restaurantId}`)
    .emit("menu:item-availability-updated", { menuItemId, isAvailable });
};

// Emit only the guest-safe order timeline.
// Never send the complete kitchen/waiter order object to guests.
export const emitGuestOrderUpdate = (order) => {
  if (!io) {
    throw new Error("Socket.IO has not been initialized");
  }

  if (!order?.id) {
    throw new Error("A valid order is required for guest updates");
  }

  const guestPayload = {
    id: order.id,
    sessionId: order.sessionId,
    status: order.status,
    placedAt: order.placedAt,
    waiterConfirmedAt: order.waiterConfirmedAt,
    preparingAt: order.preparingAt,
    readyAt: order.readyAt,
    pickedUpAt: order.pickedUpAt,
    servedAt: order.servedAt,
    cancelledAt: order.cancelledAt,
    ...(Array.isArray(order.items) && { items: order.items.map((item) => ({
      id: item.id, itemName: item.itemName, variantName: item.variantName,
      quantity: item.quantity, course: item.course, categoryName: item.categoryName, status: item.status,
      preparingAt: item.preparingAt, readyAt: item.readyAt,
      pickedUpAt: item.pickedUpAt, servedAt: item.servedAt, cancelledAt: item.cancelledAt,
    })) }),
  };

  const namespace = io.of("/guest");

  namespace
    .to(`guest:order:${order.id}`)
    .emit("order:updated", guestPayload);

  if (order.sessionId) {
    namespace
      .to(`guest:session:${order.sessionId}`)
      .emit("order:updated", guestPayload);
  }
};


export const emitGuestTableSessionClosed = ({
  sessionId,
  closedAt,
}) => {
  if (!guestNamespace || !sessionId) return;

  guestNamespace
    .to(`guest:session:${sessionId}`)
    .emit("table-session:closed", {
      sessionId,
      closedAt: closedAt || null,
    });
};

export const emitGuestBillingStatusUpdated = ({ sessionId }) => {
  if (!guestNamespace || !sessionId) return;

  guestNamespace
    .to(`guest:session:${sessionId}`)
    .emit("billing:status:updated", { sessionId });
};
