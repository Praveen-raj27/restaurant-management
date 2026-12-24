
import { useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import {
  Bell,
  CheckCheck,
  ChevronDown,
  Clock,
  ClipboardList,
  Menu,
  LogOut,
  ReceiptText,
  UserRoundCheck,
  UserRoundX,
  X,
} from "lucide-react";

import { clearCredentials } from "../../features/auth/authSlice";
import authService from "../../features/auth/authService";
import { getRestaurantSocket } from "../../services/socket"; // Adjust this import to your actual socket service path.
import { disablePushNotifications, syncPushSubscription } from "../../services/pushNotifications";
import PushNotificationSettings from "./PushNotificationSettings";

const MAX_NOTIFICATIONS = 30;

const getRelativeTime = (timestamp) => {
  const seconds = Math.floor((Date.now() - timestamp) / 1000);

  if (seconds < 10) return "Just now";
  if (seconds < 60) return `${seconds}s ago`;

  const minutes = Math.floor(seconds / 60);

  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.floor(minutes / 60);

  if (hours < 24) return `${hours}h ago`;

  const days = Math.floor(hours / 24);

  return `${days}d ago`;
};

const getEntityId = (payload) => {
  return (
    payload?.id ||
    payload?.orderId ||
    payload?.billRequestId ||
    payload?.sessionId ||
    payload?.tableSessionId ||
    null
  );
};

const getEntityStatus = (payload) => {
  return (
    payload?.status ||
    payload?.orderStatus ||
    payload?.sessionStatus ||
    ""
  );
};

const getTableLabel = (payload) => {
  const tableNumber =
    payload?.table?.tableNumber ??
    payload?.tableNumber ??
    payload?.session?.table?.tableNumber;

  return tableNumber !== undefined && tableNumber !== null
    ? `Table ${tableNumber}`
    : "";
};

const createNotification = (eventName, payload) => {
  const tableLabel = getTableLabel(payload);
  const status = getEntityStatus(payload);



  const notificationTypes = {
    "order:new": {
      title: "New order received",
      message: tableLabel
        ? `A new order has been placed for ${tableLabel}.`
        : "A new order has been placed.",
      icon: ClipboardList,
    },

    "order:updated": {
      title: "Order updated",
      message: status
        ? `An order${tableLabel ? ` for ${tableLabel}` : ""} is now ${status.replaceAll("_", " ").toLowerCase()}.`
        : `An order${tableLabel ? ` for ${tableLabel}` : ""} has been updated.`,
      icon: ClipboardList,
    },

    "bill:request:new": {
      title: "Bill requested",
      message: tableLabel
        ? `A customer at ${tableLabel} has requested the bill.`
        : "A customer has requested the bill.",
      icon: ReceiptText,
    },

    "waiter:order:updated": {
      title: "Waiter order updated",
      message: status
        ? `An order${tableLabel ? ` for ${tableLabel}` : ""} is now ${status.replaceAll("_", " ").toLowerCase()}.`
        : `A waiter order${tableLabel ? ` for ${tableLabel}` : ""} has been updated.`,
      icon: ClipboardList,
    },

    "waiter:call:new": {
      title: "Guest needs you",
      message: tableLabel
        ? `A guest at ${tableLabel} is calling for assistance.`
        : "A guest is calling for assistance.",
      icon: Bell,
    },

    "waiter:session:assigned": {
      title: "Table session assigned",
      message: tableLabel
        ? `A session at ${tableLabel} has been assigned.`
        : "A table session has been assigned.",
      icon: UserRoundCheck,
    },

    "waiter:session:unassigned": {
      title: "Table session unassigned",
      message: tableLabel
        ? `A session at ${tableLabel} has been unassigned.`
        : "A table session has been unassigned.",
      icon: UserRoundX,
    },
  };

  const config = notificationTypes[eventName];

  if (!config) return null;

  return {
    ...config,
    eventName,
  };
};

function Topbar({ onMenuClick }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const {
    user,
    restaurant,
    membership,
    accessToken,
  } = useSelector((state) => state.auth);

  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isNotificationOpen, setIsNotificationOpen] = useState(false);

  const [notifications, setNotifications] = useState([]);

  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");

  const profileRef = useRef(null);
  const notificationRef = useRef(null);
  const notificationIdRef = useRef(0);
  const processedEventsRef = useRef(new Set());

  const roleName = membership?.role?.name || "Restaurant User";

  const formattedRole = roleName
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (char) => char.toUpperCase());

  const unreadCount = notifications.filter(
    (notification) => !notification.read
  ).length;

  useEffect(() => {
    if (!membership?.id) return;
    // Rebind an existing device subscription when the staff session is restored.
    void syncPushSubscription().catch(() => {});
  }, [membership?.id]);

  // Subscribe to the existing shared restaurant socket.
  useEffect(() => {
    if (!accessToken) {
      setNotifications([]);
      processedEventsRef.current.clear();
      return;
    }

    const socket = getRestaurantSocket(accessToken);

    if (!socket) return;

    const eventNames = [
      "order:new",
      "order:updated",
      "bill:request:new",
      "waiter:order:updated",
      "waiter:session:assigned",
      "waiter:session:unassigned",
      "waiter:call:new",
    ];

    const handlers = {};

    const addNotification = (eventName, payload) => {
      const notification = createNotification(eventName, payload);

      if (!notification) return;

      const entityId = getEntityId(payload);
      const status = getEntityStatus(payload);
      const updatedAt =
        payload?.updatedAt ||
        payload?.updated_at ||
        "";

      // order:updated and waiter:order:updated can describe
      // the same underlying update, so normalize their event type.
      const eventCategory =
        eventName === "waiter:order:updated"
          ? "order:updated"
          : eventName;

      const fallbackPayload = (() => {
        try {
          return JSON.stringify(payload ?? {});
        } catch {
          return "";
        }
      })();

      const dedupeKey = [
        eventCategory,
        entityId || fallbackPayload,
        status,
        updatedAt,
      ].join(":");

      if (processedEventsRef.current.has(dedupeKey)) {
        return;
      }

      processedEventsRef.current.add(dedupeKey);

      // Keep the deduplication cache bounded.
      if (processedEventsRef.current.size > 200) {
        const oldestKey =
          processedEventsRef.current.values().next().value;

        processedEventsRef.current.delete(oldestKey);
      }

      const id = ++notificationIdRef.current;

      setNotifications((current) => [
        {
          id,
          ...notification,
          timestamp: Date.now(),
          read: false,
        },
        ...current,
      ].slice(0, MAX_NOTIFICATIONS));
    };

    eventNames.forEach((eventName) => {
      const handler = (payload) => {
        addNotification(eventName, payload);
      };

      handlers[eventName] = handler;
      socket.on(eventName, handler);
    });

    return () => {
      eventNames.forEach((eventName) => {
        socket.off(eventName, handlers[eventName]);
      });

      // Do not disconnect the shared socket here.
    };
  }, [accessToken]);

  // Close both dropdowns when clicking outside or pressing Escape.
  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (
        profileRef.current &&
        !profileRef.current.contains(event.target)
      ) {
        setIsDropdownOpen(false);
      }

      if (
        notificationRef.current &&
        !notificationRef.current.contains(event.target)
      ) {
        setIsNotificationOpen(false);
      }
    };

    const handleEscape = (event) => {
      if (event.key === "Escape") {
        setIsDropdownOpen(false);
        setIsNotificationOpen(false);
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  const handleMarkAsRead = (notificationId) => {
    setNotifications((current) =>
      current.map((notification) =>
        notification.id === notificationId
          ? { ...notification, read: true }
          : notification
      )
    );
  };

  const handleMarkAllAsRead = () => {
    setNotifications((current) =>
      current.map((notification) => ({
        ...notification,
        read: true,
      }))
    );
  };

  const handleLogout = async () => {
    if (isLoggingOut) return;

    setIsLoggingOut(true);
    setLogoutError("");

    try {
      await authService.logout();
      await disablePushNotifications().catch(() => {});

      dispatch(clearCredentials());

      setIsDropdownOpen(false);
      setIsNotificationOpen(false);

      navigate("/login", { replace: true });
    } catch (error) {
      console.error("Logout failed:", error);

      setLogoutError(
        error.response?.data?.message ||
          "Unable to logout. Please try again."
      );
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <header
      className={`topbar ${isNotificationOpen || isDropdownOpen ? "topbar-dropdown-open" : ""}`}
    >
      <div className="topbar-left">
        <button
          type="button"
          className="mobile-menu-button"
          onClick={onMenuClick}
          aria-label="Open navigation"
        >
          <Menu size={22} />
        </button>

        <span className="topbar-restaurant">
          {restaurant?.name || "Restaurant Workspace"}
        </span>
      </div>

      <div className="topbar-right">
        {/* Notifications */}
        <div
          className="notification-wrapper"
          ref={notificationRef}
        >
          <button
            type="button"
            className={`notification-button ${
              isNotificationOpen ? "notification-button-active" : ""
            }`}
            onClick={() => {
              setIsNotificationOpen((previous) => !previous);
              setIsDropdownOpen(false);
            }}
            aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}
            aria-expanded={isNotificationOpen}
            aria-haspopup="true"
          >
            <Bell size={19} />

            {unreadCount > 0 && (
              <span className="notification-badge">
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            )}
          </button>

          {isNotificationOpen && (
            <div className="notification-dropdown">
              <div className="notification-dropdown-header">
                <div>
                  <strong>Notifications</strong>
                  <span>
                    {unreadCount > 0
                      ? `${unreadCount} unread`
                      : "You're all caught up"}
                  </span>
                </div>

                <div className="notification-header-actions">
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      className="mark-all-read-button"
                      onClick={handleMarkAllAsRead}
                      title="Mark all as read"
                      aria-label="Mark all notifications as read"
                    >
                      <CheckCheck size={17} />
                    </button>
                  )}

                  <button
                    type="button"
                    className="notification-close-button"
                    onClick={() => setIsNotificationOpen(false)}
                    aria-label="Close notifications"
                  >
                    <X size={17} />
                  </button>
                </div>
              </div>

              <div className="notification-list">
                {notifications.length === 0 ? (
                  <div className="notification-empty">
                    <Bell size={25} />
                    <strong>No notifications yet</strong>
                    <span>
                      New restaurant activity will appear here.
                    </span>
                  </div>
                ) : (
                  notifications.map((notification) => {
                    const NotificationIcon = notification.icon;

                    return (
                      <div
                        key={notification.id}
                        className={`notification-item ${
                          notification.read
                            ? "notification-item-read"
                            : "notification-item-unread"
                        }`}
                      >
                        <div className="notification-item-icon">
                          <NotificationIcon size={18} />
                        </div>

                        <div className="notification-item-content">
                          <strong>{notification.title}</strong>

                          <p>{notification.message}</p>

                          <span className="notification-time">
                            <Clock size={12} />
                            {getRelativeTime(notification.timestamp)}
                          </span>
                        </div>

                        {!notification.read && (
                          <button
                            type="button"
                            className="notification-read-button"
                            onClick={() =>
                              handleMarkAsRead(notification.id)
                            }
                            aria-label="Mark notification as read"
                            title="Mark as read"
                          />
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              <PushNotificationSettings membershipId={membership?.id} />

              {notifications.length > 0 && (
                <div className="notification-dropdown-footer">
                  Showing the latest {notifications.length} notifications
                </div>
              )}
            </div>
          )}
        </div>

        <div className="topbar-divider" />

        {/* Profile */}
        <div className="profile-menu-wrapper" ref={profileRef}>
          <button
            type="button"
            className={`profile-button ${
              isDropdownOpen ? "profile-button-active" : ""
            }`}
            onClick={() => {
              setIsDropdownOpen((previous) => !previous);
              setIsNotificationOpen(false);
              setLogoutError("");
            }}
            aria-expanded={isDropdownOpen}
            aria-haspopup="true"
            aria-label="Open user menu"
          >
            <div className="profile-avatar">
              {user?.name?.charAt(0)?.toUpperCase() || "U"}
            </div>

            <div className="profile-info">
              <span className="profile-name">
                {user?.name || "User"}
              </span>

              <span className="profile-role">
                {formattedRole}
              </span>
            </div>

            <ChevronDown
              size={16}
              className={`profile-chevron ${
                isDropdownOpen ? "profile-chevron-open" : ""
              }`}
            />
          </button>

          {isDropdownOpen && (
            <div className="profile-dropdown">
              <div className="profile-dropdown-header">
                <div className="profile-dropdown-avatar">
                  {user?.name?.charAt(0)?.toUpperCase() || "U"}
                </div>

                <div className="profile-dropdown-details">
                  <strong>{user?.name || "User"}</strong>

                  <span>{user?.email || ""}</span>

                  <small>{formattedRole}</small>
                </div>
              </div>

              <div className="profile-dropdown-divider" />

              <div className="profile-dropdown-restaurant">
                <span>Restaurant</span>
                <strong>
                  {restaurant?.name || "Restaurant Workspace"}
                </strong>
              </div>

              {logoutError && (
                <div className="logout-error" role="alert">
                  {logoutError}
                </div>
              )}

              <div className="profile-dropdown-divider" />

              <button
                type="button"
                className="profile-logout-button"
                onClick={handleLogout}
                disabled={isLoggingOut}
              >
                {isLoggingOut ? (
                  <>
                    <span className="app-spinner app-spinner--inline" />
                    <span>Logging out...</span>
                  </>
                ) : (
                  <>
                    <LogOut size={17} />
                    <span>Logout</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

export default Topbar;
