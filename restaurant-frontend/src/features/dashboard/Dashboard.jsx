
import { useCallback, useEffect, useState } from "react";
import { useSelector } from "react-redux";

import {
  IndianRupee,
  ShoppingBag,
  Armchair,
  Users,
} from "lucide-react";

import { getRestaurantSocket } from "../../services/socket";

import StatCard from "./components/StatCard";
import RevenueChart from "./components/RevenueChart";
import RecentOrders from "./components/RecentOrders";
import TableOccupancy from "./components/TableOccupancy";
import PopularMenuItems from "./components/PopularMenuItems";

import tableService from "../tables/tableService";
import employeeService from "../employees/employeeService";
import orderService from "../orders/orderService";
import billingService from "../billing/billingService";
import SubscriptionTrialCard from "../billing/SubscriptionTrialCard";

import "./Dashboard.css";

function Dashboard() {
  const role = useSelector(
    (state) => state.auth.membership?.role?.name
  );

  const accessToken = useSelector(
    (state) => state.auth.accessToken
  );

  const canViewManagementDashboard = [
    "OWNER",
    "MANAGER",
  ].includes(role);

  const canViewTables = [
    "OWNER",
    "MANAGER",
    "WAITER",
  ].includes(role);

  const canViewEmployees = [
    "OWNER",
    "MANAGER",
  ].includes(role);

  const canViewOrders = [
    "OWNER",
    "MANAGER",
    "KITCHEN_STAFF",
    "WAITER",
    "CASHIER",
  ].includes(role);

  const [activeTab, setActiveTab] = useState("overview");

  // Table states
  const [tables, setTables] = useState([]);
  const [tablesLoading, setTablesLoading] = useState(true);
  const [tablesError, setTablesError] = useState("");

  // Employee states
  const [activeEmployees, setActiveEmployees] = useState(0);
  const [employeesLoading, setEmployeesLoading] = useState(true);
  const [employeesError, setEmployeesError] = useState("");

  // Order states
  const [totalOrders, setTotalOrders] = useState(0);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [ordersError, setOrdersError] = useState("");

  // Revenue states
  const [todayRevenue, setTodayRevenue] = useState(0);
  const [revenueChangePercentage, setRevenueChangePercentage] =
    useState(null);
  const [revenueLoading, setRevenueLoading] = useState(true);
  const [revenueError, setRevenueError] = useState("");

  const tabs = [
    { id: "overview", label: "Overview" },
    ...(canViewManagementDashboard
      ? [{ id: "analytics", label: "Analytics" }]
      : []),
    ...(canViewTables
      ? [{ id: "occupancy", label: "Table Occupancy" }]
      : []),
  ];

  // Initial table fetch
  const fetchTables = useCallback(async () => {
    if (!canViewTables) return;

    try {
      setTablesError("");

      const response = await tableService.getTables({
        page: 1,
        limit: 100,
        isActive: true,
      });

      setTables(Array.isArray(response.data) ? response.data : []);
    } catch (error) {
      setTablesError(
        error.response?.data?.message ||
          "Unable to load table information."
      );
    } finally {
      setTablesLoading(false);
    }
  }, [canViewTables]);

  // Initial employee fetch
  const fetchActiveEmployees = useCallback(async () => {
    if (!canViewEmployees) return;

    try {
      setEmployeesError("");

      const response = await employeeService.getEmployees({
        page: 1,
        limit: 1,
        status: "ACTIVE",
      });

      setActiveEmployees(response.pagination.total);
    } catch (error) {
      setEmployeesError(
        error.response?.data?.message ||
          "Unable to load employee information."
      );
    } finally {
      setEmployeesLoading(false);
    }
  }, [canViewEmployees]);

  // Initial order count fetch
  const fetchTotalOrders = useCallback(async () => {
    if (!canViewOrders) return;

    try {
      setOrdersError("");

      const response = await orderService.getOrderCount();

      setTotalOrders(response.data.totalOrders);
    } catch (error) {
      setOrdersError(
        error.response?.data?.message ||
          "Unable to load order information."
      );
    } finally {
      setOrdersLoading(false);
    }
  }, [canViewOrders]);

  // Fetch today's revenue
  const fetchTodayRevenue = useCallback(async () => {
    if (!canViewManagementDashboard) return;

    try {
      setRevenueError("");

      const response = await billingService.getTodayRevenue();

      setTodayRevenue(response.data.todayRevenue);
      setRevenueChangePercentage(response.data.changePercentage);
    } catch (error) {
      setRevenueError(
        error.response?.data?.message ||
          "Unable to load revenue information."
      );
    } finally {
      setRevenueLoading(false);
    }
  }, [canViewManagementDashboard]);

  // Fetch initial dashboard data.
  useEffect(() => {
    if (canViewTables) {
      fetchTables();
    } else {
      setTablesLoading(false);
    }

    if (canViewEmployees) {
      fetchActiveEmployees();
    } else {
      setEmployeesLoading(false);
    }

    if (canViewOrders) {
      fetchTotalOrders();
    } else {
      setOrdersLoading(false);
    }

    if (canViewManagementDashboard) {
      fetchTodayRevenue();
    } else {
      setRevenueLoading(false);
    }
  }, [
    fetchTables,
    fetchActiveEmployees,
    fetchTotalOrders,
    fetchTodayRevenue,
    canViewTables,
    canViewEmployees,
    canViewOrders,
    canViewManagementDashboard,
  ]);

  // Shared Socket.IO connection for real-time order updates.
  useEffect(() => {
    if (!accessToken || !canViewOrders) return;

    const socket = getRestaurantSocket(accessToken);

    if (!socket) return;

    const handleNewOrder = (newOrder) => {
      console.log("Dashboard received new order:", newOrder);

      setTotalOrders((current) => current + 1);
      setOrdersError("");
    };

    socket.on("order:new", handleNewOrder);

    return () => {
      socket.off("order:new", handleNewOrder);
    };
  }, [accessToken, canViewOrders]);

  // Refresh revenue when a payment is confirmed or socket reconnects.
  useEffect(() => {
    if (!accessToken || !canViewManagementDashboard) return;

    const socket = getRestaurantSocket(accessToken);

    if (!socket) return;

    const handlePaymentConfirmed = () => {
      fetchTodayRevenue();
    };

    const handleSocketReconnect = () => {
      fetchTodayRevenue();
    };

    socket.on(
      "billing:payment:confirmed",
      handlePaymentConfirmed
    );

    socket.on("connect", handleSocketReconnect);

    return () => {
      socket.off(
        "billing:payment:confirmed",
        handlePaymentConfirmed
      );

      socket.off("connect", handleSocketReconnect);
    };
  }, [
    accessToken,
    canViewManagementDashboard,
    fetchTodayRevenue,
  ]);

  // Calculate table occupancy
  const occupiedCount = tables.filter(
    (table) => table.status === "OCCUPIED"
  ).length;

  const totalTables = tables.length;

  const occupancyPercentage =
    totalTables > 0
      ? Math.round((occupiedCount / totalTables) * 100)
      : 0;

  const formatCurrency = (amount) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 2,
    }).format(Number(amount || 0));

  const revenueChange =
    revenueChangePercentage === null
      ? "--"
      : `${revenueChangePercentage > 0 ? "+" : ""}${revenueChangePercentage}%`;

  const managementStats = [
    {
      title: "Today's Revenue",
      value: revenueLoading
        ? "Loading..."
        : revenueError
          ? "--"
          : formatCurrency(todayRevenue),
      change: revenueLoading
        ? "--"
        : revenueError
          ? "--"
          : revenueChange,
      trend:
        revenueChangePercentage === null ||
        revenueChangePercentage >= 0
          ? "up"
          : "down",
      icon: IndianRupee,
      description: revenueError
        ? "Unable to load revenue"
        : revenueChangePercentage === null
          ? "No comparison with yesterday"
          : "vs yesterday",
    },
    {
      title: "Total Orders",
      value: ordersLoading
        ? "Loading..."
        : ordersError
          ? "--"
          : totalOrders.toLocaleString("en-IN"),
      change: ordersLoading
        ? "--"
        : ordersError
          ? "--"
          : "Live",
      trend: "up",
      icon: ShoppingBag,
      description: ordersError
        ? "Unable to load orders"
        : "All-time orders",
    },
    {
      title: "Occupied Tables",
      value: tablesLoading
        ? "Loading..."
        : tablesError
          ? "--"
          : `${occupiedCount} / ${totalTables}`,
      change: tablesLoading
        ? "--"
        : tablesError
          ? "--"
          : `${occupancyPercentage}%`,
      trend: "up",
      icon: Armchair,
      description: tablesError
        ? "Unable to load tables"
        : "Current occupancy",
    },
    {
      title: "Active Employees",
      value: employeesLoading
        ? "Loading..."
        : employeesError
          ? "--"
          : activeEmployees,
      change: employeesLoading
        ? "--"
        : employeesError
          ? "--"
          : "Live",
      trend: "up",
      icon: Users,
      description: employeesError
        ? "Unable to load employees"
        : "Active team members",
    },
  ];

  const waiterStats = [
    {
      title: "Occupied Tables",
      value: tablesLoading
        ? "Loading..."
        : tablesError
          ? "--"
          : `${occupiedCount} / ${totalTables}`,
      change: tablesLoading
        ? "--"
        : tablesError
          ? "--"
          : `${occupancyPercentage}%`,
      trend: "up",
      icon: Armchair,
      description: tablesError
        ? "Unable to load tables"
        : "Current occupancy",
    },
  ];

  const stats = canViewManagementDashboard
    ? managementStats
    : role === "WAITER"
      ? waiterStats
      : [];

  const pageTitle = {
    overview: "Dashboard Overview",
    analytics: "Restaurant Analytics",
    occupancy: "Table Occupancy",
  };

  const pageDescription = {
    overview: "Here's what's happening at your restaurant today.",
    analytics: "Track revenue and understand your restaurant performance.",
    occupancy: "Monitor table availability across your restaurant.",
  };

  return (
    <div className="dashboard">
      <div className="dashboard-header">
        <div className="page-heading">
          <h1>{pageTitle[activeTab]}</h1>
          <p>{pageDescription[activeTab]}</p>
        </div>
      </div>

      {tabs.length > 1 && (
        <div
          className="dashboard-tabs"
          role="tablist"
          aria-label="Dashboard sections"
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              className={`dashboard-tab ${
                activeTab === tab.id ? "active" : ""
              }`}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      <div className="dashboard-tab-content">
        {activeTab === "overview" && (
          <>
            {role === "OWNER" && <SubscriptionTrialCard />}
            {stats.length > 0 ? (
              <div className="stats-grid">
                {stats.map((stat) => (
                  <StatCard key={stat.title} {...stat} />
                ))}
              </div>
            ) : (
              <div className="dashboard-placeholder">
                <h2>Your workspace is being prepared</h2>
                <p>
                  Relevant dashboard information and tools
                  will appear here as your role modules become available.
                </p>
              </div>
            )}

            {canViewManagementDashboard && <RecentOrders />}
          </>
        )}

        {activeTab === "analytics" &&
          canViewManagementDashboard && (
            <div className="analytics-content">
              <RevenueChart />
              <PopularMenuItems />
            </div>
          )}

        {activeTab === "occupancy" && canViewTables && (
          <TableOccupancy
            tables={tables}
            loading={tablesLoading}
            error={tablesError}
            onRetry={fetchTables}
          />
        )}
      </div>
    </div>
  );
}

export default Dashboard;
