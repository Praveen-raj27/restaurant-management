
-- Drop the existing single-column foreign key.
ALTER TABLE "Payment"
DROP CONSTRAINT "Payment_billId_fkey";

-- Drop the previous transaction reference index.
DROP INDEX "Payment_transactionReference_idx";

-- Add restaurantId as nullable initially.
ALTER TABLE "Payment"
ADD COLUMN "restaurantId" UUID;

-- Backfill restaurantId from the associated Bill.
UPDATE "Payment" AS p
SET "restaurantId" = b."restaurantId"
FROM "Bill" AS b
WHERE p."billId" = b."id";

-- Enforce NOT NULL after backfilling existing records.
ALTER TABLE "Payment"
ALTER COLUMN "restaurantId" SET NOT NULL;

-- Add the composite unique constraint required by the
-- Payment -> Bill composite foreign key.
CREATE UNIQUE INDEX "Bill_id_restaurantId_key"
ON "Bill"("id", "restaurantId");

-- Enforce payment reference uniqueness per restaurant and method.
CREATE UNIQUE INDEX "Payment_restaurantId_method_transactionReference_key"
ON "Payment"("restaurantId", "method", "transactionReference");

-- Restore the composite Bill foreign key.
ALTER TABLE "Payment"
ADD CONSTRAINT "Payment_billId_restaurantId_fkey"
FOREIGN KEY ("billId", "restaurantId")
REFERENCES "Bill"("id", "restaurantId")
ON DELETE RESTRICT
ON UPDATE CASCADE;

-- Add the Restaurant foreign key.
ALTER TABLE "Payment"
ADD CONSTRAINT "Payment_restaurantId_fkey"
FOREIGN KEY ("restaurantId")
REFERENCES "Restaurant"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;
