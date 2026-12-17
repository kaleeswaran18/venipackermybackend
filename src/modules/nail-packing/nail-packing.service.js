
const mongoose = require("mongoose");

const NailPacking = require("./nail-packing.model");

// Finished Material Product Stock Model
const FinishedMaterialProductStock = require(
  "../finished-material-product-stock/finished-material-product-stock.model"
);

// ==========================================
// COMMON HELPERS
// ==========================================

const normalize = (value) => {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
};

const createError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const validateObjectId = (id, fieldName = "ID") => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw createError(`Invalid ${fieldName}`, 400);
  }
};

// ==========================================
// NORMALIZE DATE
// Accept only YYYY-MM-DD or valid Date object
// ==========================================

const normalizeDate = (date) => {
  if (!date) {
    throw createError("Date is required");
  }

  let dateString;

  if (date instanceof Date) {
    if (Number.isNaN(date.getTime())) {
      throw createError("Invalid date value");
    }

    dateString = date.toISOString().slice(0, 10);
  } else if (typeof date === "string") {
    dateString = date.trim();
  } else {
    throw createError("Date must be a string");
  }

  const match = dateString.match(
    /^(\d{4})-(\d{2})-(\d{2})$/
  );

  if (!match) {
    throw createError(
      `Invalid date format received: ${dateString}. Use YYYY-MM-DD`
    );
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const parsedDate = new Date(
    Date.UTC(year, month - 1, day)
  );

  if (
    parsedDate.getUTCFullYear() !== year ||
    parsedDate.getUTCMonth() !== month - 1 ||
    parsedDate.getUTCDate() !== day
  ) {
    throw createError("Invalid calendar date");
  }

  return parsedDate;
};

// ==========================================
// GET DATE RANGE
// ==========================================

const getDateRange = (date) => {
  const startDate = normalizeDate(date);

  const endDate = new Date(startDate);
  endDate.setUTCDate(endDate.getUTCDate() + 1);

  return {
    $gte: startDate,
    $lt: endDate,
  };
};

// ==========================================
// VALIDATE CATEGORY TYPE
// ==========================================

const validateCategoryType = (categoryType) => {
  const allowedCategories = ["Mcity", "OtherCompany"];

  if (!allowedCategories.includes(categoryType)) {
    throw createError(
      "Category type must be Mcity or OtherCompany"
    );
  }

  return categoryType;
};

// ==========================================
// CATEGORY NAME MAPPING
// ==========================================

const getCategoryName = (categoryType) => {
  const categoryNameMap = {
    Mcity: "M CITY",
    OtherCompany: "OTHERS COMPANY",
  };

  const categoryName = categoryNameMap[categoryType];

  if (!categoryName) {
    throw createError("Invalid category type");
  }

  return categoryName;
};

// ==========================================
// VALIDATE PRODUCT VALUES
// ==========================================

const validateProductValues = (values) => {
  if (
    !values ||
    typeof values !== "object" ||
    Array.isArray(values)
  ) {
    throw createError("Product values must be an object");
  }

  const validatedValues = {};

  for (const [fieldName, quantity] of Object.entries(values)) {
    if (!fieldName.trim()) {
      throw createError("Field name cannot be empty");
    }

    const numericValue = Number(quantity);

    if (
      quantity === "" ||
      quantity === null ||
      !Number.isFinite(numericValue) ||
      numericValue < 0
    ) {
      throw createError(
        `Invalid quantity for field: ${fieldName}`
      );
    }

    validatedValues[fieldName] = numericValue;
  }

  return validatedValues;
};

// ==========================================
// GET PRODUCTS BY CATEGORY
// Using FinishedMaterialProductStock
// ==========================================

const getProductsByCategory = async (categoryType) => {
  const expectedCategoryName = getCategoryName(categoryType);

  const stocks = await FinishedMaterialProductStock.find()
    .populate("categoryId", "name")
    .populate("productId", "name isActive");

  const productMap = new Map();

  for (const stock of stocks) {
    const categoryName = normalize(
      stock.categoryId?.name
    );

    if (
      categoryName !== normalize(expectedCategoryName)
    ) {
      continue;
    }

    const product = stock.productId;

    if (!product || product.isActive === false) {
      continue;
    }

    const productId = String(product._id);

    // Same product can exist in multiple locations
    if (!productMap.has(productId)) {
      productMap.set(productId, product);
    }
  }

  return Array.from(productMap.values());
};

// ==========================================
// VALIDATE PRODUCTS
// ==========================================

const validateProducts = async (categoryType, products) => {
  if (!Array.isArray(products) || products.length === 0) {
    throw createError("At least one product is required");
  }

  const categoryProducts = await getProductsByCategory(
    categoryType
  );

  const validProductIds = new Set(
    categoryProducts.map((product) => String(product._id))
  );

  const submittedIds = new Set();

  const validatedProducts = products.map((item) => {
    validateObjectId(item.productId, "Product ID");

    const productId = String(item.productId);

    if (!validProductIds.has(productId)) {
      throw createError(
        `Product ${productId} does not belong to ${categoryType}`
      );
    }

    if (submittedIds.has(productId)) {
      throw createError(
        `Duplicate product submitted: ${productId}`
      );
    }

    submittedIds.add(productId);

    return {
      productId,
      values: validateProductValues(item.values),
    };
  });

  return validatedProducts;
};

// ==========================================
// POPULATE RECORD
// ==========================================

const populateNailPacking = async (record) => {
  return NailPacking.findById(record._id)
    .populate("companyId")
    .populate({
      path: "products.productId",
      select: "name isActive categoryId",
      populate: {
        path: "categoryId",
        select: "name",
      },
    });
};

// ==========================================
// MERGE PRODUCT VALUES
// ==========================================

const mergeProducts = (existingProducts, submittedProducts) => {
  for (const submitted of submittedProducts) {
    const existing = existingProducts.find(
      (item) =>
        String(item.productId?._id || item.productId) ===
        String(submitted.productId)
    );

    if (existing) {
      // Existing product: update only submitted fields
      for (const [fieldName, quantity] of Object.entries(
        submitted.values
      )) {
        existing.values.set(fieldName, quantity);
      }
    } else {
      // New product: append to same record
      existingProducts.push({
        productId: submitted.productId,
        values: submitted.values,
      });
    }
  }
};

// ==========================================
// FIND DUPLICATE RECORD
// Same Date + Same Category + Same Company
// ==========================================

const findDuplicateNailPacking = async ({
  date,
  categoryType,
  companyId,
  excludeId = null,
}) => {
  const query = {
    date: getDateRange(date),
    categoryType,
    companyId: new mongoose.Types.ObjectId(companyId),
  };

  if (excludeId) {
    query._id = {
      $ne: excludeId,
    };
  }

  return NailPacking.findOne(query);
};

// ==========================================
// CHECK EXPECTED DUPLICATE INDEX
// ==========================================

const isNailPackingDuplicateIndex = (error) => {
  const keyPattern = error.keyPattern;

  if (!keyPattern) {
    return false;
  }

  const keys = Object.keys(keyPattern).sort();

  const expectedKeys = [
    "categoryType",
    "companyId",
    "date",
  ].sort();

  return (
    keys.length === expectedKeys.length &&
    keys.every((key, index) => key === expectedKeys[index])
  );
};

// ==========================================
// CREATE NAIL PACKING
// POST /api/nail-packing
// ==========================================

const createNailPacking = async (data) => {
  const {
    date,
    categoryType,
    companyId,
    products,
    remarks,
  } = data;

  const selectedDate = normalizeDate(date);

  validateCategoryType(categoryType);
  validateObjectId(companyId, "Company ID");

  // Validate products
  const validatedProducts = await validateProducts(
    categoryType,
    products
  );

  // Check only same date + category + company
  const existingRecord = await findDuplicateNailPacking({
    date: selectedDate,
    categoryType,
    companyId,
  });

  if (existingRecord) {
    throw createError(
      "Nail packing record already exists for this date, category and company. Use update API.",
      409
    );
  }

  try {
    const record = await NailPacking.create({
      date: selectedDate,
      categoryType,
      companyId: new mongoose.Types.ObjectId(companyId),
      products: validatedProducts,
      remarks: remarks || "",
    });

    return await populateNailPacking(record);
  } catch (error) {
    if (
      error.code === 11000 &&
      isNailPackingDuplicateIndex(error)
    ) {
      throw createError(
        "Nail packing record already exists for this date, category and company.",
        409
      );
    }

    throw error;
  }
};

// ==========================================
// GET ALL NAIL PACKING
// GET /api/nail-packing
// ==========================================

const getAllNailPacking = async () => {
  const records = await NailPacking.find()
    .populate("companyId")
    .populate({
      path: "products.productId",
      select: "name isActive categoryId",
      populate: {
        path: "categoryId",
        select: "name",
      },
    })
    .sort({ date: -1, createdAt: -1 });

  return records;
};

// ==========================================
// GET NAIL PACKING BY ID
// GET /api/nail-packing/:id
// ==========================================

const getNailPackingById = async (id) => {
  validateObjectId(id, "Nail Packing ID");

  const record = await NailPacking.findById(id)
    .populate("companyId")
    .populate({
      path: "products.productId",
      select: "name isActive categoryId",
      populate: {
        path: "categoryId",
        select: "name",
      },
    });

  if (!record) {
    throw createError("Nail packing record not found", 404);
  }

  return record;
};

// ==========================================
// UPDATE NAIL PACKING BY ID
// PUT /api/nail-packing/:id
// ==========================================

const updateNailPackingById = async (id, data) => {
  validateObjectId(id, "Nail Packing ID");

  const record = await NailPacking.findById(id);

  if (!record) {
    throw createError("Nail packing record not found", 404);
  }

  // Prepare new identifying values
  const newDate =
    data.date !== undefined
      ? normalizeDate(data.date)
      : record.date;

  const newCategoryType =
    data.categoryType !== undefined
      ? validateCategoryType(data.categoryType)
      : record.categoryType;

  const newCompanyId =
    data.companyId !== undefined
      ? data.companyId
      : record.companyId;

  validateObjectId(newCompanyId, "Company ID");

  // Check duplicate only when identifying fields change
  if (
    data.date !== undefined ||
    data.categoryType !== undefined ||
    data.companyId !== undefined
  ) {
    const duplicateRecord = await findDuplicateNailPacking({
      date: newDate,
      categoryType: newCategoryType,
      companyId: newCompanyId,
      excludeId: record._id,
    });

    if (duplicateRecord) {
      throw createError(
        "Another nail packing record already exists for this date, category and company.",
        409
      );
    }
  }

  // Apply identifying fields
  record.date = newDate;
  record.categoryType = newCategoryType;
  record.companyId = newCompanyId;

  // Update / append products
  if (data.products !== undefined) {
    const validatedProducts = await validateProducts(
      record.categoryType,
      data.products
    );

    mergeProducts(record.products, validatedProducts);
  }

  // Update remarks
  if (data.remarks !== undefined) {
    record.remarks = data.remarks;
  }

  try {
    await record.save();
  } catch (error) {
    if (
      error.code === 11000 &&
      isNailPackingDuplicateIndex(error)
    ) {
      throw createError(
        "Another nail packing record already exists for this date, category and company.",
        409
      );
    }

    throw error;
  }

  return await populateNailPacking(record);
};

// ==========================================
// EXPORTS
// ==========================================

module.exports = {
  createNailPacking,
  getAllNailPacking,
  getNailPackingById,
  updateNailPackingById,
};
