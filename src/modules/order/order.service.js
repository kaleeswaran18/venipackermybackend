const mongoose = require("mongoose");
const Order = require("./order.model");

const CustomerDelivery = require("../customerDelivery/customerDelivery.model");

const FinanceCategory = require("../finance-category/finance-category.model");

const {
  createTransaction,
} = require("../finance-transaction/finance-transaction.service");

const SOURCE_MODULE = "individualorderpayment";
const SOURCE_TYPE = "individualorderpayment";

// =========================
// GENERATE ORDER NUMBER
// =========================

const generateOrderNo = async (session = null) => {
  let query = Order.findOne()
    .sort({ createdAt: -1 })
    .select("orderNo");

  if (session) query = query.session(session);

  const lastOrder = await query;

  if (!lastOrder) {
    return "ORD001";
  }

  const lastCode = lastOrder.orderNo;

  const number = parseInt(
    lastCode.replace("ORD", ""),
    10
  );

  const nextNumber = number + 1;

  return `ORD${String(nextNumber).padStart(3, "0")}`;
};

// =========================
// FORMAT PRODUCTS
// =========================

const formatProducts = (products) => {
  if (!Array.isArray(products)) {
    return [];
  }

  return products.map((product) => ({
    ...(product._id
      ? { _id: product._id }
      : {}),

    finishedMaterialCategoryId:
      product.finishedMaterialCategoryId,

    finishedMaterialCategoryName:
      product.finishedMaterialCategoryName,

    productId:
      product.productId,

    productName:
      product.productName,

    size:
      product.size || "",

    fields:
      Array.isArray(product.fields)
        ? product.fields.map((field) => ({
            ...(field._id
              ? { _id: field._id }
              : {}),

            fieldId:
              field.fieldId,

            fieldName:
              field.fieldName,

            requestedQuantity:
              field.requestedQuantity,
          }))
        : [],

    // Store exactly as received
    ratePerPiece:
      product.ratePerPiece,

    // Store exactly as received
    amount:
      product.amount,
  }));
};

// =========================
// CREATE CUSTOMER DELIVERY
// =========================


const createCustomerDeliveryFromOrder = async (
  order,
  session = null
) => {
  // =========================
  // DELIVERY PRODUCTS
  // =========================

  const products = (order.products || []).map(
    (product) => ({
      finishedMaterialCategoryId:
        product.finishedMaterialCategoryId,

      finishedMaterialCategoryName:
        product.finishedMaterialCategoryName,

      productId:
        product.productId,

      productName:
        product.productName,

      size:
        product.size || "",

      fields:
        product.fields.map(
          (field) => ({
            fieldId:
              field.fieldId,

            fieldName:
              field.fieldName,

            orderedQuantity:
              field.requestedQuantity,

            deliveredQuantity: 0,

            stockDeductedQuantity: 0,

            pendingQuantity:
              field.requestedQuantity,
          })
        ),

      ratePerPiece:
        product.ratePerPiece,

      amount:
        product.amount,
    })
  );

  // =========================
  // DELIVERY DESCRIPTIONS
  // =========================

  const descriptions = (
    order.descriptions || []
  ).map((item) => ({
    description:
      item.description,

    quantity:
      item.quantity,

    rate:
      item.rate,

    amount:
      item.amount,

    deliveredQuantity: 0,

    pendingQuantity:
      item.quantity,
  }));

  // =========================
  // VALIDATE DELIVERY DETAILS
  // =========================

  if (
    products.length === 0 &&
    descriptions.length === 0
  ) {
    throw new Error(
      "At least one delivery product or description is required."
    );
  }

  // =========================
  // CUSTOMER DELIVERY DATA
  // =========================

  const customerDeliveryData = {
    deliveryNo:
      `DEL-${order.orderNo}`,

    orderId:
      order._id,

    companyId:
      order.companyId,

    customerName:
      order.customerName,

    taxAmount:
      order.taxAmount || 0,

    expectedDeliveryDate:
      order.endDate,

    actualDeliveryDate:
      null,

    deliveryStatus:
      "Pending",

    products,

    descriptions,

    remarks: "",
  };

  // =========================
  // CREATE CUSTOMER DELIVERY
  // =========================

  let customerDelivery;

  if (session) {
    const createdDeliveries =
      await CustomerDelivery.create(
        [customerDeliveryData],
        { session }
      );

    customerDelivery = createdDeliveries[0];
  } else {
    customerDelivery =
      await CustomerDelivery.create(
        customerDeliveryData
      );
  }

  return customerDelivery;
};


