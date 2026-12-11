const Amount = require("./amount.model");

// =========================
// CHECK DUPLICATE
// =========================

const checkDuplicate = async (
  category,
  fieldName,
  excludeId = null
) => {
  const query = {
    category: category.trim(),
    fieldName: fieldName.trim(),
  };

  if (excludeId) {
    query._id = { $ne: excludeId };
  }

  const existingAmount = await Amount.findOne(query)
    .collation({ locale: "en", strength: 2 });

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
  const category = data.category.trim();
  const fieldName = data.fieldName.trim();

  await checkDuplicate(category, fieldName);

  const amount = await Amount.create({
    category,
    fieldName,
    amount: data.amount,
  });

  return amount;
};

// =========================
// GET ALL AMOUNTS
// =========================

const getAllAmounts = async () => {
  const amounts = await Amount.find()
    .sort({ category: 1, fieldName: 1 });

  return amounts;
};

// =========================
// GET AMOUNT BY ID
// =========================

const getAmountById = async (amountId) => {
  const amount = await Amount.findById(amountId);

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
  const amount = await Amount.findById(amountId);

  if (!amount) {
    throw new Error("Amount not found");
  }

  const newCategory =
    data.category !== undefined
      ? data.category.trim()
      : amount.category;

  const newFieldName =
    data.fieldName !== undefined
      ? data.fieldName.trim()
      : amount.fieldName;

  // Check duplicate category + field name
  if (
    newCategory.toLowerCase() !== amount.category.toLowerCase() ||
    newFieldName.toLowerCase() !== amount.fieldName.toLowerCase()
  ) {
    await checkDuplicate(
      newCategory,
      newFieldName,
      amountId
    );
  }

  // Update category
  if (data.category !== undefined) {
    amount.category = newCategory;
  }

  // Update field name
  if (data.fieldName !== undefined) {
    amount.fieldName = newFieldName;
  }

  // Amount history ONLY when amount changes
  if (
    data.amount !== undefined &&
    data.amount !== amount.amount
  ) {
    amount.history.push({
      previousAmount: amount.amount,
      newAmount: data.amount,
      changedBy,
      changedAt: new Date(),
    });

    amount.amount = data.amount;
  }

  // Update active status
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