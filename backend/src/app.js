import express from "express";
import cors from "cors";
import helmet from "helmet";
import prisma from "./config/prisma.js";
import cookieParser from "cookie-parser";
import { isAllowedOrigin } from "./config/cors.js";

import authRoutes from "./modules/auth/auth.routes.js";
import employeeRoutes from "./modules/employees/employee.routes.js";
import tableRoutes from "./modules/tables/table.routes.js";
import publicRoutes from "./modules/public/public.routes.js";
import categoryRoutes from "./modules/menu/categories/category.routes.js";
import itemRoutes from "./modules/menu/items/item.routes.js";
import menuImportRoutes from "./modules/menu-import/import.routes.js";
import orderRoutes from "./modules/orders/order.routes.js";
import kitchenRoutes from "./modules/kitchen/kitchen.routes.js";
import tableSessionRoutes from "./modules/table-sessions/table-session.routes.js";
import waiterRoutes from "./modules/waiters/waiter.routes.js";
import billRequestRoutes from "./modules/billing/bill-request.routes.js";
import restaurantRoutes from "./modules/restaurant/restaurant.routes.js";
import pushRoutes from "./modules/push/push.routes.js";
import subscriptionRoutes from "./modules/subscription/subscription.routes.js";
import platformAdminRoutes from "./modules/platform-admin/platform-admin.routes.js";

const app = express();

app.use(helmet());
app.use(
  cors({
    origin: (origin, callback) => {
      if (isAllowedOrigin(origin)) {
        return callback(null, true);
      }

      console.error(`API CORS blocked for origin: ${origin}. Check FRONTEND_URL and PLATFORM_ADMIN_FRONTEND_URL.`);
      return callback(new Error(`CORS blocked for origin: ${origin}`));
    },
    exposedHeaders: ["Server-Timing"],
    credentials: true,
  })
);
app.use(express.json());
app.use(cookieParser());

app.get("/api/v1/health", async (req, res) => {
    try {
        await prisma.$queryRaw`SELECT 1`;

        res.status(200).json({
            success: true,
            message: "Restaurant API is running",
            database: "connected"
        });
    } catch (error) {
        console.error("Database health check failed:", error);

        res.status(503).json({
            success: false,
            message: "Restaurant API is running, but database is unavailable",
            database: "disconnected"
        });
    }
});

app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/employees", employeeRoutes);
app.use("/api/v1/tables", tableRoutes);
app.use("/api/v1/public", publicRoutes);
app.use("/api/v1/menu/categories", categoryRoutes);
app.use("/api/v1/menu/items", itemRoutes);
app.use("/api/v1/menu/imports", menuImportRoutes);
app.use("/api/v1/orders", orderRoutes);
app.use("/api/v1/kitchen", kitchenRoutes);
app.use("/api/v1/table-sessions", tableSessionRoutes);
app.use("/api/v1/waiters", waiterRoutes);
app.use("/api/v1/billing", billRequestRoutes);
app.use("/api/v1/restaurant", restaurantRoutes);
app.use("/api/v1/push", pushRoutes);
app.use("/api/v1/subscription", subscriptionRoutes);
app.use("/api/v1/platform-admin", platformAdminRoutes);

export default app;
