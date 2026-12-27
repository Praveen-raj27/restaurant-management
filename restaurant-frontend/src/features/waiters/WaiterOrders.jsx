
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useSelector } from "react-redux";

import {
  RefreshCw,
  Clock,
  CheckCircle2,
  AlertCircle,
  Wifi,
  WifiOff,
  PackageCheck,
  Hand,
  Utensils,
  ReceiptText,
  XCircle,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Bell,
} from "lucide-react";

import { getRestaurantSocket } from "../../services/socket";
import waiterService from "./waiterService";

import "./WaiterOrders.css";

const BULK_ACTIONS = {
  claim: {
    label: "Confirm & Accept Selected",
    icon: Hand,
    description: "Unassigned orders",
  },
  pickup: {
    label: "Pick Up Selected",
    icon: PackageCheck,
    description: "Ready orders assigned to you",
  },
  serve: {
    label: "Serve Selected",
    icon: CheckCircle2,
    description: "Orders picked up by you",
  },
};

const isEligibleForAction = (order, action) => {
  if (action === "claim") {
    const needsQrConfirmation =
      order.source === "QR" &&
      order.status === "PLACED" &&
      !order.waiterConfirmedAt;

    return (
      ["PLACED", "PREPARING", "READY"].includes(order.status) &&
      (needsQrConfirmation || !order.waiterMembershipId)
    );
  }

  if (action === "pickup") {
    return (
      order.status === "READY" &&
      Boolean(order.waiterMembershipId)
    );
  }

  if (action === "serve") {
    return (
      order.status === "PICKED_UP" &&
      Boolean(order.waiterMembershipId) &&
      order.pickedUpByMembershipId === order.waiterMembershipId
    );
  }

  return false;
};

const isBulkEligibleForAction = (order, action) =>
  isEligibleForAction(order, action);

const getTableKey = (order) =>
  order.table?.id ||
  (order.table?.tableNumber != null
    ? `table-${order.table.tableNumber}`
    : null);

const getBulkEligibleOrders = (orders, action) => {
  const candidates = orders.filter((order) =>
    isBulkEligibleForAction(order, action)
  );
  const tableCounts = new Map();

  candidates.forEach((order) => {
    const tableKey = getTableKey(order);
    if (tableKey) {
      tableCounts.set(tableKey, (tableCounts.get(tableKey) || 0) + 1);
    }
  });

  return candidates.filter((order) => {
    const tableKey = getTableKey(order);
    return tableKey && tableCounts.get(tableKey) >= 2;
  });
};

