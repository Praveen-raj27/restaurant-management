
import { useCallback, useEffect, useState } from "react";
import { useSelector } from "react-redux";

import {
  RefreshCw,
  Receipt,
  Clock3,
  Users,
  CreditCard,
  Banknote,
  Smartphone,
  CheckCircle2,
  AlertCircle,
  Printer,
  FileText,
} from "lucide-react";

import { getRestaurantSocket } from "../../services/socket";

import billingService from "./billingService";
import "./Cashier.css";

const formatCurrency = (amount, currency = "INR") => {
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(Number(amount || 0));
  } catch {
    return `${currency} ${Number(amount || 0).toFixed(2)}`;
  }
};

const formatDate = (date) => {
  if (!date) return "—";

  return new Date(date).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

function Cashier() {
  const accessToken = useSelector(
    (state) => state.auth.accessToken
  );

  const [requests, setRequests] = useState([]);
  const [outstandingBills, setOutstandingBills] = useState([]);
  const [queueTab, setQueueTab] = useState("requests");

  const [selectedRequest, setSelectedRequest] = useState(null);
  const [bill, setBill] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [printingReceipt, setPrintingReceipt] = useState(false);
  const [receiptPrintRequested, setReceiptPrintRequested] = useState(false);
  const [upiQr, setUpiQr] = useState(null);

  const [loading, setLoading] = useState(true);
  const [loadingOutstandingBills, setLoadingOutstandingBills] =
    useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [loadingBill, setLoadingBill] = useState(false);
  const [generatingQr, setGeneratingQr] = useState(false);
  const [processingPayment, setProcessingPayment] = useState(false);

  const [paymentMethod, setPaymentMethod] = useState("CASH");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [transactionReference, setTransactionReference] = useState("");
  const [paymentNotes, setPaymentNotes] = useState("");

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // Fetch pending bill requests.
  const fetchRequests = useCallback(async (showRefresh = false) => {
    try {
      if (showRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      const response = await billingService.getPendingRequests();
      setRequests(response.data || []);
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Unable to load pending bill requests."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Fetch bills that are awaiting payment or partially paid.
  const fetchOutstandingBills = useCallback(async () => {
    try {
      setLoadingOutstandingBills(true);

      const response = await billingService.getOutstandingBills();

      setOutstandingBills(response.data || []);
    } catch (err) {
      console.error("Fetch outstanding bills error:", err);

      setError(
        err.response?.data?.message ||
          "Unable to load outstanding bills."
      );
    } finally {
      setLoadingOutstandingBills(false);
    }
  }, []);

  // Refresh both pending requests and outstanding bills.
  const refreshCashierData = useCallback(async (showRefresh = false) => {
    await Promise.all([
      fetchRequests(showRefresh),
      fetchOutstandingBills(),
    ]);
  }, [fetchRequests, fetchOutstandingBills]);

  const loadUpiQr = useCallback(async (billId) => {
    if (!billId) return null;
    try {
      setGeneratingQr(true);
      setError("");
      setUpiQr(null);
      const response = await billingService.generateUpiQr(billId);
      setUpiQr(response.data);
      setPaymentAmount(Number(response.data.remainingAmount).toFixed(2));
      return response.data;
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Unable to prepare the UPI QR for this bill."
      );
      setUpiQr(null);
      return null;
    } finally {
      setGeneratingQr(false);
    }
  }, []);

  // Initial cashier data fetch.
  useEffect(() => {
    refreshCashierData();
  }, [refreshCashierData]);


  useEffect(() => {
  if (!success) return;

  const timer = setTimeout(() => {
    setSuccess("");
  }, 3000);

  return () => clearTimeout(timer);
}, [success]);

  // Wait until the finalized receipt has rendered before opening print.
  useEffect(() => {
    if (!receipt || !receiptPrintRequested) return undefined;

    const frame = window.requestAnimationFrame(() => {
      window.print();
      setReceiptPrintRequested(false);
    });

    return () => window.cancelAnimationFrame(frame);
  }, [receipt, receiptPrintRequested]);

  // Shared Socket.IO connection for real-time bill requests.
  useEffect(() => {
    if (!accessToken) return;

    const socket = getRestaurantSocket(accessToken);

    if (!socket) return;

    const handleConnect = () => {
      console.log("Cashier socket connected");

      // Recover requests and outstanding bills after reconnecting.
      refreshCashierData(true);
    };

    const handleDisconnect = () => {
      console.log("Cashier socket disconnected");
    };

    const handleConnectError = (err) => {
      console.error(
        "Cashier socket connection error:",
        err.message
      );
    };

    const handleNewBillRequest = (billRequest) => {
      console.log(
        "New bill request received:",
        billRequest
      );

      refreshCashierData(true);
    };

    const handleGuestPaymentMethod = async ({ billId }) => {
      if (!billId || billId !== bill?.id) return;
      try {
        const response = await billingService.getBillDetails(billId);
        setBill(response.data);
        setPaymentMethod(response.data.selectedPaymentMethod || "CASH");
        if (response.data.selectedPaymentMethod === "UPI") {
          await loadUpiQr(response.data.id);
        }
      } catch (err) {
        console.error("Unable to refresh guest payment choice:", err);
      }
    };

    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDisconnect);
    socket.on("connect_error", handleConnectError);

    socket.on("bill:request:new", handleNewBillRequest);
    socket.on("bill:payment-method:selected", handleGuestPaymentMethod);

    // Handle an already-connected shared socket.
    if (socket.connected) {
      handleConnect();
    }

    return () => {
      socket.off("connect", handleConnect);
      socket.off("disconnect", handleDisconnect);
      socket.off("connect_error", handleConnectError);

      socket.off("bill:request:new", handleNewBillRequest);
      socket.off("bill:payment-method:selected", handleGuestPaymentMethod);

      // Do not disconnect the shared socket here.
    };
  }, [accessToken, bill?.id, refreshCashierData, loadUpiQr]);

  const resetPaymentForm = (remainingAmount) => {
    setPaymentAmount(
      remainingAmount > 0 ? Number(remainingAmount).toFixed(2) : ""
    );
    setTransactionReference("");
    setPaymentNotes("");
    setUpiQr(null);
  };

  const handleSelectRequest = (request) => {
    setSelectedRequest(request);
    setBill(null);
    setReceipt(null);
    setUpiQr(null);
    setError("");
    setSuccess("");
  };

  // Resume an existing unpaid or partially paid bill.
  const handleResumeBill = async (outstandingBill) => {
    try {
      setLoadingBill(true);
      setError("");
      setSuccess("");

      const response = await billingService.getBillDetails(
        outstandingBill.id
      );

      setBill(response.data);
      setSelectedRequest(null);
      setReceipt(null);
      setPaymentMethod(response.data.selectedPaymentMethod || "CASH");

      resetPaymentForm(response.data.remainingAmount);

      const hasUpiQr =
        response.data.selectedPaymentMethod === "UPI"
          ? await loadUpiQr(response.data.id)
          : true;

      if (hasUpiQr) {
        setSuccess(`Bill ${response.data.billNumber} loaded successfully.`);
      }
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Unable to resume this bill."
      );
    } finally {
      setLoadingBill(false);
    }
  };

  const handleGenerateBill = async () => {
    if (!selectedRequest) return;

    try {
      setGenerating(true);
      setError("");
      setSuccess("");

      const response = await billingService.generateBill(
        selectedRequest.id
      );

      const billId = response.data?.id;

      if (!billId) {
        throw new Error("Bill was generated but its ID was not returned.");
      }

      const billResponse = await billingService.getBillDetails(billId);

      setBill(billResponse.data);
      setSelectedRequest(null);
      setReceipt(null);
      setPaymentMethod(billResponse.data.selectedPaymentMethod || "CASH");

      resetPaymentForm(billResponse.data.remainingAmount);

      const hasUpiQr =
        billResponse.data.selectedPaymentMethod === "UPI"
          ? await loadUpiQr(billResponse.data.id)
          : true;

      if (hasUpiQr) {
        setSuccess(
          billResponse.data.selectedPaymentMethod === "UPI"
            ? "Bill generated with UPI QR."
            : "Bill generated successfully."
        );
      }

      await refreshCashierData(true);
    } catch (err) {
      setError(
        err.response?.data?.message ||
          err.message ||
          "Unable to generate bill."
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleRefreshBill = async () => {
    if (!bill?.id) return;

    try {
      setLoadingBill(true);
      setError("");

      const response = await billingService.getBillDetails(bill.id);
      setBill(response.data);
      resetPaymentForm(response.data.remainingAmount);

      if (
        response.data.selectedPaymentMethod === "UPI" &&
        response.data.status !== "PAID" &&
        response.data.status !== "CANCELLED"
      ) {
        await loadUpiQr(response.data.id);
      }

      await fetchOutstandingBills();
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Unable to refresh bill details."
      );
    } finally {
      setLoadingBill(false);
    }
  };

  const handleConfirmPayment = async (event) => {
    event.preventDefault();

    if (!bill?.id) return;

    try {
      setProcessingPayment(true);
      setError("");
      setSuccess("");

      const response = await billingService.confirmPayment(
        bill.id,
        {
          method: paymentMethod,
          amount: paymentAmount,
          transactionReference:
            transactionReference.trim() || null,
          notes: paymentNotes.trim() || undefined,
        }
      );

      const updatedBill = await billingService.getBillDetails(
        bill.id
      );

      setBill(updatedBill.data);
      setUpiQr(null);
      setReceipt(null);

      resetPaymentForm(updatedBill.data.remainingAmount);

      if (
        updatedBill.data.selectedPaymentMethod === "UPI" &&
        updatedBill.data.status !== "PAID"
      ) {
        await loadUpiQr(updatedBill.data.id);
      }

      setSuccess(
        response.data?.sessionClosed
          ? "Payment confirmed. Session closed and table is now available."
          : response.data?.sessionClosureMessage ||
            (response.data?.bill?.status === "PAID"
              ? "Payment confirmed. Bill is fully paid."
              : "Payment confirmed. Outstanding balance remains.")
      );

      // Fully paid bills disappear from the outstanding list.
      // Partially paid bills remain with their updated balance.
      await fetchOutstandingBills();
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Unable to confirm payment."
      );
    } finally {
      setProcessingPayment(false);
    }
  };

  const handlePrintReceipt = async () => {
    if (!bill?.id || printingReceipt) return;

    try {
      setPrintingReceipt(true);
      setError("");

      const response = await billingService.getReceipt(bill.id);
      setReceipt(response.data);
      setReceiptPrintRequested(true);
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Unable to fetch receipt."
      );
    } finally {
      setPrintingReceipt(false);
    }
  };

  const isPaid = bill?.status === "PAID";
  const activeQueueTab =
    queueTab === "outstanding" &&
    !loadingOutstandingBills &&
    outstandingBills.length === 0 &&
    requests.length > 0
      ? "requests"
      : queueTab === "requests" &&
          requests.length === 0 &&
          outstandingBills.length > 0
        ? "outstanding"
        : queueTab;

  return (
    <div className="cashier-page">
      <div className="cashier-header">
        <div>
          <span className="cashier-eyebrow">BILLING OPERATIONS</span>
          <h1>Cashier</h1>
          <p>Manage bill requests, payments and customer receipts.</p>
        </div>

        <button
          type="button"
          className="app-refresh-button"
          onClick={() => refreshCashierData(true)}
          disabled={refreshing}
        >
          <RefreshCw
            size={16}
            className={refreshing ? "cashier-spin" : ""}
          />
          Refresh
        </button>
      </div>

      <div className="cashier-summary">
        <div className="cashier-summary-card">
          <div className="cashier-summary-icon">
            <Receipt size={19} />
          </div>
          <div>
            <span>Pending Requests</span>
            <strong>{requests.length}</strong>
          </div>
        </div>

        <div className="cashier-summary-card">
          <div className="cashier-summary-icon">
            <Clock3 size={19} />
          </div>
          <div>
            <span>Waiting for Billing</span>
            <strong>
              {requests.filter((item) => item.canGenerateBill).length}
            </strong>
          </div>
        </div>

        <div className="cashier-summary-card">
          <div className="cashier-summary-icon">
            <Receipt size={19} />
          </div>
          <div>
            <span>Outstanding Bills</span>
            <strong>{outstandingBills.length}</strong>
          </div>
        </div>

        <div className="cashier-summary-card">
          <div className="cashier-summary-icon">
            <CheckCircle2 size={19} />
          </div>
          <div>
            <span>Selected Bill</span>
            <strong>
              {bill ? bill.status.replaceAll("_", " ") : "—"}
            </strong>
          </div>
        </div>
      </div>

      {error && (
        <div className="cashier-alert cashier-alert-error">
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="cashier-alert cashier-alert-success">
          <CheckCircle2 size={18} />
          <span>{success}</span>
        </div>
      )}

      <div className="cashier-layout">
        {/* Pending requests and outstanding bills */}
        <section className="cashier-panel cashier-requests-panel">
          <div className="cashier-queue-tabs" role="tablist" aria-label="Cashier bill queues">
            <button
              type="button"
              role="tab"
              aria-selected={activeQueueTab === "requests"}
              className={activeQueueTab === "requests" ? "active" : ""}
              onClick={() => setQueueTab("requests")}
            >
              <span>Pending Requests</span>
              <span className={`cashier-queue-count ${requests.length > 0 ? "has-items" : ""}`}>
                {requests.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeQueueTab === "outstanding"}
              className={activeQueueTab === "outstanding" ? "active" : ""}
              onClick={() => setQueueTab("outstanding")}
            >
              <span>Outstanding Bills</span>
              <span className="cashier-queue-count">{outstandingBills.length}</span>
            </button>
          </div>

          {/* Outstanding bills */}
          {activeQueueTab === "outstanding" ? (
          <div className="cashier-outstanding-section">
            <div className="cashier-panel-header">
              <div>
                <h2>Outstanding Bills</h2>
                <p>Resume unpaid or partially paid bills</p>
              </div>

              <span className="cashier-count">
                {outstandingBills.length}
              </span>
            </div>

            {loadingOutstandingBills ? (
              <div className="cashier-loading app-loading app-loading--section">
                <span className="app-spinner" />
                <span>Loading outstanding bills...</span>
              </div>
            ) : outstandingBills.length === 0 ? (
              <div className="cashier-empty">
                <Receipt size={26} />
                <p>No outstanding bills.</p>
              </div>
            ) : (
              <div className="cashier-request-list">
                {outstandingBills.map((outstandingBill) => {
                  const isSelectedBill =
                    bill?.id === outstandingBill.id;

                  const tableNumber =
                    outstandingBill.table?.tableNumber ??
                    outstandingBill.session?.table?.tableNumber ??
                    "—";

                  return (
                    <div
                      className={`cashier-request-card ${
                        isSelectedBill ? "selected" : ""
                      }`}
                      key={outstandingBill.id}
                    >
                      <div className="cashier-request-top">
                        <div>
                          <span className="cashier-table-label">
                            TABLE
                          </span>

                          <h3>{tableNumber}</h3>

                          <span className="cashier-table-name">
                            {outstandingBill.billNumber}
                          </span>
                        </div>

                        <span className="cashier-pending-badge">
                          {outstandingBill.status.replaceAll("_", " ")}
                        </span>
                      </div>

                      <div className="cashier-request-meta">
                        <span>
                          <Clock3 size={14} />
                          {formatDate(outstandingBill.createdAt)}
                        </span>
                      </div>

                      <div className="cashier-request-footer">
                        <div>
                          <span>Bill total</span>
                          <strong>
                            {formatCurrency(
                              outstandingBill.totalAmount,
                              outstandingBill.currency
                            )}
                          </strong>
                        </div>

                        <div className="cashier-request-total">
                          <span>Remaining</span>
                          <strong>
                            {formatCurrency(
                              outstandingBill.remainingAmount,
                              outstandingBill.currency
                            )}
                          </strong>
                        </div>
                      </div>

                      <button
                        type="button"
                        className="cashier-primary-button"
                        onClick={() =>
                          handleResumeBill(outstandingBill)
                        }
                        disabled={loadingBill}
                      >
                        {loadingBill && isSelectedBill ? (
                          <>
                            <span className="app-spinner app-spinner--inline" />
                            Loading...
                          </>
                        ) : (
                          <>
                            <Receipt size={16} />
                            Resume Bill
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          ) : (
          <div className="cashier-pending-section">
          <div className="cashier-panel-header">
            <div>
              <h2>Pending Requests</h2>
              <p>Bill requests received from guests and staff</p>
            </div>

            <span className="cashier-count">{requests.length}</span>
          </div>

          {loading ? (
            <div className="cashier-loading app-loading app-loading--section">
              <span className="app-spinner app-spinner-lg" />
              <span>Loading requests...</span>
            </div>
          ) : requests.length === 0 ? (
            <div className="cashier-empty">
              <Receipt size={32} />
              <h3>No pending requests</h3>
              <p>New customer bill requests will appear here.</p>
            </div>
          ) : (
            <div className="cashier-request-list">
              {requests.map((request) => {
                const isSelected =
                  selectedRequest?.id === request.id;

                return (
                  <button
                    type="button"
                    key={request.id}
                    className={`cashier-request-card ${
                      isSelected ? "selected" : ""
                    }`}
                    onClick={() => handleSelectRequest(request)}
                  >
                    <div className="cashier-request-top">
                      <div>
                        <span className="cashier-table-label">
                          TABLE
                        </span>
                        <h3>
                          {request.session?.table?.tableNumber ??
                            "—"}
                        </h3>
                        <span className="cashier-table-name">
                          {request.session?.table?.name || "Dining table"}
                        </span>
                      </div>

                      <span className="cashier-pending-badge">
                          {request.requestedPaymentMethod
                            ? `${request.requestedPaymentMethod} · Pending`
                            : "Pending"}
                      </span>
                    </div>

                    <div className="cashier-request-meta">
                      <span>
                        <Users size={14} />
                        {request.requestedBy?.name || "Guest"}
                      </span>

                      <span>
                        <Clock3 size={14} />
                        {formatDate(request.requestedAt)}
                      </span>
                    </div>

                    <div className="cashier-request-footer">
                      <div>
                        <span>Eligible orders</span>
                        <strong>{request.eligibleOrderCount}</strong>
                      </div>

                      <div className="cashier-request-total">
                        <span>Billable amount</span>
                        <strong>
                          {request.eligibleOrderTotal === null
                            ? "Mixed currencies"
                            : formatCurrency(
                                request.eligibleOrderTotal,
                                request.currency
                              )}
                        </strong>
                      </div>
                    </div>

                    {!request.canGenerateBill && (
                      <p className="cashier-request-warning">
                        {request.hasMixedCurrencies
                          ? "Orders have different currencies."
                          : "No served, unbilled orders available."}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          )}
          </div>
          )}
        </section>

        {/* Bill details and payment */}
        <section className="cashier-panel cashier-details-panel">
          {!bill && !selectedRequest ? (
            <div className="cashier-empty cashier-details-empty">
              <FileText size={38} />
              <h3>Select a bill or bill request</h3>
              <p>
                Resume an outstanding bill or select a pending request
                to generate a new bill.
              </p>
            </div>
          ) : bill ? (
            <div className="cashier-bill-content">
              <div className="cashier-panel-header">
                <div>
                  <span className="cashier-eyebrow">BILL DETAILS</span>
                  <h2>{bill.billNumber}</h2>
                  <p>
                    Table {bill.table?.tableNumber ?? "—"} ·{" "}
                    {formatDate(bill.createdAt)}
                  </p>
                </div>

                <div className="cashier-bill-header-actions">
                  {!isPaid && bill.status !== "CANCELLED" && (
                    <button
                      type="button"
                      className="cashier-secondary-button cashier-print-bill-button"
                      onClick={() => window.print()}
                    >
                      <Printer size={16} />
                      {bill.selectedPaymentMethod === "UPI"
                        ? "Print Bill with QR"
                        : "Print Bill"}
                    </button>
                  )}
                  <button
                    type="button"
                    className="app-refresh-button app-refresh-button--icon"
                    onClick={handleRefreshBill}
                    disabled={loadingBill}
                    title="Refresh bill"
                  >
                    <RefreshCw
                      size={17}
                      className={loadingBill ? "cashier-spin" : ""}
                    />
                  </button>
                </div>
              </div>

              <div className="cashier-bill-status-row">
                <span className={`cashier-bill-status status-${bill.status.toLowerCase()}`}>
                  {bill.status.replaceAll("_", " ")}
                </span>
                <span>{bill.items?.length || 0} items</span>
              </div>

              <div className="cashier-bill-items">
                <div className="cashier-items-heading">
                  <span>Item</span>
                  <span>Qty</span>
                  <span>Amount</span>
                </div>

                {bill.items?.map((item) => (
                  <div className="cashier-bill-item" key={item.id}>
                    <div>
                      <strong>{item.itemName}</strong>
                      {item.variantName && (
                        <span>{item.variantName}</span>
                      )}
                      {item.notes && (
                        <small>{item.notes}</small>
                      )}
                    </div>
                    <span>{item.quantity}</span>
                    <strong>
                      {formatCurrency(item.totalPrice, bill.currency)}
                    </strong>
                  </div>
                ))}
              </div>

              <div className="cashier-totals">
                <div>
                  <span>Subtotal</span>
                  <strong>
                    {formatCurrency(bill.subtotal, bill.currency)}
                  </strong>
                </div>

                <div>
                  <span>Tax</span>
                  <strong>
                    {formatCurrency(bill.taxAmount, bill.currency)}
                  </strong>
                </div>

                <div>
                  <span>Discount</span>
                  <strong>
                    -{formatCurrency(bill.discountAmount, bill.currency)}
                  </strong>
                </div>

                <div className="cashier-grand-total">
                  <span>Total amount</span>
                  <strong>
                    {formatCurrency(bill.totalAmount, bill.currency)}
                  </strong>
                </div>

                <div className="cashier-paid-total">
                  <span>Paid amount</span>
                  <strong>
                    {formatCurrency(bill.paidAmount, bill.currency)}
                  </strong>
                </div>

                <div className="cashier-balance">
                  <span>Remaining balance</span>
                  <strong>
                    {formatCurrency(bill.remainingAmount, bill.currency)}
                  </strong>
                </div>
              </div>

              {/* Payment history */}
              {bill.payments?.length > 0 && (
                <div className="cashier-payment-history">
                  <h3>Payment History</h3>

                  {bill.payments.map((payment) => (
                    <div
                      className="cashier-payment-entry"
                      key={payment.id}
                    >
                      <div>
                        <strong>{payment.method}</strong>
                        <span>
                          {payment.verifiedBy?.name || "Cashier"} ·{" "}
                          {formatDate(payment.verifiedAt)}
                        </span>
                        {payment.transactionReference && (
                          <small>
                            Ref: {payment.transactionReference}
                          </small>
                        )}
                      </div>

                      <strong>
                        {formatCurrency(payment.amount, bill.currency)}
                      </strong>
                    </div>
                  ))}
                </div>
              )}

              {/* Payment form */}
              {!isPaid && bill.status !== "CANCELLED" && (
                <div className="cashier-payment-section">
                  <div className="cashier-section-heading">
                    <div>
                      <h3>Record Payment</h3>
                      <p>Confirm only after verifying receipt of payment.</p>
                    </div>
                  </div>

                  <div className="cashier-payment-methods">
                    {[
                      { value: "CASH", label: "Cash", icon: Banknote },
                      { value: "UPI", label: "UPI", icon: Smartphone },
                      { value: "CARD", label: "Card", icon: CreditCard },
                    ].map((method) => {
                      const Icon = method.icon;

                      return (
                        <button
                          type="button"
                          key={method.value}
                          className={`cashier-method-button ${
                            paymentMethod === method.value ? "active" : ""
                          }`}
                          onClick={() => {
                            setPaymentMethod(method.value);
                            setError("");
                            if (method.value === "UPI") {
                              if (!upiQr) loadUpiQr(bill.id);
                            } else {
                              setUpiQr(null);
                            }
                          }}
                        >
                          <Icon size={17} />
                          {method.label}
                        </button>
                      );
                    })}
                  </div>

                  {paymentMethod === "UPI" && (
                    <div className="cashier-upi-section">
                      {generatingQr && !upiQr && (
                        <div className="cashier-qr-loading app-loading app-loading--section">
                          <span className="app-spinner" />
                          <span>Preparing bill QR...</span>
                        </div>
                      )}
                      {upiQr && (
                        <div className="cashier-qr-card">
                          <img
                            src={upiQr.qrCodeDataUrl}
                            alt="UPI payment QR code"
                          />

                          <strong>{upiQr.payeeName}</strong>
                          <span>{upiQr.upiId}</span>
                          <strong>
                            {formatCurrency(
                              upiQr.remainingAmount,
                              upiQr.currency
                            )}
                          </strong>

                          <p>
                            Verify the actual credit in the restaurant's
                            UPI or bank account before confirming.
                          </p>

                        </div>
                      )}
                    </div>
                  )}

                  <form
                    className="cashier-payment-form"
                    onSubmit={handleConfirmPayment}
                  >
                    <div className="cashier-form-field">
                      <label htmlFor="paymentAmount">
                        Payment Amount ({bill.currency})
                      </label>

                      <input
                        id="paymentAmount"
                        type="number"
                        min="0.01"
                        max={bill.remainingAmount}
                        step="0.01"
                        value={paymentAmount}
                        onChange={(event) =>
                          setPaymentAmount(event.target.value)
                        }
                        required
                      />
                    </div>

                    {(paymentMethod === "UPI" ||
                      paymentMethod === "CARD") && (
                      <div className="cashier-form-field">
                        <label htmlFor="transactionReference">
                          {paymentMethod === "UPI"
                            ? "UPI Transaction Reference (UTR)"
                            : "Card Transaction Reference"}
                        </label>

                        <input
                          id="transactionReference"
                          type="text"
                          maxLength={100}
                          placeholder={
                            paymentMethod === "UPI"
                              ? "Optional: enter UTR from the payment receipt"
                              : "Enter card transaction reference"
                          }
                          value={transactionReference}
                          onChange={(event) =>
                            setTransactionReference(event.target.value)
                          }
                          required={paymentMethod === "CARD"}
                        />
                        {paymentMethod === "UPI" && (
                          <small className="cashier-field-help">
                            Optional. Staff should verify the payment in the restaurant’s UPI account before confirming.
                          </small>
                        )}
                      </div>
                    )}

                    <div className="cashier-form-field">
                      <label htmlFor="paymentNotes">
                        Notes (Optional)
                      </label>

                      <textarea
                        id="paymentNotes"
                        rows="2"
                        maxLength={500}
                        placeholder="Additional payment notes"
                        value={paymentNotes}
                        onChange={(event) =>
                          setPaymentNotes(event.target.value)
                        }
                      />
                    </div>

                    <button
                      type="submit"
                      className="cashier-primary-button"
                      disabled={processingPayment}
                    >
                      {processingPayment ? (
                        <>
                          <span className="app-spinner app-spinner--inline" />
                          Confirming...
                        </>
                      ) : (
                        <>
                          <CheckCircle2 size={17} />
                          Confirm Payment
                        </>
                      )}
                    </button>
                  </form>
                </div>
              )}

              {isPaid && (
                <div className="cashier-paid-message">
                  <CheckCircle2 size={20} />
                  <div>
                    <strong>Payment completed</strong>
                    <span>This bill has been fully paid.</span>
                  </div>
                </div>
              )}

              {isPaid && (
                <div className="cashier-receipt-actions">
                  <button
                    type="button"
                    className="cashier-primary-button"
                    onClick={handlePrintReceipt}
                    disabled={printingReceipt}
                  >
                    {printingReceipt ? (
                      <span className="app-spinner app-spinner--inline" />
                    ) : (
                      <Printer size={17} />
                    )}
                    {printingReceipt ? "Preparing Receipt..." : "Print Receipt"}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="cashier-selected-request">
              <div className="cashier-panel-header">
                <div>
                  <span className="cashier-eyebrow">
                    SELECTED REQUEST
                  </span>
                  <h2>
                    Table{" "}
                    {selectedRequest.session?.table?.tableNumber ?? "—"}
                  </h2>
                  <p>
                    {selectedRequest.session?.table?.name ||
                      "Dining table"}
                  </p>
                </div>
              </div>

              <div className="cashier-request-details">
                <div>
                  <span>Requested by</span>
                  <strong>
                    {selectedRequest.requestedBy?.name || "Staff"}
                  </strong>
                </div>

                <div>
                  <span>Request time</span>
                  <strong>
                    {formatDate(selectedRequest.requestedAt)}
                  </strong>
                </div>

                <div>
                  <span>Guest payment choice</span>
                  <strong>
                    {selectedRequest.requestedPaymentMethod || "Not selected"}
                  </strong>
                </div>

                <div>
                  <span>Eligible orders</span>
                  <strong>{selectedRequest.eligibleOrderCount}</strong>
                </div>

                <div>
                  <span>Billable amount</span>
                  <strong>
                    {selectedRequest.eligibleOrderTotal === null
                      ? "Mixed currencies"
                      : formatCurrency(
                          selectedRequest.eligibleOrderTotal,
                          selectedRequest.currency
                        )}
                  </strong>
                </div>
              </div>

              {!selectedRequest.canGenerateBill && (
                <div className="cashier-alert cashier-alert-error">
                  <AlertCircle size={18} />
                  <span>
                    {selectedRequest.hasMixedCurrencies
                      ? "Orders have different currencies. They cannot be combined into one bill."
                      : "There are no served, unbilled orders available for this request."}
                  </span>
                </div>
              )}

              <div className="cashier-generate-actions">
                <button
                  type="button"
                  className="cashier-primary-button"
                  onClick={handleGenerateBill}
                  disabled={
                    generating || !selectedRequest.canGenerateBill
                  }
                >
                  {generating ? (
                    <>
                      <span className="app-spinner app-spinner--inline" />
                      Generating Bill...
                    </>
                  ) : (
                    <>
                      <Receipt size={17} />
                      Generate Bill
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Printable bill for Cash or UPI; the QR is included for UPI bills. */}
      {bill && bill.status !== "PAID" && bill.status !== "CANCELLED" && (
        <section className="cashier-print-bill">
          <div className="receipt-heading">
            <h2>
              {bill.restaurant?.name ||
                bill.restaurantName ||
                "Restaurant"}
            </h2>
            <p>{bill.restaurant?.address}</p>
            <p>{bill.restaurant?.phone}</p>
            <h3>BILL</h3>
          </div>

          <div className="receipt-meta">
            <p>Bill: {bill.billNumber || "—"}</p>
            <p>Table: {bill.table?.tableNumber ?? "—"}</p>
            <p>Date: {formatDate(bill.createdAt)}</p>
            <p>Payment mode: {bill.selectedPaymentMethod || paymentMethod}</p>
          </div>

          <div className="receipt-items">
            {bill.items?.map((item) => (
              <div key={item.id}>
                <span>
                  {item.itemName}
                  {item.variantName ? ` (${item.variantName})` : ""}
                  {" × "}
                  {item.quantity}
                  {item.notes ? ` — ${item.notes}` : ""}
                </span>
                <strong>
                  {formatCurrency(item.totalPrice, bill.currency)}
                </strong>
              </div>
            ))}
          </div>

          <div className="receipt-total">
            <p>
              Subtotal: {formatCurrency(bill.subtotal, bill.currency)}
            </p>
            {Number(bill.taxAmount) > 0 && (
              <p>
                Tax: {formatCurrency(bill.taxAmount, bill.currency)}
              </p>
            )}
            {Number(bill.discountAmount) > 0 && (
              <p>
                Discount: -{formatCurrency(bill.discountAmount, bill.currency)}
              </p>
            )}
            <p>
              Total: {formatCurrency(bill.totalAmount, bill.currency)}
            </p>
            <p>
              Paid: {formatCurrency(bill.paidAmount, bill.currency)}
            </p>
            <strong>
              Balance Due: {formatCurrency(bill.remainingAmount, bill.currency)}
            </strong>
          </div>

          <p className="receipt-payment-instructions">
            {bill.selectedPaymentMethod === "CASH"
              ? "Please pay the cash to your waiter. The cashier will confirm your payment."
              : "Please complete payment using the UPI QR and show the confirmation to the cashier."}
          </p>

          {bill.selectedPaymentMethod === "UPI" && upiQr && (
            <div className="receipt-upi">
              <h3>SCAN TO PAY</h3>
              <img src={upiQr.qrCodeDataUrl} alt="UPI payment QR code" />
              <p><strong>Payee:</strong> {upiQr.payeeName}</p>
              <p><strong>UPI ID:</strong> {upiQr.upiId}</p>
              <p>
                <strong>Amount:</strong>{" "}
                {formatCurrency(upiQr.remainingAmount, upiQr.currency)}
              </p>
            </div>
          )}

          <p className="receipt-thank-you">
            Thank you for dining with us!
          </p>
        </section>
      )}

      {/* Printable receipt */}
      {receipt && (
        <section className="cashier-print-receipt">
          <div className="receipt-heading">
            <h2>{receipt.restaurant?.name || "Restaurant"}</h2>
            <p>{receipt.restaurant?.address}</p>
            <p>{receipt.restaurant?.phone}</p>
            <h3>PAYMENT RECEIPT</h3>
          </div>

          <div className="receipt-meta">
            <p>Receipt: {receipt.receiptNumber}</p>
            <p>Bill: {receipt.billNumber}</p>
            <p>Table: {receipt.table?.tableNumber}</p>
            <p>Date: {formatDate(receipt.receiptGeneratedAt)}</p>
          </div>

          <div className="receipt-items">
            {receipt.items?.map((item) => (
              <div key={item.id}>
                <span>
                  {item.itemName} × {item.quantity}
                </span>
                <strong>
                  {formatCurrency(item.totalPrice, receipt.currency)}
                </strong>
              </div>
            ))}
          </div>

          <div className="receipt-total">
            <p>
              Total: {formatCurrency(receipt.totalAmount, receipt.currency)}
            </p>
            <p>
              Paid: {formatCurrency(receipt.paidAmount, receipt.currency)}
            </p>
            <strong>PAID IN FULL</strong>
          </div>

          <p className="receipt-thank-you">
            Thank you for dining with us!
          </p>
        </section>
      )}
    </div>
  );
}

export default Cashier;
