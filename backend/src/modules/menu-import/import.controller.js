
import {
  createMenuImport,
  getMenuImportById,
  saveMenuImportReview,
  approveMenuImportService,
  listMenuImportsService,
} from "./import.service.js";

import { processMenuImport } from "./import.processor.js";

// Upload menu and start OCR processing.
export const uploadMenu = async (req, res, next) => {
  try {
    const menuImport = await createMenuImport({
      restaurantId: req.user.restaurantId,
      uploadedById: req.user.id,
      file: req.file,
    });

    processMenuImport({
      importId: menuImport.id,
      restaurantId: req.user.restaurantId,
      fileBuffer: req.file.buffer,
      mimeType: req.file.detectedMimeType,
    }).catch((error) => {
      console.error("Background menu processing error:", {
        importId: menuImport.id,
        message: error.message,
      });
    });

    return res.status(201).json({
      success: true,
      message: "Menu uploaded successfully",
      data: menuImport,
    });
  } catch (error) {
    next(error);
  }
};

// Fetch a single menu import.
export const getMenuImport = async (req, res, next) => {
  try {
    const result = await getMenuImportById({
      importId: req.params.id,
      restaurantId: req.user.restaurantId,
    });

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// Save owner corrections to extracted menu data.
export const reviewMenuImport = async (req, res, next) => {
  try {
    const result = await saveMenuImportReview({
      importId: req.params.id,
      restaurantId: req.user.restaurantId,
      pages: req.body.pages,
    });

    return res.status(200).json({
      success: true,
      message: "Menu review saved successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// Approve extracted menu and create categories/items.
export const approveMenuImport = async (req, res, next) => {
  try {
    const result = await approveMenuImportService({
      importId: req.params.id,
      restaurantId: req.user.restaurantId,
    });

    return res.status(200).json({
      success: true,
      message: "Menu imported successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// List menu imports with pagination and optional status filter.
export const listMenuImports = async (req, res, next) => {
  try {
    const page =
      req.query.page === undefined ? 1 : Number(req.query.page);

    const limit =
      req.query.limit === undefined ? 10 : Number(req.query.limit);

    const result = await listMenuImportsService({
      restaurantId: req.user.restaurantId,
      page,
      limit,
      status: req.query.status || undefined,
    });

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};
