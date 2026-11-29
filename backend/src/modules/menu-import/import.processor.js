
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import os from "node:os";
import { randomUUID } from "node:crypto";
import {
  mkdtemp,
  writeFile,
  rm,
} from "node:fs/promises";
import { fileURLToPath } from "node:url";

import prisma from "../../config/prisma.js";

import {
  normalizeOcrLines,
  groupLinesIntoColumns,
  extractPricesFromColumn,
  buildMenuFromColumns,
} from "./menu-parser.js";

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

const mimeExtensions = {
  "application/pdf": ".pdf",
  "image/jpeg": ".jpg",
  "image/png": ".png",
};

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

  let result;

  try {
    result = JSON.parse(stdout);
  } catch {
    throw new Error("OCR_INVALID_RESPONSE");
  }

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
  if (!Buffer.isBuffer(fileBuffer) || fileBuffer.length === 0) {
    throw new Error("INVALID_MENU_FILE_BUFFER");
  }

  const extension = mimeExtensions[mimeType];

  if (!extension) {
    throw new Error("UNSUPPORTED_MENU_FILE_TYPE");
  }

  // Claim the import to prevent duplicate processing.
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
    return {
      skipped: true,
    };
  }

  let temporaryDirectory;

  try {
    // Create a temporary directory for this OCR operation.
    temporaryDirectory = await mkdtemp(
      path.join(os.tmpdir(), "restora-ocr-"),
    );

    const filePath = path.join(
      temporaryDirectory,
      `${randomUUID()}${extension}`,
    );

    // Write the uploaded in-memory buffer to a temporary file.
    await writeFile(filePath, fileBuffer);

    console.log("Starting menu OCR:", {
      importId,
      pythonPath,
      mimeType,
    });

    // Step 1: Run Python OCR.
    const ocrPages = await runPythonOcr(filePath);

    // Step 2: Normalize OCR output.
    const normalizedLines = normalizeOcrLines(ocrPages);

    if (normalizedLines.length === 0) {
      throw new Error("OCR_NO_TEXT_DETECTED");
    }

    // Step 3: Group OCR lines into columns.
    const columns = groupLinesIntoColumns(normalizedLines);

    // Step 4: Separate prices from other OCR lines.
    const processedColumns = columns.map(extractPricesFromColumn);

    // Step 5: Build structured menu data.
    const extractedData = buildMenuFromColumns(processedColumns);

    // Step 6: Save results for owner review.
    const updated = await prisma.menuImport.updateMany({
      where: {
        id: importId,
        restaurantId,
        status: "PROCESSING",
      },
      data: {
        status: "REVIEW_REQUIRED",
        extractedData,
        errorMessage: null,
      },
    });

    if (updated.count === 0) {
      throw new Error("MENU_IMPORT_STATE_CHANGED");
    }

    console.log("Menu OCR completed:", importId);

    return {
      success: true,
      status: "REVIEW_REQUIRED",
    };
  } catch (error) {
    console.error("Menu import processing failed:", {
  importId,
  message: error.message,
  code: error.code,
  signal: error.signal,
  killed: error.killed,
  stdout: error.stdout,
  stderr: error.stderr,
});

    await prisma.menuImport.updateMany({
      where: {
        id: importId,
        restaurantId,
        status: "PROCESSING",
      },
      data: {
        status: "FAILED",
        errorMessage: "MENU_PROCESSING_FAILED",
      },
    }).catch((updateError) => {
      console.error(
        "Failed to update menu import status:",
        updateError,
      );
    });

    throw error;
  } finally {
    // Remove the temporary file and directory.
    if (temporaryDirectory) {
      await rm(temporaryDirectory, {
        recursive: true,
        force: true,
      }).catch((cleanupError) => {
        console.error(
          "Failed to clean OCR temporary directory:",
          cleanupError,
        );
      });
    }
  }
};
