ALTER TABLE "Order" ADD COLUMN "waiterConfirmedAt" TIMESTAMP(3);

-- Existing staff-created and already-started orders were accepted through the
-- staff workflow before waiter confirmation was introduced.
UPDATE "Order"
SET "waiterConfirmedAt" = COALESCE("preparingAt", "placedAt")
WHERE "source" = 'STAFF'
   OR "status" IN ('PREPARING', 'READY', 'PICKED_UP', 'SERVED');