// =========================
// UPDATE CUSTOMER DELIVERY
// FROM ORDER
// =========================


const updateCustomerDeliveryFromOrder =
  async (order, session = null) => {
    let customerDeliveryQuery =
      CustomerDelivery.findOne({
        orderId: order._id,
      });

    if (session) {
      customerDeliveryQuery =
        customerDeliveryQuery.session(session);
    }

    const customerDelivery =
      await customerDeliveryQuery;

    // Customer Delivery may not exist
    if (!customerDelivery) {
      return null;
    }

    // =========================
    // BASIC DETAILS
    // =========================

    customerDelivery.customerName =
      order.customerName;

    customerDelivery.expectedDeliveryDate =
      order.endDate;

    customerDelivery.taxAmount =
      order.taxAmount || 0;

    // =========================
    // UPDATE DELIVERY PRODUCTS
    // =========================

    customerDelivery.products =
      (order.products || []).map(
        (product) => {
          const existingProduct =
            customerDelivery.products.find(
              (existingProduct) =>
                existingProduct.productId
                  ?.toString() ===
                product.productId?.toString()
            );

          return {
            ...(existingProduct?._id
              ? {
                  _id: existingProduct._id,
                }
              : {}),

            finishedMaterialCategoryId:
              product.finishedMaterialCategoryId,

            finishedMaterialCategoryName:
              product.finishedMaterialCategoryName,

            productId:
              product.productId,

            productName:
              product.productName,

            size:
              product.size || "",

            fields:
              (product.fields || []).map(
                (field) => {
                  const existingField =
                    existingProduct?.fields?.find(
                      (existingField) =>
                        existingField.fieldId
                          ?.toString() ===
                        field.fieldId?.toString()
                    );

                  const orderedQuantity =
                    field.requestedQuantity;

                  // Preserve already delivered quantity
                  const deliveredQuantity =
                    existingField
                      ?.deliveredQuantity ?? 0;

                  // Preserve stock deducted quantity
                  const stockDeductedQuantity =
                    existingField
                      ?.stockDeductedQuantity ?? 0;

                  return {
                    fieldId:
                      field.fieldId,

                    fieldName:
                      field.fieldName,

                    orderedQuantity,

                    deliveredQuantity,

                    stockDeductedQuantity,

                    pendingQuantity:
                      Math.max(
                        orderedQuantity -
                          deliveredQuantity,
                        0
                      ),
                  };
                }
              ),

            ratePerPiece:
              product.ratePerPiece,

            amount:
              product.amount,
          };
        }
      );

    // =========================
    // UPDATE DELIVERY DESCRIPTIONS
    // =========================

    customerDelivery.descriptions =
      (order.descriptions || []).map(
        (item) => {
          const existingDescription =
            customerDelivery.descriptions.find(
              (existingItem) =>
                existingItem._id?.toString() ===
                item._id?.toString()
            );

          const quantity =
            Number(item.quantity);

          // Preserve already delivered quantity
          const deliveredQuantity =
            existingDescription
              ?.deliveredQuantity ?? 0;

          return {
            ...(existingDescription?._id
              ? {
                  _id: existingDescription._id,
                }
              : item._id
                ? {
                    _id: item._id,
                  }
                : {}),

            description:
              item.description,

            quantity,

            rate:
              item.rate,

            amount:
              item.amount,

            deliveredQuantity,

            pendingQuantity:
              Math.max(
                quantity - deliveredQuantity,
                0
              ),
          };
        }
      );

    // =========================
    // VALIDATE DELIVERY DETAILS
    // =========================

    const hasProducts =
      customerDelivery.products.length > 0;

    const hasDescriptions =
      customerDelivery.descriptions.length > 0;

    if (!hasProducts && !hasDescriptions) {
      throw new Error(
        "At least one delivery product or description is required."
      );
    }

    // =========================
    // SAVE CUSTOMER DELIVERY
    // =========================

    await customerDelivery.save(
      session ? { session } : undefined
    );

    return customerDelivery;
  };


