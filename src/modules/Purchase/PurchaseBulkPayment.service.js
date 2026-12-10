
const mongoose = require("mongoose");

const Purchase = require("./Purchase.model");
const PurchaseBulkPayment = require(
  "./PurchaseBulkPayment.model"
);

const FinanceCategory = require(
  "../finance-category/finance-category.model"
);

const {
  createTransaction,
  updateTransaction,
} = require(
  "../finance-transaction/finance-transaction.service"
);

// ==========================================
// CONSTANTS
// ==========================================

const SOURCE_MODULE = "purchaseBulkPayment";
const SOURCE_TYPE = "purchaseBulkPayment";

const PAYMENT_MODES = {
  Cash: "cash",
  UPI: "upi",
  "Bank Transfer": "bank_transfer",
  Cheque: "cheque",
};

// ==========================================
// COMMON HELPERS
// ==========================================

const roundAmount = (value) =>
  Math.round((Number(value) + Number.EPSILON) * 100) / 100;

const validateObjectId = (id, name = "ID") => {
  if (!mongoose.isValidObjectId(id)) {
    throw new Error(`Invalid ${name}`);
  }
};

const validatePaymentData = (data) => {
  if (!data || typeof data !== "object") {
    throw new Error("Payment data is required");
  }

  const supplierName = String(data.supplierName || "").trim();

  if (!supplierName) {
    throw new Error("Supplier name is required");
  }

  const amount = Number(data.amount);

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Payment amount must be greater than zero");
  }

  if (
    !data.paymentDate ||
    Number.isNaN(new Date(data.paymentDate).getTime())
  ) {
    throw new Error("Valid payment date is required");
  }

  if (!PAYMENT_MODES[data.paymentMode]) {
    throw new Error("Invalid payment mode");
  }

  return {
    supplierName,
    amount: roundAmount(amount),
    paymentDate: new Date(data.paymentDate),
    paymentMode: data.paymentMode,
    referenceNumber: String(data.referenceNumber || "").trim(),
    remarks: String(data.remarks || "").trim(),
  };
};

const getPurchaseCategory = async (session) => {
  const query = FinanceCategory.findOne({
    name: "purchase",
    type: "expense",
  });

  if (session) query.session(session);

  const category = await query;

  if (!category) {
    throw new Error("Purchase finance category not found");
  }

  return category;
};

// ==========================================
// PURCHASE PAYMENT SUMMARY
// ==========================================

const recalculatePurchasePayment = (purchase) => {
  const totalAmount = roundAmount(purchase.totalAmount || 0);

  const paidAmount = roundAmount(
    (purchase.paymentHistory || []).reduce(
      (sum, payment) => sum + Number(payment.amount || 0),
      0
    )
  );

  if (paidAmount > totalAmount + 0.001) {
    throw new Error(
      `Paid amount exceeds purchase total for Purchase ${purchase.purchaseNo}`
    );
  }

  purchase.paidAmount = paidAmount;

  purchase.pendingAmount = roundAmount(
    Math.max(totalAmount - paidAmount, 0)
  );

  purchase.paymentStatus =
    paidAmount === 0
      ? "Unpaid"
      : purchase.pendingAmount === 0
        ? "Paid"
        : "Partially Paid";
};

// ==========================================
// GET SUPPLIER PENDING PURCHASES
// ==========================================

const getPendingPurchases = async (supplierName) => {
  const name = String(supplierName || "").trim();

  if (!name) {
    throw new Error("Supplier name is required");
  }

  const purchases = await Purchase.find({
    supplierName: name,
    pendingAmount: { $gt: 0 },
  })
    .select(
      "purchaseNo purchaseDate supplierName totalAmount paidAmount pendingAmount paymentStatus location"
    )
    .sort({
      purchaseDate: 1,
      createdAt: 1,
      _id: 1,
    });

  return purchases;
};

// ==========================================
// FIFO ALLOCATION CALCULATION
// ==========================================

