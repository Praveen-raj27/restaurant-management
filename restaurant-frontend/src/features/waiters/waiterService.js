
import api from "../../services/api";

const waiterService = {
  updateItemProgress: async (orderId, itemIds, status) => {
    const action = status === "PICKED_UP" ? "pickup" : "serve";
    const response = await api.patch(`/waiters/orders/${orderId}/items/${action}`, { itemIds, status });
    return response.data;
  },
  // Get all active waiters.
  getWaiters: async () => {
    const response = await api.get("/waiters");
    return response.data;
  },

  // Update waiter availability.
  updateAvailability: async (membershipId, availability) => {
    const response = await api.patch(
      `/waiters/${membershipId}/availability`,
      { availability }
    );
    return response.data;
  },

  updateOwnAvailability: async (availability) => {
    const response = await api.patch("/waiters/availability", {
      availability,
    });
    return response.data;
  },

  // Assign or reassign a waiter to a table session.
  assignWaiter: async (sessionId, waiterMembershipId) => {
    const response = await api.patch(
      `/waiters/sessions/${sessionId}/assign`,
      { waiterMembershipId }
    );
    return response.data;
  },

  // Get orders assigned to the current waiter.
  getWaiterOrders: async () => {
    const response = await api.get("/waiters/orders");
    return response.data;
  },

  getWaiterCalls: async () => {
    const response = await api.get("/waiters/calls");
    return response.data;
  },

  handleWaiterCall: async (callId) => {
    const response = await api.patch(`/waiters/calls/${callId}/handle`);
    return response.data;
  },

  // Claim one unassigned order.
  claimOrder: async (orderId) => {
    const response = await api.patch(
      `/waiters/orders/${orderId}/claim`
    );
    return response.data;
  },

  cancelOrder: async (orderId) => {
    const response = await api.patch(`/waiters/orders/${orderId}/cancel`);
    return response.data;
  },

  cancelOrderItem: async (orderId, itemId) => {
    const response = await api.patch(
      `/waiters/orders/${orderId}/items/${itemId}/cancel`
    );
    return response.data;
  },

  // Pick up one assigned order.
  pickupOrder: async (orderId) => {
    const response = await api.patch(
      `/waiters/orders/${orderId}/pickup`
    );
    return response.data;
  },

  // Serve one picked-up order.
  serveOrder: async (orderId) => {
    const response = await api.patch(
      `/waiters/orders/${orderId}/serve`
    );
    return response.data;
  },

  // Bulk claim unassigned orders.
  bulkClaimOrders: async (orderIds) => {
    const response = await api.patch(
      "/waiters/orders/bulk/claim",
      { orderIds }
    );
    return response.data;
  },

  // Bulk pick up assigned orders.
  bulkPickupOrders: async (orderIds) => {
    const response = await api.patch(
      "/waiters/orders/bulk/pickup",
      { orderIds }
    );
    return response.data;
  },

  // Bulk serve picked-up orders.
  bulkServeOrders: async (orderIds) => {
    const response = await api.patch(
      "/waiters/orders/bulk/serve",
      { orderIds }
    );
    return response.data;
  },

  // Request a bill for an active table session.
  requestBill: async (sessionId) => {
    const response = await api.post("/billing/requests", {
      sessionId,
    });
    return response.data;
  },
};

export default waiterService;