// =========================
// INDIVIDUAL ORDER PAYMENT
// FINANCE TRANSACTION HELPERS
// =========================

const getFinancePaymentMethod = (paymentMode) => {
  const paymentMethods = {
    Cash: "cash",
    UPI: "upi",
    "Bank Transfer": "bank_transfer",
    Cheque: "cheque",
    Other: "other",
  };

  const method = paymentMethods[paymentMode];

  if (!method) {
    throw new Error(`Invalid payment mode: ${paymentMode}`);
  }

  return method;
};

const getCustomerDeliveryIncomeCategory = async (session = null) => {
  let categoryQuery = FinanceCategory.findOne({
    name: "customerDelivery",
    type: "income",
  });

  if (session) categoryQuery = categoryQuery.session(session);

  const category = await categoryQuery;

  if (!category) {
    throw new Error(
      'Finance income category "customerDelivery" not found.'
    );
  }

  return category;
};

const validateOrderPayments = (payments = []) => {
  if (!Array.isArray(payments)) {
    throw new Error("Payment history must be an array.");
  }

  for (const payment of payments) {
    const amount = Number(payment.paymentAmount);

    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error("Payment amount must be greater than zero.");
    }

    if (!payment.paymentDate) {
      throw new Error("Payment date is required.");
    }

    if (!payment.paymentMode) {
      throw new Error("Payment mode is required.");
    }

    getFinancePaymentMethod(payment.paymentMode);
  }
};

const updateOrderPaymentSummary = (order) => {
  const paidAmount = order.paymentHistory.reduce(
    (total, payment) =>
      total + Number(payment.paymentAmount || 0),
    0
  );

  order.alreadyPaidAmount = paidAmount;

  order.pendingAmount = Math.max(
    Number(order.totalAmount || 0) - paidAmount,
    0
  );

  order.paymentStatus =
    paidAmount <= 0
      ? "Not Received"
      : paidAmount >= Number(order.totalAmount || 0)
        ? "Fully Received"
        : "Partially Received";
};

// One Payment History entry maps to one Finance Income transaction.
// Same payment ID updates the existing transaction.
// New payment ID creates a new transaction.

const syncOrderPaymentToFinance = async ({
  order,
  payment,
  categoryId,
  userId,
  session = null,
}) => {
  // Bulk Payment has its own single Finance Transaction.
  // Never create an individual Finance entry for a bulk allocation.
  if (payment.paymentSource === "bulk") {
    return null;
  }

  if (!payment._id) {
    throw new Error(
      "Payment History entry is missing its ID. Preserve the payment _id when editing an existing payment."
    );
  }

  return createTransaction(
    {
      entryMode: "automatic",
      type: "income",
      categoryId,
      amount: Number(payment.paymentAmount),
      transactionDate: new Date(),
      paymentMethod: getFinancePaymentMethod(payment.paymentMode),
      paymentReference: payment.referenceNumber || "",
      referenceNumber: order.orderNo,
      description: `Order ${order.orderNo} - Customer Payment`,

      sourceModule: SOURCE_MODULE,
      sourceId: order._id,
      sourcePaymentId: payment._id,
      sourceType: SOURCE_TYPE,
    },
    userId || null,
    {
      sourceModule: SOURCE_MODULE,
      ...(session ? { session } : {}),
    }
  );
};

