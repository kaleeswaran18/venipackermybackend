const mongoose = require("mongoose");

const CustomerDelivery = require("./customerDelivery.model");
const Tax = require("../tax/tax.model");
const taxService = require("../tax/tax.service");

const FinishedMaterialProductStock = require(
  "../finished-material-product-stock/finished-material-product-stock.model"
);

// =========================
// GET ALL
// =========================

const getCustomerDeliveries = async () => {
  const deliveries = await CustomerDelivery.find()
    .populate({
      path: "orderId",
      populate: {
        path: "assignedLocation",
        select: "name",
      },
    })
    .populate("companyId", "companyName")
    .sort({ createdAt: -1 });

  return deliveries;
};

// =========================
// GET BY ID
// =========================

const getCustomerDeliveryById = async (id) => {
  const delivery = await CustomerDelivery.findById(id)
    .populate({
      path: "orderId",
      populate: {
        path: "assignedLocation",
        select: "name",
      },
    })
    .populate("companyId", "companyName");

  if (!delivery) {
    throw new Error("Customer delivery not found.");
  }

  return delivery;
};

// =========================================
// COMMON STOCK FIELD MAPPING
// =========================================

const normalizeStockField = (fieldName) => {
  const key = String(fieldName || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

  if (!key) return null;

  // Reaper mapping
  if (key === "reaper" || key === "otherreaper") {
    return "reaper";
  }

  // Wooden Box mapping
  if (
    key.startsWith("woodenbox") ||
    key.startsWith("pinewoodbox") ||
    key === "box"
  ) {
    return "box";
  }

  // Pallet mapping
  if (key.startsWith("pallet")) {
    return "pallet";
  }

  return key;
};

// =========================================
// GET STOCK VALUES AS OBJECT
// =========================================

const getStockValues = (stock) => {
  if (stock.values instanceof Map) {
    return Object.fromEntries(stock.values.entries());
  }

  return { ...(stock.values || {}) };
};

// =========================
// UPDATE CUSTOMER DELIVERY
// =========================

const updateCustomerDelivery = async (id, data) => {
  const session = await mongoose.startSession();
  let updatedDelivery;

  try {
    await session.withTransaction(async () => {
      const delivery = await CustomerDelivery.findById(id).session(session);

      if (!delivery) {
        throw new Error("Customer delivery not found.");
      }

      const oldStatus = delivery.deliveryStatus;

      // =========================
      // GET ASSIGNED LOCATION
      // =========================

      await delivery.populate({
        path: "orderId",
        select: "assignedLocation",
        options: { session },
      });

      const locationId =
        delivery.orderId?.assignedLocation?._id ||
        delivery.orderId?.assignedLocation;

      // =========================================
      // PRODUCT DELIVERY & STOCK DEDUCTION
      // =========================================

      if (data.products !== undefined) {
        if (!Array.isArray(data.products)) {
          throw new Error("Products must be an array.");
        }

        if (!locationId) {
          const error = new Error(
            "Assigned location not found. Cannot update delivery stock."
          );

          error.statusCode = 400;
          throw error;
        }

        // =========================================
        // STEP 1: PREPARE STOCK DIFFERENCES
        // =========================================

        const stockChanges = new Map();
        const fieldUpdates = [];

        data.products.forEach((updatedProduct) => {
          const existingProduct = delivery.products.id(
            updatedProduct._id
          );

          if (!existingProduct || updatedProduct.fields === undefined) {
            return;
          }

          updatedProduct.fields.forEach((updatedField) => {
            const existingField = existingProduct.fields.find(
              (field) =>
                field.fieldId.toString() ===
                updatedField.fieldId.toString()
            );

            if (
              !existingField ||
              updatedField.deliveredQuantity === undefined
            ) {
              return;
            }

            const newDeliveredQuantity = Number(
              updatedField.deliveredQuantity
            );

            const alreadyDeductedQuantity = Number(
              existingField.stockDeductedQuantity || 0
            );

            if (
              !Number.isFinite(newDeliveredQuantity) ||
              newDeliveredQuantity < 0
            ) {
              const error = new Error(
                `Invalid delivered quantity for ${existingProduct.productName} - ${existingField.fieldName}.`
              );

              error.statusCode = 400;
              throw error;
            }

            // Calculate stock difference
            // Positive = deduct stock
            // Negative = return stock

            const difference =
              newDeliveredQuantity - alreadyDeductedQuantity;

            const categoryId =
              existingProduct.finishedMaterialCategoryId.toString();

            const productId =
              existingProduct.productId.toString();

            // Normalize stock field name
            const fieldKey = normalizeStockField(
              existingField.fieldName
            );

            if (!fieldKey) {
              const error = new Error(
                `Stock field name missing for ${existingProduct.productName}.`
              );

              error.statusCode = 400;
              throw error;
            }

            if (difference !== 0) {
              const key =
                `${categoryId}|${productId}|${locationId.toString()}|${fieldKey}`;

              const current = stockChanges.get(key);

              stockChanges.set(key, {
                categoryId,
                productId,
                locationId: locationId.toString(),
                fieldKey,

                difference:
                  difference +
                  Number(current?.difference || 0),

                productName: existingProduct.productName,
                fieldName: existingField.fieldName,
              });
            }

            fieldUpdates.push({
              existingField,
              newDeliveredQuantity,
              pendingQuantity: updatedField.pendingQuantity,
            });
          });
        });

        // =========================================
        // STEP 2: VALIDATE ALL STOCK
        // =========================================

        const stockRecords = new Map();

        for (const [key, change] of stockChanges.entries()) {
          const stock = await FinishedMaterialProductStock.findOne({
            categoryId: change.categoryId,
            productId: change.productId,
            locationId: change.locationId,
          }).session(session);

          if (!stock) {
            const error = new Error(
              `Stock record not found for ${change.productName} - ${change.fieldName}.`
            );

            error.statusCode = 400;
            throw error;
          }

          // Support both Mongoose Map and normal Object
          const available = Number(
            stock.values instanceof Map
              ? stock.values.get(change.fieldKey) || 0
              : stock.values?.[change.fieldKey] || 0
          );

          if (
            change.difference > 0 &&
            available < change.difference
          ) {
            const error = new Error(
              `Stock not available for ${change.productName} - ${change.fieldName}. Required: ${change.difference}, Available: ${available}.`
            );

            error.statusCode = 400;

            error.details = {
              productName: change.productName,
              fieldName: change.fieldName,
              required: change.difference,
              available,
            };

            throw error;
          }

          stockRecords.set(key, stock);
        }

        // =========================================
        // STEP 3: UPDATE STOCK + SAVE STOCK HISTORY
        // =========================================

        for (const [key, change] of stockChanges.entries()) {
          const stock = stockRecords.get(key);

          // Capture stock before movement
          const beforeStock = getStockValues(stock);

          const currentValue = Number(
            stock.values instanceof Map
              ? stock.values.get(change.fieldKey) || 0
              : stock.values?.[change.fieldKey] || 0
          );

          const nextValue =
            currentValue - change.difference;

          // Positive difference = reduce stock
          // Negative difference = add stock back

          if (nextValue < 0) {
            const error = new Error(
              `Insufficient stock for ${change.productName} - ${change.fieldName}.`
            );

            error.statusCode = 400;
            throw error;
          }

          if (stock.values instanceof Map) {
            stock.values.set(change.fieldKey, nextValue);
          } else {
            stock.values[change.fieldKey] = nextValue;
            stock.markModified("values");
          }

          // Capture stock after movement
          const afterStock = getStockValues(stock);

          // =========================================
          // DISPATCH / RETURN STOCK HISTORY
          // =========================================

          if (change.difference > 0) {
            // Dispatch: Stock REMOVE

            stock.stockHistory.push({
              date: delivery.actualDeliveryDate || new Date(),

              movementType: "DISPATCH",
              movementDirection: "REMOVE",

              values: {
                [change.fieldKey]: change.difference,
              },

              beforeStock,
              afterStock,

              referenceId: delivery._id,
              referenceType: "CustomerDelivery",

              remark: `Dispatch - ${delivery.deliveryNo}`,
            });
          } else if (change.difference < 0) {
            // Return: Stock ADD

            stock.stockHistory.push({
              date: delivery.actualDeliveryDate || new Date(),

              movementType: "RETURN",
              movementDirection: "ADD",

              values: {
                [change.fieldKey]: Math.abs(change.difference),
              },

              beforeStock,
              afterStock,

              referenceId: delivery._id,
              referenceType: "CustomerDelivery",

              remark: `Dispatch quantity reduced - ${delivery.deliveryNo}`,
            });
          }

          stock.markModified("values");
          stock.markModified("stockHistory");

          await stock.save({ session });
        }

        // =========================================
        // STEP 4: UPDATE DELIVERY QUANTITIES
        // =========================================

        fieldUpdates.forEach((update) => {
          update.existingField.deliveredQuantity =
            update.newDeliveredQuantity;

          update.existingField.stockDeductedQuantity =
            update.newDeliveredQuantity;

          if (update.pendingQuantity !== undefined) {
            update.existingField.pendingQuantity =
              update.pendingQuantity;
          }
        });
      }

      // =========================================
      // DESCRIPTION DELIVERY UPDATE
      // NO STOCK DEDUCTION
      // =========================================

      if (data.descriptions !== undefined) {
        if (!Array.isArray(data.descriptions)) {
          throw new Error(
            "Descriptions must be an array."
          );
        }

        data.descriptions.forEach((updatedDescription) => {
          if (!updatedDescription._id) {
            const error = new Error(
              "Description ID is required for delivery update."
            );

            error.statusCode = 400;
            throw error;
          }

          const existingDescription =
            delivery.descriptions.id(
              updatedDescription._id
            );

          if (!existingDescription) {
            const error = new Error(
              "Delivery description not found."
            );

            error.statusCode = 404;
            throw error;
          }

          if (
            updatedDescription.deliveredQuantity === undefined
          ) {
            return;
          }

          const newDeliveredQuantity = Number(
            updatedDescription.deliveredQuantity
          );

          const orderedQuantity = Number(
            existingDescription.quantity
          );

          if (
            !Number.isFinite(newDeliveredQuantity) ||
            newDeliveredQuantity < 0
          ) {
            const error = new Error(
              `Invalid delivered quantity for description: ${existingDescription.description}.`
            );

            error.statusCode = 400;
            throw error;
          }

          if (newDeliveredQuantity > orderedQuantity) {
            const error = new Error(
              `Delivered quantity cannot exceed ordered quantity for description: ${existingDescription.description}.`
            );

            error.statusCode = 400;
            throw error;
          }

          // Update description delivery quantity
          existingDescription.deliveredQuantity =
            newDeliveredQuantity;

          // Calculate pending quantity
          existingDescription.pendingQuantity =
            Math.max(
              orderedQuantity - newDeliveredQuantity,
              0
            );
        });
      }

      // =========================
      // EXPECTED DELIVERY DATE
      // =========================

      if (data.expectedDeliveryDate !== undefined) {
        delivery.expectedDeliveryDate =
          data.expectedDeliveryDate;
      }

      // =========================
      // ACTUAL DELIVERY DATE
      // =========================

      if (data.actualDeliveryDate !== undefined) {
        delivery.actualDeliveryDate =
          data.actualDeliveryDate;
      }

      // =========================
      // DELIVERY STATUS
      // =========================

      if (data.deliveryStatus !== undefined) {
        delivery.deliveryStatus =
          data.deliveryStatus;
      }

      // =========================
      // TAX AMOUNT
      // =========================

      if (data.taxAmount !== undefined) {
        delivery.taxAmount =
          Number(data.taxAmount) || 0;
      }

      // =========================
      // REMARKS
      // =========================

      if (data.remarks !== undefined) {
        delivery.remarks = data.remarks;
      }

      // =========================
      // SAVE CUSTOMER DELIVERY
      // =========================

      await delivery.save({ session });

      // ==================================================
      // TAX LOGIC
      // ==================================================

      // CASE 1: Any Status → Delivered

      if (
        oldStatus !== "Delivered" &&
        delivery.deliveryStatus === "Delivered"
      ) {
        await taxService.createTax(
          {
            transactionDate: new Date(),
            transactionType: "DEBIT",
            taxAmount: delivery.taxAmount || 0,
            sourceType: "Delivery",
            sourceId: delivery._id,
            remarks: `Tax debit for delivery ${delivery.deliveryNo}`,
          },
          { session }
        );
      }

      // CASE 2: Delivered → Any Other Status

      if (
        oldStatus === "Delivered" &&
        delivery.deliveryStatus !== "Delivered"
      ) {
        const taxRecord = await Tax.findOne({
          transactionType: "DEBIT",
          sourceType: "Delivery",
          sourceId: delivery._id,
        }).session(session);

        if (taxRecord) {
          await taxService.deleteTax(
            taxRecord._id,
            { session }
          );
        }
      }

      // =========================
      // POPULATE RESPONSE
      // =========================

      await delivery.populate({
        path: "orderId",
        populate: {
          path: "assignedLocation",
          select: "name",
        },
        options: { session },
      });

      await delivery.populate({
        path: "companyId",
        select: "companyName",
        options: { session },
      });

      updatedDelivery = delivery;
    });

    return updatedDelivery;

  } finally {
    await session.endSession();
  }
};

// =========================
// EXPORTS
// =========================

module.exports = {
  getCustomerDeliveries,
  getCustomerDeliveryById,
  updateCustomerDelivery,
};