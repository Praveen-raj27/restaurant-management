import {
  getRestaurantSettings as getRestaurantSettingsService,
  updateRestaurantUpi as updateRestaurantUpiService,
  updateRestaurantNativeLanguage as updateRestaurantNativeLanguageService,
} from "./restaurant.service.js";

export const getRestaurantSettings = async (req, res, next) => {
  try {
    const settings = await getRestaurantSettingsService({
      restaurantId: req.user.restaurantId,
    });

    return res.status(200).json({
      success: true,
      message: "Restaurant settings retrieved successfully",
      data: settings,
    });
  } catch (error) {
    if (error.message === "RESTAURANT_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        message: "Restaurant not found",
      });
    }

    next(error);
  }
};

export const updateRestaurantUpi = async (req, res, next) => {
  try {
    const settings = await updateRestaurantUpiService({
      restaurantId: req.user.restaurantId,
      data: req.validatedBody,
    });

    return res.status(200).json({
      success: true,
      message: "Restaurant UPI settings updated successfully",
      data: settings,
    });
  } catch (error) {
    if (error.message === "RESTAURANT_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        message: "Restaurant not found or inactive",
      });
    }

    next(error);
  }
};

export const updateRestaurantNativeLanguage = async (
  req,
  res,
  next
) => {
  try {
    const settings = await updateRestaurantNativeLanguageService({
      restaurantId: req.user.restaurantId,
      data: req.validatedBody,
    });

    return res.status(200).json({
      success: true,
      message: "Restaurant native language updated successfully",
      data: settings,
    });
  } catch (error) {
    if (error.message === "RESTAURANT_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        message: "Restaurant not found or inactive",
      });
    }

    next(error);
  }
};
