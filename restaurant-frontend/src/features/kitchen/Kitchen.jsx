
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";

import {
  RefreshCw,
  Clock,
  ChefHat,
  CheckCircle2,
  AlertCircle,
  LoaderCircle,
  Wifi,
  WifiOff,
  ChevronDown,
  ChevronUp,
  ClipboardList,
} from "lucide-react";

import { getRestaurantSocket } from "../../services/socket";

import kitchenService from "./kitchenService";
import "./Kitchen.css";

function Kitchen() {
  const accessToken = useSelector(
    (state) => state.auth.accessToken
  );

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatingId, setUpdatingId] = useState(null);
  const [collapsedSessions, setCollapsedSessions] = useState(
    () => new Set()
  );
  const [error, setError] = useState("");
  const [socketConnected, setSocketConnected] = useState(false);

  const fetchOrders = useCallback(async (showLoader = false) => {
    try {
      if (showLoader) {
        setRefreshing(true);
      }

      const response = await kitchenService.getKitchenOrders();

      setOrders(response.data || []);
      setError("");
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Unable to retrieve kitchen orders."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Shared Socket.IO connection.
  useEffect(() => {
    if (!accessToken) {
      setLoading(false);
      setSocketConnected(false);
      return;
    }

    const socket = getRestaurantSocket(accessToken);

    if (!socket) return;

    const handleConnect = () => {
      console.log("Kitchen socket connected");

      setSocketConnected(true);
      fetchOrders();
    };

    const handleDisconnect = () => {
      console.log("Kitchen socket disconnected");
      setSocketConnected(false);
    };

    const handleConnectError = (err) => {
      console.error(
        "Kitchen socket connection error:",
        err.message
      );

      setSocketConnected(false);
    };

    const handleNewOrder = (newOrder) => {
      console.log("New kitchen order received:", newOrder);

      setOrders((currentOrders) => {
        const alreadyExists = currentOrders.some(
          (order) => order.id === newOrder.id
        );

        if (alreadyExists) {
          return currentOrders;
        }

        return [newOrder, ...currentOrders];
      });

      setError("");
    };

    const handleOrderUpdated = (updatedOrder) => {
      setOrders((currentOrders) =>
        currentOrders.map((order) =>
          order.id === updatedOrder.id
            ? updatedOrder
            : order
        )
      );
    };

    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDisconnect);
    socket.on("connect_error", handleConnectError);

    socket.on("order:new", handleNewOrder);
    socket.on("order:updated", handleOrderUpdated);

    if (socket.connected) {
      handleConnect();
    }

    return () => {
      socket.off("connect", handleConnect);
      socket.off("disconnect", handleDisconnect);
      socket.off("connect_error", handleConnectError);

      socket.off("order:new", handleNewOrder);
      socket.off("order:updated", handleOrderUpdated);

      // Do not disconnect the shared socket here.
    };
  }, [accessToken, fetchOrders]);

  const handleStatusUpdate = async (orderId, status) => {
    try {
      setUpdatingId(orderId);
      setError("");

      await kitchenService.updateKitchenOrderStatus(
        orderId,
        status
      );

      await fetchOrders();
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Unable to update order status."
      );
    } finally {
      setUpdatingId(null);
    }
  };

  const toggleSession = (sessionKey) => {
    setCollapsedSessions((current) => {
      const next = new Set(current);

      if (next.has(sessionKey)) {
        next.delete(sessionKey);
      } else {
        next.add(sessionKey);
      }

      return next;
    });
  };

  const getNextAction = (status) => {
    if (status === "PLACED") {
      return {
        label: "Start Preparing",
        nextStatus: "PREPARING",
        icon: ChefHat,
      };
    }

    if (status === "PREPARING") {
      return {
        label: "Mark Ready",
        nextStatus: "READY",
        icon: CheckCircle2,
      };
    }

    return null;
  };

  const formatTime = (date) => {
    if (!date) return "—";

    return new Date(date).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const getElapsedTime = (date) => {
    if (!date) return "—";

    const minutes = Math.max(
      0,
      Math.floor(
        (Date.now() - new Date(date).getTime()) / 60000
      )
    );

    return `${minutes} min ago`;
  };

  // Group orders by table session.
  // Orders without a session ID remain separate.
  const sessionGroups = useMemo(() => {
    const groups = new Map();

    orders.forEach((order) => {
      const sessionKey = order.sessionId
        ? `session-${order.sessionId}`
        : `order-${order.id}`;

      if (!groups.has(sessionKey)) {
        groups.set(sessionKey, {
          key: sessionKey,
          sessionId: order.sessionId || null,
          tableNumber: order.table?.tableNumber ?? "—",
          orders: [],
        });
      }

      groups.get(sessionKey).orders.push(order);
    });

    return Array.from(groups.values()).sort((a, b) => {
      const aTime = Math.min(
        ...a.orders.map((order) =>
          new Date(order.placedAt || 0).getTime()
        )
      );

      const bTime = Math.min(
        ...b.orders.map((order) =>
          new Date(order.placedAt || 0).getTime()
        )
      );

      return aTime - bTime;
    });
  }, [orders]);

  const placedCount = orders.filter(
    (order) => order.status === "PLACED"
  ).length;

  const preparingCount = orders.filter(
    (order) => order.status === "PREPARING"
  ).length;

  const readyCount = orders.filter(
    (order) => order.status === "READY"
  ).length;

  const renderOrder = (order) => {
    const action = getNextAction(order.status);
    const ActionIcon = action?.icon;

    return (
      <article
        className={`kitchen-order-card status-${order.status.toLowerCase()}`}
        key={order.id}
      >
        <div className="kitchen-order-header">
          <div>
            <span className="kitchen-order-label">
              ORDER
            </span>

            <h3>
              #{order.id.slice(0, 8).toUpperCase()}
            </h3>
          </div>

          <span
            className={`kitchen-status status-${order.status.toLowerCase()}`}
          >
            {order.status.replace("_", " ")}
          </span>
        </div>

        <div className="kitchen-order-meta">
          <div>
            <span>Placed at</span>
            <strong>{formatTime(order.placedAt)}</strong>
          </div>

          <div>
            <span>Waiting</span>
            <strong>{getElapsedTime(order.placedAt)}</strong>
          </div>
        </div>

        <div className="kitchen-order-items">
          <h4>Order Items</h4>

          {(order.items || []).map((item) => (
            <div
              className="kitchen-order-item"
              key={item.id}
            >
              <div className="kitchen-item-info">
                <strong>{item.itemName}</strong>

                {item.variantName && (
                  <span>{item.variantName}</span>
                )}

                {item.notes && (
                  <p>Note: {item.notes}</p>
                )}
              </div>

              <strong className="kitchen-item-quantity">
                × {item.quantity}
              </strong>
            </div>
          ))}
        </div>

        {order.notes && (
          <div className="kitchen-order-notes">
            <strong>Order instructions</strong>
            <p>{order.notes}</p>
          </div>
        )}

        {action && (
          <button
            className={`kitchen-action-button action-${action.nextStatus.toLowerCase()}`}
            onClick={() =>
              handleStatusUpdate(order.id, action.nextStatus)
            }
            disabled={updatingId === order.id}
          >
            {updatingId === order.id ? (
              <LoaderCircle className="spin" size={17} />
            ) : (
              <ActionIcon size={17} />
            )}

            {updatingId === order.id
              ? "Updating..."
              : action.label}
          </button>
        )}

        {order.status === "READY" && (
          <div className="kitchen-ready-message">
            <CheckCircle2 size={17} />
            Ready for waiter pickup
          </div>
        )}

        <div className="kitchen-order-footer">
          <Clock size={14} />
          <span>Real-time order updates enabled</span>
        </div>
      </article>
    );
  };

  if (loading) {
    return (
      <div className="kitchen-loading">
        <LoaderCircle className="spin" size={28} />
        <p>Loading kitchen orders...</p>
      </div>
    );
  }

  return (
    <div className="page-container kitchen-page">
      <div className="page-header kitchen-header">
        <div>
          <h1>Kitchen Display</h1>
          <p>Manage incoming orders and preparation status.</p>
        </div>

        <div className="kitchen-header-actions">
          <div
            className={`kitchen-connection-status ${
              socketConnected ? "connected" : "disconnected"
            }`}
          >
            {socketConnected ? (
              <Wifi size={16} />
            ) : (
              <WifiOff size={16} />
            )}

            <span>
              {socketConnected ? "Live" : "Reconnecting..."}
            </span>
          </div>

          <button
            className="kitchen-refresh-button"
            onClick={() => fetchOrders(true)}
            disabled={refreshing}
          >
            <RefreshCw
              size={16}
              className={refreshing ? "spin" : ""}
            />
            Refresh
          </button>
        </div>
      </div>

      <div className="kitchen-summary">
        <div className="kitchen-summary-card">
          <span>New Orders</span>
          <strong>{placedCount}</strong>
        </div>

        <div className="kitchen-summary-card">
          <span>Preparing</span>
          <strong>{preparingCount}</strong>
        </div>

        <div className="kitchen-summary-card">
          <span>Ready</span>
          <strong>{readyCount}</strong>
        </div>
      </div>

      {error && (
        <div className="kitchen-error">
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {orders.length === 0 ? (
        <div className="kitchen-empty content-card">
          <ChefHat size={42} />
          <h3>No active orders</h3>
          <p>New orders will appear here automatically.</p>
        </div>
      ) : (
        <div className="kitchen-session-list">
          {sessionGroups.map((group) => {
            const isCollapsed = collapsedSessions.has(group.key);

            const groupPlacedCount = group.orders.filter(
              (order) => order.status === "PLACED"
            ).length;

            const groupPreparingCount = group.orders.filter(
              (order) => order.status === "PREPARING"
            ).length;

            const groupReadyCount = group.orders.filter(
              (order) => order.status === "READY"
            ).length;

            const oldestOrder = group.orders.reduce(
              (oldest, order) =>
                new Date(order.placedAt || 0) <
                new Date(oldest.placedAt || 0)
                  ? order
                  : oldest,
              group.orders[0]
            );

            return (
              <section
                className="kitchen-session-group"
                key={group.key}
              >
                <button
                  type="button"
                  className="kitchen-session-header"
                  onClick={() => toggleSession(group.key)}
                  aria-expanded={!isCollapsed}
                >
                  <div className="kitchen-session-heading">
                    <div className="kitchen-session-icon">
                      <ClipboardList size={21} />
                    </div>

                    <div>
                      <span className="kitchen-order-label">
                        TABLE
                      </span>

                      <h2>{group.tableNumber}</h2>

                      <p>
                        {group.orders.length}{" "}
                        {group.orders.length === 1
                          ? "order"
                          : "orders"}{" "}
                        · Oldest order{" "}
                        {getElapsedTime(oldestOrder.placedAt)}
                      </p>
                    </div>
                  </div>

                  <div className="kitchen-session-right">
                    <div className="kitchen-session-counts">
                      {groupPlacedCount > 0 && (
                        <span className="session-count count-placed">
                          {groupPlacedCount} New
                        </span>
                      )}

                      {groupPreparingCount > 0 && (
                        <span className="session-count count-preparing">
                          {groupPreparingCount} Preparing
                        </span>
                      )}

                      {groupReadyCount > 0 && (
                        <span className="session-count count-ready">
                          {groupReadyCount} Ready
                        </span>
                      )}
                    </div>

                    <span className="kitchen-session-toggle">
                      {isCollapsed ? (
                        <ChevronDown size={21} />
                      ) : (
                        <ChevronUp size={21} />
                      )}
                    </span>
                  </div>
                </button>

                {!isCollapsed && (
                  <div className="kitchen-session-orders">
                    {group.orders.map(renderOrder)}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default Kitchen;
