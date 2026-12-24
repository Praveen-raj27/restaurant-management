CREATE TABLE "PushSubscription" (
    "id" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PushSubscription_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PushSubscription_endpoint_key" ON "PushSubscription"("endpoint");
CREATE INDEX "PushSubscription_membershipId_idx" ON "PushSubscription"("membershipId");
ALTER TABLE "PushSubscription" ADD CONSTRAINT "PushSubscription_membershipId_fkey"
    FOREIGN KEY ("membershipId") REFERENCES "RestaurantMembership"("id") ON DELETE CASCADE ON UPDATE CASCADE;
