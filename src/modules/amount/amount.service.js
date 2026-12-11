
const mongoose = require("mongoose");
const Amount = require("./amount.model");

// =========================
// VALIDATE OBJECT ID
// =========================

const validateObjectId = (id, fieldName) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new Error(`Invalid ${fieldName}`);
  }
};

// =========================
// VALIDATE AMOUNT
// =========================

const validateAmount = (value) => {
  if (
    typeof value !== "string" ||
    !/^\d+(\.\d+)?$/.test(value) ||
    !Number.isFinite(Number(value))
  ) {
    throw new Error("Amount must be a valid non-negative number");
  }

  // Return the original string without changing its decimal format.
  return value;
};

// =========================
// CHECK DUPLICATE
// =========================

const checkDuplicate = async (
  categoryId,
  fieldNameId,
  excludeId = null
) => {
  const query = {
    categoryId,
    fieldNameId,
    isActive: true,
  };

  if (excludeId) {
    query._id = { $ne: excludeId };
  }

  const existingAmount = await Amount.findOne(query);

  if (existingAmount) {
    throw new Error(
      "Amount already exists for this category and field name"
    );
  }
};

// =========================
// CREATE AMOUNT
// =========================

const createAmount = async (data) => {
  const { categoryId, fieldNameId, amount } = data;

  validateObjectId(categoryId, "category ID");
  validateObjectId(fieldNameId, "field name ID");

  validateAmount(amount);

  await checkDuplicate(categoryId, fieldNameId);

  const newAmount = await Amount.create({
    categoryId,
    fieldNameId,
    amount, // Original value: "25.20"
  });

  return newAmount;
};

// =========================
// GET ALL AMOUNTS
// =========================

const getAllAmounts = async () => {
  const amounts = await Amount.find()
    .populate("categoryId", "name")
    .populate("fieldNameId", "key label")
    .sort({ createdAt: -1 });

  return amounts;
};

// =========================
// GET AMOUNT BY ID
// =========================

const getAmountById = async (amountId) => {
  validateObjectId(amountId, "amount ID");

  const amount = await Amount.findById(amountId)
    .populate("categoryId", "name")
    .populate("fieldNameId", "key label");

  if (!amount) {
    throw new Error("Amount not found");
  }

  return amount;
};

// =========================
// UPDATE AMOUNT
// =========================

const updateAmount = async (
  amountId,
  data,
  changedBy = null
) => {
  validateObjectId(amountId, "amount ID");

  const amount = await Amount.findById(amountId);

  if (!amount) {
    throw new Error("Amount not found");
  }

  const newCategoryId =
    data.categoryId !== undefined
      ? data.categoryId
      : amount.categoryId;

  const newFieldNameId =
    data.fieldNameId !== undefined
      ? data.fieldNameId
      : amount.fieldNameId;

  if (data.categoryId !== undefined) {
    validateObjectId(data.categoryId, "category ID");
  }

  if (data.fieldNameId !== undefined) {
    validateObjectId(data.fieldNameId, "field name ID");
  }

  if (
    newCategoryId.toString() !== amount.categoryId.toString() ||
    newFieldNameId.toString() !== amount.fieldNameId.toString()
  ) {
    await checkDuplicate(
      newCategoryId,
      newFieldNameId,
      amountId
    );
  }

  if (data.categoryId !== undefined) {
    amount.categoryId = data.categoryId;
  }

  if (data.fieldNameId !== undefined) {
    amount.fieldNameId = data.fieldNameId;
  }

  // Amount history ONLY when amount changes
  if (data.amount !== undefined) {
    validateAmount(data.amount);

    const previousAmount = amount.amount.toString();

    if (data.amount !== previousAmount) {
      amount.history.push({
        previousAmount: amount.amount,
        newAmount: data.amount,
        changedBy,
        changedAt: new Date(),
      });

      amount.amount = data.amount;
    }
  }

  if (data.isActive !== undefined) {
    amount.isActive = data.isActive;
  }

  await amount.save();

  return amount;
};

// =========================
// DELETE AMOUNT
// SOFT DELETE
// =========================

const deleteAmount = async (amountId) => {
  validateObjectId(amountId, "amount ID");

  const amount = await Amount.findById(amountId);

  if (!amount) {
    throw new Error("Amount not found");
  }

  amount.isActive = false;

  await amount.save();

  return {
    id: amount._id,
    message: "Amount deactivated successfully",
  };
};

module.exports = {
  createAmount,
  getAllAmounts,
  getAmountById,
  updateAmount,
  deleteAmount,
};
