CREATE TYPE "OrderItemStatus" AS ENUM ('WAITING', 'PREPARING', 'READY', 'PICKED_UP', 'SERVED', 'CANCELLED');

ALTER TABLE "MenuItem" ADD COLUMN "course" VARCHAR(80) NOT NULL DEFAULT 'OTHER';
ALTER TABLE "OrderItem"
  ADD COLUMN "course" VARCHAR(80) NOT NULL DEFAULT 'OTHER',
  ADD COLUMN "status" "OrderItemStatus" NOT NULL DEFAULT 'WAITING',
  ADD COLUMN "preparingAt" TIMESTAMP(3),
  ADD COLUMN "readyAt" TIMESTAMP(3),
  ADD COLUMN "pickedUpAt" TIMESTAMP(3),
  ADD COLUMN "servedAt" TIMESTAMP(3),
  ADD COLUMN "pickedUpByMembershipId" UUID;

-- Classify only explicitly named categories. Other items can be set in Menu Items.
UPDATE "MenuItem" m SET "course" = CASE
  WHEN lower(c."name") ~ '(starter|appetizer|appetiser)' THEN 'STARTER'
  WHEN lower(c."name") ~ '(dessert|sweet)' THEN 'DESSERT'
  WHEN lower(c."name") ~ '(beverage|drink)' THEN 'BEVERAGE'
  WHEN lower(c."name") ~ 'main[ -]?course|main[ -]?dish' THEN 'MAIN'
  ELSE 'OTHER' END
FROM "MenuCategory" c WHERE m."categoryId" = c."id";

UPDATE "OrderItem" i SET
  "course" = COALESCE((SELECT m."course" FROM "MenuItem" m WHERE m."id" = i."menuItemId"), 'OTHER'),
  "status" = CASE
    WHEN i."cancelledAt" IS NOT NULL OR o."status" = 'CANCELLED' THEN 'CANCELLED'::"OrderItemStatus"
    WHEN o."status" = 'PLACED' THEN 'WAITING'::"OrderItemStatus"
    ELSE o."status"::text::"OrderItemStatus" END,
  "preparingAt" = o."preparingAt", "readyAt" = o."readyAt",
  "pickedUpAt" = o."pickedUpAt", "servedAt" = o."servedAt",
  "pickedUpByMembershipId" = o."pickedUpByMembershipId"
FROM "Order" o WHERE i."orderId" = o."id";
CREATE INDEX "OrderItem_orderId_status_idx" ON "OrderItem"("orderId", "status");
