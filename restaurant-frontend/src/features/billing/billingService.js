
import api from "../../services/api";

const billingService = {
  // Fetch pending bill requests for the restaurant.
  getPendingRequests: async () => {
    const response = await api.get("/billing/requests");
    return response.data;
  },

  // Fetch unpaid and partially paid bills.
  getOutstandingBills: async () => {
    const response = await api.get("/billing/bills/outstanding");
    return response.data;
  },

  // Generate a bill from a pending bill request.
  generateBill: async (requestId) => {
    const response = await api.post(
      `/billing/requests/${requestId}/generate`
    );

    return response.data;
  },

  // Fetch complete bill details.
  getBillDetails: async (billId) => {
    const response = await api.get(`/billing/bills/${billId}`);
    return response.data;
  },

  // Generate a UPI QR for the outstanding bill amount.
  generateUpiQr: async (billId) => {
    const response = await api.post(
      `/billing/bills/${billId}/upi-qr`
    );

    return response.data;
  },

  // Confirm a payment (UPI, cash, or card).
  confirmPayment: async (billId, paymentData) => {
    const response = await api.post(
      `/billing/bills/${billId}/confirm-payment`,
      paymentData
    );

    return response.data;
  },

  // Fetch the finalized receipt after full payment.
  getReceipt: async (billId) => {
    const response = await api.get(
      `/billing/bills/${billId}/receipt`
    );

    return response.data;
  },
};

export default billingService;
