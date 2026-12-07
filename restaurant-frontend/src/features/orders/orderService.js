import api from "../../services/api";

const orderService = {
  getOrderCount: async () => {
    const response = await api.get("/orders/count");
    return response.data;
  },

  getRecentOrders: async () => {
    const response = await api.get("/orders/recent");
    return response.data;
  },
  // Fetch popular menu items for the selected analytics period.
  getPopularMenuItems: async (period = "week") => {
    const response = await api.get("/orders/popular-items", {
      params: { period },
    });
    return response.data;
  },
};

export default orderService;
