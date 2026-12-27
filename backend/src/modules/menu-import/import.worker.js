import prisma from "../../config/prisma.js";
import { MAX_IMPORT_ATTEMPTS, processMenuImport } from "./import.processor.js";

// One OCR subprocess per server keeps peak memory predictable. Database leases
// allow another server to recover work after a restart.
let running = false;
let timer;

export const wakeMenuImportWorker = () => {
  if (running) return;
  running = true;
  void drain().catch((error) => {
    console.error("Menu import worker failed:", error.code || error.message);
  }).finally(() => { running = false; });
};

async function drain() {
  const now = new Date();
  // Imports created by the old implementation have no recoverable source.
  await prisma.menuImport.updateMany({
    where: {
      status: { in: ["UPLOADED", "PROCESSING"] }, sourceFile: null,
      updatedAt: { lt: new Date(now.getTime() - 15 * 60 * 1000) },
    },
    data: { status: "FAILED", errorMessage: "MENU_SOURCE_UNAVAILABLE" },
  });
  await prisma.menuImport.updateMany({
    where: {
      status: "PROCESSING", processingLeaseUntil: { lte: now },
      processingAttempts: { gte: MAX_IMPORT_ATTEMPTS },
    },
    data: {
      status: "FAILED", errorMessage: "MENU_OCR_RETRY_LIMIT",
      sourceFile: null, processingLeaseId: null, processingLeaseUntil: null,
    },
  });
  while (true) {
    const job = await prisma.menuImport.findFirst({
      where: {
        sourceFile: { not: null }, processingAttempts: { lt: MAX_IMPORT_ATTEMPTS },
        OR: [
          { status: "UPLOADED" },
          { status: "PROCESSING", processingLeaseUntil: { lte: new Date() } },
        ],
      },
      orderBy: { createdAt: "asc" },
      select: { id: true, restaurantId: true },
    });
    if (!job) return;
    await processMenuImport({ importId: job.id, restaurantId: job.restaurantId });
  }
}

export const startMenuImportWorker = () => {
  if (timer) return;
  wakeMenuImportWorker();
  timer = setInterval(wakeMenuImportWorker, 15000);
  timer.unref();
};

export const stopMenuImportWorker = () => {
  if (timer) clearInterval(timer);
  timer = undefined;
};
