import api from "../../services/api";

const restaurantService = {
  getSettings: async () => {
    const response = await api.get("/restaurant/settings");
    return response.data;
  },

  updateUpiSettings: async (upiData) => {
    const response = await api.patch(
      "/restaurant/settings/upi",
      upiData
    );

    return response.data;
  },

  updateNativeLanguage: async (nativeLanguage) => {
    const response = await api.patch(
      "/restaurant/settings/language",
      { nativeLanguage }
    );

    return response.data;
  },
};

export default restaurantService;
