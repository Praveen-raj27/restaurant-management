-- CreateEnum
CREATE TYPE "BillRequestStatus" AS ENUM ('PENDING', 'BILL_GENERATED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BillStatus" AS ENUM ('AWAITING_PAYMENT', 'PARTIALLY_PAID', 'PAID', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('UPI');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'CONFIRMED', 'REJECTED');

-- AlterTable
ALTER TABLE "Restaurant" ADD COLUMN     "upiEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "upiId" TEXT,
ADD COLUMN     "upiPayeeName" TEXT;

-- CreateTable
CREATE TABLE "BillRequest" (
    "id" UUID NOT NULL,
    "restaurantId" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "requestedByMembershipId" UUID,
    "handledByMembershipId" UUID,
    "status" "BillRequestStatus" NOT NULL DEFAULT 'PENDING',
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "handledAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BillRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Bill" (
    "id" UUID NOT NULL,
    "restaurantId" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "billRequestId" UUID,
    "billNumber" TEXT NOT NULL,
    "subtotal" DECIMAL(10,2) NOT NULL,
    "taxAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "discountAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "totalAmount" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" "BillStatus" NOT NULL DEFAULT 'AWAITING_PAYMENT',
    "createdByMembershipId" UUID NOT NULL,
    "paidAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Bill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillOrder" (
    "id" UUID NOT NULL,
    "billId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillItem" (
    "id" UUID NOT NULL,
    "billId" UUID NOT NULL,
    "sourceOrderItemId" UUID,
    "itemName" TEXT NOT NULL,
    "variantName" TEXT,
    "foodType" "FoodType" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPrice" DECIMAL(10,2) NOT NULL,
    "totalPrice" DECIMAL(10,2) NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" UUID NOT NULL,
    "billId" UUID NOT NULL,
    "method" "PaymentMethod" NOT NULL DEFAULT 'UPI',
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "amount" DECIMAL(10,2) NOT NULL,
    "transactionReference" TEXT,
    "verifiedByMembershipId" UUID,
    "verifiedAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BillRequest_restaurantId_status_requestedAt_idx" ON "BillRequest"("restaurantId", "status", "requestedAt");

-- CreateIndex
CREATE INDEX "BillRequest_sessionId_status_idx" ON "BillRequest"("sessionId", "status");

-- CreateIndex
CREATE INDEX "BillRequest_requestedByMembershipId_idx" ON "BillRequest"("requestedByMembershipId");

-- CreateIndex
CREATE INDEX "BillRequest_handledByMembershipId_idx" ON "BillRequest"("handledByMembershipId");

-- CreateIndex
CREATE UNIQUE INDEX "Bill_billRequestId_key" ON "Bill"("billRequestId");

-- CreateIndex
CREATE INDEX "Bill_restaurantId_status_createdAt_idx" ON "Bill"("restaurantId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Bill_sessionId_createdAt_idx" ON "Bill"("sessionId", "createdAt");

-- CreateIndex
CREATE INDEX "Bill_createdByMembershipId_idx" ON "Bill"("createdByMembershipId");

-- CreateIndex
CREATE UNIQUE INDEX "Bill_restaurantId_billNumber_key" ON "Bill"("restaurantId", "billNumber");

-- CreateIndex
CREATE UNIQUE INDEX "BillOrder_orderId_key" ON "BillOrder"("orderId");

-- CreateIndex
CREATE INDEX "BillOrder_billId_idx" ON "BillOrder"("billId");

-- CreateIndex
CREATE UNIQUE INDEX "BillItem_sourceOrderItemId_key" ON "BillItem"("sourceOrderItemId");

-- CreateIndex
CREATE INDEX "BillItem_billId_idx" ON "BillItem"("billId");

-- CreateIndex
CREATE INDEX "Payment_billId_status_idx" ON "Payment"("billId", "status");

-- CreateIndex
CREATE INDEX "Payment_verifiedByMembershipId_idx" ON "Payment"("verifiedByMembershipId");

-- CreateIndex
CREATE INDEX "Payment_transactionReference_idx" ON "Payment"("transactionReference");

-- CreateIndex
CREATE INDEX "Order_sessionId_status_idx" ON "Order"("sessionId", "status");

-- AddForeignKey
ALTER TABLE "BillRequest" ADD CONSTRAINT "BillRequest_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillRequest" ADD CONSTRAINT "BillRequest_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "TableSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillRequest" ADD CONSTRAINT "BillRequest_requestedByMembershipId_fkey" FOREIGN KEY ("requestedByMembershipId") REFERENCES "RestaurantMembership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillRequest" ADD CONSTRAINT "BillRequest_handledByMembershipId_fkey" FOREIGN KEY ("handledByMembershipId") REFERENCES "RestaurantMembership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "TableSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_billRequestId_fkey" FOREIGN KEY ("billRequestId") REFERENCES "BillRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_createdByMembershipId_fkey" FOREIGN KEY ("createdByMembershipId") REFERENCES "RestaurantMembership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillOrder" ADD CONSTRAINT "BillOrder_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillOrder" ADD CONSTRAINT "BillOrder_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillItem" ADD CONSTRAINT "BillItem_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillItem" ADD CONSTRAINT "BillItem_sourceOrderItemId_fkey" FOREIGN KEY ("sourceOrderItemId") REFERENCES "OrderItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_verifiedByMembershipId_fkey" FOREIGN KEY ("verifiedByMembershipId") REFERENCES "RestaurantMembership"("id") ON DELETE SET NULL ON UPDATE CASCADE;