const calculateFIFOAllocations = (purchases, amount) => {
  let remainingAmount = roundAmount(amount);

  const allocations = [];

  for (const purchase of purchases) {
    if (remainingAmount <= 0) break;

    const pendingAmount = roundAmount(
      Math.max(
        Number(purchase.pendingAmount || 0),
        0
      )
    );

    if (pendingAmount <= 0) continue;

    const allocatedAmount = roundAmount(
      Math.min(pendingAmount, remainingAmount)
    );

    if (allocatedAmount <= 0) continue;

    allocations.push({
      purchaseId: purchase._id,
      purchaseNo: purchase.purchaseNo,
      allocatedAmount,
    });

    remainingAmount = roundAmount(
      remainingAmount - allocatedAmount
    );
  }

  return {
    allocations,
    unallocatedAmount: Math.max(remainingAmount, 0),
  };
};

// ==========================================
// PREVIEW BULK PAYMENT
// ==========================================

const previewBulkPayment = async (supplierName, amount) => {
  const paymentAmount = Number(amount);

  if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
    throw new Error("Enter a valid payment amount");
  }

  const purchases = await getPendingPurchases(supplierName);

  const { allocations, unallocatedAmount } =
    calculateFIFOAllocations(purchases, paymentAmount);

  return {
    supplierName,
    paymentAmount: roundAmount(paymentAmount),
    allocations,
    unallocatedAmount,
    totalAllocated: roundAmount(
      allocations.reduce(
        (sum, item) => sum + item.allocatedAmount,
        0
      )
    ),
  };
};

// ==========================================
// APPLY ALLOCATIONS TO PURCHASES
// ==========================================

const applyAllocationsToPurchases = async ({
  purchases,
  allocations,
  bulkPayment,
  session,
}) => {
  const purchaseMap = new Map(
    purchases.map((purchase) => [
      purchase._id.toString(),
      purchase,
    ])
  );

  for (const allocation of allocations) {
    const purchase = purchaseMap.get(
      allocation.purchaseId.toString()
    );

    if (!purchase) {
      throw new Error(
        `Purchase not found: ${allocation.purchaseNo}`
      );
    }

    purchase.paymentHistory.push({
      paymentDate: bulkPayment.paymentDate,
      amount: allocation.allocatedAmount,
      paymentMode: bulkPayment.paymentMode,
      remarks: bulkPayment.remarks,

      paymentSource: "bulk",
      bulkPaymentId: bulkPayment._id,
    });

    recalculatePurchasePayment(purchase);

    await purchase.save({ session });
  }
};

// ==========================================
// REVERSE ONLY THIS BULK PAYMENT
// ==========================================

const reverseBulkAllocations = async ({
  bulkPaymentId,
  session,
}) => {
  const purchases = await Purchase.find({
    "paymentHistory.bulkPaymentId": bulkPaymentId,
  }).session(session);

  for (const purchase of purchases) {
    purchase.paymentHistory = purchase.paymentHistory.filter(
      (payment) =>
        !(
          payment.paymentSource === "bulk" &&
          payment.bulkPaymentId?.toString() ===
            bulkPaymentId.toString()
        )
    );

    recalculatePurchasePayment(purchase);

    await purchase.save({ session });
  }

  return purchases;
};

// ==========================================
// FINANCE TRANSACTION SYNC
// ==========================================

