
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";

import {
  RefreshCw,
  Clock,
  ChefHat,
  CheckCircle2,
  AlertCircle,
  Wifi,
  WifiOff,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  CheckSquare,
  X,
} from "lucide-react";

import { getRestaurantSocket } from "../../services/socket";

import kitchenService from "./kitchenService";
import "./Kitchen.css";

const isKitchenOrderVisible = (order) =>
  ["PLACED", "PREPARING", "READY"].includes(order?.status) &&
  (order?.source === "STAFF" ||
    ["PREPARING", "READY"].includes(order?.status) ||
    Boolean(order?.waiterConfirmedAt));

const getKitchenBulkEligibleIds = (orders) => {
  const groups = new Map();

  orders.forEach((order) => {
    const tableKey = order.table?.id ||
      (order.table?.tableNumber != null ? `table-${order.table.tableNumber}` : null);
    if (!tableKey || !["PLACED", "PREPARING"].includes(order.status)) return;

    const key = `${tableKey}:${order.status}`;
    const ids = groups.get(key) || [];
    ids.push(order.id);
    groups.set(key, ids);
  });

  return new Set(
    [...groups.values()].filter((ids) => ids.length >= 2).flat()
  );
};

function Kitchen() {
  const accessToken = useSelector(
    (state) => state.auth.accessToken
  );

  const [orders, setOrders] = useState([]);
  const ordersRef = useRef([]);
  const newOrderTimeoutsRef = useRef(new Map());
  const [newOrderIds, setNewOrderIds] = useState(() => new Set());
  const [priorityNewOrderIds, setPriorityNewOrderIds] = useState(() => new Set());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatingId, setUpdatingId] = useState(null);
  const [bulkUpdating, setBulkUpdating] = useState(false);

  const [selection, setSelection] = useState({
    status: null,
    ids: new Set(),
  });

  const [collapsedSessions, setCollapsedSessions] = useState(
    () => new Set()
  );

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [socketConnected, setSocketConnected] = useState(false);

  useEffect(() => {
    if (!notice) return undefined;
    const timeoutId = setTimeout(() => setNotice(""), 6000);
    return () => clearTimeout(timeoutId);
  }, [notice]);

  const fetchOrders = useCallback(async (showLoader = false) => {
    try {
      if (showLoader) {
        setRefreshing(true);
      }

      const response = await kitchenService.getKitchenOrders();

      const nextOrders = response.data || [];
      ordersRef.current = nextOrders;
      setOrders(nextOrders);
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

  useEffect(() => () => {
    newOrderTimeoutsRef.current.forEach((timeoutId) => clearTimeout(timeoutId));
    newOrderTimeoutsRef.current.clear();
  }, []);

  useEffect(() => {
    ordersRef.current = orders;
  }, [orders]);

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

      if (!isKitchenOrderVisible(newOrder)) return;

      if (ordersRef.current.some((order) => order.id === newOrder.id)) return;

      const tableId = newOrder.table?.id || newOrder.tableId;
      const tableNumber = newOrder.table?.tableNumber;
      const sameTableAlreadyHasOrder = ordersRef.current.some((order) =>
        (tableId && (order.table?.id || order.tableId) === tableId) ||
        (!tableId && tableNumber != null && order.table?.tableNumber === tableNumber)
      );

      // Keep a table's existing tickets ahead of later arrivals. Different
      // table groups can still be promoted by the priority sort below.
      ordersRef.current = [...ordersRef.current, newOrder];
      setOrders(ordersRef.current);
      setNewOrderIds((current) => new Set(current).add(newOrder.id));
      if (!sameTableAlreadyHasOrder) {
        setPriorityNewOrderIds((current) => new Set(current).add(newOrder.id));
      }

      const previousTimeout = newOrderTimeoutsRef.current.get(newOrder.id);
      if (previousTimeout) clearTimeout(previousTimeout);
      const timeoutId = setTimeout(() => {
        setNewOrderIds((current) => {
          const next = new Set(current);
          next.delete(newOrder.id);
          return next;
        });
        setPriorityNewOrderIds((current) => {
          const next = new Set(current);
          next.delete(newOrder.id);
          return next;
        });
        newOrderTimeoutsRef.current.delete(newOrder.id);
      }, 5000);
      newOrderTimeoutsRef.current.set(newOrder.id, timeoutId);

      setError("");
    };

    const handleOrderUpdated = (updatedOrder) => {
      if (updatedOrder?.status === "CANCELLED") {
        const tableLabel = updatedOrder.table?.tableNumber
          ? ` at Table ${updatedOrder.table.tableNumber}`
          : "";
        setNotice(
          `Order #${updatedOrder.id.slice(0, 8).toUpperCase()}${tableLabel} was cancelled by the waiter.`
        );
      }

      setOrders((currentOrders) => {
        if (!isKitchenOrderVisible(updatedOrder)) {
          return currentOrders.filter((order) => order.id !== updatedOrder.id);
        }

        const alreadyExists = currentOrders.some(
          (order) => order.id === updatedOrder.id
        );

        return alreadyExists
          ? currentOrders.map((order) =>
              order.id === updatedOrder.id ? updatedOrder : order
            )
          : [updatedOrder, ...currentOrders];
      });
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

  const bulkEligibleIds = useMemo(() => getKitchenBulkEligibleIds(orders), [orders]);

  // Remove selected orders if their status changes or they
  // are no longer present in the current kitchen order list.
  useEffect(() => {
    setSelection((current) => {
      if (!current.status || current.ids.size === 0) {
        return current;
      }

      const eligibleIds = new Set(
        orders
          .filter(
            (order) => order.status === current.status && bulkEligibleIds.has(order.id)
          )
          .map((order) => order.id)
      );

      const nextIds = new Set(
        [...current.ids].filter((id) =>
          eligibleIds.has(id)
        )
      );

      if (nextIds.size === current.ids.size) {
        return current;
      }

      return {
        status: nextIds.size > 0 ? current.status : null,
        ids: nextIds,
      };
    });
  }, [orders, bulkEligibleIds]);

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

  const handleItemStatusUpdate = async (orderId, itemId, status) => {
    try {
      setUpdatingId(orderId);
      setError("");
      await kitchenService.updateItemProgress(orderId, [itemId], status);
      await fetchOrders();
    } catch (err) {
      setError(err.response?.data?.message || "Unable to update dish status.");
    } finally {
      setUpdatingId(null);
    }
  };

  // Select or deselect an individual order.
  // Only orders with the same status can be selected together.
  const toggleOrderSelection = (order) => {
    if (
      !["PLACED", "PREPARING"].includes(order.status) ||
      !bulkEligibleIds.has(order.id) ||
      bulkUpdating ||
      updatingId === order.id
    ) {
      return;
    }

    setSelection((current) => {
      if (
        current.status &&
        current.status !== order.status
      ) {
        return current;
      }

      const nextIds = new Set(current.ids);

      if (nextIds.has(order.id)) {
        nextIds.delete(order.id);
      } else {
        nextIds.add(order.id);
      }

      return {
        status: nextIds.size > 0 ? order.status : null,
        ids: nextIds,
      };
    });
  };

  // Select or deselect all eligible orders in one table session.
  const toggleGroupSelection = (status, orderIds) => {
    if (
      bulkUpdating ||
      orderIds.length === 0
    ) {
      return;
    }

    setSelection((current) => {
      if (
        current.status &&
        current.status !== status
      ) {
        return current;
      }

      const nextIds = new Set(current.ids);

      const allSelected = orderIds.every((id) =>
        nextIds.has(id)
      );

      if (allSelected) {
        orderIds.forEach((id) => nextIds.delete(id));
      } else {
        orderIds.forEach((id) => nextIds.add(id));
      }

      return {
        status: nextIds.size > 0 ? status : null,
        ids: nextIds,
      };
    });
  };

  const clearSelection = () => {
    setSelection({
      status: null,
      ids: new Set(),
    });
  };

  // Send one bulk API request for all selected orders.
  const handleBulkStatusUpdate = async () => {
    if (
      !selection.status ||
      selection.ids.size === 0 ||
      bulkUpdating
    ) {
      return;
    }

    const orderIds = [...selection.ids];

    const nextStatus =
      selection.status === "PLACED"
        ? "PREPARING"
        : "READY";

    try {
      setBulkUpdating(true);
      setError("");

      const response =
        await kitchenService.bulkUpdateKitchenOrderStatus(
          orderIds,
          nextStatus
        );

      const result = response.data || {};
      const updatedOrders = result.updatedOrders || [];
      const updatedCount =
        result.updatedCount ?? updatedOrders.length;
      const rejectedCount =
        result.rejectedCount ??
        (result.rejectedIds || []).length;

      // Update local orders with the server response.
      setOrders((currentOrders) =>
        currentOrders.map((order) => {
          const updatedOrder = updatedOrders.find(
            (updated) => updated.id === order.id
          );

          return updatedOrder || order;
        })
      );

      clearSelection();

      if (rejectedCount > 0) {
        setError(
          `${updatedCount} order(s) updated. ${rejectedCount} order(s) were skipped because their status had already changed.`
        );

        // Refresh to retrieve the latest status of rejected orders.
        await fetchOrders();
      }
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Unable to update selected orders."
      );
    } finally {
      setBulkUpdating(false);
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
        : order.table?.id
          ? `table-${order.table.id}`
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

      const aIsNewTable = a.orders.some((order) => priorityNewOrderIds.has(order.id));
      const bIsNewTable = b.orders.some((order) => priorityNewOrderIds.has(order.id));
      if (aIsNewTable !== bIsNewTable) return aIsNewTable ? -1 : 1;

      return aTime - bTime;
    });
  }, [orders, priorityNewOrderIds]);

  const placedCount = orders.filter(
    (order) => order.status === "PLACED"
  ).length;

  const preparingCount = orders.filter(
    (order) => order.status === "PREPARING"
  ).length;

  const readyCount = orders.filter(
    (order) => order.status === "READY"
  ).length;

  const selectedCount = selection.ids.size;

  const bulkAction =
    selection.status === "PLACED"
      ? {
          label: "Start Preparing",
          nextStatus: "PREPARING",
          icon: ChefHat,
        }
      : selection.status === "PREPARING"
        ? {
            label: "Mark Ready",
            nextStatus: "READY",
            icon: CheckCircle2,
          }
        : null;

  const BulkActionIcon = bulkAction?.icon;

  const renderOrder = (order) => {
    const action = getNextAction(order.status);
    const ActionIcon = action?.icon;

    const isSelectable = bulkEligibleIds.has(order.id);

    const isSelected = selection.ids.has(order.id);
    const isNewOrder = newOrderIds.has(order.id);

    const selectionDisabled =
      bulkUpdating ||
      updatingId === order.id ||
      Boolean(
        selection.status &&
        selection.status !== order.status
      );

    return (
      <article
        className={`kitchen-order-card status-${order.status.toLowerCase()} ${
          isSelected ? "order-selected" : ""
        } ${isNewOrder ? "is-new-arrival" : ""}`}
        key={order.id}
      >
        {isSelectable && (
          <label className="kitchen-order-select">
            <input
              type="checkbox"
              checked={isSelected}
              onChange={() =>
                toggleOrderSelection(order)
              }
              disabled={selectionDisabled}
              aria-label={`Select order ${order.id.slice(0, 8)}`}
            />

            <span>Select order</span>
          </label>
        )}

        <div className="kitchen-order-header">
          <div>
            <div className="kitchen-order-label-row">
              <span className="kitchen-order-label">ORDER</span>
              {isNewOrder && <span className="kitchen-new-order-indicator">NEW</span>}
            </div>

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
              className={`kitchen-order-item${item.cancelledAt ? " is-cancelled" : ""}`}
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
                {item.cancelledAt && (
                  <span className="kitchen-item-cancelled">Cancelled by waiter</span>
                )}
              </div>

              <div className="kitchen-item-progress">
                <strong className="kitchen-item-quantity">× {item.quantity}</strong>
                <span>{(item.course && item.course.toUpperCase() !== "OTHER" ? item.course : item.categoryName || "Menu item")} · {item.status?.replace("_", " ") || "WAITING"}</span>
                {!item.cancelledAt && item.status === "WAITING" && (
                  <button type="button" onClick={() => handleItemStatusUpdate(order.id, item.id, "PREPARING")} disabled={updatingId === order.id}>
                    Start this dish
                  </button>
                )}
                {!item.cancelledAt && item.status === "PREPARING" && (
                  <button type="button" onClick={() => handleItemStatusUpdate(order.id, item.id, "READY")} disabled={updatingId === order.id}>
                    Mark dish ready
                  </button>
                )}
              </div>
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
            disabled={
              updatingId === order.id ||
              bulkUpdating
            }
          >
            {updatingId === order.id ? (
              <span className="app-spinner app-spinner--inline" />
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
      <div className="kitchen-loading app-loading app-loading--page">
       <span className="app-spinner app-spinner-sm" />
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
            className="app-refresh-button"
            onClick={() => fetchOrders(true)}
            disabled={refreshing || bulkUpdating}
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

      {selectedCount > 0 && bulkAction && (
        <div className="kitchen-bulk-toolbar">
          <div className="kitchen-bulk-toolbar-info">
            <CheckSquare size={19} />

            <div>
              <strong>
                {selectedCount} order(s) selected
              </strong>

              <span>
                {selection.status === "PLACED"
                  ? "New orders"
                  : "Orders being prepared"}
              </span>
            </div>
          </div>

          <div className="kitchen-bulk-toolbar-actions">
            <button
              type="button"
              className="kitchen-clear-selection-button"
              onClick={clearSelection}
              disabled={bulkUpdating}
            >
              <X size={16} />
              Clear
            </button>

            <button
              type="button"
              className="kitchen-bulk-action-button"
              onClick={handleBulkStatusUpdate}
              disabled={bulkUpdating}
            >
              {bulkUpdating ? (
                <span className="app-spinner app-spinner--inline" />
              ) : (
                <BulkActionIcon size={17} />
              )}

              {bulkUpdating
                ? "Updating..."
                : bulkAction.label}
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="kitchen-error">
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="kitchen-cancellation-notice" role="status">
          <AlertCircle size={18} />
          <span>{notice}</span>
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

            const groupPlacedOrders = group.orders.filter(
              (order) => order.status === "PLACED"
            );

            const groupPreparingOrders = group.orders.filter(
              (order) => order.status === "PREPARING"
            );

            const groupPlacedCount =
              groupPlacedOrders.length;

            const groupPreparingCount =
              groupPreparingOrders.length;

            const groupReadyCount = group.orders.filter(
              (order) => order.status === "READY"
            ).length;

            const placedIds = groupPlacedOrders.map(
              (order) => order.id
            );

            const preparingIds = groupPreparingOrders.map(
              (order) => order.id
            );

            const allPlacedSelected =
              placedIds.length > 0 &&
              placedIds.every((id) =>
                selection.ids.has(id)
              );

            const allPreparingSelected =
              preparingIds.length > 0 &&
              preparingIds.every((id) =>
                selection.ids.has(id)
              );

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
                <div className="kitchen-session-header">
                  <button
                    type="button"
                    className="kitchen-session-collapse-button"
                    onClick={() => toggleSession(group.key)}
                    aria-expanded={!isCollapsed}
                    aria-label={`${
                      isCollapsed ? "Expand" : "Collapse"
                    } table ${group.tableNumber}`}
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

                  {(groupPlacedCount >= 2 || groupPreparingCount >= 2) && (
                    <div className="kitchen-session-bulk-controls">
                    {groupPlacedCount >= 2 && (
                      <label className="kitchen-select-all-label">
                        <input
                          type="checkbox"
                          checked={allPlacedSelected}
                          onChange={() =>
                            toggleGroupSelection(
                              "PLACED",
                              placedIds
                            )
                          }
                          disabled={
                            bulkUpdating ||
                            Boolean(
                              selection.status &&
                              selection.status !== "PLACED"
                            )
                          }
                        />

                        <span>
                          Select new ({groupPlacedCount})
                        </span>
                      </label>
                    )}

                    {groupPreparingCount >= 2 && (
                      <label className="kitchen-select-all-label">
                        <input
                          type="checkbox"
                          checked={allPreparingSelected}
                          onChange={() =>
                            toggleGroupSelection(
                              "PREPARING",
                              preparingIds
                            )
                          }
                          disabled={
                            bulkUpdating ||
                            Boolean(
                              selection.status &&
                              selection.status !== "PREPARING"
                            )
                          }
                        />

                        <span>
                          Select preparing ({groupPreparingCount})
                        </span>
                      </label>
                    )}
                    </div>
                  )}
                </div>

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
