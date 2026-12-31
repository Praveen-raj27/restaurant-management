import api from "../../services/api";

const platformAdminService = {
  login: async (credentials) => {
    const response = await api.post("/platform-admin/login", credentials);
    return response.data.data;
  },
  listRestaurants: async (accessToken) => {
    const response = await api.get("/platform-admin/restaurants", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    return response.data.data;
  },
  activateSubscription: async (accessToken, restaurantId, paymentReference) => {
    const response = await api.post(
      `/platform-admin/restaurants/${restaurantId}/activate`,
      { paymentReference },
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    return response.data.data;
  },
};

export default platformAdminService;
