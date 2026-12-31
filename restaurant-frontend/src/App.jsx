
import { lazy, Suspense, useEffect, useRef } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Navigate, Route, Routes, useNavigate } from "react-router-dom";

import ProtectedRoute from "./components/common/ProtectedRoute";

import { refreshAuthSession } from "./services/api";

import {
  setInitializing,
} from "./features/auth/authSlice";

import AppLayout from "./components/layout/AppLayout";

const Login = lazy(() => import("./features/auth/Login"));
const Register = lazy(() => import("./features/auth/Register"));
const VerifyEmail = lazy(() => import("./features/auth/VerifyEmail"));
const Dashboard = lazy(() => import("./features/dashboard/Dashboard"));
const Employees = lazy(() => import("./features/employees/Employees"));
const Tables = lazy(() => import("./features/tables/Tables"));
const Categories = lazy(() => import("./features/menu/categories/Categories"));
const Items = lazy(() => import("./features/menu/items/Items"));
const MenuImport = lazy(() => import("./features/menu/import/MenuImport"));
const Kitchen = lazy(() => import("./features/kitchen/Kitchen"));
const GuestMenu = lazy(() => import("./features/guest/GuestMenu"));
const Waiters = lazy(() => import("./features/waiters/Waiters"));
const WaiterOrders = lazy(() => import("./features/waiters/WaiterOrders"));
const Cashier = lazy(() => import("./features/billing/Cashier"));
const RestaurantSettings = lazy(() =>
  import("./features/restaurant/RestaurantSettings"),
);
const PlatformAdminPortal = lazy(() =>
  import("./features/platform-admin/PlatformAdminPortal"),
);

const renderPage = (Page) => (
  <Suspense
    fallback={
      <div className="app-loading app-loading--page">
        <span className="app-spinner app-spinner-lg" />
        <span>Loading page...</span>
      </div>
    }
  >
    <Page />
  </Suspense>
);

// Prevent duplicate refresh calls during React StrictMode checks
let sessionInitializationPromise = null;

const MANAGEMENT_ROLES = ["OWNER", "MANAGER"];
const TABLE_ROLES = ["OWNER", "MANAGER", "WAITER"];
const KITCHEN_ROLES = ["OWNER", "MANAGER", "KITCHEN_STAFF"];
const WAITER_ROLES = ["WAITER"];
const OWNER_ROLES = ["OWNER"];

const DASHBOARD_ROLES = [
  "OWNER",
  "MANAGER",
  "WAITER",
  "KITCHEN_STAFF",
  "CASHIER",
];

const CASHIER_ROLES = ["OWNER", "MANAGER", "CASHIER"];

function RestaurantApp() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const accessToken = useSelector((state) => state.auth.accessToken);
  const lastProactiveRefreshAt = useRef(0);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return undefined;
    const handleNotificationOpen = (event) => {
      const { type, path } = event.data || {};
      if (type === "RESTORA_NOTIFICATION_OPEN" &&
          ["/waiter/orders", "/kitchen", "/cashier", "/dashboard"].includes(path)) {
        navigate(path);
      }
    };
    navigator.serviceWorker.addEventListener("message", handleNotificationOpen);
    return () => navigator.serviceWorker.removeEventListener("message", handleNotificationOpen);
  }, [navigate]);

  useEffect(() => {
    if (!sessionInitializationPromise) {
      sessionInitializationPromise = refreshAuthSession()
        .catch((error) => {
          if (!error.response) {
            console.warn("Unable to restore the session while the server is unavailable.");
          }
        })
        .finally(() => {
          dispatch(setInitializing(false));
        });
    }
  }, [dispatch]);

  // Renew a staff session when returning to a long-running tab.
  useEffect(() => {
    if (!accessToken) return undefined;

    lastProactiveRefreshAt.current = Date.now();
    let isRefreshing = false;
    const refreshSession = async () => {
      if (
        isRefreshing ||
        Date.now() - lastProactiveRefreshAt.current < 60 * 1000
      ) return;
      isRefreshing = true;
      try {
        await refreshAuthSession();
        lastProactiveRefreshAt.current = Date.now();
      } catch (error) {
        if (!error.response) {
          console.warn("Session refresh will retry after a network error.");
        } else if (![401, 403].includes(error.response.status)) {
          console.warn("Session refresh failed; the session remains active.");
        }
      } finally {
        isRefreshing = false;
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") refreshSession();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", refreshSession);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", refreshSession);
    };
  }, [accessToken]);

  return (
    <Routes>
      {/* Public routes */}
      <Route path="/login" element={renderPage(Login)} />
      <Route path="/register" element={renderPage(Register)} />
      <Route path="/verify-email" element={renderPage(VerifyEmail)} />
      <Route path="/menu" element={renderPage(GuestMenu)} />

      {/* Authentication protection */}
      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          {/* Dashboard access */}
          <Route element={<ProtectedRoute allowedRoles={DASHBOARD_ROLES} />}>
            <Route path="/dashboard" element={renderPage(Dashboard)} />
          </Route>

          {/* OWNER and MANAGER only */}
          <Route element={<ProtectedRoute allowedRoles={MANAGEMENT_ROLES} />}>
            <Route path="/employees" element={renderPage(Employees)} />
            <Route path="/waiters" element={renderPage(Waiters)} />
            <Route path="/menu/categories" element={renderPage(Categories)} />
            <Route path="/menu/items" element={renderPage(Items)} />
            <Route path="/menu/import" element={renderPage(MenuImport)} />
          </Route>

          {/* OWNER only */}
          <Route element={<ProtectedRoute allowedRoles={OWNER_ROLES} />}>
            <Route
              path="/settings"
              element={renderPage(RestaurantSettings)}
            />
          </Route>

          {/* OWNER, MANAGER and WAITER */}
          <Route element={<ProtectedRoute allowedRoles={TABLE_ROLES} />}>
            <Route path="/tables" element={renderPage(Tables)} />
          </Route>

          {/* OWNER, MANAGER and KITCHEN_STAFF */}
          <Route element={<ProtectedRoute allowedRoles={KITCHEN_ROLES} />}>
            <Route path="/kitchen" element={renderPage(Kitchen)} />
          </Route>

          {/* WAITER only */}
          <Route element={<ProtectedRoute allowedRoles={WAITER_ROLES} />}>
            <Route path="/waiter/orders" element={renderPage(WaiterOrders)} />
          </Route>

          {/* OWNER, MANAGER and CASHIER */}
          <Route element={<ProtectedRoute allowedRoles={CASHIER_ROLES} />}>
            <Route path="/cashier" element={renderPage(Cashier)} />
          </Route>
        </Route>
      </Route>

      {/* Default route */}
      <Route path="/" element={<Navigate to="/login" replace />} />

      {/* Unknown routes */}
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}

function App() {
  if (window.location.hostname === "admin.restora.co.in") {
    return renderPage(PlatformAdminPortal);
  }

  return <RestaurantApp />;
}

export default App;
