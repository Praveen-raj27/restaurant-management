CREATE TYPE "WaiterCallStatus" AS ENUM ('PENDING', 'HANDLED');

CREATE TABLE "WaiterCall" (
    "id" UUID NOT NULL,
    "restaurantId" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "waiterMembershipId" UUID NOT NULL,
    "activeSessionId" UUID,
    "handledByMembershipId" UUID,
    "status" "WaiterCallStatus" NOT NULL DEFAULT 'PENDING',
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "handledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WaiterCall_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WaiterCall_activeSessionId_key" ON "WaiterCall"("activeSessionId");
CREATE INDEX "WaiterCall_restaurantId_waiterMembershipId_status_requestedAt_idx"
    ON "WaiterCall"("restaurantId", "waiterMembershipId", "status", "requestedAt");
CREATE INDEX "WaiterCall_sessionId_status_idx" ON "WaiterCall"("sessionId", "status");

ALTER TABLE "WaiterCall" ADD CONSTRAINT "WaiterCall_restaurantId_fkey"
    FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WaiterCall" ADD CONSTRAINT "WaiterCall_sessionId_fkey"
    FOREIGN KEY ("sessionId") REFERENCES "TableSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WaiterCall" ADD CONSTRAINT "WaiterCall_waiterMembershipId_fkey"
    FOREIGN KEY ("waiterMembershipId") REFERENCES "RestaurantMembership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WaiterCall" ADD CONSTRAINT "WaiterCall_handledByMembershipId_fkey"
    FOREIGN KEY ("handledByMembershipId") REFERENCES "RestaurantMembership"("id") ON DELETE SET NULL ON UPDATE CASCADE;
