
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs/promises";
import os from "node:os";
import crypto from "node:crypto";

import prisma from "../../config/prisma.js";

import {
  normalizeOcrLines,
  groupLinesIntoColumns,
  extractPricesFromColumn,
  buildMenuFromColumns,
} from "../menu-import/menu-parser.js";

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const backendRoot = path.resolve(__dirname, "../../..");

const pythonPath =
  process.env.PYTHON_EXECUTABLE ||
  path.join(
    backendRoot,
    "ocr-service",
    ".venv",
    "bin",
    "python",
  );

const ocrScriptPath = path.join(
  backendRoot,
  "ocr-service",
  "ocr_service.py",
);

const runPythonOcr = async (filePath) => {
  const { stdout } = await execFileAsync(
    pythonPath,
    [ocrScriptPath, filePath],
    {
      encoding: "utf8",
      timeout: 180000,
      maxBuffer: 20 * 1024 * 1024,
    },
  );

  const result = JSON.parse(stdout);

  if (!Array.isArray(result) || result.length === 0) {
    throw new Error("OCR_NO_RESULTS");
  }

  return result;
};

export const processMenuImport = async ({
  importId,
  restaurantId,
  fileBuffer,
  mimeType,
}) => {
  const claim = await prisma.menuImport.updateMany({
    where: {
      id: importId,
      restaurantId,
      status: "UPLOADED",
    },
    data: {
      status: "PROCESSING",
      errorMessage: null,
    },
  });

  if (claim.count === 0) {
    return { skipped: true };
  }

  let temporaryDirectory;

  try {
    if (!Buffer.isBuffer(fileBuffer) || fileBuffer.length === 0) {
      throw new Error("MENU_FILE_BUFFER_REQUIRED");
    }

    const extensions = {
      "application/pdf": ".pdf",
      "image/jpeg": ".jpg",
      "image/png": ".png",
    };

    const extension = extensions[mimeType];

    if (!extension) {
      throw new Error("UNSUPPORTED_FILE_TYPE");
    }

    temporaryDirectory = await fs.mkdtemp(
      path.join(os.tmpdir(), "restora-ocr-"),
    );

    const filePath = path.join(
      temporaryDirectory,
      `${crypto.randomUUID()}${extension}`,
    );

    await fs.writeFile(filePath, fileBuffer, { mode: 0o600 });

    const ocrPages = await runPythonOcr(filePath);

    const normalizedLines = normalizeOcrLines(ocrPages);

    if (normalizedLines.length === 0) {
      throw new Error("OCR_NO_TEXT_DETECTED");
    }

    const columns = groupLinesIntoColumns(normalizedLines);
    const processedColumns = columns.map(extractPricesFromColumn);
    const extractedData = buildMenuFromColumns(processedColumns);

    await prisma.menuImport.update({
      where: { id: importId },
      data: {
        status: "REVIEW_REQUIRED",
        extractedData,
        errorMessage: null,
      },
    });

    return {
      success: true,
      status: "REVIEW_REQUIRED",
    };
  } catch (error) {
    console.error("Menu import processing failed:", error);

    await prisma.menuImport
      .update({
        where: { id: importId },
        data: {
          status: "FAILED",
          errorMessage: "MENU_PROCESSING_FAILED",
        },
      })
      .catch((updateError) => {
        console.error(
          "Failed to update menu import status:",
          updateError,
        );
      });

    throw error;
  } finally {
    if (temporaryDirectory) {
      await fs.rm(temporaryDirectory, {
        recursive: true,
        force: true,
      }).catch((cleanupError) => {
        console.error(
          "Failed to clean up temporary OCR file:",
          cleanupError,
        );
      });
    }
  }
};