const syncBulkFinanceTransaction = async ({
  bulkPayment,
  userId,
  locationId,
  session,
}) => {
  const category = await getPurchaseCategory(session);

  const financeData = {
    amount: bulkPayment.amount,
    transactionDate: bulkPayment.paymentDate,
    paymentMethod: PAYMENT_MODES[bulkPayment.paymentMode],
    paymentReference: bulkPayment.referenceNumber,
    description: `Purchase Bulk Payment - ${bulkPayment.supplierName}`,
  };

  if (bulkPayment.financeTransactionId) {
    await updateTransaction(
      {
        sourceModule: SOURCE_MODULE,
        sourceId: bulkPayment._id,
        sourcePaymentId: null,
        sourceType: SOURCE_TYPE,
      },
      {
        ...financeData,
      },
      userId,
      {
        sourceModule: SOURCE_MODULE,
        session,
      }
    );

    return;
  }

  const transaction = await createTransaction(
    {
      entryMode: "automatic",
      type: "expense",
      categoryId: category._id,
      locationId: locationId || null,

      ...financeData,

      sourceModule: SOURCE_MODULE,
      sourceId: bulkPayment._id,
      sourcePaymentId: null,
      sourceType: SOURCE_TYPE,
    },
    userId,
    {
      sourceModule: SOURCE_MODULE,
      session,
    }
  );

  // Store the finance transaction ID when returned.
  if (transaction?._id) {
    bulkPayment.financeTransactionId = transaction._id;
    await bulkPayment.save({ session });
  }
};

// ==========================================
// CREATE BULK PAYMENT
// ==========================================

const createBulkPayment = async (data, userId = null) => {
  const paymentData = validatePaymentData(data);

  const session = await mongoose.startSession();

  let createdBulkPayment;

  try {
    await session.withTransaction(async () => {
      // Get supplier pending purchases in FIFO order.
      const purchases = await Purchase.find({
        supplierName: paymentData.supplierName,
        pendingAmount: { $gt: 0 },
      })
        .sort({
          purchaseDate: 1,
          createdAt: 1,
          _id: 1,
        })
        .session(session);

      if (!purchases.length) {
        throw new Error(
          "No pending purchases found for this supplier"
        );
      }

      const { allocations, unallocatedAmount } =
        calculateFIFOAllocations(
          purchases,
          paymentData.amount
        );

      const [bulkPayment] = await PurchaseBulkPayment.create(
        [
          {
            ...paymentData,
            allocations,
            unallocatedAmount,
            createdBy: userId,
          },
        ],
        { session }
      );

      await applyAllocationsToPurchases({
        purchases,
        allocations,
        bulkPayment,
        session,
      });

      // Use the first allocated purchase location for the
      // single Finance expense transaction.
      const firstAllocatedPurchase = purchases.find(
        (purchase) =>
          allocations.some(
            (allocation) =>
              allocation.purchaseId.toString() ===
              purchase._id.toString()
          )
      );

      await syncBulkFinanceTransaction({
        bulkPayment,
        userId,
        locationId: firstAllocatedPurchase?.location,
        session,
      });

      createdBulkPayment = bulkPayment;
    });

    return createdBulkPayment;
  } finally {
    await session.endSession();
  }
};

// ==========================================
// GET ALL BULK PAYMENTS
// ==========================================

const getAllBulkPayments = async () => {
  return await PurchaseBulkPayment.find()
    .populate("allocations.purchaseId")
    .populate("createdBy", "name")
    .populate("updatedBy", "name")
    .sort({
      paymentDate: -1,
      createdAt: -1,
    });
};

// ==========================================
// GET BULK PAYMENT BY ID
// ==========================================

const getBulkPaymentById = async (id) => {
  validateObjectId(id, "bulk payment ID");

  const bulkPayment = await PurchaseBulkPayment.findById(id)
    .populate("allocations.purchaseId")
    .populate("createdBy", "name")
    .populate("updatedBy", "name");

  if (!bulkPayment) {
    throw new Error("Bulk payment not found");
  }

  return bulkPayment;
};

// ==========================================
// UPDATE BULK PAYMENT
// Reverse old allocations and reallocate FIFO.
// ==========================================