// =========================
// CREATE ORDER
// =========================

const createOrder = async (data, userId = null) => {
  const session = await mongoose.startSession();

  try {
    let result;

    await session.withTransaction(async () => {
      const {
        source,
        enquiryId,
        enquiryNo,

        customerName,
        phone,
        platform,
        companyId,
        customerLocation,
        originalRequirement,
        additionalDetails,

        deliveryAddress,
        assignedLocation,

        startDate,
        endDate,

        products,

        // =========================
        // DESCRIPTION DETAILS
        // =========================

        descriptions,

        // =========================
        // AMOUNT VALUES
        // =========================

        subTotal,
        taxPercentage,
        taxAmount,
        totalAmount,

        remarks,

        // =========================
        // PAYMENT VALUES
        // =========================

        alreadyPaidAmount,
        pendingAmount,
        paymentStatus,

        // =========================
        // PAYMENT HISTORY
        // =========================

        paymentHistory,

        // =========================
        // DELIVERY
        // =========================

        deliveryStatus,
      } = data;

      // =========================
      // VALIDATE PRODUCTS
      // =========================

      const activeProducts = Array.isArray(products)
        ? products
        : [];

      // =========================
      // VALIDATE DESCRIPTIONS
      // =========================

      const formattedDescriptions = (
        Array.isArray(descriptions)
          ? descriptions
          : []
      ).map((item, index) => {
        const description = String(
          item.description || ""
        ).trim();

        const quantity = Number(item.quantity);
        const rate = Number(item.rate);

        if (!description) {
          throw new Error(
            `Description is required at row ${index + 1}`
          );
        }

        if (
          !Number.isFinite(quantity) ||
          quantity <= 0
        ) {
          throw new Error(
            `Invalid quantity at description row ${index + 1}`
          );
        }

        if (
          !Number.isFinite(rate) ||
          rate < 0
        ) {
          throw new Error(
            `Invalid rate at description row ${index + 1}`
          );
        }

        return {
          description,
          quantity,
          rate,
          amount: quantity * rate,
        };
      });

      // =========================
      // VALIDATE ORDER DETAILS
      // =========================

      if (
        activeProducts.length === 0 &&
        formattedDescriptions.length === 0
      ) {
        throw new Error(
          "Please add at least one Product / Item or Description."
        );
      }

      // =========================
      // FORMAT PRODUCTS
      // =========================

      const formattedProducts =
        activeProducts.length > 0
          ? formatProducts(activeProducts)
          : [];

      // =========================
      // GENERATE ORDER NUMBER
      // =========================

      const orderNo =
        await generateOrderNo(session);

      // =========================
      // VALIDATE INITIAL PAYMENTS
      // =========================

      const initialPayments = (
        paymentHistory || []
      ).map((payment) => ({
        ...payment,
        paymentSource: "individual",
        bulkPaymentId: null,
      }));

      validateOrderPayments(initialPayments);

      if (
        Number(alreadyPaidAmount || 0) > 0 &&
        initialPayments.length === 0
      ) {
        throw new Error(
          "Initial payment details are required in paymentHistory."
        );
      }

      const customerPaymentCategory =
        initialPayments.length > 0
          ? await getCustomerDeliveryIncomeCategory(session)
          : null;

      // =========================
      // CREATE ORDER
      // =========================

      const orderData = {
        orderNo,

        source,

        enquiryId:
          enquiryId || null,

        enquiryNo:
          enquiryNo || null,

        customerName,

        phone,

        platform,

        companyId,

        customerLocation,

        originalRequirement:
          originalRequirement || "",

        additionalDetails:
          additionalDetails || "",

        deliveryAddress,

        assignedLocation,

        startDate,

        endDate,

        // =========================
        // PRODUCTS
        // =========================

        products: formattedProducts,

        // =========================
        // DESCRIPTION DETAILS
        // =========================

        descriptions: formattedDescriptions,

        // =========================
        // REMARKS
        // =========================

        remarks:
          remarks || "",

        // =========================
        // PAYMENT
        // =========================

        alreadyPaidAmount:
          initialPayments.length > 0
            ? initialPayments.reduce(
                (total, payment) =>
                  total +
                  Number(payment.paymentAmount || 0),
                0
              )
            : alreadyPaidAmount ?? 0,

        pendingAmount:
          initialPayments.length > 0
            ? Math.max(
                Number(totalAmount || 0) -
                  initialPayments.reduce(
                    (total, payment) =>
                      total +
                      Number(payment.paymentAmount || 0),
                    0
                  ),
                0
              )
            : pendingAmount ?? 0,

        paymentStatus:
          initialPayments.length > 0
            ? (
                initialPayments.reduce(
                  (total, payment) =>
                    total +
                    Number(payment.paymentAmount || 0),
                  0
                ) >= Number(totalAmount || 0)
                  ? "Fully Received"
                  : "Partially Received"
              )
            : paymentStatus || "Not Received",

        // =========================
        // PAYMENT HISTORY
        // =========================

        paymentHistory:
          initialPayments,

        // =========================
        // DELIVERY
        // =========================

        deliveryStatus:
          deliveryStatus ||
          "Pending",

        // =========================
        // AMOUNTS
        // =========================

        subTotal:
          subTotal ?? 0,

        taxPercentage:
          taxPercentage ?? 0,

        taxAmount:
          taxAmount ?? 0,

        totalAmount:
          totalAmount ?? 0,
      };

      const createdOrders = await Order.create(
        [orderData],
        { session }
      );

      const order = createdOrders[0];

      // =========================
      // CREATE CUSTOMER DELIVERY
      // =========================

      await createCustomerDeliveryFromOrder(
        order,
        session
      );

      // =========================
      // CREATE FINANCE INCOME
      // FOR INITIAL PAYMENTS
      // =========================

      if (customerPaymentCategory) {
        for (const payment of order.paymentHistory) {
          if (payment.paymentSource === "bulk") {
            continue;
          }

          await syncOrderPaymentToFinance({
            order,
            payment,
            categoryId:
              customerPaymentCategory._id,
            userId,
            session,
          });
        }
      }

      await order.populate(
        "companyId",
        "companyName"
      );

      await order.populate(
        "assignedLocation",
        "name"
      );

      result = order;
    });

    return result;
  } finally {
    await session.endSession();
  }
};






