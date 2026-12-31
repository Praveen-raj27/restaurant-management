import api from "../../services/api";

const subscriptionService = {
  getMine: async () => {
    const response = await api.get("/subscription/me");
    return response.data;
  },
  startTrial: async (billingInterval) => {
    const response = await api.post("/subscription/trial/start", { billingInterval });
    return response.data;
  },
};

export default subscriptionService;