function WaiterOrders() {
  const accessToken = useSelector(
    (state) => state.auth.accessToken
  );
  const membership = useSelector((state) => state.auth.membership);
  const [availability, setAvailability] = useState(
    membership?.waiterAvailability || "AVAILABLE"
  );
  const [updatingAvailability, setUpdatingAvailability] = useState(false);
  const [availabilityError, setAvailabilityError] = useState("");

  const [orders, setOrders] = useState([]);
  const [waiterCalls, setWaiterCalls] = useState([]);
  const [handlingCallId, setHandlingCallId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatingId, setUpdatingId] = useState(null);
  const [bulkUpdatingAction, setBulkUpdatingAction] = useState(null);
  const [requestingBillSessionId, setRequestingBillSessionId] =
    useState(null);

  const [selectedOrders, setSelectedOrders] = useState({
    claim: new Set(),
    pickup: new Set(),
    serve: new Set(),
  });

  const [collapsedSessions, setCollapsedSessions] = useState(
    () => new Set()
  );

  const [error, setError] = useState("");
  const [billRequestMessage, setBillRequestMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [socketConnected, setSocketConnected] = useState(false);

  useEffect(() => {
    if (membership?.waiterAvailability) {
      setAvailability(membership.waiterAvailability);
    }
  }, [membership?.waiterAvailability]);

  const handleAvailabilityChange = async (event) => {
    const nextAvailability = event.target.value;
    setUpdatingAvailability(true);
    setAvailabilityError("");
    try {
      const response = await waiterService.updateOwnAvailability(nextAvailability);
      setAvailability(response?.data?.waiterAvailability || nextAvailability);
    } catch (err) {
      setAvailabilityError(
        err.response?.data?.message || "Unable to update your availability."
      );
    } finally {
      setUpdatingAvailability(false);
    }
  };

  // Automatically dismiss successful messages.
  useEffect(() => {
    if (!billRequestMessage) return;

    const timeoutId = setTimeout(() => {
      setBillRequestMessage("");
    }, 4000);

    return () => clearTimeout(timeoutId);
  }, [billRequestMessage]);

  useEffect(() => {
    if (!successMessage) return;

    const timeoutId = setTimeout(() => {
      setSuccessMessage("");
    }, 5000);

    return () => clearTimeout(timeoutId);
  }, [successMessage]);

  const fetchOrders = useCallback(async (showLoader = false) => {
    try {
      if (showLoader) {
        setRefreshing(true);
      }

      const response = await waiterService.getWaiterOrders();

      const orderList = Array.isArray(response)
        ? response
        : response?.data || response?.orders || [];

      setOrders(orderList);
      setError("");
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Unable to retrieve your orders."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const fetchWaiterCalls = useCallback(async () => {
    try {
      const response = await waiterService.getWaiterCalls();
      const callList = Array.isArray(response) ? response : response?.data || [];
      setWaiterCalls(callList);
    } catch (err) {
      console.error("Unable to retrieve guest calls:", err);
    }
  }, []);

  const handleWaiterCall = async (callId) => {
    try {
      setHandlingCallId(callId);
      await waiterService.handleWaiterCall(callId);
      await fetchWaiterCalls();
      setSuccessMessage("Guest call marked as handled.");
    } catch (err) {
      setError(err.response?.data?.message || "Unable to update this guest call.");
      await fetchWaiterCalls();
    } finally {
      setHandlingCallId(null);
    }
  };

  // Use the shared restaurant Socket.IO connection.
  useEffect(() => {
    if (!accessToken) {
      setLoading(false);
      setSocketConnected(false);
      return;
    }

    const socket = getRestaurantSocket(accessToken);

    if (!socket) return;

    const handleConnect = () => {
      setSocketConnected(true);
      fetchOrders();
      fetchWaiterCalls();
    };

    const handleDisconnect = () => {
      setSocketConnected(false);
    };

    const handleConnectError = (err) => {
      console.error(
        "Waiter socket connection error:",
        err.message
      );

      setSocketConnected(false);
    };

    const handleOrderUpdate = () => {
      fetchOrders();
    };

    const handleNewWaiterCall = (call) => {
      fetchWaiterCalls();
      setSuccessMessage(
        `Guest at ${call?.tableName || `Table ${call?.tableNumber || "your table"}`} is calling you.`,
      );
    };

    const handleWaiterCallUpdate = () => fetchWaiterCalls();

    // Guest bill requests are emitted to the restaurant room. Refresh the
    // session data so bill cards immediately reflect the pending request.
    const handleBillRequestNew = () => fetchOrders();

    const handleBillReady = (bill) => {
      const tableLabel = bill?.tableNumber ? ` for Table ${bill.tableNumber}` : "";
      const methodLabel = bill?.paymentMethod ? ` (${bill.paymentMethod})` : "";
      setSuccessMessage(`Bill ${bill?.billNumber || ""}${tableLabel}${methodLabel} is ready to bring to the guest.`);
    };

    const handleAvailabilityUpdate = (waiter) => {
      if (waiter?.id === membership?.id && waiter.waiterAvailability) {
        setAvailability(waiter.waiterAvailability);
      }
    };

    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDisconnect);
    socket.on("connect_error", handleConnectError);

    socket.on("order:new", handleOrderUpdate);
    socket.on("order:updated", handleOrderUpdate);
    socket.on("waiter:order:updated", handleOrderUpdate);
    socket.on("waiter:session:assigned", handleOrderUpdate);
    socket.on("waiter:session:unassigned", handleOrderUpdate);
    socket.on("waiter:call:new", handleNewWaiterCall);
    socket.on("waiter:call:updated", handleWaiterCallUpdate);
    socket.on("bill:request:new", handleBillRequestNew);
    socket.on("bill:ready-for-delivery", handleBillReady);
    socket.on("waiter:availability:updated", handleAvailabilityUpdate);

    if (socket.connected) {
      handleConnect();
    } else {
      fetchWaiterCalls();
    }

    return () => {
      socket.off("connect", handleConnect);
      socket.off("disconnect", handleDisconnect);
      socket.off("connect_error", handleConnectError);

      socket.off("order:new", handleOrderUpdate);
      socket.off("order:updated", handleOrderUpdate);
      socket.off("waiter:order:updated", handleOrderUpdate);
      socket.off("waiter:session:assigned", handleOrderUpdate);
      socket.off("waiter:session:unassigned", handleOrderUpdate);
      socket.off("waiter:call:new", handleNewWaiterCall);
      socket.off("waiter:call:updated", handleWaiterCallUpdate);
      socket.off("bill:request:new", handleBillRequestNew);
      socket.off("bill:ready-for-delivery", handleBillReady);
      socket.off("waiter:availability:updated", handleAvailabilityUpdate);
    };
  }, [accessToken, fetchOrders, fetchWaiterCalls, membership?.id]);

  // Keep selections only for orders that are still eligible.
  // This does not select newly received orders automatically.
  useEffect(() => {
    setSelectedOrders((current) => {
      const next = {
        claim: new Set(),
        pickup: new Set(),
        serve: new Set(),
      };

      Object.keys(next).forEach((action) => {
        const eligibleIds = new Set(
          getBulkEligibleOrders(orders, action).map((order) => order.id)
        );

        current[action].forEach((orderId) => {
          if (eligibleIds.has(orderId)) {
            next[action].add(orderId);
          }
        });
      });

      return next;
    });
  }, [orders]);

  const handleOrderAction = async (orderId, action, itemId = null) => {
    try {
      setUpdatingId(orderId);
      setError("");
      setBillRequestMessage("");
      setSuccessMessage("");

      if (action === "claim") {
        await waiterService.claimOrder(orderId);
      } else if (action === "cancel") {
        await waiterService.cancelOrder(orderId);
      } else if (action === "cancel-item") {
        await waiterService.cancelOrderItem(orderId, itemId);
        setSuccessMessage("Item cancelled. The kitchen has been notified.");
      } else if (action === "pickup-item") {
        await waiterService.updateItemProgress(orderId, [itemId], "PICKED_UP");
      } else if (action === "serve-item") {
        await waiterService.updateItemProgress(orderId, [itemId], "SERVED");
      } else if (action === "pickup") {
        await waiterService.pickupOrder(orderId);
      } else if (action === "serve") {
        await waiterService.serveOrder(orderId);
      }

      await fetchOrders();
    } catch (err) {
      const message =
        err.response?.data?.message ||
        "Unable to update this order.";

      await fetchOrders();
      setError(message);
    } finally {
      setUpdatingId(null);
    }
  };

  const toggleOrderSelection = (orderId, action) => {
    setSelectedOrders((current) => {
      const next = {
        ...current,
        [action]: new Set(current[action]),
      };

      if (next[action].has(orderId)) {
        next[action].delete(orderId);
      } else {
        next[action].add(orderId);
      }

      return next;
    });
  };

  const eligibleOrderIds = useMemo(() => {
    return {
      claim: getBulkEligibleOrders(orders, "claim")
        .map((order) => order.id),

      pickup: getBulkEligibleOrders(orders, "pickup")
        .map((order) => order.id),

      serve: getBulkEligibleOrders(orders, "serve")
        .map((order) => order.id),
    };
  }, [orders]);

  const handleSelectAll = (action) => {
    const eligibleIds = eligibleOrderIds[action];

    setSelectedOrders((current) => {
      const allSelected =
        eligibleIds.length > 0 &&
        eligibleIds.every((id) => current[action].has(id));

      return {
        ...current,
        [action]: allSelected
          ? new Set()
          : new Set(eligibleIds),
      };
    });
  };

  const handleBulkOrderAction = async (action) => {
    const orderIds = Array.from(selectedOrders[action]);

    if (orderIds.length === 0 || bulkUpdatingAction) {
      return;
    }

    try {
      setBulkUpdatingAction(action);
      setError("");
      setSuccessMessage("");
      setBillRequestMessage("");

      let response;

      if (action === "claim") {
        response = await waiterService.bulkClaimOrders(orderIds);
      } else if (action === "pickup") {
        response = await waiterService.bulkPickupOrders(orderIds);
      } else if (action === "serve") {
        response = await waiterService.bulkServeOrders(orderIds);
      }

      setSelectedOrders((current) => ({
        ...current,
        [action]: new Set(),
      }));

      await fetchOrders();

      setSuccessMessage(
        response?.message ||
          `${orderIds.length} order(s) processed successfully.`
      );
    } catch (err) {
      const message =
        err.response?.data?.message ||
        "Unable to process the selected orders.";

      await fetchOrders();
      setError(message);
    } finally {
      setBulkUpdatingAction(null);
    }
  };

  // Request one bill for the entire active table session.
  const handleRequestBill = async (sessionId, tableNumber) => {
    try {
      setRequestingBillSessionId(sessionId);
      setError("");
      setBillRequestMessage("");

      await waiterService.requestBill(sessionId);
      await fetchOrders();

      setBillRequestMessage(
        `Bill request submitted successfully for Table ${tableNumber}.`
      );
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Unable to request the bill. Please try again."
      );
    } finally {
      setRequestingBillSessionId(null);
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

  const getOrderAction = (order) => {
    if (isEligibleForAction(order, "claim")) {
      return {
        label: "Confirm Table & Accept",
        action: "claim",
        icon: Hand,
      };
    }

    if (isEligibleForAction(order, "pickup")) {
      return {
        label: "Pick Up Order",
        action: "pickup",
        icon: PackageCheck,
      };
    }

    if (isEligibleForAction(order, "serve")) {
      return {
        label: "Mark as Served",
        action: "serve",
        icon: CheckCircle2,
      };
    }

    return null;
  };

  // Group orders by their active table session.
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

  // Group served orders by their active table session.
  const billableSessions = Object.values(
    orders.reduce((sessions, order) => {
      if (
        order.status !== "SERVED" ||
        !order.sessionId ||
        order.session?.status !== "OPEN"
      ) {
        return sessions;
      }

      if (!sessions[order.sessionId]) {
        sessions[order.sessionId] = {
          sessionId: order.sessionId,
          tableNumber: order.table?.tableNumber ?? "—",
          servedOrderCount: 0,
          billRequestPending: Boolean(order.session?.billRequests?.length),
        };
      }

      sessions[order.sessionId].servedOrderCount += 1;
      sessions[order.sessionId].billRequestPending ||= Boolean(
        order.session?.billRequests?.length
      );

      return sessions;
    }, {})
  );

  const readyCount = orders.filter(
    (order) => order.status === "READY"
  ).length;

  const pickedUpCount = orders.filter(
    (order) => order.status === "PICKED_UP"
  ).length;

  const preparingCount = orders.filter(
    (order) => order.status === "PREPARING"
  ).length;

  const renderBulkAction = (action) => {
    const config = BULK_ACTIONS[action];
    const ActionIcon = config.icon;
    const eligibleIds = eligibleOrderIds[action];
    const selectedCount = selectedOrders[action].size;

    if (eligibleIds.length === 0) return null;

    const allSelected =
      eligibleIds.length > 0 &&
      eligibleIds.every((id) =>
        selectedOrders[action].has(id)
      );

    return (
      <div className="waiter-bulk-action-card" key={action}>
        <div className="waiter-bulk-action-info">
          <strong>{config.label}</strong>
          <span>{config.description}</span>
        </div>

        <div className="waiter-bulk-action-controls">
          <label className="waiter-select-all">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={() => handleSelectAll(action)}
              disabled={bulkUpdatingAction !== null}
            />
            <span>Select all ({eligibleIds.length})</span>
          </label>

          <button
            type="button"
            className={`waiter-bulk-action-button action-${action}`}
            onClick={() => handleBulkOrderAction(action)}
            disabled={
              selectedCount === 0 ||
              bulkUpdatingAction !== null
            }
          >
            {bulkUpdatingAction === action ? (
              <span className="app-spinner app-spinner--inline" />
            ) : (
              <ActionIcon size={16} />
            )}

            {bulkUpdatingAction === action
              ? "Processing..."
              : `${config.label} (${selectedCount})`}
          </button>
        </div>
      </div>
    );
  };

  const renderOrder = (order) => {
    const action = getOrderAction(order);
    const ActionIcon = action?.icon;

    const canBulkSelect = action &&
      eligibleOrderIds[action.action]?.includes(order.id);
    const isSelected = canBulkSelect
      ? selectedOrders[action.action].has(order.id)
      : false;

    return (
      <article
        className={`waiter-order-card status-${order.status.toLowerCase()}`}
        key={order.id}
      >
        {canBulkSelect && (
          <label className="waiter-order-select">
            <input
              type="checkbox"
              checked={isSelected}
              onChange={() =>
                toggleOrderSelection(order.id, action.action)
              }
              disabled={
                bulkUpdatingAction !== null ||
                updatingId === order.id
              }
            />

            <span>
              Select for{" "}
              {action.action === "claim"
                ? order.source === "QR" && !order.waiterConfirmedAt
                  ? "confirm & accept"
                  : "claim"
                : action.action === "pickup"
                  ? "pickup"
                  : "serving"}
            </span>
          </label>
        )}

        {order.status === "PLACED" &&
          (!order.waiterMembershipId || order.waiterMembershipId === membership?.id) && (
          <button
            className="waiter-order-action action-cancel"
            onClick={() => handleOrderAction(order.id, "cancel")}
            disabled={updatingId === order.id || bulkUpdatingAction !== null}
          >
            Cancel Order
          </button>
        )}

        <div className="waiter-order-header">
          <div>
            <span className="waiter-order-label">
              ORDER
            </span>

            <h3>
              #{order.id.slice(0, 8).toUpperCase()}
            </h3>
          </div>

          <span
            className={`waiter-order-status status-${order.status.toLowerCase()}`}
          >
            {order.status.replace("_", " ")}
          </span>
        </div>

        <div className="waiter-order-meta">
          <div>
            <span>Placed at</span>
            <strong>{formatTime(order.placedAt)}</strong>
          </div>

          <div>
            <span>Waiting</span>
            <strong>{getElapsedTime(order.placedAt)}</strong>
          </div>
        </div>

        <div className="waiter-order-items">
          <h4>Order Items</h4>

          {(order.items || []).map((item) => (
            <div
              className={`waiter-order-item${item.cancelledAt ? " is-cancelled" : ""}`}
              key={item.id}
            >
              <div className="waiter-item-info">
                <strong>{item.itemName}</strong>

                {item.variantName && (
                  <span>{item.variantName}</span>
                )}

                {item.notes && (
                  <p>Note: {item.notes}</p>
                )}
                <span className="waiter-item-course">{(item.course && item.course.toUpperCase() !== "OTHER" ? item.course : item.categoryName || "Menu item")} · {(item.status || "WAITING").replace("_", " ")}</span>
              </div>

              <strong className="waiter-item-quantity">
                × {item.quantity}
              </strong>

              <div className="waiter-item-action-slot">
                {item.cancelledAt || item.status === "CANCELLED" ? (
                  <button type="button" className="waiter-item-cancel-button is-cancelled" disabled>Cancelled</button>
                ) : item.status === "READY" ? (
                  <button type="button" className="waiter-item-cancel-button waiter-item-progress-button" onClick={() => handleOrderAction(order.id, "pickup-item", item.id)} disabled={updatingId === order.id}>Pick up</button>
                ) : item.status === "PICKED_UP" ? (
                  <button type="button" className="waiter-item-cancel-button waiter-item-progress-button" onClick={() => handleOrderAction(order.id, "serve-item", item.id)} disabled={updatingId === order.id}>Mark served</button>
                ) : item.cancelledAt ? (
                  <button
                    type="button"
                    className="waiter-item-cancel-button is-cancelled"
                    disabled
                    aria-label={`${item.itemName} is cancelled`}
                  >
                    Cancelled
                  </button>
                ) : ["PLACED", "PREPARING"].includes(order.status) ? (
                  <button
                    className="waiter-item-cancel-button"
                    onClick={() => handleOrderAction(order.id, "cancel-item", item.id)}
                    disabled={
                      updatingId === order.id ||
                      bulkUpdatingAction !== null
                    }
                    aria-label={`Cancel ${item.itemName}`}
                  >
                    {updatingId === order.id ? (
                      <span className="app-spinner app-spinner--inline" />
                    ) : (
                      <XCircle size={15} />
                    )}
                    Cancel item
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>

        {order.notes && (
          <div className="waiter-order-notes">
            <strong>Order instructions</strong>
            <p>{order.notes}</p>
          </div>
        )}

        {action && (
          <button
            className={`waiter-order-action action-${action.action}`}
            onClick={() =>
              handleOrderAction(order.id, action.action)
            }
            disabled={
              updatingId === order.id ||
              bulkUpdatingAction !== null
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

        {order.status === "PLACED" && (
          <div className="waiter-order-message">
            <Clock size={17} />
            {order.waiterConfirmedAt
              ? "Waiting for kitchen to start preparing"
              : "Waiting for waiter to confirm the table"}
          </div>
        )}

        {order.status === "PREPARING" && (
          <div className="waiter-order-message">
            <Clock size={17} />
            Kitchen is preparing this order
          </div>
        )}

        <div className="waiter-order-footer">
          <Clock size={14} />
          <span>Real-time order updates enabled</span>
        </div>
      </article>
    );
  };

  if (loading) {
    return (
      <div className="waiter-orders-loading app-loading app-loading--page">
        <span className="app-spinner" />
        <p>Loading your orders...</p>
      </div>
    );
  }

  return (
    <div className="page-container waiter-orders-page">
      <div className="page-header waiter-orders-header">
        <div>
          <h1>My Orders</h1>
          <p>
            Manage your assigned orders and serve your customers.
          </p>
        </div>

        <div className="waiter-orders-header-actions">
          <label className="waiter-self-availability">
            <span>My status</span>
            <select
              value={availability}
              onChange={handleAvailabilityChange}
              disabled={updatingAvailability}
              aria-label="Update my availability"
            >
              <option value="AVAILABLE">Available</option>
              <option value="BUSY">Busy</option>
              <option value="ON_BREAK">On break</option>
              <option value="OFFLINE">Offline</option>
            </select>
          </label>
          <div
            className={`waiter-connection-status ${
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
            onClick={() => { fetchOrders(true); fetchWaiterCalls(); }}
            disabled={refreshing || bulkUpdatingAction !== null}
          >
            <RefreshCw
              size={16}
              className={refreshing ? "spin" : ""}
            />
            Refresh
          </button>
        </div>
      </div>

      {availabilityError && (
        <div className="waiter-availability-error" role="alert">
          {availabilityError}
        </div>
      )}

      <div className="waiter-orders-summary">
        <div className="waiter-orders-summary-card">
          <span>Preparing</span>
          <strong>{preparingCount}</strong>
        </div>

        <div className="waiter-orders-summary-card">
          <span>Ready for Pickup</span>
          <strong>{readyCount}</strong>
        </div>

        <div className="waiter-orders-summary-card">
          <span>Picked Up</span>
          <strong>{pickedUpCount}</strong>
        </div>
      </div>

      {waiterCalls.length > 0 && (
        <section className="waiter-calls-panel" aria-live="polite">
          <div className="waiter-calls-heading">
            <div className="waiter-calls-icon"><Bell size={18} /></div>
            <div>
              <h2>Guests calling you</h2>
              <p>These requests stay here until you mark them handled.</p>
            </div>
            <span className="waiter-calls-count">{waiterCalls.length}</span>
          </div>
          <div className="waiter-calls-list">
            {waiterCalls.map((call) => {
              const table = call.session?.table;
              const tableNumber = table?.tableNumber ?? "—";
              const tableName = table?.name;
              return (
                <article className="waiter-call-card" key={call.id}>
                  <div className="waiter-call-card-copy">
                    <strong>
                      {tableName
                        ? `${tableName} · Table ${tableNumber}`
                        : `Table ${tableNumber}`}
                    </strong>
                    <span>Guest needs assistance · {formatTime(call.requestedAt)}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleWaiterCall(call.id)}
                    disabled={handlingCallId === call.id}
                  >
                    <CheckCircle2 size={16} />
                    {handlingCallId === call.id ? "Saving…" : "Mark handled"}
                  </button>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {error && (
        <div className="waiter-orders-error">
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {successMessage && (
        <div className="waiter-orders-success">
          <CheckCircle2 size={18} />
          <span>{successMessage}</span>
        </div>
      )}

      {billRequestMessage && (
        <div className="waiter-order-message">
          <CheckCircle2 size={18} />
          <span>{billRequestMessage}</span>
        </div>
      )}

      {/* Bulk order actions */}
      {Object.values(eligibleOrderIds).some(
        (ids) => ids.length > 0
      ) && (
        <section className="waiter-bulk-actions-section">
          <div className="waiter-bulk-actions-heading">
            <div>
              <h2>Bulk Actions</h2>
              <p>
                Select multiple orders to process them together.
              </p>
            </div>
          </div>

          <div className="waiter-bulk-actions-grid">
            {renderBulkAction("claim")}
            {renderBulkAction("pickup")}
            {renderBulkAction("serve")}
          </div>
        </section>
      )}

      {/* Session-level bill requests */}
      {billableSessions.length > 0 && (
        <section className="waiter-bill-request-section">
          <div className="page-header">
            <div>
              <h2>Ready for Billing</h2>
              <p>
                Request a bill for served orders in an active table session.
              </p>
            </div>
          </div>

          <div className="waiter-orders-grid">
            {billableSessions.map((session) => (
              <article
                className="waiter-order-card"
                key={session.sessionId}
              >
                <div className="waiter-order-header">
                  <div>
                    <span className="waiter-order-label">
                      TABLE
                    </span>

                    <h3>{session.tableNumber}</h3>
                  </div>

                  <span className="waiter-order-status status-served">
                    READY FOR BILLING
                  </span>
                </div>

                <div className="waiter-order-meta">
                  <div>
                    <span>Served Orders</span>
                    <strong>{session.servedOrderCount}</strong>
                  </div>

                  <div>
                    <span>Session</span>
                    <strong>OPEN</strong>
                  </div>
                </div>

                <button
                  className="waiter-order-action action-request-bill"
                  onClick={() =>
                    handleRequestBill(
                      session.sessionId,
                      session.tableNumber
                    )
                  }
                  disabled={
                    requestingBillSessionId === session.sessionId ||
                    session.billRequestPending
                  }
                >
                  {requestingBillSessionId === session.sessionId ? (
                    <span className="app-spinner app-spinner--inline" />
                  ) : (
                    <ReceiptText size={17} />
                  )}

                  {requestingBillSessionId === session.sessionId
                    ? "Requesting Bill..."
                    : session.billRequestPending
                      ? "Bill Requested"
                      : "Request Bill"}
                </button>
              </article>
            ))}
          </div>
        </section>
      )}

      {orders.length === 0 ? (
        <div className="waiter-orders-empty content-card">
          <Utensils size={42} />
          <h3>No active orders</h3>
          <p>
            New orders assigned to you will appear here.
          </p>
        </div>
      ) : (
        <div className="waiter-session-list">
          {sessionGroups.map((group) => {
            const isCollapsed = collapsedSessions.has(group.key);

            const groupReadyCount = group.orders.filter(
              (order) => order.status === "READY"
            ).length;

            const groupPickedUpCount = group.orders.filter(
              (order) => order.status === "PICKED_UP"
            ).length;

            const groupPreparingCount = group.orders.filter(
              (order) => order.status === "PREPARING"
            ).length;

            const groupServedCount = group.orders.filter(
              (order) => order.status === "SERVED"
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
                className="waiter-session-group"
                key={group.key}
              >
                <button
                  type="button"
                  className="waiter-session-header"
                  onClick={() => toggleSession(group.key)}
                  aria-expanded={!isCollapsed}
                >
                  <div className="waiter-session-heading">
                    <div className="waiter-session-icon">
                      <ClipboardList size={21} />
                    </div>

                    <div>
                      <span className="waiter-order-label">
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

                  <div className="waiter-session-right">
                    <div className="waiter-session-counts">
                      {groupReadyCount > 0 && (
                        <span className="waiter-session-count count-ready">
                          {groupReadyCount} Ready
                        </span>
                      )}

                      {groupPickedUpCount > 0 && (
                        <span className="waiter-session-count count-picked-up">
                          {groupPickedUpCount} Picked Up
                        </span>
                      )}

                      {groupPreparingCount > 0 && (
                        <span className="waiter-session-count count-preparing">
                          {groupPreparingCount} Preparing
                        </span>
                      )}

                      {groupServedCount > 0 && (
                        <span className="waiter-session-count count-served">
                          {groupServedCount} Served
                        </span>
                      )}
                    </div>

                    <span className="waiter-session-toggle">
                      {isCollapsed ? (
                        <ChevronDown size={21} />
                      ) : (
                        <ChevronUp size={21} />
                      )}
                    </span>
                  </div>
                </button>

                {!isCollapsed && (
                  <div className="waiter-session-orders">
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

export default WaiterOrders;
