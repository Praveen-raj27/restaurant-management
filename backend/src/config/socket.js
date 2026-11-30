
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

  return io;
};

export const getIO = () => {
  if (!io) {
    throw new Error("Socket.IO has not been initialized");
  }

  return io;
};