const updateBulkPayment = async (
  id,
  data,
  userId = null
) => {
  validateObjectId(id, "bulk payment ID");

  const session = await mongoose.startSession();

  let updatedBulkPayment;

  try {
    await session.withTransaction(async () => {
      const bulkPayment = await PurchaseBulkPayment.findById(
        id
      ).session(session);

      if (!bulkPayment) {
        throw new Error("Bulk payment not found");
      }

      const oldSupplierName = bulkPayment.supplierName;

      const paymentData = validatePaymentData({
        supplierName: data.supplierName ?? oldSupplierName,
        amount: data.amount ?? bulkPayment.amount,
        paymentDate: data.paymentDate ?? bulkPayment.paymentDate,
        paymentMode: data.paymentMode ?? bulkPayment.paymentMode,
        referenceNumber:
          data.referenceNumber ?? bulkPayment.referenceNumber,
        remarks: data.remarks ?? bulkPayment.remarks,
      });

      // Preserve old values for edit history.
      const oldData = {
        amount: bulkPayment.amount,
        paymentDate: bulkPayment.paymentDate,
        paymentMode: bulkPayment.paymentMode,
        referenceNumber: bulkPayment.referenceNumber,
        remarks: bulkPayment.remarks,
      };

      // 1. Reverse only this bulk payment's allocations.
      await reverseBulkAllocations({
        bulkPaymentId: bulkPayment._id,
        session,
      });

      // 2. Update bulk payment details.
      bulkPayment.supplierName = paymentData.supplierName;
      bulkPayment.amount = paymentData.amount;
      bulkPayment.paymentDate = paymentData.paymentDate;
      bulkPayment.paymentMode = paymentData.paymentMode;
      bulkPayment.referenceNumber = paymentData.referenceNumber;
      bulkPayment.remarks = paymentData.remarks;

      bulkPayment.editHistory.push({
        oldAmount: oldData.amount,
        newAmount: paymentData.amount,

        oldPaymentDate: oldData.paymentDate,
        newPaymentDate: paymentData.paymentDate,

        oldPaymentMode: oldData.paymentMode,
        newPaymentMode: paymentData.paymentMode,

        oldReferenceNumber: oldData.referenceNumber,
        newReferenceNumber: paymentData.referenceNumber,

        oldRemarks: oldData.remarks,
        newRemarks: paymentData.remarks,

        changedBy: userId,
        changedAt: new Date(),
      });

      // 3. Find pending purchases again after reversal.
      const purchases = await Purchase.find({
        supplierName: paymentData.supplierName,
        pendingAmount: { $gt: 0 },
      })
        .sort({
          purchaseDate: 1,
          createdAt: 1,
          _id: 1,
        })
        .session(session);

      if (!purchases.length) {
        throw new Error(
          "No pending purchases found for this supplier"
        );
      }

      // 4. Recalculate FIFO allocations.
      const { allocations, unallocatedAmount } =
        calculateFIFOAllocations(
          purchases,
          paymentData.amount
        );

      bulkPayment.allocations = allocations;
      bulkPayment.unallocatedAmount = unallocatedAmount;
      bulkPayment.updatedBy = userId;

      await bulkPayment.save({ session });

      // 5. Apply new allocations.
      await applyAllocationsToPurchases({
        purchases,
        allocations,
        bulkPayment,
        session,
      });

      // 6. Update the same Finance transaction.
      const firstAllocatedPurchase = purchases.find(
        (purchase) =>
          allocations.some(
            (allocation) =>
              allocation.purchaseId.toString() ===
              purchase._id.toString()
          )
      );

      await syncBulkFinanceTransaction({
        bulkPayment,
        userId,
        locationId: firstAllocatedPurchase?.location,
        session,
      });

      updatedBulkPayment = bulkPayment;
    });

    return updatedBulkPayment;
  } finally {
    await session.endSession();
  }
};

// ==========================================
// EXPORTS
// ==========================================

module.exports = {
  getPendingPurchases,
  previewBulkPayment,
  calculateFIFOAllocations,
  createBulkPayment,
  getAllBulkPayments,
  getBulkPaymentById,
  updateBulkPayment,
};