// =========================
// GET ALL ORDERS
// =========================

const getAllOrders = async () => {
  const orders = await Order.find()
    .populate("companyId", "companyName")
    .populate("assignedLocation", "name")
    .sort({
      startDate: -1,
      createdAt: -1,
    });

  return orders;
};

// =========================
// GET ORDER BY ID
// =========================

const getOrderById = async (orderId) => {
  const order =
    await Order.findById(orderId)
      .populate("companyId", "companyName")
      .populate("assignedLocation", "name");

  if (!order) {
    throw new Error(
      "Order not found"
    );
  }

  return order;
};

// =========================
// UPDATE ORDER
// =========================

const updateOrder = async (
  orderId,
  data,
  userId = null
) => {
  const session = await mongoose.startSession();

  try {
    let result;

    await session.withTransaction(async () => {
      const order = await Order.findById(orderId).session(session);

      if (!order) {
        throw new Error("Order not found");
      }

      // Keep existing payment IDs to identify edits versus new payments.
      const oldPaymentIds = new Set(
        order.paymentHistory.map((payment) =>
          payment._id.toString()
        )
      );

      // =========================
      // BASIC DETAILS
      // =========================

      if (data.source !== undefined) {
        order.source = data.source;
      }

      if (data.enquiryId !== undefined) {
        order.enquiryId = data.enquiryId;
      }

      if (data.enquiryNo !== undefined) {
        order.enquiryNo = data.enquiryNo;
      }

      if (data.customerName !== undefined) {
        order.customerName = data.customerName;
      }

      if (data.phone !== undefined) {
        order.phone = data.phone;
      }

      if (data.platform !== undefined) {
        order.platform = data.platform;
      }

      if (data.companyId !== undefined) {
        order.companyId = data.companyId;
      }

      if (data.customerLocation !== undefined) {
        order.customerLocation = data.customerLocation;
      }

      if (data.originalRequirement !== undefined) {
        order.originalRequirement =
          data.originalRequirement || "";
      }

      if (data.additionalDetails !== undefined) {
        order.additionalDetails = data.additionalDetails;
      }

      if (data.deliveryAddress !== undefined) {
        order.deliveryAddress = data.deliveryAddress;
      }

      if (data.assignedLocation !== undefined) {
        order.assignedLocation = data.assignedLocation;
      }

      if (data.startDate !== undefined) {
        order.startDate = data.startDate;
      }

      if (data.endDate !== undefined) {
        order.endDate = data.endDate;
      }

      // =========================
      // PRODUCTS
      // =========================

      if (data.products !== undefined) {
        if (!Array.isArray(data.products)) {
          throw new Error(
            "Products must be an array"
          );
        }

        order.products =
          data.products.length > 0
            ? formatProducts(data.products)
            : [];
      }

      // =========================
      // DESCRIPTION DETAILS
      // =========================

      if (data.descriptions !== undefined) {
        if (!Array.isArray(data.descriptions)) {
          throw new Error(
            "Descriptions must be an array"
          );
        }

        order.descriptions = data.descriptions.map(
          (item, index) => {
            const description = String(
              item.description || ""
            ).trim();

            const quantity = Number(item.quantity);
            const rate = Number(item.rate);

            if (!description) {
              throw new Error(
                `Description is required at row ${index + 1}`
              );
            }

            if (
              !Number.isFinite(quantity) ||
              quantity <= 0
            ) {
              throw new Error(
                `Invalid quantity at description row ${index + 1}`
              );
            }

            if (
              !Number.isFinite(rate) ||
              rate < 0
            ) {
              throw new Error(
                `Invalid rate at description row ${index + 1}`
              );
            }

            return {
              ...(item._id && { _id: item._id }),
              description,
              quantity,
              rate,
              amount: quantity * rate,
            };
          }
        );
      }

      // =========================
      // VALIDATE FINAL ORDER DETAILS
      // =========================

      const hasProducts =
        Array.isArray(order.products) &&
        order.products.length > 0;

      const hasDescriptions =
        Array.isArray(order.descriptions) &&
        order.descriptions.length > 0;

      if (!hasProducts && !hasDescriptions) {
        throw new Error(
          "Please add at least one Product / Item or Description."
        );
      }

      // =========================
      // AMOUNT DETAILS
      // =========================

      if (data.subTotal !== undefined) {
        order.subTotal = data.subTotal;
      }

      if (data.taxPercentage !== undefined) {
        order.taxPercentage = data.taxPercentage;
      }

      if (data.taxAmount !== undefined) {
        order.taxAmount = data.taxAmount;
      }

      if (data.totalAmount !== undefined) {
        order.totalAmount = data.totalAmount;
      }

      // =========================
      // PAYMENT DETAILS
      // =========================

      if (
        data.alreadyPaidAmount !== undefined &&
        data.paymentHistory === undefined
      ) {
        order.alreadyPaidAmount = data.alreadyPaidAmount;
      }

      if (
        data.pendingAmount !== undefined &&
        data.paymentHistory === undefined
      ) {
        order.pendingAmount = data.pendingAmount;
      }

      if (
        data.paymentStatus !== undefined &&
        data.paymentHistory === undefined
      ) {
        order.paymentStatus = data.paymentStatus;
      }

      // =========================
      // PAYMENT HISTORY
      // =========================

      let customerPaymentCategory = null;

      if (data.paymentHistory !== undefined) {
        if (!Array.isArray(data.paymentHistory)) {
          throw new Error(
            "Payment history must be an array."
          );
        }

        // Existing entries must keep their _id.
        const incomingExistingIds = new Set(
          data.paymentHistory
            .filter((payment) => payment._id)
            .map((payment) => payment._id.toString())
        );

        for (const oldPaymentId of oldPaymentIds) {
          if (!incomingExistingIds.has(oldPaymentId)) {
            throw new Error(
              "Payment History cannot remove an existing payment. Edit the payment instead."
            );
          }
        }

        // Preserve Bulk Payment allocations from the database.
        const existingBulkPayments = new Map(
          order.paymentHistory
            .filter(
              (payment) =>
                payment.paymentSource === "bulk"
            )
            .map((payment) => [
              payment._id.toString(),
              payment,
            ])
        );

        order.paymentHistory = data.paymentHistory.map(
          (payment) => {
            const paymentId = payment._id?.toString();

            const existingBulkPayment = paymentId
              ? existingBulkPayments.get(paymentId)
              : null;

            // Keep the stored bulk allocation exactly as it is.
            if (existingBulkPayment) {
              return existingBulkPayment.toObject();
            }

            // Normal Order API entries are Individual Payments.
            return {
              ...payment,
              paymentSource: "individual",
              bulkPaymentId: null,
            };
          }
        );

        validateOrderPayments(order.paymentHistory);

        if (order.paymentHistory.length > 0) {
          customerPaymentCategory =
            await getCustomerDeliveryIncomeCategory(session);
        }

        // Payment History is the source of truth.
        updateOrderPaymentSummary(order);
      }

      // =========================
      // DELIVERY STATUS
      // =========================

      if (data.deliveryStatus !== undefined) {
        order.deliveryStatus = data.deliveryStatus;
      }

      // =========================
      // REMARKS
      // =========================

      if (data.remarks !== undefined) {
        order.remarks = data.remarks;
      }

      // =========================
      // SAVE ORDER
      // =========================

      await order.save({ session });

      // =========================
      // SYNC FINANCE TRANSACTIONS
      // =========================

      if (
        data.paymentHistory !== undefined &&
        customerPaymentCategory
      ) {
        for (const payment of order.paymentHistory) {
          if (payment.paymentSource === "bulk") {
            continue;
          }

          await syncOrderPaymentToFinance({
            order,
            payment,
            categoryId: customerPaymentCategory._id,
            userId,
            session,
          });
        }
      }

      // =========================
      // SYNC CUSTOMER DELIVERY
      // =========================

      await updateCustomerDeliveryFromOrder(
        order,
        session
      );

      await order.populate("companyId", "companyName");
      await order.populate("assignedLocation", "name");

      result = order;
    });

    return result;
  } finally {
    await session.endSession();
  }
};



// =========================
// DELETE ORDER
// =========================

const deleteOrder = async (
  orderId
) => {
  const session = await mongoose.startSession();

  try {
    let result;

    await session.withTransaction(async () => {
      const order = await Order.findById(orderId).session(session);

  if (!order) {
    throw new Error(
      "Order not found"
    );
  }

  // =========================
  // DELETE CUSTOMER DELIVERY
  // =========================

  await CustomerDelivery.deleteMany({
    orderId: order._id,
  }).session(session);

  // =========================
  // DELETE ORDER
  // =========================

  await Order.findByIdAndDelete(orderId).session(session);

  result = {
    id: order._id,

    orderNo:
      order.orderNo,

    message:
      "Order deleted successfully",
  };
    });

    return result;
  } finally {
    await session.endSession();
  }
};

// =========================
// EXPORTS
// =========================

module.exports = {
  createOrder,
  getAllOrders,
  getOrderById,
  updateOrder,
  deleteOrder,
};