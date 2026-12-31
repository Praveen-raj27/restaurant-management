ALTER TABLE "RestaurantSubscription"
  ADD COLUMN "currentPeriodStartedAt" TIMESTAMP(3),
  ADD COLUMN "currentPeriodEndsAt" TIMESTAMP(3),
  ADD COLUMN "activatedAt" TIMESTAMP(3),
  ADD COLUMN "activatedByEmail" TEXT,
  ADD COLUMN "manualPaymentReference" TEXT;
