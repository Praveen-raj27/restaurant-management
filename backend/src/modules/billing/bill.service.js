import QRCode from "qrcode";
import { Prisma } from "@prisma/client";

import prisma from "../../config/prisma.js";

const toNumber = (value) => Number(new Prisma.Decimal(value).toFixed(2));

export const generateBillUpiQr = async ({ billId, restaurantId }) => {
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

  if (bill.status !== "AWAITING_PAYMENT" && bill.status !== "PARTIALLY_PAID") {
    throw new Error("INVALID_BILL_STATUS");
  }

  if (bill.currency !== "INR") {
    throw new Error("UNSUPPORTED_PAYMENT_CURRENCY");
  }

  const restaurant = bill.restaurant;

  const upiId = restaurant.upiId?.trim();
  const payeeName = restaurant.upiPayeeName?.trim();

  if (!restaurant.upiEnabled || !upiId || !payeeName) {
    throw new Error("RESTAURANT_UPI_NOT_CONFIGURED");
  }

  // Basic VPA format validation.
  const upiIdPattern = /^[A-Za-z0-9][A-Za-z0-9._-]*@[A-Za-z0-9.-]+$/;

  if (!upiIdPattern.test(upiId)) {
    throw new Error("INVALID_RESTAURANT_UPI_ID");
  }

  const confirmedAmount = bill.payments.reduce(
    (total, payment) => total.plus(payment.amount),
    new Prisma.Decimal(0),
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
      new Prisma.Decimal(0),
    );

  const totalAmount = new Prisma.Decimal(bill.totalAmount);

  const remainingAmount = Prisma.Decimal.max(
    totalAmount.minus(paidAmount),
    new Prisma.Decimal(0),
  );

  return {
    id: bill.id,
    billNumber: bill.billNumber,
    status: bill.status,
    selectedPaymentMethod: bill.selectedPaymentMethod,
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

export const getBillDetails = async ({ billId, restaurantId }) => {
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

export const getBillReceipt = async ({ billId, restaurantId }) => {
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

const getIndiaDayBoundaries = (now = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const dateParts = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );

  // India uses UTC+05:30 and does not observe daylight saving time.
  const todayStart = new Date(
    Date.UTC(
      Number(dateParts.year),
      Number(dateParts.month) - 1,
      Number(dateParts.day),
    ) -
      330 * 60 * 1000,
  );

  const tomorrowStart = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000);

  const yesterdayStart = new Date(todayStart.getTime() - 24 * 60 * 60 * 1000);

  return {
    todayStart,
    tomorrowStart,
    yesterdayStart,
  };
};

export const getTodayRevenue = async ({ restaurantId }) => {
  const { todayStart, tomorrowStart, yesterdayStart } = getIndiaDayBoundaries();

  const getRevenue = async (startDate, endDate) => {
    const result = await prisma.payment.aggregate({
      where: {
        restaurantId,
        status: "CONFIRMED",
        verifiedAt: {
          gte: startDate,
          lt: endDate,
        },
        bill: {
          is: {
            currency: "INR",
          },
        },
      },
      _sum: {
        amount: true,
      },
    });

    return toNumber(result._sum.amount ?? 0);
  };

  const [todayRevenue, yesterdayRevenue] = await Promise.all([
    getRevenue(todayStart, tomorrowStart),
    getRevenue(yesterdayStart, todayStart),
  ]);

  const changePercentage =
    yesterdayRevenue > 0
      ? Number(
          (
            ((todayRevenue - yesterdayRevenue) / yesterdayRevenue) *
            100
          ).toFixed(1),
        )
      : null;

  return {
    todayRevenue,
    yesterdayRevenue,
    changePercentage,
    currency: "INR",
  };
};

const getIndiaDateKey = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );

  return `${values.year}-${values.month}-${values.day}`;
};

const getIndiaDateStart = (dateKey) => {
  const [year, month, day] = dateKey.split("-").map(Number);

  // India is UTC+05:30.
  return new Date(Date.UTC(year, month - 1, day) - 330 * 60 * 1000);
};

export const getRevenueOverview = async ({ restaurantId, period }) => {
  if (!["week", "month"].includes(period)) {
    throw new Error("Invalid revenue period");
  }

  const todayKey = getIndiaDateKey();
  const [year, month, day] = todayKey.split("-").map(Number);

  const todayUtc = new Date(Date.UTC(year, month - 1, day));

  let startKey;
  let endKey;

  if (period === "week") {
    const dayOfWeek = todayUtc.getUTCDay();
    const daysSinceMonday = (dayOfWeek + 6) % 7;

    const monday = new Date(todayUtc);
    monday.setUTCDate(monday.getUTCDate() - daysSinceMonday);

    const nextMonday = new Date(monday);
    nextMonday.setUTCDate(nextMonday.getUTCDate() + 7);

    startKey = monday.toISOString().slice(0, 10);
    endKey = nextMonday.toISOString().slice(0, 10);
  } else {
    const firstDay = new Date(Date.UTC(year, month - 1, 1));
    const firstDayNextMonth = new Date(Date.UTC(year, month, 1));

    startKey = firstDay.toISOString().slice(0, 10);
    endKey = firstDayNextMonth.toISOString().slice(0, 10);
  }

  const startDate = getIndiaDateStart(startKey);
  const endDate = getIndiaDateStart(endKey);

  const payments = await prisma.payment.findMany({
    where: {
      restaurantId,
      status: "CONFIRMED",
      verifiedAt: {
        gte: startDate,
        lt: endDate,
      },
      bill: {
        is: {
          currency: "INR",
        },
      },
    },
    select: {
      amount: true,
      verifiedAt: true,
    },
  });

  const revenueByDate = new Map();

  for (const payment of payments) {
    const dateKey = getIndiaDateKey(payment.verifiedAt);
    const amount = Number(payment.amount);

    revenueByDate.set(dateKey, (revenueByDate.get(dateKey) || 0) + amount);
  }

  const data = [];

  for (
    let current = new Date(`${startKey}T00:00:00.000Z`);
    current < new Date(`${endKey}T00:00:00.000Z`);
    current.setUTCDate(current.getUTCDate() + 1)
  ) {
    const date = current.toISOString().slice(0, 10);

    const dayLabel = new Intl.DateTimeFormat(
      "en-IN",
      period === "week"
        ? { weekday: "short", timeZone: "UTC" }
        : { day: "numeric", timeZone: "UTC" },
    ).format(current);

    data.push({
      date,
      day: dayLabel,
      revenue: Number((revenueByDate.get(date) || 0).toFixed(2)),
    });
  }

  return data;
};
