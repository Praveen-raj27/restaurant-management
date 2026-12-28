
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  UtensilsCrossed,
  Clock,
  Leaf,
  AlertCircle,
  RefreshCw,
  ShoppingCart,
  Plus,
  Minus,
  X,
  Trash2,
  Search,
  List,
  ChevronRight,
  CheckCircle2,
  Package,
  ChefHat,
  Bell,
  ClipboardCheck,
  Receipt,
  Banknote,
  Smartphone,
  Clock3,
} from "lucide-react";

import guestService from "./guestService";
import RestoraBrandIcon from "../../components/common/RestoraBrandIcon";
import {
  getGuestTrackingSocket,
  disconnectGuestTrackingSocket,
} from "../../services/guestSocket";
import "./GuestMenu.css";

const TRACKED_ORDERS_STORAGE_KEY = "restora:guest:tracked-orders";

const generateIdempotencyKey = () => {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }

  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(
    /[xy]/g,
    (character) => {
      const random = Math.floor(Math.random() * 16);
      const value = character === "x" ? random : (random & 0x3) | 0x8;
      return value.toString(16);
    },
  );
};

const readStoredOrders = () => {
  try {
    const stored = localStorage.getItem(TRACKED_ORDERS_STORAGE_KEY);

    if (!stored) return [];

    const parsed = JSON.parse(stored);

    if (!Array.isArray(parsed)) return [];

    return parsed
      .filter(
        (entry) =>
          entry &&
          typeof entry.orderId === "string" &&
          typeof entry.trackingToken === "string",
      )
      .map((entry) => ({
        ...entry,
        sessionId: entry.sessionId || entry.order?.sessionId || null,
      }));
  } catch (error) {
    console.error("Unable to read tracked guest orders:", error);
    return [];
  }
};

const saveStoredOrders = (orders) => {
  try {
    localStorage.setItem(
      TRACKED_ORDERS_STORAGE_KEY,
      JSON.stringify(
        orders.map(({ orderId, trackingToken, order, sessionId }) => ({
          orderId,
          trackingToken,
          sessionId,
          order,
        })),
      ),
    );
  } catch (error) {
    console.error("Unable to save tracked guest orders:", error);
  }
};

const getTrackingOrder = (response) => {
  return response?.data?.data ?? response?.data;
};

const isInvalidTrackingToken = (error) => {
  const status = error.response?.status;
  return status === 401 || status === 404;
};

const isSessionClosedError = (error) => {
  const message = error.response?.data?.message?.toLowerCase() || "";

  return (
    error.response?.status === 409 &&
    (message.includes("session has ended") ||
      message.includes("session is closed"))
  );
};

const formatOrderStatus = (status) => {
  const labels = {
    PLACED: "Order placed",
    PREPARING: "Preparing",
    READY: "Ready",
    PICKED_UP: "Picked up",
    SERVED: "Served",
    CANCELLED: "Cancelled",
  };

  return labels[status] || status?.replaceAll("_", " ") || "Unknown";
};

