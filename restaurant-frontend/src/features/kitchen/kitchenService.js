
import api from "../../services/api";

const getKitchenOrders = async () => {
  const response = await api.get("/kitchen/orders");
  return response.data;
};

const updateKitchenOrderStatus = async (orderId, status) => {
  const response = await api.patch(
    `/kitchen/orders/${orderId}/status`,
    { status },
  );

  return response.data;
};

const bulkUpdateKitchenOrderStatus = async (orderIds, status) => {
  const response = await api.patch("/kitchen/orders/bulk-status", {
    orderIds,
    status,
  });

  return response.data;
};

const updateItemProgress = async (orderId, itemIds, status) => {
  const response = await api.patch(`/kitchen/orders/${orderId}/items/status`, { itemIds, status });
  return response.data;
};

const kitchenService = {
  updateItemProgress,
  getKitchenOrders,
  updateKitchenOrderStatus,
  bulkUpdateKitchenOrderStatus,
};

export default kitchenService;
