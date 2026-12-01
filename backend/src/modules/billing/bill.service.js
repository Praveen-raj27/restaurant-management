
import QRCode from "qrcode";
import { Prisma } from "@prisma/client";

import prisma from "../../config/prisma.js";

const toNumber = (value) => Number(new Prisma.Decimal(value).toFixed(2));

export const generateBillUpiQr = async ({
  billId,
  restaurantId,
}) => {
  const bill = await prisma.bill.findFirst({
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
      restaurant: {
        select: {
          name: true,
          upiId: true,
          upiPayeeName: true,
          upiEnabled: true,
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

  if (bill.currency !== "INR") {
    throw new Error("UNSUPPORTED_PAYMENT_CURRENCY");
  }

  const restaurant = bill.restaurant;

  const upiId = restaurant.upiId?.trim();
  const payeeName = restaurant.upiPayeeName?.trim();

  if (
    !restaurant.upiEnabled ||
    !upiId ||
    !payeeName
  ) {
    throw new Error("RESTAURANT_UPI_NOT_CONFIGURED");
  }

  // Basic VPA format validation.
  const upiIdPattern =
    /^[A-Za-z0-9][A-Za-z0-9._-]*@[A-Za-z0-9.-]+$/;

  if (!upiIdPattern.test(upiId)) {
    throw new Error("INVALID_RESTAURANT_UPI_ID");
  }

  const confirmedAmount = bill.payments.reduce(
    (total, payment) => total.plus(payment.amount),
    new Prisma.Decimal(0)
  );

  const billTotal = new Prisma.Decimal(bill.totalAmount);
  const remainingAmount = billTotal.minus(confirmedAmount);

  if (remainingAmount.lessThanOrEqualTo(0)) {
    throw new Error("NO_OUTSTANDING_AMOUNT");
  }

  const amount = remainingAmount.toFixed(2);

  const upiParams = new URLSearchParams({
    pa: upiId,
    pn: payeeName,
    tr: bill.billNumber,
    tn: `Payment for ${bill.billNumber}`,
    am: amount,
    cu: "INR",
  });

  const upiUri = `upi://pay?${upiParams.toString()}`;

  const qrCodeDataUrl = await QRCode.toDataURL(upiUri, {
    type: "image/png",
    errorCorrectionLevel: "M",
    margin: 2,
    width: 320,
  });

  return {
    billId: bill.id,
    billNumber: bill.billNumber,
    billStatus: bill.status,
    currency: bill.currency,
    totalAmount: toNumber(billTotal),
    paidAmount: toNumber(confirmedAmount),
    remainingAmount: toNumber(remainingAmount),
    paymentMethod: "UPI",
    payeeName,
    upiId,
    upiUri,
    qrCodeDataUrl,
  };
};


const billDetailsInclude = {
  restaurant: {
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      address: true,
      currency: true,
    },
  },
  session: {
    select: {
      id: true,
      openedAt: true,
      table: {
        select: {
          id: true,
          tableNumber: true,
          name: true,
        },
      },
    },
  },
  createdByMembership: {
    select: {
      id: true,
      user: {
        select: {
          name: true,
        },
      },
    },
  },
  items: {
    orderBy: {
      createdAt: "asc",
    },
  },
  orders: {
    orderBy: {
      createdAt: "asc",
    },
    include: {
      order: {
        select: {
          id: true,
          placedAt: true,
        },
      },
    },
  },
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
};



const serializeBill = (bill) => {
  const paidAmount = bill.payments
    .filter((payment) => payment.status === "CONFIRMED")
    .reduce(
      (total, payment) => total.plus(payment.amount),
      new Prisma.Decimal(0)
    );

  const totalAmount = new Prisma.Decimal(bill.totalAmount);

  const remainingAmount = Prisma.Decimal.max(
    totalAmount.minus(paidAmount),
    new Prisma.Decimal(0)
  );

  return {
    id: bill.id,
    billNumber: bill.billNumber,
    status: bill.status,
    currency: bill.currency,

    subtotal: toNumber(bill.subtotal),
    taxAmount: toNumber(bill.taxAmount),
    discountAmount: toNumber(bill.discountAmount),
    totalAmount: toNumber(totalAmount),

    paidAmount: toNumber(paidAmount),
    remainingAmount: toNumber(remainingAmount),

    createdAt: bill.createdAt,
    paidAt: bill.paidAt,
    cancelledAt: bill.cancelledAt,

    restaurant: bill.restaurant,

    table: bill.session.table,
    session: {
      id: bill.session.id,
      openedAt: bill.session.openedAt,
    },

    createdBy: bill.createdByMembership
      ? {
          membershipId: bill.createdByMembership.id,
          name: bill.createdByMembership.user.name,
        }
      : null,

    items: bill.items.map((item) => ({
      id: item.id,
      itemName: item.itemName,
      variantName: item.variantName,
      foodType: item.foodType,
      quantity: item.quantity,
      unitPrice: toNumber(item.unitPrice),
      totalPrice: toNumber(item.totalPrice),
      notes: item.notes,
    })),

    orders: bill.orders.map((entry) => ({
      orderId: entry.order.id,
      placedAt: entry.order.placedAt,
    })),

    payments: bill.payments.map((payment) => ({
      id: payment.id,
      method: payment.method,
      status: payment.status,
      amount: toNumber(payment.amount),
      transactionReference: payment.transactionReference,
      verifiedAt: payment.verifiedAt,
      notes: payment.notes,
      verifiedBy: payment.verifiedByMembership
        ? {
            membershipId: payment.verifiedByMembership.id,
            name: payment.verifiedByMembership.user.name,
          }
        : null,
    })),
  };
};


export const getBillDetails = async ({
  billId,
  restaurantId,
}) => {
  const bill = await prisma.bill.findFirst({
    where: {
      id: billId,
      restaurantId,
    },
    include: billDetailsInclude,
  });

  if (!bill) {
    throw new Error("BILL_NOT_FOUND");
  }

  return serializeBill(bill);
};

export const getBillReceipt = async ({
  billId,
  restaurantId,
}) => {
  const bill = await prisma.bill.findFirst({
    where: {
      id: billId,
      restaurantId,
    },
    include: billDetailsInclude,
  });

  if (!bill) {
    throw new Error("BILL_NOT_FOUND");
  }

  if (bill.status !== "PAID") {
    throw new Error("BILL_NOT_FULLY_PAID");
  }

  return {
    ...serializeBill(bill),
    receiptGeneratedAt: bill.paidAt,
    receiptNumber: bill.billNumber,
    receiptStatus: "FINALIZED",
  };
};

export const getOutstandingBills = async ({ restaurantId }) => {
  const bills = await prisma.bill.findMany({
    where: {
      restaurantId,
      status: {
        in: ["AWAITING_PAYMENT", "PARTIALLY_PAID"],
      },
    },
    orderBy: {
      createdAt: "asc",
    },
    include: billDetailsInclude,
  });

  return bills.map(serializeBill);
};