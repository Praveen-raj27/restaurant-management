import api from "../../services/api";

const billingService = {
  // Fetch pending bill requests.
  getPendingRequests: async () => {
    const response = await api.get("/billing/requests");
    return response.data;
  },

  // Fetch unpaid and partially paid bills.
  getOutstandingBills: async () => {
    const response = await api.get("/billing/bills/outstanding");
    return response.data;
  },

  // Fetch today's and yesterday's confirmed revenue.
  getTodayRevenue: async () => {
    const response = await api.get("/billing/revenue/today");
    return response.data;
  },

  // Generate a bill from a bill request.
  generateBill: async (requestId) => {
    const response = await api.post(`/billing/requests/${requestId}/generate`);
    return response.data;
  },

  // Fetch bill details.
  getBillDetails: async (billId) => {
    const response = await api.get(`/billing/bills/${billId}`);
    return response.data;
  },

  // Generate UPI QR for a bill.
  generateUpiQr: async (billId) => {
    const response = await api.post(`/billing/bills/${billId}/upi-qr`);
    return response.data;
  },

  // Confirm bill payment.
  confirmPayment: async (billId, paymentData) => {
    const response = await api.post(
      `/billing/bills/${billId}/confirm-payment`,
      paymentData,
    );
    return response.data;
  },

  // Fetch finalized bill receipt.
  getReceipt: async (billId) => {
    const response = await api.get(`/billing/bills/${billId}/receipt`);
    return response.data;
  },
  // Fetch daily revenue for the selected period.
  getRevenueOverview: async (period = "week") => {
    const response = await api.get("/billing/revenue/overview", {
      params: { period },
    });
    return response.data;
  },
};

export default billingService;
