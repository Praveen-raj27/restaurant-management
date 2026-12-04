
import { Prisma } from "@prisma/client";

import prisma from "../../config/prisma.js";

const normalizeTransactionReference = (reference) => {
  if (typeof reference !== "string") {
    return null;
  }

  const normalized = reference.trim().toUpperCase();

  return normalized || null;
};

const confirmPaymentTransaction = async ({
  tx,
  billId,
  restaurantId,
  cashierMembershipId,
  method,
  amount,
  transactionReference,
  notes,
}) => {
  const bill = await tx.bill.findFirst({
    where: {
      id: billId,
      restaurantId,
    },
    include: {
      payments: {
        where: {
          status: "CONFIRMED",
        },
        select: {
          amount: true,
        },
      },
    },
  });

  if (!bill) {
    throw new Error("BILL_NOT_FOUND");
  }

  if (bill.status === "PAID") {
    throw new Error("BILL_ALREADY_PAID");
  }

  if (bill.status === "CANCELLED") {
    throw new Error("BILL_CANCELLED");
  }

  if (
    bill.status !== "AWAITING_PAYMENT" &&
    bill.status !== "PARTIALLY_PAID"
  ) {
    throw new Error("INVALID_BILL_STATUS");
  }

  if (!["UPI", "CASH", "CARD"].includes(method)) {
    throw new Error("INVALID_PAYMENT_METHOD");
  }

  if (bill.selectedPaymentMethod && bill.selectedPaymentMethod !== method) {
    throw new Error("PAYMENT_METHOD_MISMATCH");
  }

  let paymentAmount;

  try {
    paymentAmount = new Prisma.Decimal(amount);
  } catch {
    throw new Error("INVALID_PAYMENT_AMOUNT");
  }

  if (
    !paymentAmount.isFinite() ||
    paymentAmount.lessThanOrEqualTo(0) ||
    paymentAmount.decimalPlaces() > 2
  ) {
    throw new Error("INVALID_PAYMENT_AMOUNT");
  }

  const normalizedReference =
    normalizeTransactionReference(transactionReference);

  if (
    (method === "UPI" || method === "CARD") &&
    !normalizedReference
  ) {
    throw new Error("TRANSACTION_REFERENCE_REQUIRED");
  }

  // References remain reserved regardless of payment status.
  if (method !== "CASH" && normalizedReference) {
    const existingPayment = await tx.payment.findFirst({
      where: {
        restaurantId: bill.restaurantId,
        method,
        transactionReference: normalizedReference,
      },
      select: {
        id: true,
      },
    });

    if (existingPayment) {
      throw new Error("DUPLICATE_TRANSACTION_REFERENCE");
    }
  }

  const confirmedAmount = bill.payments.reduce(
    (total, payment) => total.plus(payment.amount),
    new Prisma.Decimal(0)
  );

  const billTotal = new Prisma.Decimal(bill.totalAmount);
  const remainingAmount = billTotal.minus(confirmedAmount);

  if (remainingAmount.lessThanOrEqualTo(0)) {
    throw new Error("BILL_ALREADY_PAID");
  }

  if (paymentAmount.greaterThan(remainingAmount)) {
    throw new Error("PAYMENT_EXCEEDS_REMAINING_AMOUNT");
  }

  const newPaidAmount = confirmedAmount.plus(paymentAmount);
  const isFullyPaid = newPaidAmount.equals(billTotal);
  const verifiedAt = new Date();

  const payment = await tx.payment.create({
    data: {
      billId: bill.id,
      restaurantId: bill.restaurantId,
      method,
      status: "CONFIRMED",
      amount: paymentAmount,
      transactionReference: normalizedReference,
      verifiedByMembershipId: cashierMembershipId,
      verifiedAt,
      notes: notes?.trim() || null,
    },
    include: {
      verifiedByMembership: {
        select: {
          id: true,
          user: {
            select: {
              name: true,
            },
          },
        },
      },
    },
  });

  const updatedBill = await tx.bill.update({
    where: {
      id: bill.id,
    },
    data: {
      status: isFullyPaid ? "PAID" : "PARTIALLY_PAID",
      paidAt: isFullyPaid ? verifiedAt : null,
    },
    include: {
      payments: {
        orderBy: {
          createdAt: "asc",
        },
        include: {
          verifiedByMembership: {
            select: {
              id: true,
              user: {
                select: {
                  name: true,
                },
              },
            },
          },
        },
      },
    },
  });

  const finalRemainingAmount = billTotal.minus(newPaidAmount);

  return {
    payment,
    bill: updatedBill,
    paymentSummary: {
      totalAmount: Number(billTotal.toFixed(2)),
      previouslyPaidAmount: Number(confirmedAmount.toFixed(2)),
      currentPaymentAmount: Number(paymentAmount.toFixed(2)),
      totalPaidAmount: Number(newPaidAmount.toFixed(2)),
      remainingAmount: Number(finalRemainingAmount.toFixed(2)),
      billStatus: updatedBill.status,
    },
  };
};

export const confirmBillPayment = async ({
  billId,
  restaurantId,
  cashierMembershipId,
  method,
  amount,
  transactionReference,
  notes,
}) => {
  const maxAttempts = 3;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await prisma.$transaction(
        (tx) =>
          confirmPaymentTransaction({
            tx,
            billId,
            restaurantId,
            cashierMembershipId,
            method,
            amount,
            transactionReference,
            notes,
          }),
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        }
      );
    } catch (error) {
      if (error.code === "P2002") {
        throw new Error("DUPLICATE_TRANSACTION_REFERENCE");
      }

      if (error.code === "P2034" && attempt < maxAttempts) {
        continue;
      }

      throw error;
    }
  }

  throw new Error("PAYMENT_CONFIRMATION_FAILED");
};
