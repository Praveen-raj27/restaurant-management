ALTER TABLE "OrderItem"
ADD COLUMN "cancelledAt" TIMESTAMP(3),
ADD COLUMN "cancelledByMembershipId" UUID;

CREATE INDEX "OrderItem_cancelledByMembershipId_idx"
ON "OrderItem"("cancelledByMembershipId");

ALTER TABLE "OrderItem"
ADD CONSTRAINT "OrderItem_cancelledByMembershipId_fkey"
FOREIGN KEY ("cancelledByMembershipId")
REFERENCES "RestaurantMembership"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;
