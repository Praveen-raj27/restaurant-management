import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import os from "node:os";
import { randomUUID } from "node:crypto";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import prisma from "../../config/prisma.js";
import {
  normalizeOcrLines, groupLinesIntoColumns, extractPricesFromColumn, buildMenuFromColumns,
} from "./menu-parser.js";

const execFileAsync = promisify(execFile);
const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const pythonPath = process.env.PYTHON_EXECUTABLE ||
  path.join(backendRoot, "ocr-service", ".venv", "bin", "python");
const script = (name) => path.join(backendRoot, "ocr-service", name);
const configuredTimeout = Number(process.env.MENU_OCR_TIMEOUT_MS || 600000);
export const OCR_TIMEOUT_MS = Number.isFinite(configuredTimeout)
  ? Math.min(1800000, Math.max(30000, configuredTimeout)) : 600000;
export const MAX_IMPORT_ATTEMPTS = 3;
const LEASE_MS = 90000;

const mimeExtensions = {
  "application/pdf": ".pdf", "image/jpeg": ".jpg", "image/png": ".png",
};

const runPythonOcr = async (filePath) => {
  const { stdout } = await execFileAsync(pythonPath, [script("ocr_service.py"), filePath], {
    encoding: "utf8", timeout: OCR_TIMEOUT_MS, killSignal: "SIGKILL",
    maxBuffer: 20 * 1024 * 1024,
  });
  let result;
  try { result = JSON.parse(stdout); } catch { throw new Error("OCR_INVALID_RESPONSE"); }
  if (!Array.isArray(result) || !result.length) throw new Error("OCR_NO_RESULTS");
  return result;
};

// Normalize descriptions in one Python process, outside the synchronous parser.
const normalizeDescriptions = async (data) => {
  const items = data.pages.flatMap((page) => page.categories.flatMap((category) => category.items))
    .filter((item) => item.description);
  if (!items.length) return;
  try {
    const request = execFileAsync(pythonPath, [script("normalize_text.py")], {
      encoding: "utf8", timeout: 15000, killSignal: "SIGKILL", maxBuffer: 5 * 1024 * 1024,
    });
    request.child.stdin.on("error", () => {});
    request.child.stdin.end(JSON.stringify(items.map((item) => item.description)));
    const normalized = JSON.parse((await request).stdout);
    if (Array.isArray(normalized) && normalized.length === items.length) {
      items.forEach((item, index) => {
        if (typeof normalized[index] === "string") item.description = normalized[index];
      });
    }
  } catch (error) {
    // OCR results remain reviewable if optional word splitting is unavailable.
    console.warn("Menu description normalization skipped:", error.code || error.message);
  }
};

export const processMenuImport = async ({ importId, restaurantId }) => {
  const leaseId = randomUUID();
  const now = new Date();
  const claim = await prisma.menuImport.updateMany({
    where: {
      id: importId, restaurantId, sourceFile: { not: null },
      processingAttempts: { lt: MAX_IMPORT_ATTEMPTS },
      OR: [
        { status: "UPLOADED" },
        { status: "PROCESSING", processingLeaseUntil: { lte: now } },
      ],
    },
    data: {
      status: "PROCESSING", errorMessage: null, processingLeaseId: leaseId,
      processingLeaseUntil: new Date(now.getTime() + LEASE_MS),
      processingAttempts: { increment: 1 },
    },
  });
  if (!claim.count) return;

  const heartbeat = setInterval(() => {
    void prisma.menuImport.updateMany({
      where: { id: importId, restaurantId, status: "PROCESSING", processingLeaseId: leaseId },
      data: { processingLeaseUntil: new Date(Date.now() + LEASE_MS) },
    }).catch((error) => console.warn("Menu import lease renewal failed:", error.code || error.message));
  }, 20000);
  heartbeat.unref();
  let temporaryDirectory;
  try {
    const job = await prisma.menuImport.findFirstOrThrow({
      where: { id: importId, restaurantId, processingLeaseId: leaseId },
      select: { sourceFile: true, mimeType: true, processingAttempts: true },
    });
    const extension = mimeExtensions[job.mimeType];
    if (!extension || !job.sourceFile?.length) throw new Error("INVALID_MENU_FILE");
    temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), "restora-ocr-"));
    const filePath = path.join(temporaryDirectory, `menu${extension}`);
    await writeFile(filePath, job.sourceFile);
    console.log("Starting menu OCR:", { importId, attempt: job.processingAttempts });
    const pages = await runPythonOcr(filePath);
    const lines = normalizeOcrLines(pages);
    if (!lines.length) throw new Error("OCR_NO_TEXT_DETECTED");
    const columns = groupLinesIntoColumns(lines);
    const extractedData = buildMenuFromColumns(columns.map(extractPricesFromColumn));
    if (!extractedData.pages.some((page) => page.categories.some((category) => category.items.length))) {
      throw new Error("OCR_NO_MENU_ITEMS");
    }
    await normalizeDescriptions(extractedData);
    await prisma.menuImport.updateMany({
      where: { id: importId, restaurantId, status: "PROCESSING", processingLeaseId: leaseId },
      data: {
        status: "REVIEW_REQUIRED", extractedData, errorMessage: null,
        sourceFile: null, processingLeaseId: null, processingLeaseUntil: null,
      },
    });
    console.log("Menu OCR completed:", importId);
  } catch (error) {
    const timedOut = Boolean(error.killed || error.signal === "SIGKILL");
    const tooManyPages = error.stderr?.includes("MENU_PDF_TOO_MANY_PAGES");
    const retryable = timedOut || ["EAGAIN", "ENOMEM"].includes(error.code);
    const current = await prisma.menuImport.findFirst({
      where: { id: importId, restaurantId, processingLeaseId: leaseId },
      select: { processingAttempts: true },
    });
    if (!current) return;
    const retry = retryable && current.processingAttempts < MAX_IMPORT_ATTEMPTS;
    console.error("Menu OCR failed:", {
      importId, code: error.code, signal: error.signal, message: error.message?.slice(0, 300),
      stderr: error.stderr?.slice(-1500), retry,
    });
    await prisma.menuImport.updateMany({
      where: { id: importId, restaurantId, status: "PROCESSING", processingLeaseId: leaseId },
      data: retry ? {
        processingLeaseId: null, processingLeaseUntil: new Date(Date.now() + 15000 * current.processingAttempts),
      } : {
        status: "FAILED", sourceFile: null, processingLeaseId: null, processingLeaseUntil: null,
        errorMessage: tooManyPages ? "MENU_PDF_TOO_MANY_PAGES" :
          error.message === "OCR_NO_MENU_ITEMS" || error.message === "OCR_NO_TEXT_DETECTED" ? "MENU_NO_ITEMS_DETECTED" :
          timedOut ? "MENU_OCR_TIMEOUT" : "MENU_PROCESSING_FAILED",
      },
    });
  } finally {
    clearInterval(heartbeat);
    if (temporaryDirectory) await rm(temporaryDirectory, { recursive: true, force: true }).catch(console.error);
  }
};
