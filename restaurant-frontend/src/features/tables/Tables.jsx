
import { useCallback, useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import {
  Plus,
  Search,
  Pencil,
  Check,
  Trash2,
  RefreshCw,
  Armchair,
  ChevronLeft,
  ChevronRight,
  X,
  DoorOpen,
  DoorClosed,
  Users,
  Clock3,
  Utensils,
} from "lucide-react";

import tableService from "./tableService";
import useManagementSubscription from "../billing/useManagementSubscription";
import ManagementSubscriptionNotice from "../billing/ManagementSubscriptionNotice";
import { getRestaurantSocket } from "../../services/socket";
import TableForm from "./TableForm";

import { QRCodeSVG } from "qrcode.react";
import "./Tables.css";

const STATUS_OPTIONS = [
  { label: "Available", value: "AVAILABLE" },
  { label: "Occupied", value: "OCCUPIED" },
];

const MOBILE_FLOOR_WIDTH = 960;

const formatDuration = (seconds, roundToMinute = false) => {
  if (!Number.isFinite(seconds) || seconds < 0) return "—";

  const totalSeconds = Math.floor(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const remainingSeconds = totalSeconds % 60;

  if (hours) return `${hours}h ${minutes}m`;
  if (roundToMinute) return `${Math.max(1, Math.round(totalSeconds / 60))}m`;
  return `${minutes}m ${remainingSeconds.toString().padStart(2, "0")}s`;
};

const getSessionPaidAt = (session) => {
  const bills = session?.bills || [];
  if (!bills.length || bills.some((bill) => !["PAID", "CANCELLED"].includes(bill.status))) {
    return null;
  }

  const paidBills = bills.filter((bill) => bill.status === "PAID" && bill.paidAt);
  if (!paidBills.length) return null;

  return paidBills.reduce((latest, bill) => (
    new Date(bill.paidAt).getTime() > new Date(latest).getTime() ? bill.paidAt : latest
  ), paidBills[0].paidAt);
};

const getSessionStopAt = (session) => (
  getSessionPaidAt(session) || session?.closedAt || null
);

function SessionElapsed({ openedAt, stoppedAt = null }) {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (stoppedAt) return undefined;

    const intervalId = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(intervalId);
  }, [stoppedAt]);

  const start = new Date(openedAt).getTime();
  const end = stoppedAt ? new Date(stoppedAt).getTime() : now;
  return formatDuration((end - start) / 1000);
}