const formatTimelineDate = (value) => {
  if (!value) return null;

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return null;

  return date.toLocaleString([], {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const timelineSteps = [
  {
    status: "PLACED",
    label: "Order confirmed",
    description: "Your order has been received.",
    icon: CheckCircle2,
    timestampKey: "placedAt",
  },
  {
    status: "WAITER_CONFIRMED",
    label: "Waiter confirms the order",
    description: "Your waiter has confirmed the order.",
    icon: CheckCircle2,
    timestampKey: "waiterConfirmedAt",
  },
  {
    status: "PREPARING",
    label: "Preparing your food",
    description: "Kitchen is preparing your dishes.",
    icon: ChefHat,
    timestampKey: "preparingAt",
  },
  {
    status: "READY",
    label: "Food is ready",
    description: "Your order will be picked up shortly.",
    icon: Bell,
    timestampKey: "readyAt",
  },
  {
    status: "PICKED_UP",
    label: "Waiter picked up",
    description: "Your order will be served shortly.",
    icon: Bell,
    timestampKey: "readyAt",
  },
  {
    status: "SERVED",
    label: "Served at your table",
    description: "Enjoy your meal!",
    icon: CheckCircle2,
    timestampKey: "servedAt",
  },
];

function GuestMenu() {
  const [searchParams] = useSearchParams();
  const qrToken = searchParams.get("token");

  const [menu, setMenu] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [cart, setCart] = useState([]);
  const [selectedVariants, setSelectedVariants] = useState({});
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [isCategoryOpen, setIsCategoryOpen] = useState(false);

  const [isPlacingOrder, setIsPlacingOrder] = useState(false);
  const [orderError, setOrderError] = useState("");
  const [placedOrder, setPlacedOrder] = useState(null);

  const [trackedOrders, setTrackedOrders] = useState([]);
  const [trackingLoaded, setTrackingLoaded] = useState(false);
  const [refreshingOrderId, setRefreshingOrderId] = useState(null);
  const [trackingError, setTrackingError] = useState("");
  const [socketConnected, setSocketConnected] = useState(false);

  const [expandedPreviousOrders, setExpandedPreviousOrders] = useState(
    new Set(),
  );
  const [showCompletedOrders, setShowCompletedOrders] = useState(false);

  const [sessionClosed, setSessionClosed] = useState(false);
  const [billingStatus, setBillingStatus] = useState({
    hasServedUnbilledOrders: false,
    hasAssignedWaiter: false,
    activeWaiterCall: null,
    activeBillRequest: null,
    bills: [],
  });
  const [requestingWaiterCall, setRequestingWaiterCall] = useState(false);
  const [waiterCallError, setWaiterCallError] = useState("");
  const [requestingBill, setRequestingBill] = useState(false);
  const [isBillMethodModalOpen, setIsBillMethodModalOpen] = useState(false);
  const [requestedPaymentMethod, setRequestedPaymentMethod] = useState(null);
  const [billRequestError, setBillRequestError] = useState("");
  const [savingPaymentMethod, setSavingPaymentMethod] = useState(null);

  const categoryRefs = useRef({});
  const orderSubmissionRef = useRef(false);
  const idempotencyKeyRef = useRef(null);

  const currentSessionId = menu?.table?.sessionId || null;

  // Centralized handling for table-session closure.
  const handleSessionClosed = () => {
    setSessionClosed(true);
    setCart([]);
    setIsCartOpen(false);
    setIsCategoryOpen(false);
    setOrderError("");
    setPlacedOrder(null);
  };

  // Restore tracked orders from this browser.
  // Temporary network failures do not delete stored tracking tokens.
  useEffect(() => {
    let isMounted = true;

    const restoreTrackedOrders = async () => {
      const storedOrders = readStoredOrders();

      if (storedOrders.length === 0) {
        if (isMounted) {
          setTrackedOrders([]);
          setTrackingLoaded(true);
        }
        return;
      }

      const results = await Promise.all(
        storedOrders.map(async (entry) => {
          try {
            const response = await guestService.trackOrder(
              entry.trackingToken,
            );

            return {
              ...entry,
              order: getTrackingOrder(response),
            };
          } catch (err) {
            console.error(
              `Unable to restore tracked order ${entry.orderId}:`,
              err,
            );

            if (isInvalidTrackingToken(err)) {
              return null;
            }

            return {
              ...entry,
              order: entry.order || null,
              restoreFailed: true,
            };
          }
        }),
      );

      if (isMounted) {
        const validOrders = results.filter(Boolean);

        setTrackedOrders(validOrders);
        setTrackingLoaded(true);

        if (validOrders.some((entry) => entry.restoreFailed)) {
          setTrackingError(
            "Some order statuses could not be refreshed. We'll keep trying while your tracking access remains saved.",
          );
        }
      }
    };

    restoreTrackedOrders();

    return () => {
      isMounted = false;
    };
  }, []);

  // Persist tracking tokens whenever the tracked order list changes.
  useEffect(() => {
    if (!trackingLoaded) return;

    saveStoredOrders(trackedOrders);
  }, [trackedOrders, trackingLoaded]);

  // Load the public menu.
  // Reload/back-forward resumes the previous session.
  // A fresh QR navigation starts a fresh guest visit.
  useEffect(() => {
    let isMounted = true;

    const fetchMenu = async () => {
      if (!qrToken) {
        setError("Invalid QR code. Please scan the table QR code again.");
        setLoading(false);
        return;
      }

      const sessionStorageKey = `restora:guest:session:${qrToken}`;

      try {
        setLoading(true);
        setError("");
        setSessionClosed(false);

        const navigationType =
          window.performance?.getEntriesByType("navigation")?.[0]?.type;

        const shouldResumeSession =
          navigationType === "reload" || navigationType === "back_forward";

        let savedSessionId = null;

        try {
          savedSessionId = sessionStorage.getItem(sessionStorageKey);

          if (!shouldResumeSession && savedSessionId) {
            sessionStorage.removeItem(sessionStorageKey);
            savedSessionId = null;
          }
        } catch (storageError) {
          console.error(
            "Unable to access guest session storage:",
            storageError,
          );
        }

        const response = await guestService.getMenu(
          qrToken,
          shouldResumeSession ? savedSessionId : null,
        );

        if (!isMounted) return;

        const menuData = response.data;

        setMenu(menuData);

        if (menuData?.table?.sessionId) {
          try {
            sessionStorage.setItem(
              sessionStorageKey,
              menuData.table.sessionId,
            );
          } catch (storageError) {
            console.error("Unable to save guest session:", storageError);
          }
        }

        setSessionClosed(menuData?.table?.hasOpenSession === false);
      } catch (err) {
        if (isMounted) {
          setError(
            err.response?.data?.message ||
              "Unable to load the menu. Please try again.",
          );
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    fetchMenu();

    return () => {
      isMounted = false;
    };
  }, [qrToken]);

  // One-time session check.
  // Socket.IO handles live closure updates; no polling interval is needed.
  useEffect(() => {
    const sessionId = menu?.table?.sessionId;

    if (!qrToken || !sessionId || sessionClosed) return;

    let isMounted = true;

    const checkSessionStatus = async () => {
      try {
        const response = await guestService.getSessionStatus(
          qrToken,
          sessionId,
        );

        const status = response?.data ?? response;

        if (isMounted) {
          setBillingStatus({
            hasServedUnbilledOrders: Boolean(status?.hasServedUnbilledOrders),
            hasAssignedWaiter: Boolean(status?.hasAssignedWaiter),
            activeWaiterCall: status?.activeWaiterCall || null,
            activeBillRequest: status?.activeBillRequest || null,
            bills: status?.bills || [],
          });
        }

        if (isMounted && status?.hasOpenSession === false) {
          handleSessionClosed();
        }
      } catch (err) {
        console.error("Unable to check table session status:", err);
      }
    };

    checkSessionStatus();

    return () => {
      isMounted = false;
    };
  }, [qrToken, currentSessionId, sessionClosed]);

  const handleCallWaiter = async () => {
    if (!qrToken || !currentSessionId || requestingWaiterCall) return;
    setRequestingWaiterCall(true);
    setWaiterCallError("");
    try {
      const response = await guestService.callWaiter(qrToken, currentSessionId);
      const call = response?.data ?? response;
      setBillingStatus((current) => ({ ...current, activeWaiterCall: call }));
    } catch (err) {
      setWaiterCallError(
        err.response?.data?.message || "Unable to call your waiter. Please try again.",
      );
    } finally {
      setRequestingWaiterCall(false);
    }
  };

  const handleRequestBill = async () => {
    if (!qrToken || !currentSessionId || !requestedPaymentMethod || requestingBill) return;
    setRequestingBill(true);
    setBillRequestError("");
    try {
      await guestService.requestBill(qrToken, currentSessionId, requestedPaymentMethod);
      setBillingStatus((current) => ({
        ...current,
        activeBillRequest: {
          status: "PENDING",
          requestedAt: new Date(),
          requestedPaymentMethod,
        },
      }));
      setIsBillMethodModalOpen(false);
    } catch (err) {
      if (err.response?.data?.message?.toLowerCase().includes("already been requested")) {
        setBillingStatus((current) => ({
          ...current,
          activeBillRequest: { status: "PENDING" },
        }));
        setIsBillMethodModalOpen(false);
      } else {
        setBillRequestError(
          err.response?.data?.message || "Unable to request the bill. Please try again.",
        );
      }
    } finally {
      setRequestingBill(false);
    }
  };

  const handleSelectPaymentMethod = async (billId, method) => {
    if (!qrToken || !currentSessionId || savingPaymentMethod) return;
    setSavingPaymentMethod(billId);
    setBillRequestError("");
    try {
      await guestService.selectBillPaymentMethod({
        qrToken,
        sessionId: currentSessionId,
        billId,
        method,
      });
      setBillingStatus((current) => ({
        ...current,
        bills: current.bills.map((bill) =>
          bill.id === billId ? { ...bill, selectedPaymentMethod: method } : bill,
        ),
      }));
    } catch (err) {
      setBillRequestError(
        err.response?.data?.message || "Unable to save your payment choice. Please try again.",
      );
    } finally {
      setSavingPaymentMethod(null);
    }
  };

  // Connect to the guest namespace.
  // Guests can connect using either order tracking tokens or
  // QR token + session ID, even before placing their first order.
  const trackingTokensKey = trackedOrders
    .map((entry) => entry.trackingToken)
    .filter(Boolean)
    .sort()
    .join("|");

  useEffect(() => {
    if (!trackingLoaded) return;

    const trackingTokens = trackedOrders
      .map((entry) => entry.trackingToken)
      .filter(Boolean);

    if (!trackingTokens.length && (!qrToken || !currentSessionId)) {
      setSocketConnected(false);
      disconnectGuestTrackingSocket();
      return;
    }

    const socket = getGuestTrackingSocket(trackingTokens, {
      qrToken,
      sessionId: currentSessionId,
    });

    if (!socket) {
      setSocketConnected(false);
      return;
    }

    let isMounted = true;

    // Refresh billing and session state after connecting or reconnecting.
    const checkCurrentSession = async () => {
      if (!qrToken || !currentSessionId || sessionClosed) return;

      try {
        const response = await guestService.getSessionStatus(
          qrToken,
          currentSessionId,
        );

        const status = response?.data ?? response;

        if (!isMounted) return;

        setBillingStatus({
          hasServedUnbilledOrders: Boolean(status?.hasServedUnbilledOrders),
          hasAssignedWaiter: Boolean(status?.hasAssignedWaiter),
          activeWaiterCall: status?.activeWaiterCall || null,
          activeBillRequest: status?.activeBillRequest || null,
          bills: status?.bills || [],
        });

        if (isMounted && status?.hasOpenSession === false) {
          handleSessionClosed();
        }
      } catch (err) {
        console.error(
          "Unable to recover table session status after socket connection:",
          err,
        );
      }
    };

    const handleConnect = () => {
      setSocketConnected(true);

      checkCurrentSession();

      // Recover order updates missed while disconnected.
      trackedOrders.forEach(async (entry) => {
        try {
          const response = await guestService.trackOrder(
            entry.trackingToken,
          );

          const latestOrder = getTrackingOrder(response);

          if (!isMounted) return;

          setTrackedOrders((current) =>
            current.map((item) =>
              item.orderId === entry.orderId
                ? {
                    ...item,
                    order: latestOrder,
                    restoreFailed: false,
                  }
                : item,
            ),
          );
        } catch (err) {
          if (!isMounted) return;

          if (isInvalidTrackingToken(err)) {
            setTrackedOrders((current) =>
              current.filter((item) => item.orderId !== entry.orderId),
            );
          }
        }
      });
    };

    const handleDisconnect = () => {
      setSocketConnected(false);
    };

    const handleConnectError = () => {
      setSocketConnected(false);

      setTrackingError(
        "Live updates are temporarily unavailable. Your saved tracking access is still available.",
      );
    };

    const handleOrderUpdate = (payload) => {
      if (!payload?.id) return;

      if (
        payload.sessionId === currentSessionId &&
        payload.status === "SERVED"
      ) {
        // Make billing available as soon as any guest's order is served,
        // then reconcile with the server so already-billed orders stay hidden.
        setBillingStatus((current) => ({
          ...current,
          hasServedUnbilledOrders: true,
        }));

        checkCurrentSession();
      }

      setTrackedOrders((current) =>
        current.map((entry) =>
          entry.orderId === payload.id
            ? {
                ...entry,
                order: {
                  ...(entry.order || {}),
                  ...payload,
                },
                restoreFailed: false,
              }
            : entry,
        ),
      );

      setTrackingError("");
    };

    const handleTableSessionClosed = (payload) => {
      if (
        !payload?.sessionId ||
        payload.sessionId !== currentSessionId
      ) {
        return;
      }

      handleSessionClosed();
    };

    const handleBillingStatusUpdate = (payload) => {
      if (payload?.sessionId !== currentSessionId) return;
      checkCurrentSession();
    };

    const handleMenuItemAvailabilityUpdate = (payload) => {
      if (
        !payload?.menuItemId ||
        typeof payload.isAvailable !== "boolean"
      ) {
        return;
      }

      setMenu((current) => {
        if (!current?.categories) return current;

        return {
          ...current,
          categories: current.categories.map((category) => ({
            ...category,
            menuItems: category.menuItems.map((item) =>
              item.id === payload.menuItemId
                ? { ...item, isAvailable: payload.isAvailable }
                : item,
            ),
          })),
        };
      });
    };

    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDisconnect);
    socket.on("connect_error", handleConnectError);
    socket.on("order:updated", handleOrderUpdate);
    socket.on("billing:status:updated", handleBillingStatusUpdate);
    socket.on("table-session:closed", handleTableSessionClosed);
    socket.on(
      "menu:item-availability-updated",
      handleMenuItemAvailabilityUpdate,
    );

    if (socket.connected) {
      handleConnect();
    }

    return () => {
      isMounted = false;

      socket.off("connect", handleConnect);
      socket.off("disconnect", handleDisconnect);
      socket.off("connect_error", handleConnectError);
      socket.off("order:updated", handleOrderUpdate);
      socket.off("billing:status:updated", handleBillingStatusUpdate);
      socket.off("table-session:closed", handleTableSessionClosed);
      socket.off(
        "menu:item-availability-updated",
        handleMenuItemAvailabilityUpdate,
      );

      disconnectGuestTrackingSocket();
    };
  }, [
    trackingLoaded,
    trackingTokensKey,
    qrToken,
    currentSessionId,
  ]);

  const refreshTrackedOrder = async (entry) => {
    try {
      setRefreshingOrderId(entry.orderId);
      setTrackingError("");

      const response = await guestService.trackOrder(entry.trackingToken);
      const latestOrder = getTrackingOrder(response);

      setTrackedOrders((current) =>
        current.map((item) =>
          item.orderId === entry.orderId
            ? {
                ...item,
                order: latestOrder,
                restoreFailed: false,
              }
            : item,
        ),
      );
    } catch (err) {
      console.error("Order tracking refresh failed:", err);

      if (isInvalidTrackingToken(err)) {
        setTrackedOrders((current) =>
          current.filter((item) => item.orderId !== entry.orderId),
        );

        setTrackingError("This order's tracking access is no longer valid.");
      } else {
        setTrackingError(
          err.response?.data?.message ||
            "Unable to refresh this order. Your tracking access has been retained. Please try again.",
        );
      }
    } finally {
      setRefreshingOrderId(null);
    }
  };

  const addTrackedOrder = (order) => {
    if (!order?.id || !order?.trackingToken) {
      setTrackingError(
        "Your order was placed, but tracking access was not returned. Please contact restaurant staff for an update.",
      );
      return;
    }

    const newEntry = {
      orderId: order.id,
      trackingToken: order.trackingToken,
      sessionId: menu?.table?.sessionId || null,
      order,
    };

    setTrackedOrders((current) => {
      const existing = current.find((entry) => entry.orderId === order.id);

      if (existing) {
        return current.map((entry) =>
          entry.orderId === order.id ? newEntry : entry,
        );
      }

      return [newEntry, ...current];
    });

    setTrackingError("");
  };

  const addToCart = (item, variant = null) => {
    if (sessionClosed || !menu?.table?.hasOpenSession || isPlacingOrder) {
      return;
    }

    const price = Number(variant ? variant.price : item.price);

    if (!Number.isFinite(price) || price < 0) return;

    const cartKey = `${item.id}-${variant?.id || "default"}`;

    setCart((currentCart) => {
      const existing = currentCart.find((entry) => entry.key === cartKey);

      if (existing) {
        return currentCart.map((entry) =>
          entry.key === cartKey
            ? { ...entry, quantity: entry.quantity + 1 }
            : entry,
        );
      }

      return [
        ...currentCart,
        {
          key: cartKey,
          itemId: item.id,
          variantId: variant?.id || null,
          name: item.name,
          variantName: variant?.name || null,
          foodType: item.foodType,
          price,
          quantity: 1,
          notes: "",
        },
      ];
    });
  };

  const updateItemInstructions = (key, notes) => {
    if (isPlacingOrder || sessionClosed) return;

    setCart((currentCart) => currentCart.map((entry) => (
      entry.key === key ? { ...entry, notes } : entry
    )));
  };

  const updateQuantity = (key, change) => {
    if (isPlacingOrder || sessionClosed) return;

    setCart((currentCart) =>
      currentCart
        .map((entry) =>
          entry.key === key
            ? { ...entry, quantity: entry.quantity + change }
            : entry,
        )
        .filter((entry) => entry.quantity > 0),
    );
  };

  const removeFromCart = (key) => {
    if (isPlacingOrder || sessionClosed) return;

    setCart((currentCart) => currentCart.filter((entry) => entry.key !== key));
  };

  const getCartQuantity = (itemId, variantId = null) => {
    const entry = cart.find(
      (item) => item.itemId === itemId && item.variantId === variantId,
    );

    return entry?.quantity || 0;
  };

  const cartCount = cart.reduce((total, entry) => total + entry.quantity, 0);

  const cartTotal = cart.reduce(
    (total, entry) => total + entry.price * entry.quantity,
    0,
  );

  const formatPrice = (price) =>
    `${menu?.restaurant?.currency || ""} ${Number(price).toFixed(2)}`;

  const handlePlaceOrder = async () => {
    const { table } = menu || {};

    if (
      orderSubmissionRef.current ||
      !qrToken ||
      sessionClosed ||
      !table?.hasOpenSession ||
      !table?.sessionId ||
      cart.length === 0
    ) {
      return;
    }

    orderSubmissionRef.current = true;
    setIsPlacingOrder(true);
    setOrderError("");

    try {
      const payload = {
        qrToken,
        sessionId: table.sessionId,
        items: cart.map((entry) => ({
          menuItemId: entry.itemId,
          variantId: entry.variantId,
          quantity: entry.quantity,
          ...(entry.notes?.trim() ? { notes: entry.notes.trim() } : {}),
        })),
      };

      if (!idempotencyKeyRef.current) {
        idempotencyKeyRef.current = generateIdempotencyKey();
      }

      const response = await guestService.placeOrder(
        payload,
        idempotencyKeyRef.current,
      );

      const order = response.data?.data ?? response.data;

      addTrackedOrder(order);

      setPlacedOrder(order);
      setCart([]);
      setIsCartOpen(false);

      idempotencyKeyRef.current = null;
    } catch (err) {
      console.error("Guest order placement failed:", err);

      if (isSessionClosedError(err)) {
        handleSessionClosed();
        return;
      }

      if (!err.response) {
        setOrderError(
          "We couldn't confirm your order because the connection was interrupted. Please try again. Your previous request will be checked to prevent duplicate orders.",
        );
      } else {
        setOrderError(
          err.response.data?.message ||
            "We couldn't place your order. Please try again.",
        );
      }
    } finally {
      orderSubmissionRef.current = false;
      setIsPlacingOrder(false);
    }
  };

  const filteredCategories = menu?.categories
    ?.map((category) => ({
      ...category,
      menuItems: category.menuItems.filter((item) =>
        item.name.toLowerCase().includes(searchTerm.trim().toLowerCase()),
      ),
    }))
    .filter((category) => category.menuItems.length > 0);

  const scrollToCategory = (categoryId) => {
    const element = categoryRefs.current[categoryId];

    if (element) {
      element.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });

      setIsCategoryOpen(false);
    }
  };

  const renderOrderTimeline = (order) => {
    const itemStages = [
      ["WAITING", "Waiting for kitchen", null],
      ["PREPARING", "Preparing", "preparingAt"],
      ["READY", "Ready for pickup", "readyAt"],
      ["PICKED_UP", "Picked up by waiter", "pickedUpAt"],
      ["SERVED", "Served at your table", "servedAt"],
    ];
    const statusIndex = (status) => itemStages.findIndex(([key]) => key === status);
    const itemsHaveProgress = Array.isArray(order.items) &&
      order.items.length > 0 && order.items.every((item) => item.status);

    if (itemsHaveProgress) {
      return (
        <div className="guest-item-progress-list" aria-label="Dish progress">
          {order.items.map((item) => {
            const index = statusIndex(item.status);
            const current = itemStages[Math.max(0, index)];
            const isCancelled = item.status === "CANCELLED" || item.cancelledAt;
            return (
              <section className="guest-item-progress" key={item.id}>
                <div className="guest-item-progress-heading">
                  <div>
                    <strong>{item.itemName}{item.variantName ? ` · ${item.variantName}` : ""}</strong>
                    <span>{(item.course && item.course.toUpperCase() !== "OTHER" ? item.course : item.categoryName || "Menu item")} · Qty {item.quantity}</span>
                  </div>
                  <span className={`guest-item-progress-badge ${isCancelled ? "cancelled" : ""}`}>
                    {isCancelled ? "Cancelled" : current[1]}
                  </span>
                </div>
                {isCancelled ? (
                  <div className="guest-tracking-cancelled">
                    <AlertCircle size={16} />
                    <span>This item was cancelled by the waiter.</span>
                  </div>
                ) : (
                  <div
                    className={`guest-item-progress-track ${item.status === "SERVED" ? "is-complete" : ""}`}
                    style={{ "--progress": `${Math.max(0, index) * 20}%` }}
                  >
                    {itemStages.map(([key, label, timestampKey], stageIndex) => {
                      const completed = item.status === "SERVED" || stageIndex < index;
                      const active = stageIndex === index;
                      return (
                        <div
                          key={key}
                          className={`guest-item-progress-stage ${completed ? "completed" : ""} ${active ? "active" : ""}`}
                        >
                          <span className="guest-item-progress-dot">{completed ? "✓" : stageIndex + 1}</span>
                          <span>{label}</span>
                          {timestampKey && item[timestampKey] && (
                            <small>{formatTimelineDate(item[timestampKey])}</small>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      );
    }

    // Legacy fallback for orders created before item progress was deployed.
    const currentIndex = order.status === "SERVED" ? timelineSteps.length - 1
      : order.status === "READY" ? 3
        : order.status === "PICKED_UP" ? 4
          : order.status === "PREPARING" ? 2
            : order.waiterConfirmedAt ? 2 : 1;
    return (
      <div className="guest-tracking-timeline">
        {order.status === "CANCELLED" ? (
          <div className="guest-tracking-cancelled"><AlertCircle size={18} /><span>Order cancelled</span></div>
        ) : timelineSteps.map((step, index) => {
          const completed = order.status === "SERVED" || index < currentIndex;
          const active = index === currentIndex && order.status !== "SERVED";
          const Icon = completed ? CheckCircle2 : active ? step.icon : Clock;
          return (
            <div key={step.status} className={`guest-tracking-step ${completed ? "completed" : ""} ${active ? "active" : ""}`}>
              <div className="guest-tracking-step-icon"><Icon size={17} /></div>
              <div className="guest-tracking-step-content">
                <strong>{step.label}</strong>
                <span>{step.status === "WAITER_CONFIRMED" && !order.waiterConfirmedAt ? "Your waiter will confirm the order and table." : step.description}</span>
                {order[step.timestampKey] && <small>{formatTimelineDate(order[step.timestampKey])}</small>}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  if (loading || !trackingLoaded) {
    return (
      <div className="guest-state">
        <span className="app-spinner app-spinner-lg" />
        <p>Preparing your menu...</p>
      </div>
    );
  }

  // Show this screen when the original table session is closed.
  if (sessionClosed) {
    return (
      <div className="guest-page guest-session-closed">
        <div className="guest-session-closed-card">
          <div className="guest-session-closed-icon">
            <CheckCircle2 size={42} />
          </div>

          <span className="guest-session-closed-eyebrow">
            SESSION COMPLETED
          </span>

          <h1>Thank You for Visiting!</h1>

          <p>
            We hope you enjoyed your experience at{" "}
            <strong>{menu?.restaurant?.name || "our restaurant"}</strong>.
          </p>

          <span className="guest-session-closed-message">
            Your table session has ended. We look forward to welcoming you
            again!
          </span>
        </div>
      </div>
    );
  }

  if (error || !menu) {
    return (
      <div className="guest-state">
        <AlertCircle size={40} />
        <h2>Menu unavailable</h2>
        <p>{error || "Unable to load the restaurant menu."}</p>

        <button
          className="app-refresh-button guest-retry-button"
          onClick={() => window.location.reload()}
        >
          <RefreshCw size={16} />
          Try again
        </button>
      </div>
    );
  }

  const { restaurant, table, categories } = menu;
  const hasOutstandingBill = billingStatus.bills.some((bill) =>
    ["AWAITING_PAYMENT", "PARTIALLY_PAID"].includes(bill.status),
  );

  // Show only orders belonging to the current table session.
  const currentSessionTrackedOrders = trackedOrders.filter(
    (entry) => entry.sessionId === table.sessionId,
  );

  const latestTrackedOrder = currentSessionTrackedOrders[0] || null;

  const previousTrackedOrders = currentSessionTrackedOrders.slice(1);

  const isCompletedOrder = (order) =>
    ["SERVED", "CANCELLED"].includes(order?.status);

  const previousActiveOrders = previousTrackedOrders.filter(
    (entry) => !isCompletedOrder(entry.order),
  );

  const completedTrackedOrders = previousTrackedOrders.filter((entry) =>
    isCompletedOrder(entry.order),
  );

  const togglePreviousOrder = (orderId) => {
    setExpandedPreviousOrders((current) => {
      const next = new Set(current);

      if (next.has(orderId)) {
        next.delete(orderId);
      } else {
        next.add(orderId);
      }

      return next;
    });
  };

  const renderTrackingCard = (entry, { compact = false, history = false } = {}) => {
    const order = entry.order || {};
    const isRefreshing = refreshingOrderId === entry.orderId;
    const isExpanded = expandedPreviousOrders.has(entry.orderId);

    return (
      <article
        className={`guest-tracking-card ${
          compact ? "guest-tracking-card-compact" : "guest-tracking-card-latest"
        }`}
        key={entry.orderId}
      >
        <div className="guest-tracking-card-header">
          <div>
            <span>Order #{entry.orderId.slice(0, 8).toUpperCase()}</span>
            <h3>
              {order.status
                ? formatOrderStatus(order.status)
                : "Status temporarily unavailable"}
            </h3>
          </div>

          {history ? (
            <span className="guest-tracking-history-status">
              {order.status === "CANCELLED" ? "Cancelled" : "Completed"}
            </span>
          ) : compact ? (
            <button
              type="button"
              className="guest-tracking-expand-button"
              onClick={() => togglePreviousOrder(entry.orderId)}
              aria-expanded={isExpanded}
            >
              {isExpanded ? "Hide details" : "View details"}
              <ChevronRight
                size={17}
                className={isExpanded ? "expanded" : ""}
              />
            </button>
          ) : (
            <button
              type="button"
              className="app-refresh-button app-refresh-button--icon"
              onClick={() => refreshTrackedOrder(entry)}
              disabled={isRefreshing}
              aria-label="Refresh order status"
              title="Refresh order status"
            >
              <RefreshCw
                size={17}
                className={isRefreshing ? "guest-refresh-spinning" : ""}
              />
            </button>
          )}
        </div>

        {(!compact || isExpanded || history) && (
          <>
            {compact && !history && (
              <button
                type="button"
                className="app-refresh-button guest-tracking-compact-refresh"
                onClick={() => refreshTrackedOrder(entry)}
                disabled={isRefreshing}
                aria-label="Refresh order status"
                title="Refresh order status"
              >
                <RefreshCw
                  size={15}
                  className={isRefreshing ? "guest-refresh-spinning" : ""}
                />
                Refresh status
              </button>
            )}

            <div className="guest-tracking-order-info">
              <div>
                <span>Table</span>
                <strong>
                  {order.table?.tableNumber ?? table.tableNumber}
                </strong>
              </div>

              <div>
                <span>Placed</span>
                <strong>{formatTimelineDate(order.placedAt) || "—"}</strong>
              </div>

              <div>
                <span>Total</span>
                <strong>{formatPrice(order.totalAmount ?? 0)}</strong>
              </div>
            </div>

            {order.status === "PLACED" && !order.waiterConfirmedAt && (
              <div className="guest-tracking-pending-confirmation">
                <Clock size={16} />
                Waiter will confirm the order and table before the kitchen starts.
              </div>
            )}

            {Array.isArray(order.items) && order.items.length > 0 &&
              !order.items.every((item) => item.status) && (
              <div className="guest-tracking-items">
                {order.items.map((item, index) => (
                  <div
                    key={`${entry.orderId}-${index}`}
                    className="guest-tracking-item"
                  >
                    <span>
                      {item.quantity} × {item.itemName}
                      {item.variantName ? ` (${item.variantName})` : ""}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {order.status && renderOrderTimeline(order)}
            {!compact && order.status === "PREPARING" && (
              <div className="guest-tracking-status-note">
                <ChefHat size={22} />
                <span>Your food is being prepared with care.</span>
              </div>
            )}
          </>
        )}
      </article>
    );
  };

  return (
    <div className="guest-page">
      <header className="guest-header">
        <div className="guest-header-brand">
          <RestoraBrandIcon className="guest-brand-icon" />

          <div>
            <h1>{restaurant.name}</h1>
            <p>Welcome! Explore our menu.</p>
          </div>
        </div>

        {categories.length > 0 && (
          <div className="guest-header-search">
            <div className="guest-search-wrapper">
              <Search size={19} />

              <input
                type="text"
                className="guest-search-input"
                placeholder="Search dishes..."
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
              />

              {searchTerm && (
                <button
                  className="guest-search-clear"
                  onClick={() => setSearchTerm("")}
                  aria-label="Clear search"
                >
                  <X size={18} />
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      <section className="guest-table-info">
        <div>
          <span>Your table</span>
          <strong>{table.name || `Table ${table.tableNumber}`}</strong>
        </div>

        <span
          className={`guest-session-status ${
            table.hasOpenSession ? "active" : "inactive"
          }`}
        >
          {table.hasOpenSession ? "Ready to order" : "Waiting for staff"}
        </span>
      </section>

      {table.hasOpenSession && !sessionClosed &&
        (billingStatus.hasAssignedWaiter || billingStatus.activeWaiterCall) && (
          <section className="guest-waiter-call">
            <div className="guest-waiter-call-copy">
              <strong>{billingStatus.activeWaiterCall ? "Your waiter has been notified" : "Need anything?"}</strong>
              <span>{billingStatus.activeWaiterCall ? "They’ll come to your table shortly." : "Call your waiter directly from here."}</span>
            </div>
            <button
              type="button"
              className="guest-waiter-call-button"
              onClick={handleCallWaiter}
              disabled={requestingWaiterCall || Boolean(billingStatus.activeWaiterCall)}
            >
              <Bell size={17} />
              {requestingWaiterCall ? "Calling…" : billingStatus.activeWaiterCall ? "Waiter notified" : "Call waiter"}
            </button>
            {waiterCallError && <p className="guest-waiter-call-error">{waiterCallError}</p>}
          </section>
        )}

      {!table.hasOpenSession && (
        <div className="guest-notice">
          A staff member needs to open your table session before you can place
          an order.
        </div>
      )}

      {table.hasOpenSession &&
        !sessionClosed &&
        (billingStatus.hasServedUnbilledOrders ||
          billingStatus.activeBillRequest ||
          billingStatus.bills.length > 0) && (
        <section className="guest-billing-panel">
          <div className="guest-billing-topline">
            <span className="guest-billing-kicker">TABLE BILLING</span>
            <span className={`guest-billing-status ${billingStatus.activeBillRequest ? "pending" : billingStatus.hasServedUnbilledOrders ? "ready" : "settled"}`}>
              {billingStatus.activeBillRequest ? <><Clock3 size={13} /> Request sent</> : billingStatus.hasServedUnbilledOrders ? <><CheckCircle2 size={13} /> Ready when you are</> : hasOutstandingBill ? <><Clock3 size={13} /> Payment due</> : <><CheckCircle2 size={13} /> Settled</>}
            </span>
          </div>

          <div className="guest-billing-heading">
            <div className="guest-billing-icon"><Receipt size={22} /></div>
            <div className="guest-billing-copy">
              <h2>
                {billingStatus.activeBillRequest
                  ? "Your bill is on its way"
                  : billingStatus.hasServedUnbilledOrders
                    ? "Ready for the bill?"
                    : hasOutstandingBill
                      ? "Complete your payment"
                      : "Your bills are settled"}
              </h2>
              <p>
                {billingStatus.activeBillRequest
                  ? "The cashier will prepare it and your waiter will bring it. You can keep ordering while you wait."
                  : billingStatus.hasServedUnbilledOrders
                    ? "Request a bill for served dishes. Everyone at the table can keep ordering."
                    : hasOutstandingBill
                      ? "Choose Cash or UPI. Staff will confirm the payment before closing your table."
                      : "All generated bills for this table session have been paid."}
              </p>
            </div>
          </div>

          {billingStatus.activeBillRequest ? (
            <div className="guest-billing-pending">
              <span className="guest-billing-pulse" />
              <span>
                {billingStatus.activeBillRequest.requestedPaymentMethod
                  ? `Requested with ${billingStatus.activeBillRequest.requestedPaymentMethod}`
                  : "Bill request sent to the cashier"}
              </span>
            </div>
          ) : billingStatus.hasServedUnbilledOrders ? (
            <button className="guest-billing-button" onClick={() => setIsBillMethodModalOpen(true)} disabled={requestingBill}>
              <Receipt size={17} />
              Request a bill
            </button>
          ) : null}
          {billRequestError && <p className="guest-billing-error">{billRequestError}</p>}

          {billingStatus.bills.length > 0 && (
            <div className="guest-bills-list">
              <div className="guest-bills-heading">
                <span>Your bills</span>
                <small>{billingStatus.bills.length} {billingStatus.bills.length === 1 ? "bill" : "bills"}</small>
              </div>
              {billingStatus.bills.map((bill) => (
                <article className="guest-bill-entry" key={bill.id}>
                  <div className="guest-bill-summary">
                    <div className="guest-bill-number">
                      <span>{bill.billNumber}</span>
                      <small>{new Date(bill.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</small>
                    </div>
                    <div className="guest-bill-total">
                      <span>{formatPrice(bill.totalAmount)}</span>
                      <small className={`guest-bill-state ${bill.status.toLowerCase().replaceAll("_", "-")}`}>
                        {bill.status === "PAID" ? "Paid" : bill.status === "PARTIALLY_PAID" ? "Partially paid" : bill.status === "CANCELLED" ? "Cancelled" : "Awaiting payment"}
                      </small>
                    </div>
                  </div>
                  {!["PAID", "CANCELLED"].includes(bill.status) && (
                    <div className="guest-payment-choice">
                      {bill.selectedPaymentMethod ? (
                        <>
                          <span className="guest-payment-prompt">
                            Payment method: <strong>{bill.selectedPaymentMethod}</strong>
                          </span>
                          <small>
                            {bill.selectedPaymentMethod === "CASH"
                              ? "Your waiter will bring the bill. Staff will confirm cash payment."
                              : "Your waiter will bring the bill. Staff will verify your UPI payment."}
                          </small>
                        </>
                      ) : (
                        <>
                          <span className="guest-payment-prompt">Choose how you’d like to pay</span>
                          <div className="guest-payment-options">
                            {[{ value: "CASH", label: "Cash", Icon: Banknote }, { value: "UPI", label: "UPI", Icon: Smartphone }].map(({ value, label, Icon }) => (
                              <button
                                type="button"
                                key={value}
                                className={bill.selectedPaymentMethod === value ? "selected" : ""}
                                onClick={() => handleSelectPaymentMethod(bill.id, value)}
                                disabled={savingPaymentMethod === bill.id}
                              >
                                <Icon size={17} />
                                <span>{label}</span>
                              </button>
                            ))}
                          </div>
                          <small>Staff will confirm cash or verify your UPI payment.</small>
                        </>
                      )}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {isBillMethodModalOpen && (
        <div className="guest-bill-method-overlay" role="presentation" onClick={() => !requestingBill && setIsBillMethodModalOpen(false)}>
          <section
            className="guest-bill-method-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="guest-bill-method-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="guest-bill-method-icon"><Receipt size={23} /></div>
            <span className="guest-bill-method-eyebrow">BEFORE WE PREPARE IT</span>
            <h2 id="guest-bill-method-title">How would you like to pay?</h2>
            <p>Choose a payment method now. The cashier will prepare the bill and your waiter will bring it to the table.</p>
            <div className="guest-bill-method-options">
              {[{ value: "CASH", label: "Cash", description: "Pay your waiter at the table", Icon: Banknote }, { value: "UPI", label: "UPI", description: "Pay by UPI; staff will verify", Icon: Smartphone }].map(({ value, label, description, Icon }) => (
                <button
                  type="button"
                  key={value}
                  className={requestedPaymentMethod === value ? "selected" : ""}
                  onClick={() => setRequestedPaymentMethod(value)}
                  aria-pressed={requestedPaymentMethod === value}
                >
                  <span className="guest-bill-method-choice-icon"><Icon size={19} /></span>
                  <span className="guest-bill-method-choice-copy"><strong>{label}</strong><small>{description}</small></span>
                  {requestedPaymentMethod === value && <CheckCircle2 size={18} />}
                </button>
              ))}
            </div>
            {billRequestError && <p className="guest-billing-error">{billRequestError}</p>}
            <div className="guest-bill-method-actions">
              <button type="button" className="guest-bill-method-cancel" onClick={() => setIsBillMethodModalOpen(false)} disabled={requestingBill}>Not now</button>
              <button type="button" className="guest-bill-method-submit" onClick={handleRequestBill} disabled={!requestedPaymentMethod || requestingBill}>
                {requestingBill ? "Sending request…" : "Request bill"}
              </button>
            </div>
          </section>
        </div>
      )}

      {currentSessionTrackedOrders.length > 0 && (
        <section className="guest-tracking-section">
          <div className="guest-tracking-heading">
            <div>
              <span>YOUR ORDER</span>
              <h2>
                Order #{latestTrackedOrder?.orderId.slice(0, 8).toUpperCase()}
              </h2>
              <p>
                Table {latestTrackedOrder?.order?.table?.tableNumber ?? table.tableNumber}
                {Array.isArray(latestTrackedOrder?.order?.items) && latestTrackedOrder.order.items.length > 0
                  ? ` · ${latestTrackedOrder.order.items.map((item) => item.itemName).join(", ")}`
                  : ""}
              </p>

              <small
                className={`live-connection-status ${
                  socketConnected ? "connected" : "connecting"
                }`}
              >
                <span className="connection-dot" />
                {socketConnected
                  ? "Live updates connected"
                  : "Connecting to live updates..."}
              </small>
            </div>
          </div>

          {trackingError && (
            <div className="guest-order-error">
              <AlertCircle size={16} />
              <span>{trackingError}</span>
            </div>
          )}

          <div className="guest-tracking-list">
            {latestTrackedOrder && (
              <div className="guest-tracking-latest">
                {renderTrackingCard(latestTrackedOrder)}
              </div>
            )}

            {previousActiveOrders.length > 0 && (
              <div className="guest-tracking-previous">
                <div className="guest-tracking-group-heading">
                  <h3>Previous active orders</h3>
                  <span>{previousActiveOrders.length}</span>
                </div>

                <div className="guest-tracking-previous-list">
                  {previousActiveOrders.map((entry) =>
                    renderTrackingCard(entry, { compact: true }),
                  )}
                </div>
              </div>
            )}

            {completedTrackedOrders.length > 0 && (
              <div className={`guest-tracking-history ${showCompletedOrders ? "expanded" : ""}`}>
                <button
                  type="button"
                  className="guest-tracking-history-toggle"
                  onClick={() => setShowCompletedOrders((current) => !current)}
                  aria-expanded={showCompletedOrders}
                >
                  <div>
                    <h3>Order history</h3>
                    <span>
                      {completedTrackedOrders.length} completed or cancelled
                    </span>
                  </div>

                  <ChevronRight
                    size={19}
                    className={showCompletedOrders ? "expanded" : ""}
                  />
                </button>

                {showCompletedOrders && (
                  <div className="guest-tracking-previous-list guest-tracking-history-list">
                    {completedTrackedOrders.map((entry) =>
                      renderTrackingCard(entry, { compact: true, history: true }),
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      <main className="guest-menu-content">
        <div className="guest-menu-heading">
          <span>OUR MENU</span>
          <h2>Discover something delicious</h2>
        </div>

        {categories.length === 0 ? (
          <div className="guest-empty-menu">
            No menu items are currently available.
          </div>
        ) : filteredCategories.length === 0 ? (
          <div className="guest-search-empty">
            <Search size={30} />
            <h3>No dishes found</h3>
            <p>Try searching with a different dish name.</p>

            <button onClick={() => setSearchTerm("")}>Clear search</button>
          </div>
        ) : (
          filteredCategories.map((category) => (
            <section
              className="guest-category"
              key={category.id}
              ref={(element) => {
                categoryRefs.current[category.id] = element;
              }}
              id={`guest-category-${category.id}`}
            >
              <div className="guest-category-heading">
                <h3>{category.name}</h3>

                {category.description && <p>{category.description}</p>}
              </div>

              <div className="guest-items-grid">
                {category.menuItems.map((item) => {
                  const selectedVariantId = selectedVariants[item.id] || "";
                  const selectedVariant = item.variants?.find(
                    (variant) => variant.id === selectedVariantId,
                  );
                  const selectedVariantAvailable =
                    item.isAvailable && Boolean(selectedVariant?.isAvailable);

                  const selectedVariantQuantity = selectedVariantId
                    ? getCartQuantity(item.id, selectedVariantId)
                    : 0;

                  const itemQuantity = getCartQuantity(item.id);

                  return (
                    <article className="guest-menu-item" key={item.id}>
                      {item.imageUrl ? (
                        <img
                          className="guest-item-image"
                          src={item.imageUrl}
                          alt={item.name}
                        />
                      ) : (
                        <div className="guest-item-placeholder">
                          <UtensilsCrossed size={28} />
                        </div>
                      )}

                      <div className="guest-item-details">
                        <div className="guest-item-title-row">
                          <div className="guest-item-name-and-status">
                            <h4>{item.name}</h4>
                            {!item.isAvailable && (
                              <span className="guest-unavailable-badge">
                                Unavailable
                              </span>
                            )}
                          </div>

                          <span
                            className={`guest-food-indicator ${
                              item.foodType === "NON_VEG" ? "non-veg" : "veg"
                            }`}
                            title={item.foodType.replace("_", " ")}
                            role="img"
                            aria-label={item.foodType.replace("_", " ")}
                          >
                            <span />
                          </span>
                        </div>

                        {item.description && (
                          <p className="guest-item-description">
                            {item.description}
                          </p>
                        )}

                        {item.preparationTime && (
                          <span className="guest-preparation-time">
                            <Clock size={13} />
                            {item.preparationTime} min
                          </span>
                        )}

                        {item.variants.length > 0 ? (
                          <div className="guest-cart-item-actions">
                            <select
                              className="guest-variant-select"
                              value={selectedVariantId}
                              onChange={(event) =>
                                setSelectedVariants((current) => ({
                                  ...current,
                                  [item.id]: event.target.value,
                                }))
                              }
                              disabled={
                                sessionClosed ||
                                !table.hasOpenSession ||
                                !item.isAvailable ||
                                isPlacingOrder
                              }
                            >
                              <option value="">Choose an option</option>

                              {item.variants.map((variant) => (
                                <option key={variant.id} value={variant.id}>
                                  {variant.name} - {formatPrice(variant.price)}
                                  {!variant.isAvailable ? " · Unavailable" : ""}
                                </option>
                              ))}
                            </select>

                            {selectedVariantQuantity > 0 ? (
                              <div className="guest-inline-quantity">
                                <button
                                  disabled={sessionClosed || isPlacingOrder}
                                  onClick={() =>
                                    updateQuantity(
                                      `${item.id}-${selectedVariantId}`,
                                      -1,
                                    )
                                  }
                                  aria-label="Decrease quantity"
                                >
                                  <Minus size={15} />
                                </button>

                                <strong>{selectedVariantQuantity}</strong>

                                <button
                                  disabled={
                                    sessionClosed ||
                                    isPlacingOrder ||
                                    !selectedVariantAvailable
                                  }
                                  onClick={() => {
                                    const variant = item.variants.find(
                                      (entry) => entry.id === selectedVariantId,
                                    );

                                    if (variant) {
                                      addToCart(item, variant);
                                    }
                                  }}
                                  aria-label="Increase quantity"
                                >
                                  <Plus size={15} />
                                </button>
                              </div>
                            ) : (
                              <button
                                className="guest-add-button"
                                disabled={
                                  sessionClosed ||
                                  !table.hasOpenSession ||
                                  !selectedVariantId ||
                                  !selectedVariantAvailable ||
                                  isPlacingOrder
                                }
                                onClick={() => {
                                  const variant = item.variants.find(
                                    (entry) => entry.id === selectedVariantId,
                                  );

                                  if (variant) {
                                    addToCart(item, variant);
                                  }
                                }}
                              >
                                {item.isAvailable &&
                                  (!selectedVariant || selectedVariant.isAvailable) && (
                                    <Plus size={16} />
                                  )}
                                {!item.isAvailable ||
                                (selectedVariant && !selectedVariant.isAvailable)
                                  ? "Unavailable"
                                  : "Add"}
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="guest-cart-item-actions">
                            <div className="guest-item-price">
                              {formatPrice(item.price)}
                            </div>

                            {itemQuantity > 0 ? (
                              <div className="guest-inline-quantity">
                                <button
                                  disabled={sessionClosed || isPlacingOrder}
                                  onClick={() =>
                                    updateQuantity(`${item.id}-default`, -1)
                                  }
                                  aria-label="Decrease quantity"
                                >
                                  <Minus size={15} />
                                </button>

                                <strong>{itemQuantity}</strong>

                                <button
                                  disabled={
                                    sessionClosed || isPlacingOrder || !item.isAvailable
                                  }
                                  onClick={() => addToCart(item)}
                                  aria-label="Increase quantity"
                                >
                                  <Plus size={15} />
                                </button>
                              </div>
                            ) : (
                              <button
                                className="guest-add-button"
                                disabled={
                                  sessionClosed ||
                                  !table.hasOpenSession ||
                                  !item.isAvailable ||
                                  isPlacingOrder
                                }
                                onClick={() => addToCart(item)}
                              >
                                {item.isAvailable ? <Plus size={16} /> : null}
                                {item.isAvailable ? "Add" : "Unavailable"}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </main>

      {categories.length > 0 && !searchTerm.trim() && (
        <div className="guest-category-navigation">
          {isCategoryOpen && (
            <div className="guest-category-popup">
              <div className="guest-category-popup-header">
                <strong>Browse Categories</strong>

                <button
                  onClick={() => setIsCategoryOpen(false)}
                  aria-label="Close categories"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="guest-category-popup-list">
                {categories.map((category) => (
                  <button
                    key={category.id}
                    type="button"
                    onClick={() => scrollToCategory(category.id)}
                  >
                    <span>{category.name}</span>
                    <ChevronRight size={16} />
                  </button>
                ))}
              </div>
            </div>
          )}

          <button
            type="button"
            className="guest-category-float-button"
            onClick={() => setIsCategoryOpen((current) => !current)}
            aria-label={
              isCategoryOpen ? "Close categories" : "Browse menu categories"
            }
            aria-expanded={isCategoryOpen}
            title="Browse menu categories"
          >
            {isCategoryOpen ? <X size={21} /> : <List size={21} />}
          </button>
        </div>
      )}

      {cartCount > 0 && table.hasOpenSession && !sessionClosed && (
        <button className="guest-cart-bar" onClick={() => setIsCartOpen(true)}>
          <span className="guest-cart-bar-count">
            <ShoppingCart size={19} />
            {cartCount} {cartCount === 1 ? "item" : "items"}
          </span>

          <strong>View Cart · {formatPrice(cartTotal)}</strong>
        </button>
      )}

      {isCartOpen && !sessionClosed && (
        <div
          className="guest-cart-overlay"
          onClick={() => {
            if (!isPlacingOrder) setIsCartOpen(false);
          }}
        >
          <section
            className="guest-cart-drawer"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="guest-cart-header">
              <div>
                <h2>Your Cart</h2>
                <p>{cartCount} items</p>
              </div>

              <button
                className="guest-cart-close"
                onClick={() => setIsCartOpen(false)}
                disabled={isPlacingOrder}
                aria-label="Close cart"
              >
                <X size={22} />
              </button>
            </div>

            <div className="guest-cart-items">
              {cart.map((entry) => (
                <div className="guest-cart-line" key={entry.key}>
                  <div className="guest-cart-line-info">
                    <strong>{entry.name}</strong>

                    {entry.variantName && <span>{entry.variantName}</span>}

                    <small>{formatPrice(entry.price)}</small>
                  </div>

                  <div className="guest-cart-line-actions">
                    <div className="guest-quantity-control">
                      <button
                        onClick={() => updateQuantity(entry.key, -1)}
                        disabled={isPlacingOrder}
                        aria-label="Decrease quantity"
                      >
                        <Minus size={14} />
                      </button>

                      <strong>{entry.quantity}</strong>

                      <button
                        onClick={() => updateQuantity(entry.key, 1)}
                        disabled={isPlacingOrder}
                        aria-label="Increase quantity"
                      >
                        <Plus size={14} />
                      </button>
                    </div>

                    <button
                      className="guest-remove-item"
                      onClick={() => removeFromCart(entry.key)}
                      disabled={isPlacingOrder}
                      aria-label="Remove item"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>

                  <label className="guest-item-instructions">
                    <span>Special instructions <small>(optional)</small></span>
                    <textarea
                      rows={2}
                      maxLength={250}
                      value={entry.notes || ""}
                      onChange={(event) => updateItemInstructions(entry.key, event.target.value)}
                      placeholder="e.g., less spicy, no onions"
                      aria-label={`Special instructions for ${entry.name}`}
                      disabled={isPlacingOrder}
                    />
                  </label>

                  <strong className="guest-cart-line-total">
                    {formatPrice(entry.price * entry.quantity)}
                  </strong>
                </div>
              ))}
            </div>

            <div className="guest-cart-summary">
              <div>
                <span>Subtotal</span>
                <strong>{formatPrice(cartTotal)}</strong>
              </div>

              <p>
                Taxes and additional charges, if applicable, will be calculated
                at checkout.
              </p>

              {orderError && (
                <div className="guest-order-error">
                  <AlertCircle size={16} />
                  <span>{orderError}</span>
                </div>
              )}

              <button
                className="guest-checkout-button"
                disabled={isPlacingOrder || cart.length === 0}
                onClick={handlePlaceOrder}
              >
                {isPlacingOrder
                  ? "Placing Order..."
                  : `Place Order · ${formatPrice(cartTotal)}`}
              </button>
            </div>
          </section>
        </div>
      )}

      {placedOrder && !sessionClosed && (
        <div className="guest-order-success-overlay">
          <div className="guest-order-success">
            <CheckCircle2 size={54} />

            <h2>Order Placed Successfully!</h2>

            <p>Your order has been sent to the kitchen.</p>
            <div className="guest-track-order">
              You can track your order on the menu page
            </div>

            <div className="guest-order-success-details">
              <div>
                <span>Order ID</span>
                <strong>{placedOrder.id?.slice(0, 8).toUpperCase()}</strong>
              </div>

              <div>
                <span>Table</span>
                <strong>
                  {placedOrder.table?.tableNumber ?? table.tableNumber}
                </strong>
              </div>

              <div>
                <span>Status</span>
                <strong>{formatOrderStatus(placedOrder.status)}</strong>
              </div>

              <div>
                <span>Total</span>
                <strong>{formatPrice(placedOrder.totalAmount)}</strong>
              </div>
            </div>

            <button
              className="guest-checkout-button"
              onClick={() => setPlacedOrder(null)}
            >
              Back to Menu
            </button>
          </div>
        </div>
      )}

      <footer className="guest-footer">
        <Leaf size={15} />
        <span>Thank you for dining with us.</span>
      </footer>
    </div>
  );
}

export default GuestMenu;
