
import api from "../../services/api";

const guestService = {
  getMenu: async (qrToken, sessionId = null) => {
    const response = await api.post("/public/tables/menu", {
      qrToken,
      ...(sessionId ? { sessionId } : {}),
    });

    return response.data;
  },

  placeOrder: async (payload, idempotencyKey) => {
    const response = await api.post("/public/orders", payload, {
      headers: {
        "Idempotency-Key": idempotencyKey,
      },
    });

    return response.data;
  },

  trackOrder: async (trackingToken) => {
    const response = await api.post(
      "/public/orders/track",
      {},
      {
        headers: {
          Authorization: `Bearer ${trackingToken}`,
        },
      },
    );

    return response.data;
  },

  getSessionStatus: async (qrToken, sessionId) => {
    const response = await api.post("/public/tables/session-status", {
      qrToken,
      sessionId,
    });

    return response.data;
  },

  callWaiter: async (qrToken, sessionId) => {
    const response = await api.post("/public/tables/waiter-call", {
      qrToken,
      sessionId,
    });
    return response.data;
  },

  requestBill: async (qrToken, sessionId, method) => {
    const response = await api.post("/public/tables/bill-request", {
      qrToken,
      sessionId,
      method,
    });

    return response.data;
  },

  selectBillPaymentMethod: async (payload) => {
    const response = await api.post("/public/bills/payment-method", payload);
    return response.data;
  },
};

export default guestService;
