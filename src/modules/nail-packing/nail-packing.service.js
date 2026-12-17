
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

const normalizeDate = (date) => {
  if (!date) {
    throw createError("Date is required");
  }

  const dateString = String(date).slice(0, 10);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
    throw createError("Invalid date format. Use YYYY-MM-DD");
  }

  const [year, month, day] = dateString.split("-").map(Number);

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

  const stocks = await FinishedMaterialProductStock.find({
    // No location filter:
    // Same product can exist in multiple locations.
  })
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

    // Avoid duplicate products across locations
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
      // Existing product: update submitted fields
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

  const validatedProducts = await validateProducts(
    categoryType,
    products
  );

  // Prevent duplicate record for same date/category/company
  const existingRecord = await NailPacking.findOne({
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
      companyId,
      products: validatedProducts,
      remarks: remarks || "",
    });

    return await populateNailPacking(record);
  } catch (error) {
    if (error.code === 11000) {
      throw createError(
        "Nail packing record already exists for this date, category and company",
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

  // Update date
  if (data.date !== undefined) {
    record.date = normalizeDate(data.date);
  }

  // Update category
  if (data.categoryType !== undefined) {
    record.categoryType = validateCategoryType(
      data.categoryType
    );
  }

  // Update company
  if (data.companyId !== undefined) {
    validateObjectId(data.companyId, "Company ID");
    record.companyId = data.companyId;
  }

  // Check unique combination when identifying fields change
  if (
    data.date !== undefined ||
    data.categoryType !== undefined ||
    data.companyId !== undefined
  ) {
    const duplicateRecord = await NailPacking.findOne({
      _id: { $ne: record._id },
      date: record.date,
      categoryType: record.categoryType,
      companyId: record.companyId,
    });

    if (duplicateRecord) {
      throw createError(
        "Another nail packing record already exists for this date, category and company",
        409
      );
    }
  }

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

  await record.save();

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
