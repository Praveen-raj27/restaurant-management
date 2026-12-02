import prisma from "../../config/prisma.js";

export const getRestaurantSettings = async ({ restaurantId }) => {
  const restaurant = await prisma.restaurant.findUnique({
    where: {
      id: restaurantId,
    },
    select: {
      id: true,
      name: true,
      currency: true,
      timezone: true,
      upiId: true,
      upiPayeeName: true,
      upiEnabled: true,
      nativeLanguage: true,
    },
  });

  if (!restaurant) {
    throw new Error("RESTAURANT_NOT_FOUND");
  }

  return restaurant;
};

export const updateRestaurantUpi = async ({
  restaurantId,
  data,
}) => {
  const restaurant = await prisma.restaurant.updateMany({
    where: {
      id: restaurantId,
      status: "ACTIVE",
    },
    data: {
      upiId: data.upiId,
      upiPayeeName: data.upiPayeeName,
      upiEnabled: data.upiEnabled,
    },
  });

  if (restaurant.count === 0) {
    throw new Error("RESTAURANT_NOT_FOUND");
  }

  return getRestaurantSettings({ restaurantId });
};

export const updateRestaurantNativeLanguage = async ({
  restaurantId,
  data,
}) => {
  const restaurant = await prisma.restaurant.updateMany({
    where: {
      id: restaurantId,
      status: "ACTIVE",
    },
    data: {
      nativeLanguage: data.nativeLanguage || null,
    },
  });

  if (restaurant.count === 0) {
    throw new Error("RESTAURANT_NOT_FOUND");
  }

  return getRestaurantSettings({ restaurantId });
};