function Tables() {
  const role = useSelector((state) => state.auth.membership?.role?.name);
  const accessToken = useSelector((state) => state.auth.accessToken);
  const { canManage: subscriptionAllowsManagement, isBlocked, message: subscriptionMessage } = useManagementSubscription();
  const canManage = ["OWNER", "MANAGER"].includes(role) && subscriptionAllowsManagement;

  const [tables, setTables] = useState([]);
  const [floorRows, setFloorRows] = useState(4);
  const [maxTableNumber, setMaxTableNumber] = useState(0);
  const [floorColumns, setFloorColumns] = useState(6);
  const [floorViewportWidth, setFloorViewportWidth] = useState(0);
  const [fitFloor, setFitFloor] = useState(false);
  const [updatingFloorRows, setUpdatingFloorRows] = useState(false);
  const [pagination, setPagination] = useState({
    total: 0,
    page: 1,
    limit: 10,
    totalPages: 1,
  });

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");

  const [showForm, setShowForm] = useState(false);
  const [editingTable, setEditingTable] = useState(null);
  const [saving, setSaving] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState(null);
  const [confirmRegenerateQr, setConfirmRegenerateQr] = useState(null);
  const [confirmCloseSession, setConfirmCloseSession] = useState(null);
  const [selectedTable, setSelectedTable] = useState(null);
  const [dragState, setDragState] = useState(null);
  const [layoutEditMode, setLayoutEditMode] = useState(false);
  const [layoutDrafts, setLayoutDrafts] = useState({});
  const [savingLayout, setSavingLayout] = useState(false);

  const [processingId, setProcessingId] = useState(null);

  const [qrResult, setQrResult] = useState(null);
  const [copyMessage, setCopyMessage] = useState("");
  const [nfcMessage, setNfcMessage] = useState("");
  const [writingNfc, setWritingNfc] = useState(false);

  // Prevent overlapping table API requests.
  const isFetchingRef = useRef(false);
  const pendingRefreshRef = useRef(false);
  const hasLoadedTablesRef = useRef(false);
  const fetchTablesRef = useRef(null);
  const floorRef = useRef(null);
  const floorViewportRef = useRef(null);
  const dragRef = useRef(null);
  const suppressFloorClickRef = useRef(false);

  // Fetch tables.
  const fetchTables = useCallback(async ({ silent = false } = {}) => {
    if (isFetchingRef.current) {
      pendingRefreshRef.current = true;
      return;
    }

    isFetchingRef.current = true;

    if (!silent) {
      if (!hasLoadedTablesRef.current) setLoading(true);
      setError("");
    }

    try {
      const response = await tableService.getTables({
        page,
        limit: 100,
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
        isActive: true,
      });

      const nextTables = response.data || [];
      setTables(nextTables);
      setSelectedTable((current) => current
        ? nextTables.find((table) => table.id === current.id) || null
        : null);
      setFloorRows(response.floorRows || 4);
      setMaxTableNumber(response.maxTableNumber || 0);
      hasLoadedTablesRef.current = true;

      setPagination(
        response.pagination || {
          total: 0,
          page: 1,
          limit: 10,
          totalPages: 1,
        },
      );

      setError("");
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load tables.");
    } finally {
      isFetchingRef.current = false;

      if (!silent) {
        setLoading(false);
      }

      if (pendingRefreshRef.current) {
        pendingRefreshRef.current = false;
        window.setTimeout(() => fetchTablesRef.current?.({ silent: true }), 0);
      }
    }
  }, [page, search, statusFilter]);

  useEffect(() => {
    fetchTablesRef.current = fetchTables;
  }, [fetchTables]);

  // Initial fetch and fetch when filters or page change.
  useEffect(() => {
    const timeoutId = window.setTimeout(() => fetchTables(), 0);
    return () => window.clearTimeout(timeoutId);
  }, [fetchTables]);

  useEffect(() => {
    const viewport = floorViewportRef.current;
    if (!viewport || typeof ResizeObserver === "undefined") return undefined;

    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      setFloorViewportWidth(width);
      const canvasWidth = width < 720 ? MOBILE_FLOOR_WIDTH : width;
      const columns = canvasWidth < 940 ? 4 : 6;
      setFloorColumns((current) => current === columns ? current : columns);
    });

    observer.observe(viewport);
    return () => observer.disconnect();
  }, [loading, error, tables.length]);

  // Refresh when sessions or orders change in real time.
  useEffect(() => {
    if (!accessToken) return undefined;

    const socket = getRestaurantSocket(accessToken);
    if (!socket) return undefined;

    let refreshTimer;
    const refreshTables = () => {
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        fetchTables({ silent: true });
      }, 120);
    };

    socket.on("table:updated", refreshTables);
    socket.on("order:new", refreshTables);
    socket.on("order:updated", refreshTables);
    socket.on("connect", refreshTables);

    return () => {
      window.clearTimeout(refreshTimer);
      socket.off("table:updated", refreshTables);
      socket.off("order:new", refreshTables);
      socket.off("order:updated", refreshTables);
      socket.off("connect", refreshTables);
    };
  }, [accessToken, fetchTables]);

  const handleSearch = (value) => {
    setSearch(value);
    setPage(1);
  };

  const handleStatusFilter = (value) => {
    setStatusFilter(value);
    setPage(1);
  };

  const openCreateForm = () => {
    setEditingTable(null);
    setActionError("");
    setShowForm(true);
  };

  const openEditForm = (table) => {
    setSelectedTable(null);
    setEditingTable(table);
    setActionError("");
    setShowForm(true);
  };

  const closeForm = () => {
    if (saving) return;

    setShowForm(false);
    setEditingTable(null);
    setActionError("");
  };

  const handleSaveTable = async (payload) => {
    setSaving(true);
    setActionError("");

    try {
      if (editingTable) {
        await tableService.updateTable(editingTable.id, payload);
      } else {
        const response = await tableService.createTable(payload);
        const createdTable = response.data;
        const token = createdTable?.qrToken;
        setQrResult({
          tableName: createdTable?.name || payload.name || `Table ${createdTable?.tableNumber}`,
          token,
          url: token
            ? `${(import.meta.env.VITE_PUBLIC_APP_URL || window.location.origin).replace(/\/+$/, "")}/menu?token=${encodeURIComponent(token)}`
            : "",
          wasRegenerated: false,
        });
      }

      setShowForm(false);
      setEditingTable(null);

      await fetchTables();
      if (!editingTable) {
        setFitFloor(false);
        setLayoutEditMode(true);
      }
    } catch (err) {
      setActionError(err.response?.data?.message || "Unable to save table.");
    } finally {
      setSaving(false);
    }
  };

  const handleOpenSession = async (table) => {
    setProcessingId(table.id);
    setActionError("");

    try {
      await tableService.openTableSession(table.id);
      await fetchTables();
    } catch (err) {
      setActionError(
        err.response?.data?.message || "Unable to open table session.",
      );
    } finally {
      setProcessingId(null);
    }
  };

  const handleCloseSession = async (table) => {
    setConfirmCloseSession(null);
    setProcessingId(table.id);
    setActionError("");

    try {
      await tableService.closeTableSession(table.id);
      await fetchTables();
    } catch (err) {
      setActionError(
        err.response?.data?.message || "Unable to close table session.",
      );
    } finally {
      setProcessingId(null);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;

    setProcessingId(confirmDelete.id);
    setActionError("");

    try {
      await tableService.deleteTable(confirmDelete.id);

      setConfirmDelete(null);
      setSelectedTable((current) => current?.id === confirmDelete.id ? null : current);
      await fetchTables();
    } catch (err) {
      setConfirmDelete(null);
      setActionError(
        err.response?.data?.message || "Unable to deactivate table.",
      );
    } finally {
      setProcessingId(null);
    }
  };

  const handleRegenerateQr = async (table) => {
    setConfirmRegenerateQr(null);
    setProcessingId(table.id);
    setActionError("");
    setQrResult(null);
    setCopyMessage("");
    setNfcMessage("");

    try {
      const response = await tableService.regenerateTableQr(table.id);

      setQrResult({
        tableName: table.name || `Table ${table.tableNumber}`,
        token: response.data?.qrToken,
        url: `${(import.meta.env.VITE_PUBLIC_APP_URL || window.location.origin).replace(/\/+$/, "")}/menu?token=${encodeURIComponent(response.data?.qrToken || "")}`,
        wasRegenerated: true,
      });
    } catch (err) {
      setActionError(
        err.response?.data?.message || "Unable to regenerate QR code.",
      );
    } finally {
      setProcessingId(null);
    }
  };

  const handleCopyGuestMenuUrl = async () => {
    if (!qrResult?.url) return;

    const copyWithFallback = () => {
      const textArea = document.createElement("textarea");
      textArea.value = qrResult.url;
      textArea.style.position = "fixed";
      textArea.style.left = "-9999px";
      textArea.style.top = "0";
      document.body.appendChild(textArea);

      try {
        textArea.focus();
        textArea.select();
        if (!document.execCommand("copy")) {
          throw new Error("Clipboard copy failed");
        }
      } finally {
        document.body.removeChild(textArea);
      }
    };

    try {
      let copied = false;
      if (navigator.clipboard && window.isSecureContext) {
        try {
          await navigator.clipboard.writeText(qrResult.url);
          copied = true;
        } catch {
          // Fall through to the selection-based copy for denied clipboard access.
        }
      }
      if (!copied) copyWithFallback();

      setCopyMessage("Guest menu URL copied. Write this URL to an NFC tag.");
    } catch (err) {
      console.error("Clipboard error:", err);

      setCopyMessage(
        "Unable to copy. Please select and copy the guest menu URL manually.",
      );
    }
  };

  const handleWriteNfcTag = async () => {
    if (!qrResult?.url) return;
    if (!window.isSecureContext || !("NDEFReader" in window)) {
      setNfcMessage("NFC writing is unavailable in this browser. Copy the guest menu URL and write it with an NFC writer app.");
      return;
    }

    setWritingNfc(true);
    setNfcMessage("Hold an NFC tag near your device…");
    try {
      const reader = new window.NDEFReader();
      await reader.write({ records: [{ recordType: "url", data: qrResult.url }] });
      setNfcMessage("NFC tag written. Tapping it opens the same guest menu as the QR code.");
    } catch (error) {
      setNfcMessage(error.name === "NotAllowedError"
        ? "NFC access was denied. Allow NFC access and try again."
        : "Could not write the NFC tag. Keep the tag near your device and try again, or copy the URL to use an NFC writer app.");
    } finally {
      setWritingNfc(false);
    }
  };

  const renderSessionButton = (table) => {
    if (table.status === "AVAILABLE") {
      return (
        <button
          className="secondary-button session-button open-session-button"
          onClick={() => handleOpenSession(table)}
          disabled={processingId !== null}
        >
          <DoorOpen size={16} />
          {processingId === table.id ? "Opening..." : "Open Session"}
        </button>
      );
    }

    if (table.status === "OCCUPIED") {
      return (
        <button
          className="secondary-button session-button close-session-button"
          onClick={() => {
            setActionError("");
            setConfirmCloseSession(table);
          }}
          disabled={processingId !== null}
        >
          <DoorClosed size={16} />
          {processingId === table.id ? "Closing..." : "Close Session"}
        </button>
      );
    }

    return null;
  };

  const renderTableIconActions = (table) => (
    <>
      <button
        className="table-icon-button"
        onClick={() => openEditForm(table)}
        title="Edit table"
        aria-label="Edit table"
        disabled={processingId !== null}
      >
        <Pencil size={16} />
      </button>

      <button
        className="table-icon-button"
        onClick={() => {
          setActionError("");
          setConfirmRegenerateQr(table);
        }}
        title="Regenerate QR code"
        aria-label="Regenerate QR code"
        disabled={processingId !== null}
      >
        <RefreshCw size={16} />
      </button>

      <button
        className="table-icon-button table-delete-button"
        onClick={() => {
          setActionError("");
          setConfirmDelete(table);
        }}
        title="Deactivate table"
        aria-label="Deactivate table"
        disabled={processingId !== null}
      >
        <Trash2 size={16} />
      </button>
    </>
  );

  const getFloorPosition = (table, index) => {
    const draft = layoutDrafts[table.id];
    if (draft) return draft;

    let position;
    if (Number.isFinite(table.layoutX) && Number.isFinite(table.layoutY)) {
      return { x: table.layoutX, y: table.layoutY };
    } else {
      const tableNumber = Number(table.tableNumber);
      const stableIndex = Number.isFinite(tableNumber) && tableNumber > 0
        ? tableNumber - 1
        : index;
      const columns = floorColumns;
      const column = stableIndex % columns;
      const row = Math.floor(stableIndex / columns);
      const rows = Math.max(
        floorRows,
        Math.ceil(maxTableNumber / columns),
        Math.ceil(tables.length / columns),
        1,
      );
      position = {
        x: columns === 1 ? 50 : 12 + (column * 76) / (columns - 1),
        y: rows === 1 ? 50 : 18 + (Math.min(row, rows - 1) * 64) / (rows - 1),
      };
    }

    return {
      x: Math.min(86, Math.max(14, position.x)),
      y: Math.min(88, Math.max(12, position.y)),
    };
  };

  const handleFloorPointerDown = (event, table, index) => {
    if (!canManage || !layoutEditMode || savingLayout || event.button !== 0 || !floorRef.current) return;
    const bounds = floorRef.current.getBoundingClientRect();
    const position = getFloorPosition(table, index);
    const tableBounds = event.currentTarget.getBoundingClientRect();
    const floorNodes = new Map(
      Array.from(floorRef.current.querySelectorAll("[data-table-id]")).map((node) => [node.dataset.tableId, node]),
    );
    const obstacles = tables.flatMap((otherTable, otherIndex) => {
      if (otherTable.id === table.id) return [];
      const otherPosition = getFloorPosition(otherTable, otherIndex);
      const otherBounds = floorNodes.get(otherTable.id)?.getBoundingClientRect();
      return [{
        x: otherPosition.x * bounds.width / 100,
        y: otherPosition.y * bounds.height / 100,
        width: otherBounds?.width ?? 104,
        height: otherBounds?.height ?? 94,
      }];
    });
    dragRef.current = {
      id: table.id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      latestClientX: event.clientX,
      latestClientY: event.clientY,
      appliedClientX: event.clientX,
      appliedClientY: event.clientY,
      grabOffsetX: event.clientX - (tableBounds.left + tableBounds.width / 2),
      grabOffsetY: event.clientY - (tableBounds.top + tableBounds.height / 2),
      bounds,
      scale: bounds.width / floorRef.current.offsetWidth || 1,
      element: event.currentTarget,
      tableWidth: tableBounds.width,
      tableHeight: tableBounds.height,
      obstacles,
      originX: position.x,
      originY: position.y,
      x: position.x,
      y: position.y,
      moved: false,
      changed: false,
      frameId: null,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragState({ id: table.id, x: position.x, y: position.y });
  };

  const applyFloorDragPosition = (drag) => {
    // The canvas may have scrolled while the pointer was captured.
    const bounds = floorRef.current?.getBoundingClientRect() || drag.bounds;
    if (!bounds || !drag.element) return;
    const halfTableWidth = drag.tableWidth / 2 + 12;
    const halfTableHeight = drag.tableHeight / 2 + 12;
    const minX = ((bounds.width * 0.05 + halfTableWidth) / bounds.width) * 100;
    const maxX = ((bounds.width * 0.95 - halfTableWidth) / bounds.width) * 100;
    const minY = ((bounds.height * 0.09 + halfTableHeight) / bounds.height) * 100;
    const maxY = ((bounds.height * 0.91 - halfTableHeight) / bounds.height) * 100;
    const candidate = {
      x: Math.min(maxX, Math.max(minX, ((drag.latestClientX - drag.grabOffsetX - bounds.left) / bounds.width) * 100)),
      y: Math.min(maxY, Math.max(minY, ((drag.latestClientY - drag.grabOffsetY - bounds.top) / bounds.height) * 100)),
    };

    const collides = (position) => {
      const x = position.x * bounds.width / 100;
      const y = position.y * bounds.height / 100;
      return drag.obstacles.some((obstacle) => {
        const clearanceX = drag.tableWidth / 2 + obstacle.width / 2 + 14;
        const clearanceY = drag.tableHeight / 2 + obstacle.height / 2 + 14;
        return Math.abs(x - obstacle.x) < clearanceX
          && Math.abs(y - obstacle.y) < clearanceY;
      });
    };

    const blocked = collides(candidate);
    const nearAnotherTable = drag.obstacles.some((obstacle) => {
      const x = candidate.x * bounds.width / 100;
      const y = candidate.y * bounds.height / 100;
      return Math.abs(x - obstacle.x) < drag.tableWidth / 2 + obstacle.width / 2 + 38
        && Math.abs(y - obstacle.y) < drag.tableHeight / 2 + obstacle.height / 2 + 38;
    });
    drag.element.classList.toggle("is-near-table", nearAnotherTable);
    drag.element.classList.toggle("is-blocked-by-table", blocked);

    const destination = blocked ? { x: drag.x, y: drag.y } : candidate;

    drag.x = destination.x;
    drag.y = destination.y;
    drag.changed = Math.abs(destination.x - drag.originX) > 0.01
      || Math.abs(destination.y - drag.originY) > 0.01;
    const offsetX = (destination.x - drag.originX) * bounds.width / 100;
    const offsetY = (destination.y - drag.originY) * bounds.height / 100;
    drag.element.style.transform = `translate3d(calc(-50% + ${offsetX / drag.scale}px), calc(-50% + ${offsetY / drag.scale}px), 0)`;
    drag.appliedClientX = drag.latestClientX;
    drag.appliedClientY = drag.latestClientY;
  };

  const handleFloorPointerMove = (event) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;

    drag.moved = true;
    drag.latestClientX = event.clientX;
    drag.latestClientY = event.clientY;

    if (drag.frameId === null) {
      const tick = () => {
        const latestDrag = dragRef.current;
        if (!latestDrag) return;
        latestDrag.frameId = null;
        const viewport = floorViewportRef.current;
        let scrolled = false;
        if (viewport && viewport.scrollWidth > viewport.clientWidth + 1) {
          const rect = viewport.getBoundingClientRect();
          const direction = latestDrag.latestClientX < rect.left + 28 ? -1
            : latestDrag.latestClientX > rect.right - 28 ? 1 : 0;
          const previous = viewport.scrollLeft;
          if (direction) viewport.scrollLeft += direction * 8;
          scrolled = viewport.scrollLeft !== previous;
        }
        applyFloorDragPosition(latestDrag);
        if (scrolled) latestDrag.frameId = window.requestAnimationFrame(tick);
      };
      drag.frameId = window.requestAnimationFrame(tick);
    }
  };

  const handleAddFloorRow = async () => {
    if (updatingFloorRows) return;
    setUpdatingFloorRows(true);
    setActionError("");
    try {
      const nextFloorRows = visibleFloorRows + 1;
      const response = await tableService.updateFloorRows(nextFloorRows);
      setFloorRows(response.data?.floorRows ?? nextFloorRows);
    } catch (err) {
      setActionError(err.response?.data?.message || "Unable to add a floor row.");
    } finally {
      setUpdatingFloorRows(false);
    }
  };

  const visibleFloorRows = Math.max(
    floorRows,
    Math.ceil(maxTableNumber / floorColumns),
    Math.ceil(tables.length / floorColumns),
  );

  const handleSaveLayout = async () => {
    const entries = Object.entries(layoutDrafts);
    if (!entries.length || savingLayout || dragRef.current) return;

    setSavingLayout(true);
    setActionError("");
    try {
      await Promise.all(entries.map(([tableId, position]) => (
        tableService.updateTable(tableId, {
          layoutX: position.x,
          layoutY: position.y,
        })
      )));
      setLayoutDrafts({});
      setLayoutEditMode(false);
      await fetchTables();
    } catch (err) {
      setActionError(err.response?.data?.message || "Unable to save the table layout. Please try again.");
    } finally {
      setSavingLayout(false);
    }
  };

  const handleCancelLayout = () => {
    if (savingLayout) return;
    setLayoutDrafts({});
    setLayoutEditMode(false);
  };

  const handleFloorPointerUp = async (event) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.moved) {
      drag.latestClientX = event.clientX;
      drag.latestClientY = event.clientY;
      if (drag.frameId !== null) {
        window.cancelAnimationFrame(drag.frameId);
        drag.frameId = null;
      }
      const pointerMovedSinceLastFrame = Math.abs(drag.latestClientX - drag.appliedClientX) > 0.5
        || Math.abs(drag.latestClientY - drag.appliedClientY) > 0.5;
      if (pointerMovedSinceLastFrame) applyFloorDragPosition(drag);
    }
    dragRef.current = null;
    if (drag.frameId !== null) {
      window.cancelAnimationFrame(drag.frameId);
      drag.frameId = null;
    }
    if (drag.element) {
      if (drag.changed) {
        drag.element.style.left = `${drag.x}%`;
        drag.element.style.top = `${drag.y}%`;
      }
      drag.element.style.removeProperty("transform");
      drag.element.classList.remove("is-near-table", "is-blocked-by-table");
    }
    setDragState(null);
    if (!drag.moved) return;
    suppressFloorClickRef.current = true;
    window.setTimeout(() => {
      suppressFloorClickRef.current = false;
    }, 0);
    if (!drag.changed) return;

    setLayoutDrafts((current) => ({
      ...current,
      [drag.id]: { x: drag.x, y: drag.y },
    }));
  };

  const selectedSession = selectedTable?.sessions?.[0] || null;
  const selectedSessionStopAt = getSessionStopAt(selectedSession);

  return (
    <div className="tables-page">
      <div className="tables-page-header">
        <div>
          <h1>Table Management</h1>
          <p>Manage restaurant tables and their availability.</p>
          <ManagementSubscriptionNotice blocked={isBlocked} message={subscriptionMessage} />
        </div>

        {["OWNER", "MANAGER"].includes(role) && (
          <button className="primary-button" onClick={openCreateForm} disabled={!subscriptionAllowsManagement} title={!subscriptionAllowsManagement ? subscriptionMessage : undefined}>
            <Plus size={18} />
            Add Table
          </button>
        )}
      </div>

      {actionError && (
        <div className="tables-alert tables-alert-error">
          {actionError}

          <button onClick={() => setActionError("")} aria-label="Dismiss">
            <X size={16} />
          </button>
        </div>
      )}

      <div className="tables-toolbar">
        <div className="tables-search">
          <Search size={18} />

          <input
            type="search"
            placeholder="Search table name or number..."
            value={search}
            onChange={(event) => handleSearch(event.target.value)}
          />
        </div>

        <select
          value={statusFilter}
          onChange={(event) => handleStatusFilter(event.target.value)}
          aria-label="Filter by table status"
        >
          <option value="">All statuses</option>

          {STATUS_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>

        <button
          className="app-refresh-button"
          onClick={fetchTables}
          disabled={loading}
          title="Refresh tables"
        >
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>

      <div className="tables-summary">
        <span>{pagination.total} active tables</span>
      </div>

      {loading ? (
        <div className="tables-empty-state tables-loading app-loading">
          <span className="app-spinner" />
          <span>Loading tables...</span>
        </div>
      ) : error ? (
        <div className="tables-empty-state tables-error">
          <p>{error}</p>

          <button className="secondary-button" onClick={fetchTables}>
            Try again
          </button>
        </div>
      ) : tables.length === 0 ? (
        <div className="tables-empty-state">
          <Armchair size={34} />
          <h3>No tables found</h3>

          <p>
            {search || statusFilter
              ? "Try changing your search or filters."
              : "Add your first restaurant table to get started."}
          </p>

          {[
            "OWNER",
            "MANAGER",
          ].includes(role) && !search && !statusFilter && (
            <button className="primary-button" onClick={openCreateForm} disabled={!subscriptionAllowsManagement} title={!subscriptionAllowsManagement ? subscriptionMessage : undefined}>
              <Plus size={18} />
              Add Table
            </button>
          )}
        </div>
      ) : (
        <>
          <section className="restaurant-floor-card">
            <div className="restaurant-floor-heading">
              <div>
                <h2>Restaurant layout</h2>
                <p>{canManage ? (layoutEditMode ? "Drag tables to arrange your floor, then save your changes." : "Select a table to view its details and actions.") : "Select a table to view its details and actions."}</p>
              </div>
              <div className="restaurant-floor-tools">
                <span className="floor-row-count">{visibleFloorRows} rows</span>
                <div className="floor-legend">
                  <span><i className="floor-status-dot available" /> Available</span>
                  <span><i className="floor-status-dot occupied" /> Occupied</span>
                </div>
                {canManage && (
                  <div className="floor-action-buttons">
                  <button
                    type="button"
                    className="secondary-button floor-add-row-button"
                    onClick={handleAddFloorRow}
                    disabled={updatingFloorRows}
                  >
                    <Plus size={15} />
                    {updatingFloorRows ? "Adding..." : "Add row"}
                  </button>
                  {!layoutEditMode && (
                  <button
                    type="button"
                    className="secondary-button floor-add-row-button"
                    onClick={() => {
                      setActionError("");
                      setLayoutDrafts({});
                      setFitFloor(false);
                      setLayoutEditMode(true);
                    }}
                  >
                    <Pencil size={15} />
                    Edit layout
                  </button>
                  )}
                  {layoutEditMode && (
                  <>
                    <button
                      type="button"
                      className="secondary-button floor-add-row-button"
                      onClick={handleCancelLayout}
                      disabled={savingLayout}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="primary-button floor-add-row-button floor-save-layout-button"
                      onClick={handleSaveLayout}
                      disabled={!Object.keys(layoutDrafts).length || savingLayout}
                    >
                      <Check size={15} />
                      {savingLayout ? "Saving..." : `Save layout${Object.keys(layoutDrafts).length ? ` (${Object.keys(layoutDrafts).length})` : ""}`}
                    </button>
                  </>
                  )}
                  </div>
                )}
              </div>
            </div>
            {floorViewportWidth > 0 && floorViewportWidth < 720 && (
              <div className="floor-mobile-controls">
                <span>{fitFloor ? "Layout overview" : "Swipe to explore the floor"}</span>
                <div className="floor-mobile-control-buttons">
                  {!fitFloor && <>
                    <button type="button" className="secondary-button" aria-label="Scroll floor left"
                      onClick={() => floorViewportRef.current?.scrollBy({ left: -240, behavior: "smooth" })}><ChevronLeft size={16} /></button>
                    <button type="button" className="secondary-button" aria-label="Scroll floor right"
                      onClick={() => floorViewportRef.current?.scrollBy({ left: 240, behavior: "smooth" })}><ChevronRight size={16} /></button>
                  </>}
                  <button type="button" className="secondary-button" onClick={() => setFitFloor((value) => !value)}>
                    {fitFloor ? "Actual size" : "Fit to screen"}
                  </button>
                </div>
              </div>
            )}
            <div ref={floorViewportRef} className="floor-viewport">
            <div
              ref={floorRef}
              className={`restaurant-floor ${floorViewportWidth > 0 && floorViewportWidth < 720 ? "is-compact-canvas" : ""} ${canManage ? "is-arrangeable" : ""} ${layoutEditMode ? "is-editing" : ""}`}
              style={{
                minHeight: `${floorViewportWidth > 0 && floorViewportWidth < 720
                  ? Math.max(480, visibleFloorRows * 130)
                  : Math.max(530, visibleFloorRows * 160)}px`,
                ...(floorViewportWidth > 0 && floorViewportWidth < 720 && fitFloor
                  ? { zoom: floorViewportWidth / MOBILE_FLOOR_WIDTH } : {}),
              }}
              onPointerMove={handleFloorPointerMove}
              onPointerUp={handleFloorPointerUp}
              onPointerCancel={handleFloorPointerUp}
            >
              <div className="floor-label floor-label-entrance">ENTRANCE</div>
              <div className="floor-label floor-label-service">SERVICE AREA</div>
              {tables.map((table, index) => {
                const position = dragState?.id === table.id
                  ? dragState
                  : getFloorPosition(table, index);
                const tableSession = table.sessions?.[0] || null;
                const activeOrders = tableSession?.orders || [];
                const sessionPaidAt = getSessionPaidAt(tableSession);
                const sessionStopAt = getSessionStopAt(tableSession);
                const seatCount = Math.min(Math.max(Number(table.capacity) || 2, 1), 8);
                const sizeClass = table.capacity <= 2
                  ? "floor-table-small"
                  : table.capacity <= 4
                    ? "floor-table-medium"
                    : "floor-table-large";
                return (
                  <button
                    type="button"
                    key={table.id}
                    data-table-id={table.id}
                    className={`floor-table floor-table-${table.status?.toLowerCase()} ${sizeClass} ${layoutEditMode ? "is-editable" : ""} ${layoutDrafts[table.id] ? "has-layout-draft" : ""} ${dragState?.id === table.id ? "is-dragging" : ""}`}
                    style={{ left: `${position.x}%`, top: `${position.y}%` }}
                    onPointerDown={(event) => handleFloorPointerDown(event, table, index)}
                    onClick={() => {
                      if (suppressFloorClickRef.current) {
                        suppressFloorClickRef.current = false;
                        return;
                      }
                      if (layoutEditMode) return;
                      setActionError("");
                      setSelectedTable(table);
                    }}
                    aria-label={`Table ${table.tableNumber}, ${table.status}`}
                  >
                    
                    <span className="floor-table-top"><Armchair size={18} /></span>
                    <strong>Table {table.tableNumber}</strong>
                    <span className="floor-table-meta"><Users size={13} /> {table.capacity} seats</span>
                    <span className="floor-table-status">{table.status === "OCCUPIED" ? `${activeOrders.length} active orders` : "Available"}</span>
                    <span
                      className="floor-table-duration"
                      title={sessionPaidAt ? "Timer stopped when payment was confirmed" : tableSession?.closedAt ? "Timer stopped when the table session closed" : tableSession?.openedAt ? "Time since this table session began" : "No table visit yet"}
                    >
                      <Clock3 size={12} />
                      {tableSession?.openedAt ? (
                        <SessionElapsed openedAt={tableSession.openedAt} stoppedAt={sessionStopAt} />
                      ) : "No visit yet"}
                    </span>
                  </button>
                );
              })}
            </div>
            </div>
          </section>
        </>
      )}

      {!loading && !error && pagination.totalPages > 1 && (
        <div className="tables-pagination">
          <span>
            Page {pagination.page} of {pagination.totalPages}
          </span>

          <div>
            <button
              className="secondary-button"
              disabled={page <= 1}
              onClick={() => setPage((current) => current - 1)}
              aria-label="Previous page"
            >
              <ChevronLeft size={17} />
            </button>

            <button
              className="secondary-button"
              disabled={page >= pagination.totalPages}
              onClick={() => setPage((current) => current + 1)}
              aria-label="Next page"
            >
              <ChevronRight size={17} />
            </button>
          </div>
        </div>
      )}

      {showForm && (
        <TableForm
          initialData={editingTable}
          isEditing={Boolean(editingTable)}
          onSubmit={handleSaveTable}
          onClose={closeForm}
          loading={saving}
          error={actionError}
        />
      )}

      {selectedTable && (
        <div className="table-modal-overlay" onClick={() => setSelectedTable(null)}>
          <section className="table-detail-modal" role="dialog" aria-modal="true" aria-labelledby="table-detail-title" onClick={(event) => event.stopPropagation()}>
            <div className="table-modal-header">
              <div>
                <span className="table-detail-eyebrow">TABLE {selectedTable.tableNumber}</span>
                <h2 id="table-detail-title">{selectedTable.name || `Table ${selectedTable.tableNumber}`}</h2>
                <p><Users size={15} /> {selectedTable.capacity} seats <span className={`table-status-badge table-status-${selectedTable.status?.toLowerCase()}`}>{selectedTable.status}</span></p>
              </div>
              <button type="button" className="table-icon-button" onClick={() => setSelectedTable(null)} aria-label="Close table details"><X size={18} /></button>
            </div>
            <div className="table-session-metrics">
              <div>
                <span>{selectedSession?.openedAt ? selectedSessionStopAt ? "Completed visit" : "Current visit" : "Visit timing"}</span>
                <strong>{selectedSession?.openedAt ? <SessionElapsed openedAt={selectedSession.openedAt} stoppedAt={selectedSessionStopAt} /> : "No visit yet"}</strong>
              </div>
            </div>
            {actionError && (
              <div className="tables-alert tables-alert-error" role="alert">
                <span>{actionError}</span>
                <button type="button" onClick={() => setActionError("")} aria-label="Dismiss error">
                  <X size={15} />
                </button>
              </div>
            )}
            {selectedTable.status === "OCCUPIED" ? (
              <div className="table-detail-orders">
                <h3><Utensils size={17} /> Orders in progress</h3>
                {(selectedTable.sessions?.[0]?.orders || []).length ? selectedTable.sessions[0].orders.map((order) => (
                  <article className="table-detail-order" key={order.id}>
                    <div className="table-detail-order-heading"><strong>Order #{order.id.slice(0, 8).toUpperCase()}</strong><span>{order.status.replaceAll("_", " ")}</span></div>
                    <ul>{order.items.map((item) => <li key={item.id}><span>{item.quantity} × {item.itemName}{item.variantName ? ` · ${item.variantName}` : ""}</span></li>)}</ul>
                    <small><Clock3 size={13} /> {new Date(order.placedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</small>
                  </article>
                )) : <p className="table-detail-empty">No orders have been placed in this session yet.</p>}
              </div>
            ) : <p className="table-detail-empty">This table is available for guests.</p>}
            <div className="table-detail-actions">
              {canManage && (
                <>
                  {renderSessionButton(selectedTable)}
                  {renderTableIconActions(selectedTable)}
                </>
              )}
            </div>
          </section>
        </div>
      )}

      {/* Close Session Confirmation */}
      {confirmCloseSession && (
        <div className="table-modal-overlay">
          <div
            className="table-confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="close-session-title"
          >
            <div className="table-modal-header">
              <h3 id="close-session-title">Close table session?</h3>

              <button
                className="table-icon-button"
                onClick={() => setConfirmCloseSession(null)}
                aria-label="Close confirmation"
              >
                <X size={18} />
              </button>
            </div>

            <p>
              Are you sure you want to close the active session for{" "}
              <strong>
                {confirmCloseSession.name ||
                  `Table ${confirmCloseSession.tableNumber}`}
              </strong>
              ?
            </p>

            <div className="table-qr-warning">
              <strong>Before you continue</strong>
              <p>
                Closing this session will make the table available for the next
                customer. Any active orders must be completed first.
              </p>
            </div>

            <div className="table-form-actions">
              <button
                className="secondary-button"
                onClick={() => setConfirmCloseSession(null)}
              >
                Cancel
              </button>

              <button
                className="primary-button"
                onClick={() => handleCloseSession(confirmCloseSession)}
              >
                Close Session
              </button>
            </div>
          </div>
        </div>
      )}

      {/* QR Regeneration Confirmation */}
      {confirmRegenerateQr && (
        <div className="table-modal-overlay">
          <div
            className="table-confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="regenerate-qr-title"
          >
            <div className="table-modal-header">
              <h3 id="regenerate-qr-title">Regenerate QR code?</h3>

              <button
                className="table-icon-button"
                onClick={() => setConfirmRegenerateQr(null)}
                aria-label="Close confirmation"
              >
                <X size={18} />
              </button>
            </div>

            <p>
              You are about to regenerate the QR code for{" "}
              <strong>
                {confirmRegenerateQr.name ||
                  `Table ${confirmRegenerateQr.tableNumber}`}
              </strong>
              .
            </p>

            <div className="table-qr-warning">
              <strong>Important</strong>
              <p>
                The previous QR code will immediately stop working. Any printed
                QR codes and NFC tags must be updated with the new URL.
              </p>
            </div>

            <div className="table-form-actions">
              <button
                className="secondary-button"
                onClick={() => setConfirmRegenerateQr(null)}
              >
                Cancel
              </button>

              <button
                className="primary-button"
                onClick={() => handleRegenerateQr(confirmRegenerateQr)}
              >
                Regenerate QR
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      {confirmDelete && (
        <div className="table-modal-overlay">
          <div className="table-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="deactivate-table-title">
            <h3 id="deactivate-table-title">Deactivate table?</h3>

            <p>
              Are you sure you want to deactivate{" "}
              <strong>
                {confirmDelete.name || `Table ${confirmDelete.tableNumber}`}
              </strong>
              ? It will no longer appear in the active table list.
            </p>

            <div className="table-form-actions">
              <button
                className="secondary-button"
                onClick={() => setConfirmDelete(null)}
                disabled={processingId === confirmDelete.id}
              >
                Cancel
              </button>

              <button
                className="danger-button"
                onClick={handleDelete}
                disabled={processingId === confirmDelete.id}
              >
                {processingId === confirmDelete.id
                  ? "Deactivating..."
                  : "Deactivate"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Generated QR Code */}
      {qrResult && (
        <div className="table-modal-overlay">
          <div className="table-confirm-modal">
            <div className="table-modal-header">
              <h3>{qrResult.wasRegenerated ? "QR and NFC token regenerated" : "QR and NFC link ready"}</h3>

              <button
                className="table-icon-button"
                onClick={() => {
                  setQrResult(null);
                  setCopyMessage("");
                  setNfcMessage("");
                }}
                aria-label="Close QR result"
              >
                <X size={18} />
              </button>
            </div>

            <p>
              {qrResult.wasRegenerated
                ? <>The QR and NFC URL for <strong>{qrResult.tableName}</strong> use the same table token. The previous QR code and NFC tag URL are no longer valid.</>
                : <>The QR and NFC URL for <strong>{qrResult.tableName}</strong> use the same table token. Print the QR code or write this URL to an NFC tag.</>}
            </p>

            {qrResult.token ? (
              <div className="table-qr-token">
                <div className="table-qr-image">
                  <QRCodeSVG
                    value={`${(
                      import.meta.env.VITE_PUBLIC_APP_URL || window.location.origin
                    ).replace(/\/+$/, "")}/menu?token=${encodeURIComponent(qrResult.token)}`}
                    size={220}
                    level="H"
                    includeMargin
                  />
                </div>

                <p>Scan the QR code or tap an NFC tag to open the same guest menu.</p>

                <code>{qrResult.url}</code>

                <button
                  className="secondary-button"
                  onClick={handleCopyGuestMenuUrl}
                >
                  Copy guest menu URL
                </button>

                <button
                  className="secondary-button"
                  onClick={handleWriteNfcTag}
                  disabled={writingNfc}
                >
                  {writingNfc ? "Waiting for NFC tag…" : "Write to NFC tag"}
                </button>

                {copyMessage && (
                  <div className="table-copy-message">{copyMessage}</div>
                )}
                {nfcMessage && (
                  <div className="table-copy-message" role="status">{nfcMessage}</div>
                )}
              </div>
            ) : (
              <p className="tables-error">
                The server did not return a QR token. Please check the API
                response.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default Tables;
