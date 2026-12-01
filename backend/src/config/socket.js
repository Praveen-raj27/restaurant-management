
import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import prisma from "./prisma.js";

const allowedOrigins = [
  "http://localhost:5173",
  "http://192.168.1.24:5173",
  ...(process.env.FRONTEND_URL || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
];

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
      permissions.includes("kitchen.view") ||
      permissions.includes("waiters.orders.view") ||
      permissions.includes("billing.view");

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
const authenticateGuestSocket = async (socket, next) => {
  try {
    const secret = process.env.GUEST_ORDER_TRACKING_SECRET;

    if (!secret || secret.length < 32) {
      throw new Error("Guest tracking secret is not configured correctly");
    }

    const trackingTokens = socket.handshake.auth?.trackingTokens;

    if (
      !Array.isArray(trackingTokens) ||
      trackingTokens.length === 0 ||
      trackingTokens.length > 50
    ) {
      return next(new Error("Valid order tracking tokens are required"));
    }

    const uniqueTokens = [...new Set(trackingTokens)];

    if (
      uniqueTokens.some(
        (token) =>
          typeof token !== "string" ||
          token.length === 0 ||
          token.length > 2048
      )
    ) {
      return next(new Error("Invalid order tracking access"));
    }

    const verifiedOrders = await Promise.all(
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
      })
    );

    socket.data.guestOrderIds = [...new Set(verifiedOrders)];

    next();
  } catch (error) {
    console.error("Guest socket authentication failed:", error.message);
    next(new Error("Invalid or expired order tracking access"));
  }
};

export const initializeSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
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

  guestNamespace.on("connection", (socket) => {
    const orderIds = socket.data.guestOrderIds || [];

    // A guest can join only rooms authorized by their tracking tokens.
    orderIds.forEach((orderId) => {
      socket.join(`guest:order:${orderId}`);
    });

    console.log(
      `Guest socket connected: ${socket.id}, Tracked orders: ${orderIds.length}`
    );

    socket.on("disconnect", (reason) => {
      console.log(
        `Guest socket disconnected: ${socket.id}, Reason: ${reason}`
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
    status: order.status,
    placedAt: order.placedAt,
    preparingAt: order.preparingAt,
    readyAt: order.readyAt,
    pickedUpAt: order.pickedUpAt,
    servedAt: order.servedAt,
    cancelledAt: order.cancelledAt,
  };

  io.of("/guest")
    .to(`guest:order:${order.id}`)
    .emit("order:updated", guestPayload);
};
