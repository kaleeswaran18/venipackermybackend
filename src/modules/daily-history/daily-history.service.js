const mongoose = require("mongoose");
const DailyHistory = require("./daily-history.model");

const Location = require("../locations/location.model");

const FinishedMaterial = require(
  "../finished-materials/finishedMaterial.model"
);

const FinishedMaterialStock = require(
  "../finished-material-stock/finishedMaterialStock.model"
);
const FinishedMaterialProductStock = require(
  "../finished-material-product-stock/finished-material-product-stock.model"
);

// /api/finished-material-product-stock

const FinishedMaterialProduct = require(
  "../finished-material-products/finished-material-product.model"
);

const CategoryField = require(
  "../category-fields/category-field.model"
);

const OpeningStock = require(
  "../opening-stock/opening-stock.model"
);

const Item = require("../items/item.model");

const ItemCategory = require("../item-categories/item-category.model");
const Nail = require("../nails/nail.model");

const Consumable = require(
  "../consumables/consumable.model"
);


// ================================================
// CREATE DAILY HISTORY
// ================================================

const createDailyHistory = async (dateInput) => {
  // dateInput = frontend la irundhu varra date ("YYYY-MM-DD")
  console.log("createDailyHistory called with dateInput:", dateInput);
  let targetDate;

  if (dateInput) {
    const [y, m, d] = dateInput.split("-").map(Number);
    targetDate = new Date(y, m - 1, d);
  } else {
    targetDate = new Date();
  }

  if (isNaN(targetDate.getTime())) {
    throw new Error("Invalid date");
  }

  const session = await mongoose.startSession();

  try {
    let result;

    await session.withTransaction(async () => {
      // --------------------------------
      // STEP 1: Check Selected Date Record
      // --------------------------------

      const startOfDay = new Date(targetDate);
      startOfDay.setHours(0, 0, 0, 0);

      const endOfDay = new Date(targetDate);
      endOfDay.setHours(23, 59, 59, 999);

      const existingHistory = await DailyHistory.findOne({
        date: {
          $gte: startOfDay,
          $lte: endOfDay,
        },
      }).session(session);

      // --------------------------------
      // STEP 2: Stop If Already Exists
      // --------------------------------

      if (existingHistory) {
        result = existingHistory;
        return;
      }

      // --------------------------------
      // STEP 3: Create DailyHistory (selected date ku)
      // --------------------------------

      const [dailyHistory] = await DailyHistory.create([{
        date: startOfDay,
        attendance: [],
        production: [],
        consumption: [],
        customerDelivery: [],
        updates: [],
        updatesHistory: [],
      }], { session });

      const dailyHistoryId = dailyHistory._id;

      // --------------------------------
      // STEP 4: Production
      // --------------------------------

      await createProduction(dailyHistoryId, session);

      // --------------------------------
      // STEP 5: Consumption
      // --------------------------------

      await createConsumption(dailyHistoryId, session);

      // --------------------------------
      // STEP 6: Return DailyHistory
      // --------------------------------

      result = await DailyHistory.findById(dailyHistoryId).session(session);
    });

    return result;
  } finally {
    await session.endSession();
  }
};

// ================================================
// PRODUCTION
// ================================================

// ================================================
// PRODUCTION
// ================================================

const createProduction = async (dailyHistoryId, session = null) => {
  // --------------------------------
  // STEP 1: Get all locations
  // --------------------------------

  const locations = await Location.find()
    .select("_id name")
    .session(session)
    .lean();

  // --------------------------------
  // STEP 2: Get all categories
  // --------------------------------

  const categories = await FinishedMaterial.find()
    .select("_id name")
    .session(session)
    .lean();

  // --------------------------------
  // STEP 3: Create production data
  // --------------------------------

  const productionData = [];

  for (const location of locations) {
    const locationCategories = [];

    for (const category of categories) {
      // --------------------------------
      // Get products for this category
      // --------------------------------

      const products =
        await FinishedMaterialProduct.find({
          categoryId: category._id,
        })
          .select("_id name categoryId")
          .session(session)
          .lean();

      const categoryFields =
        await CategoryField.find({
          categoryId: category._id,
        })
          .select("_id key name")
          .session(session)
          .lean();

      // --------------------------------
      // Create products with zero values
      // --------------------------------

      const productData = products.map((product) => {
        const values = {};

        for (const field of categoryFields) {
          const fieldKey =
            field.key || field.name;

          values[fieldKey] = 0;
        }

        return {
          productId: product._id,
          values,
        };
      });

      // --------------------------------
      // Add category
      // --------------------------------

      locationCategories.push({
        categoryId: category._id,
        products: productData,
      });
    }

    // --------------------------------
    // Add location
    // --------------------------------

    productionData.push({
      locationId: location._id,
      categories: locationCategories,
    });
  }

  // --------------------------------
  // STEP 4: Update DailyHistory
  // --------------------------------

  const dailyHistory =
    await DailyHistory.findByIdAndUpdate(
      dailyHistoryId,
      {
        $set: {
          production: productionData,
        },
      },
      {
        new: true,
        runValidators: true,
        session,
      }
    );

  // --------------------------------
  // STEP 5: Check DailyHistory
  // --------------------------------

  if (!dailyHistory) {
    const error = new Error(
      "Daily history not found"
    );

    error.statusCode = 404;

    throw error;
  }

  // --------------------------------
  // STEP 6: Return production
  // --------------------------------

  return dailyHistory.production;
};


// ================================================
// CONSUMPTION
// ================================================

// ================================================
// CONSUMPTION
// ================================================

const createConsumption = async (dailyHistoryId, session = null) => {
  // --------------------------------
  // STEP 1: Get Opening Stock
  // --------------------------------

  const openingStocks = await OpeningStock.find()
    .select(
      "location type category referenceId quantity unit cft cubicMeter pieces"
    )
    .populate("category", "_id name")
    .session(session)
    .lean();

  const consumptionMap = new Map();

  // --------------------------------
  // STEP 2: Create location-wise data
  // --------------------------------

  for (const stock of openingStocks) {
    const locationId = stock.location.toString();

    if (!consumptionMap.has(locationId)) {
      consumptionMap.set(locationId, {
        locationId: stock.location,
        items: [],
      });
    }

    const locationData = consumptionMap.get(locationId);

    const item = {
      type: stock.type,
      referenceId: stock.referenceId,
    };

    // --------------------------------
    // ITEM
    // --------------------------------

    if (stock.type === "item") {
      const categoryName = stock.category?.name
        ?.trim()
        .toLowerCase()
        .replace(/\s+/g, "");

      // Store category ID
      if (stock.category) {
        item.category = stock.category._id;
      }

      // --------------------------------
      // USED ITEM
      // --------------------------------

      if (categoryName === "useditem") {
        item.quantity = 0;
        item.unit = stock.unit;
      }

      // --------------------------------
      // NEW ITEM
      // --------------------------------

      if (categoryName === "newitem") {
        item.cft = 0;
        item.cubicMeter = 0;

        if (stock.pieces?.length) {
          item.pieces = stock.pieces.map((piece) => ({
            pieceSizeId: piece.pieceSizeId,
            width: piece.width,
            inch: piece.inch,
            height: piece.height,
            count: 0,
          }));
        } else {
          item.pieces = [];
        }
      }
    }

    // --------------------------------
    // NAIL
    // --------------------------------

    if (stock.type === "nail") {
      item.quantity = 0;
      item.unit = stock.unit;
    }

    // --------------------------------
    // CONSUMABLE
    // --------------------------------

    if (stock.type === "consumable") {
      item.quantity = 0;
      item.unit = stock.unit;
    }

    locationData.items.push(item);
  }

  // --------------------------------
  // STEP 3: Convert Map to Array
  // --------------------------------

  const consumptionData = Array.from(
    consumptionMap.values()
  );

  // --------------------------------
  // STEP 4: Update DailyHistory
  // --------------------------------

  const dailyHistory =
    await DailyHistory.findByIdAndUpdate(
      dailyHistoryId,
      {
        $set: {
          consumption: consumptionData,
        },
      },
      {
        new: true,
        runValidators: true,
        session,
      }
    );

  // --------------------------------
  // STEP 5: Check DailyHistory
  // --------------------------------

  if (!dailyHistory) {
    const error = new Error(
      "Daily history not found"
    );

    error.statusCode = 404;

    throw error;
  }

  // --------------------------------
  // STEP 6: Return Consumption
  // --------------------------------

  return dailyHistory.consumption;
};
const getDailyHistories = async () => {
  // --------------------------------
  // STEP 1: Get all DailyHistory
  // --------------------------------

  const dailyHistories =
    await DailyHistory.find()
      .sort({ date: -1 })

      // --------------------------------
      // ATTENDANCE
      // --------------------------------

      .populate(
        "attendance.locationId",
        "_id name"
      )

      // --------------------------------
      // PRODUCTION
      // --------------------------------

      .populate(
        "production.locationId",
        "_id name"
      )
      .populate(
        "production.categories.categoryId",
        "_id name"
      )
      .populate(
        "production.categories.products.productId",
        "_id name categoryId"
      )

      // --------------------------------
      // CONSUMPTION
      // --------------------------------

      .populate(
        "consumption.locationId",
        "_id name"
      )
      .populate(
        "consumption.items.category",
        "_id name"
      )

      // --------------------------------
      // CUSTOMER DELIVERY
      // --------------------------------

      .populate(
        "customerDelivery.locationId",
        "_id name"
      )
      .populate(
        "customerDelivery.productId",
        "_id name categoryId"
      )

      // --------------------------------
      // CURRENT UPDATES
      // --------------------------------

      .populate(
        "updates.locationId",
        "_id name"
      )
      .populate(
        "updates.updatedBy",
        "_id name email"
      )

      // --------------------------------
      // UPDATE HISTORY
      // --------------------------------

      .populate(
        "updatesHistory.locationId",
        "_id name"
      )
      .populate(
        "updatesHistory.updatedBy",
        "_id name email"
      )

      .lean();

  // --------------------------------
  // STEP 2: Get master data
  // --------------------------------

  const [
    items,
    nails,
    consumables,
    finishedMaterials,
    finishedMaterialProducts,
    itemCategories,
  ] = await Promise.all([
    Item.find()
      .select("_id name")
      .lean(),

    Nail.find()
      .select("_id name")
      .lean(),

    Consumable.find()
      .select("_id name")
      .lean(),

    FinishedMaterial.find()
      .select("_id name")
      .lean(),

    FinishedMaterialProduct.find()
      .select("_id name categoryId")
      .lean(),

    ItemCategory.find()
      .select("_id name")
      .lean(),
  ]);

  // --------------------------------
  // STEP 3: Create lookup maps
  // --------------------------------

  const itemMap = new Map(
    items.map((item) => [
      item._id.toString(),
      item,
    ])
  );

  const nailMap = new Map(
    nails.map((nail) => [
      nail._id.toString(),
      nail,
    ])
  );

  const consumableMap = new Map(
    consumables.map((consumable) => [
      consumable._id.toString(),
      consumable,
    ])
  );

  const finishedMaterialMap = new Map(
    finishedMaterials.map((category) => [
      category._id.toString(),
      category,
    ])
  );

  const finishedMaterialProductMap =
    new Map(
      finishedMaterialProducts.map(
        (product) => [
          product._id.toString(),
          product,
        ]
      )
    );

  const itemCategoryMap = new Map(
    itemCategories.map((category) => [
      category._id.toString(),
      category,
    ])
  );

  // --------------------------------
  // STEP 4: Enrich current updates
  // --------------------------------

  for (const history of dailyHistories) {
    // ========================================
    // CURRENT UPDATES
    // ========================================

    if (history.updates?.length) {
      for (const update of history.updates) {
        const data = update.data || {};

        // --------------------------------------
        // PRODUCTION UPDATE
        // --------------------------------------

        if (update.type === "production") {
          if (data.categoryId) {
            data.categoryDetails =
              finishedMaterialMap.get(
                data.categoryId.toString()
              ) || null;
          }

          if (data.productId) {
            data.product =
              finishedMaterialProductMap.get(
                data.productId.toString()
              ) || null;
          }
        }

        // --------------------------------------
        // CONSUMPTION UPDATE
        // --------------------------------------

        if (update.type === "consumption") {
          if (data.referenceId) {
            const referenceId =
              data.referenceId.toString();

            if (data.type === "item") {
              data.reference =
                itemMap.get(referenceId) || null;
            }

            if (data.type === "nail") {
              data.reference =
                nailMap.get(referenceId) || null;
            }

            if (data.type === "consumable") {
              data.reference =
                consumableMap.get(
                  referenceId
                ) || null;
            }
          }

          // Item Category
          if (data.category) {
            data.categoryDetails =
              itemCategoryMap.get(
                data.category.toString()
              ) || null;
          }
        }

        // --------------------------------------
        // CUSTOMER DELIVERY UPDATE
        // --------------------------------------

        if (
          update.type ===
          "customer_delivery"
        ) {
          if (data.productId) {
            data.product =
              finishedMaterialProductMap.get(
                data.productId.toString()
              ) || null;
          }
        }
      }
    }

    // ========================================
    // UPDATE HISTORY
    // ========================================

    if (history.updatesHistory?.length) {
      for (
        const audit of history.updatesHistory
      ) {
        // --------------------------------------
        // OLD DATA
        // --------------------------------------

        if (audit.oldData) {
          audit.oldData =
            enrichHistoryData(
              audit.type,
              audit.oldData,
              itemMap,
              nailMap,
              consumableMap,
              finishedMaterialMap,
              finishedMaterialProductMap,
              itemCategoryMap
            );
        }

        // --------------------------------------
        // NEW DATA
        // --------------------------------------

        if (audit.newData) {
          audit.newData =
            enrichHistoryData(
              audit.type,
              audit.newData,
              itemMap,
              nailMap,
              consumableMap,
              finishedMaterialMap,
              finishedMaterialProductMap,
              itemCategoryMap
            );
        }
      }
    }
  }

  // --------------------------------
  // STEP 5: Return
  // --------------------------------

  return dailyHistories;
};


// ============================================
// ENRICH UPDATE HISTORY DATA
// ============================================




// =============================================
// ENRICH HISTORY DATA
// =============================================

const enrichHistoryData = (
  type,
  data,
  itemMap,
  nailMap,
  consumableMap,
  finishedMaterialMap,
  finishedMaterialProductMap,
  itemCategoryMap
) => {
  const result = {
    ...data,
  };

  // ===========================================
  // PRODUCTION
  // ===========================================

  if (type === "production") {
    // Company / Finished Material
    if (result.categoryId) {
      result.company =
        finishedMaterialMap.get(
          result.categoryId.toString()
        ) || null;
    }

    // Product
    if (result.productId) {
      result.product =
        finishedMaterialProductMap.get(
          result.productId.toString()
        ) || null;
    }
  }

  // ===========================================
  // CONSUMPTION
  // ===========================================

  if (type === "consumption") {
    if (result.referenceId) {
      const referenceId =
        result.referenceId.toString();

      // Item
      if (result.type === "item") {
        result.reference =
          itemMap.get(referenceId) || null;
      }

      // Nail
      if (result.type === "nail") {
        result.reference =
          nailMap.get(referenceId) || null;
      }

      // Consumable
      if (result.type === "consumable") {
        result.reference =
          consumableMap.get(referenceId) || null;
      }
    }

    // Item Category
    if (result.category) {
      result.categoryDetails =
        itemCategoryMap.get(
          result.category.toString()
        ) || null;
    }
  }

  // ===========================================
  // CUSTOMER DELIVERY
  // ===========================================

  if (type === "customer_delivery") {
    if (result.productId) {
      result.product =
        finishedMaterialProductMap.get(
          result.productId.toString()
        ) || null;
    }
  }

  return result;
};
// ================================================
// GET TODAY DAILY HISTORY
// ================================================

const getTodayDailyHistory = async (dateInput) => {
  // --------------------------------
  // STEP 1: Get selected date
  // (date anuppalana today)
  // --------------------------------

  let targetDate;

  if (dateInput) {
    const [y, m, d] = dateInput.split("-").map(Number);
    targetDate = new Date(y, m - 1, d);
  } else {
    targetDate = new Date();
  }

  if (isNaN(targetDate.getTime())) {
    const error = new Error("Invalid date");
    error.statusCode = 400;
    throw error;
  }

  const startOfDay = new Date(targetDate);
  startOfDay.setHours(0, 0, 0, 0);

  const endOfDay = new Date(targetDate);
  endOfDay.setHours(23, 59, 59, 999);

  // --------------------------------
  // STEP 2: Find selected date's DailyHistory
  // --------------------------------

  const dailyHistory =
    await DailyHistory.findOne({
      date: {
        $gte: startOfDay,
        $lte: endOfDay,
      },
    })
      .populate("attendance.locationId", "name")
      .populate("production.locationId", "name")
      .populate(
        "production.categories.categoryId",
        "name"
      )
      .populate(
        "production.categories.products.productId",
        "name"
      )
      .populate("consumption.locationId", "name")
      .populate(
        "consumption.items.category",
        "_id name"
      )
      .populate("customerDelivery.locationId", "name")
      .populate("customerDelivery.productId", "name")
      .populate("updates.locationId", "name")
      .populate("updates.updatedBy", "name")
      .lean();

  // --------------------------------
  // STEP 3: Check DailyHistory
  // --------------------------------

  // Record illati error illa, null return pannum
  // (frontend "Create Daily History" message kaattum)
  if (!dailyHistory) {
    return null;
  }

  // --------------------------------
  // STEP 4: Add readable item names
  // --------------------------------

  for (const consumption of dailyHistory.consumption) {
    const readableItems = [];

    for (const item of consumption.items) {
      let itemData = null;

      // --------------------------------
      // ITEM
      // newitem / useditem
      // --------------------------------

      if (item.type === "item") {
        itemData = await Item.findById(
          item.referenceId
        )
          .select("_id name")
          .lean();
      }

      // --------------------------------
      // NAIL
      // --------------------------------

      else if (item.type === "nail") {
        itemData = await Nail.findById(
          item.referenceId
        )
          .select("_id name")
          .lean();
      }

      // --------------------------------
      // CONSUMABLE
      // --------------------------------

      else if (item.type === "consumable") {
        itemData = await Consumable.findById(
          item.referenceId
        )
          .select("_id name")
          .lean();
      }

      // --------------------------------
      // Build readable item
      // --------------------------------

      const readableItem = {
        type: item.type,
        category: item.category,
        referenceId: item.referenceId,

        ...(itemData && {
          item: itemData,
        }),
      };

      // Quantity
      if (item.quantity !== undefined) {
        readableItem.quantity = item.quantity;
      }

      // Unit
      if (item.unit !== undefined) {
        readableItem.unit = item.unit;
      }

      // CFT
      if (item.cft !== undefined) {
        readableItem.cft = item.cft;
      }

      // Cubic Meter
      if (item.cubicMeter !== undefined) {
        readableItem.cubicMeter = item.cubicMeter;
      }

      // Pieces
      if (item.pieces !== undefined) {
        readableItem.pieces = item.pieces;
      }

      readableItems.push(readableItem);
    }

    consumption.items = readableItems;
  }

  // --------------------------------
  // STEP 5: Return selected date's history
  // --------------------------------

  return dailyHistory;
};
const updateDailyHistory = async (
  dailyHistoryId,
  data,
  userId
) => {
  const session = await mongoose.startSession();

  try {
    await session.withTransaction(async () => {
      // ==========================================
      // PRODUCTION
      // ==========================================

      if (data.type === "production") {
        await updateProduction(
          dailyHistoryId,
          data,
          userId,
          session
        );
      }

      // ==========================================
      // CONSUMPTION
      // ==========================================

      if (data.section === "consumption") {
        await updateConsumption(
          dailyHistoryId,
          data,
          userId,
          session
        );
      }

      // ==========================================
      // CUSTOMER DELIVERY
      // ==========================================

      if (data.type === "customer_delivery") {
        await updateCustomerDelivery(
          dailyHistoryId,
          data,
          userId
        );
      }
    });

    return await DailyHistory.findById(dailyHistoryId);
  } finally {
    await session.endSession();
  }
};


const updateProduction = async (
  dailyHistoryId,
  data,
  userId,
  session = null
) => {
  // --------------------------------
  // STEP 1: Find DailyHistory
  // --------------------------------

  const dailyHistory =
    await DailyHistory.findById(dailyHistoryId).session(session);

  if (!dailyHistory) {
    const error = new Error("Daily history not found");
    error.statusCode = 404;
    throw error;
  }

  // --------------------------------
  // STEP 2: Get production data
  // --------------------------------

  const {
    updateId,
    locationId,
    categoryId,
    productId,
    values,
    remark,
  } = data;

  if (
    !locationId ||
    !categoryId ||
    !productId ||
    !values ||
    typeof values !== "object" ||
    Array.isArray(values)
  ) {
    const error = new Error(
      "locationId, categoryId, productId and values are required"
    );

    error.statusCode = 400;
    throw error;
  }

  // --------------------------------
  // STEP 3: Validate values
  // --------------------------------

  for (const [key, value] of Object.entries(values)) {
    if (
      typeof value !== "number" ||
      Number.isNaN(value) ||
      value < 0
    ) {
      const error = new Error(
        `Invalid production value for ${key}`
      );

      error.statusCode = 400;
      throw error;
    }
  }

  // --------------------------------
  // STEP 4: Find production location
  // --------------------------------

  const productionLocation =
    dailyHistory.production.find(
      (item) =>
        item.locationId.toString() ===
        locationId.toString()
    );

  if (!productionLocation) {
    const error = new Error("Production location not found");
    error.statusCode = 404;
    throw error;
  }

  // --------------------------------
  // STEP 5: Find category
  // --------------------------------

  const productionCategory =
    productionLocation.categories.find(
      (item) =>
        item.categoryId.toString() ===
        categoryId.toString()
    );

  if (!productionCategory) {
    const error = new Error("Production category not found");
    error.statusCode = 404;
    throw error;
  }

  // --------------------------------
  // STEP 6: Find product
  // --------------------------------

  const productionProduct =
    productionCategory.products.find(
      (item) =>
        item.productId.toString() ===
        productId.toString()
    );

  if (!productionProduct) {
    const error = new Error("Production product not found");
    error.statusCode = 404;
    throw error;
  }

  // --------------------------------
  // STEP 7: Find FinishedMaterialProductStock
  // --------------------------------

  const stock =
    await FinishedMaterialProductStock.findOne({
      locationId,
      categoryId,
      productId,
    }).session(session);

  if (!stock) {
    const error = new Error(
      "Finished material product stock not found"
    );

    error.statusCode = 404;
    throw error;
  }

  // ================================================
  // NEW PRODUCTION UPDATE
  // ================================================

  if (!updateId) {
    // --------------------------------
    // STEP 8A: Prepare new data
    // --------------------------------

    const newData = {
      categoryId,
      productId,
      values,
      ...(remark && { remark }),
    };

    const now = new Date();

    // --------------------------------
    // STEP 9A: Create current update
    // --------------------------------

    const productionUpdate =
      dailyHistory.updates.create({
        type: "production",
        locationId,
        updatedBy: userId,
        updatedAt: now,
        data: newData,
      });

    dailyHistory.updates.push(productionUpdate);

    // --------------------------------
    // STEP 10A: Create audit history
    // --------------------------------

    dailyHistory.updatesHistory.push({
      type: "production",
      action: "created",
      updateId: productionUpdate._id,
      locationId,
      updatedBy: userId,
      updatedAt: now,
      newData,
    });

    // --------------------------------
    // STEP 11A: Update stock
    // --------------------------------

    // NEW: Capture stock before production
    const beforeStock = Object.fromEntries(
      stock.values.entries()
    );

    for (const [key, value] of Object.entries(values)) {
      const currentValue =
        Number(stock.values?.get(key) || 0);

      stock.values.set(
        key,
        currentValue + value
      );
    }

    // NEW: Capture stock after production
    const afterStock = Object.fromEntries(
      stock.values.entries()
    );

    // NEW: Save production stock history
    stock.stockHistory.push({
      date: dailyHistory.date || new Date(),
      movementType: "PRODUCTION",
      movementDirection: "ADD",
      values: { ...values },
      beforeStock,
      afterStock,
      referenceId: productionUpdate._id,
      referenceType: "DailyHistory",
      updatedBy: userId,
      remark: remark || "Production added",
    });
  }

  // ================================================
  // EDIT EXISTING PRODUCTION UPDATE
  // ================================================

  else {
    // --------------------------------
    // STEP 8B: Find existing update
    // --------------------------------

    const productionUpdate =
      dailyHistory.updates.find(
        (update) =>
          update._id.toString() ===
            updateId.toString() &&
          update.type === "production"
      );

    if (!productionUpdate) {
      const error = new Error(
        "Production update record not found"
      );

      error.statusCode = 404;
      throw error;
    }

    // --------------------------------
    // STEP 9B: Verify location
    // --------------------------------

    if (
      productionUpdate.locationId.toString() !==
      locationId.toString()
    ) {
      const error = new Error(
        "Production update location does not match"
      );

      error.statusCode = 400;
      throw error;
    }

    // --------------------------------
    // STEP 10B: Verify category
    // --------------------------------

    if (
      productionUpdate.data?.categoryId?.toString() !==
      categoryId.toString()
    ) {
      const error = new Error(
        "Production update category does not match"
      );

      error.statusCode = 400;
      throw error;
    }

    // --------------------------------
    // STEP 11B: Verify product
    // --------------------------------

    if (
      productionUpdate.data?.productId?.toString() !==
      productId.toString()
    ) {
      const error = new Error(
        "Production update product does not match"
      );

      error.statusCode = 400;
      throw error;
    }

    // --------------------------------
    // STEP 12B: Get old data
    // --------------------------------

    const oldData = {
      ...(productionUpdate.data || {}),
    };

    const oldValues =
      productionUpdate.data?.values || {};

    // --------------------------------
    // STEP 13B: Get all field keys
    // --------------------------------

    const fieldKeys = new Set([
      ...Object.keys(oldValues),
      ...Object.keys(values),
    ]);

    // --------------------------------
    // NEW: Capture stock before edit
    // --------------------------------

    const beforeStock = Object.fromEntries(
      stock.values.entries()
    );

    const addedValues = {};
    const removedValues = {};

    // --------------------------------
    // STEP 14B: Update stock using difference
    // --------------------------------

    for (const key of fieldKeys) {
      const oldValue =
        Number(oldValues[key] || 0);

      const newValue =
        Number(values[key] || 0);

      const difference =
        newValue - oldValue;

      if (difference === 0) {
        continue;
      }

      const currentStockValue =
        Number(stock.values?.get(key) || 0);

      const updatedStockValue =
        currentStockValue + difference;

      // --------------------------------
      // Prevent negative stock
      // --------------------------------

      if (updatedStockValue < 0) {
        const error = new Error(
          `Insufficient stock for ${key}`
        );

        error.statusCode = 400;
        throw error;
      }

      stock.values.set(
        key,
        updatedStockValue
      );

      // NEW: Track production difference
      if (difference > 0) {
        addedValues[key] = difference;
      } else {
        removedValues[key] = Math.abs(difference);
      }
    }

    // --------------------------------
    // NEW: Capture stock after edit
    // --------------------------------

    const afterStock = Object.fromEntries(
      stock.values.entries()
    );

    // --------------------------------
    // STEP 15B: Prepare new data
    // --------------------------------

    const newData = {
      categoryId,
      productId,
      values,
      ...(remark && { remark }),
    };

    const now = new Date();

    // --------------------------------
    // STEP 16B: Update current record
    // --------------------------------

    productionUpdate.data = newData;

    productionUpdate.updatedBy = userId;

    productionUpdate.updatedAt = now;

    // --------------------------------
    // STEP 17B: Create audit history
    // --------------------------------

    dailyHistory.updatesHistory.push({
      type: "production",
      action: "updated",
      updateId: productionUpdate._id,
      locationId,
      updatedBy: userId,
      updatedAt: now,
      oldData,
      newData,
    });

    // --------------------------------
    // NEW: STEP 17C: Production Edit History
    // --------------------------------

    // Production quantity increased
    if (Object.keys(addedValues).length > 0) {
      stock.stockHistory.push({
        date: dailyHistory.date || new Date(),
        movementType: "PRODUCTION_EDIT",
        movementDirection: "ADD",
        values: addedValues,
        beforeStock,
        afterStock,
        referenceId: productionUpdate._id,
        referenceType: "DailyHistory",
        updatedBy: userId,
        remark: "Production increased during edit",
      });
    }

    // Production quantity decreased
    if (Object.keys(removedValues).length > 0) {
      stock.stockHistory.push({
        date: dailyHistory.date || new Date(),
        movementType: "PRODUCTION_EDIT",
        movementDirection: "REMOVE",
        values: removedValues,
        beforeStock,
        afterStock,
        referenceId: productionUpdate._id,
        referenceType: "DailyHistory",
        updatedBy: userId,
        remark: "Production decreased during edit",
      });
    }
  }

  // ================================================
  // COMMON
  // Recalculate DailyHistory.production
  // ================================================

  // --------------------------------
  // STEP 18: Calculate effective values
  // --------------------------------

  const effectiveValues = {};

  for (const update of dailyHistory.updates) {
    if (update.type !== "production") {
      continue;
    }

    // Location check
    if (
      update.locationId.toString() !==
      locationId.toString()
    ) {
      continue;
    }

    // Category check
    const updateCategoryId =
      update.data?.categoryId?.toString();

    if (
      updateCategoryId !==
      categoryId.toString()
    ) {
      continue;
    }

    // Product check
    const updateProductId =
      update.data?.productId?.toString();

    if (
      updateProductId !==
      productId.toString()
    ) {
      continue;
    }

    // Values
    const updateValues =
      update.data?.values || {};

    for (const [key, value] of Object.entries(
      updateValues
    )) {
      effectiveValues[key] =
        (effectiveValues[key] || 0) + value;
    }
  }

  // --------------------------------
  // STEP 19: Update current production
  // --------------------------------

  productionProduct.values = effectiveValues;

  // --------------------------------
  // STEP 20: Save DailyHistory
  // --------------------------------

  dailyHistory.markModified("updates");

  dailyHistory.markModified("updatesHistory");

  await dailyHistory.save({ session });

  // --------------------------------
  // STEP 21: Save stock
  // --------------------------------

  stock.markModified("values");
  stock.markModified("stockHistory");

  await stock.save({ session });

  // --------------------------------
  // STEP 22: Return
  // --------------------------------

  return {
    dailyHistory,
    production: productionProduct,
    stock,
  };
};

const updateConsumption = async (
  dailyHistoryId,
  data,
  userId,
  session = null
) => {
  const dailyHistory =
    await DailyHistory.findById(dailyHistoryId).session(session);

  if (!dailyHistory) {
    const error = new Error(
      "Daily history not found"
    );
    error.statusCode = 404;
    throw error;
  }

  const {
    updateId,
    locationId,
    type,
    category,
    referenceId,
    quantity,
    unit,
    cft,
    cubicMeter,
    pieces,
    remark,
  } = data;

  // ==================================================
  // VALIDATION
  // ==================================================

  if (!locationId) {
    const error = new Error(
      "Location is required"
    );
    error.statusCode = 400;
    throw error;
  }

  if (!type) {
    const error = new Error(
      "Consumption type is required"
    );
    error.statusCode = 400;
    throw error;
  }

  if (!["item", "nail", "consumable"].includes(type)) {
    const error = new Error(
      "Invalid consumption type"
    );
    error.statusCode = 400;
    throw error;
  }

  if (!referenceId) {
    const error = new Error(
      "Reference ID is required"
    );
    error.statusCode = 400;
    throw error;
  }

  if (type === "item" && !category) {
    const error = new Error(
      "Category is required for item"
    );
    error.statusCode = 400;
    throw error;
  }

  // ==================================================
  // FIND OPENING STOCK
  // ==================================================

  const stockQuery = {
    location: locationId,
    type,
    referenceId,
  };

  if (type === "item") {
    stockQuery.category = category;
  }

  const openingStock =
    await OpeningStock.findOne(stockQuery).session(session);

  if (!openingStock) {
    const error = new Error(
      "Opening stock not found"
    );
    error.statusCode = 404;
    throw error;
  }

  // ==================================================
  // STOCK HISTORY SNAPSHOT (NEW REQUIREMENT ONLY)
  // ==================================================

  const getConsumptionStockSnapshot = (stock) => ({
    quantity: Number(stock.currentStock || 0),
    unit: stock.unit || null,
    cft: Number(stock.cft || 0),
    cubicMeter: Number(stock.cubicMeter || 0),
    pieces: (stock.pieces || []).map((piece) => ({
      pieceSizeId: piece.pieceSizeId,
      count: Number(piece.count || 0),
    })),
  });

  const beforeStockSnapshot =
    getConsumptionStockSnapshot(openingStock);

  let oldConsumptionData = null;

  // ==================================================
  // CREATE NEW CONSUMPTION
  // ==================================================

  if (!updateId) {
    // ------------------------------------------------
    // STOCK VALIDATION
    // ------------------------------------------------

    if (
      quantity !== undefined &&
      quantity !== null
    ) {
      const currentStock =
        Number(
          openingStock.currentStock || 0
        );

      if (quantity > currentStock) {
        const error = new Error(
          "Insufficient stock"
        );
        error.statusCode = 400;
        throw error;
      }
    }

    // ------------------------------------------------
    // BUILD DATA
    // ------------------------------------------------

    const updateData = {
      // IMPORTANT:
      // updates.type must be activity type
      type: "consumption",

      locationId,

      updatedBy: userId,

      updatedAt: new Date(),

      data: {
        // IMPORTANT:
        // Actual consumption type
        // stays inside data
        type,

        referenceId,

        ...(type === "item" && {
          category,
        }),

        ...(quantity !== undefined && {
          quantity,
        }),

        ...(unit && {
          unit,
        }),

        ...(cft !== undefined && {
          cft,
        }),

        ...(cubicMeter !== undefined && {
          cubicMeter,
        }),

        ...(pieces !== undefined && {
          pieces,
        }),

        ...(remark && {
          remark,
        }),
      },
    };

    // ------------------------------------------------
    // CREATE UPDATE RECORD
    // ------------------------------------------------

    const consumptionUpdate =
      dailyHistory.updates.create(
        updateData
      );

    dailyHistory.updates.push(
      consumptionUpdate
    );

    // ------------------------------------------------
    // AUDIT HISTORY - CREATED
    // ------------------------------------------------

    dailyHistory.updatesHistory.push({
      type: "consumption",

      action: "created",

      updateId:
        consumptionUpdate._id,

      locationId,

      updatedBy: userId,

      updatedAt:
        updateData.updatedAt,

      newData: {
        ...updateData.data,
      },
    });

    // ------------------------------------------------
    // DEDUCT STOCK
    // ------------------------------------------------

    if (
      quantity !== undefined &&
      quantity !== null
    ) {
      openingStock.currentStock =
        Number(
          openingStock.currentStock || 0
        ) -
        Number(quantity);
    }

    // ------------------------------------------------
    // NEW ITEM STOCK
    // ------------------------------------------------

    if (
      type === "item" &&
      cft !== undefined
    ) {
      openingStock.cft =
        Number(
          openingStock.cft || 0
        ) -
        Number(cft);

      if (openingStock.cft < 0) {
        const error = new Error(
          "Insufficient CFT stock"
        );
        error.statusCode = 400;
        throw error;
      }
    }

    if (
      type === "item" &&
      cubicMeter !== undefined
    ) {
      openingStock.cubicMeter =
        Number(
          openingStock.cubicMeter || 0
        ) -
        Number(cubicMeter);

      if (
        openingStock.cubicMeter < 0
      ) {
        const error = new Error(
          "Insufficient cubic meter stock"
        );
        error.statusCode = 400;
        throw error;
      }
    }

    if (
      type === "item" &&
      Array.isArray(pieces)
    ) {
      for (const newPiece of pieces) {
        const stockPiece =
          openingStock.pieces.find(
            (piece) =>
              piece.pieceSizeId.toString() ===
              newPiece.pieceSizeId.toString()
          );

        if (!stockPiece) {
          const error = new Error(
            "Piece size not found in opening stock"
          );
          error.statusCode = 404;
          throw error;
        }

        const availableCount =
          Number(
            stockPiece.count || 0
          );

        if (
          Number(newPiece.count || 0) >
          availableCount
        ) {
          const error = new Error(
            "Insufficient piece stock"
          );
          error.statusCode = 400;
          throw error;
        }

        stockPiece.count =
          availableCount -
          Number(
            newPiece.count || 0
          );
      }
    }
  }

  // ==================================================
  // EDIT EXISTING CONSUMPTION
  // ==================================================

  else {
    const consumptionUpdate =
      dailyHistory.updates.find(
        (update) =>
          update._id.toString() ===
            updateId.toString() &&
          update.type === "consumption"
      );

    if (!consumptionUpdate) {
      const error = new Error(
        "Consumption update record not found"
      );
      error.statusCode = 404;
      throw error;
    }

    // ------------------------------------------------
    // LOCATION VALIDATION
    // ------------------------------------------------

    if (
      consumptionUpdate.locationId.toString() !==
      locationId.toString()
    ) {
      const error = new Error(
        "Consumption update location does not match"
      );
      error.statusCode = 400;
      throw error;
    }

    // ------------------------------------------------
    // OLD DATA
    // ------------------------------------------------

    const oldData =
      consumptionUpdate.data
        ? JSON.parse(
            JSON.stringify(
              consumptionUpdate.data
            )
          )
        : {};

    // Keep old consumption values for stock history comparison.
    oldConsumptionData = oldData;

    // ------------------------------------------------
    // RESTORE OLD QUANTITY STOCK
    // ------------------------------------------------

    if (
      oldData.quantity !== undefined &&
      oldData.quantity !== null
    ) {
      openingStock.currentStock =
        Number(
          openingStock.currentStock || 0
        ) +
        Number(oldData.quantity);
    }

    // ------------------------------------------------
    // RESTORE OLD CFT
    // ------------------------------------------------

    if (
      oldData.cft !== undefined
    ) {
      openingStock.cft =
        Number(
          openingStock.cft || 0
        ) +
        Number(oldData.cft);
    }

    // ------------------------------------------------
    // RESTORE OLD CUBIC METER
    // ------------------------------------------------

    if (
      oldData.cubicMeter !== undefined
    ) {
      openingStock.cubicMeter =
        Number(
          openingStock.cubicMeter || 0
        ) +
        Number(oldData.cubicMeter);
    }

    // ------------------------------------------------
    // RESTORE OLD PIECES
    // ------------------------------------------------

    if (
      Array.isArray(oldData.pieces)
    ) {
      for (const oldPiece of oldData.pieces) {
        const stockPiece =
          openingStock.pieces.find(
            (piece) =>
              piece.pieceSizeId.toString() ===
              oldPiece.pieceSizeId.toString()
          );

        if (stockPiece) {
          stockPiece.count =
            Number(
              stockPiece.count || 0
            ) +
            Number(
              oldPiece.count || 0
            );
        }
      }
    }

    // ------------------------------------------------
    // VALIDATE NEW QUANTITY STOCK
    // ------------------------------------------------

    if (
      quantity !== undefined &&
      quantity !== null
    ) {
      const availableStock =
        Number(
          openingStock.currentStock || 0
        );

      if (
        Number(quantity) >
        availableStock
      ) {
        const error = new Error(
          "Insufficient stock"
        );
        error.statusCode = 400;
        throw error;
      }

      openingStock.currentStock =
        availableStock -
        Number(quantity);
    }

    // ------------------------------------------------
    // VALIDATE NEW CFT
    // ------------------------------------------------

    if (
      type === "item" &&
      cft !== undefined
    ) {
      const availableCft =
        Number(
          openingStock.cft || 0
        );

      if (
        Number(cft) >
        availableCft
      ) {
        const error = new Error(
          "Insufficient CFT stock"
        );
        error.statusCode = 400;
        throw error;
      }

      openingStock.cft =
        availableCft -
        Number(cft);
    }

    // ------------------------------------------------
    // VALIDATE NEW CUBIC METER
    // ------------------------------------------------

    if (
      type === "item" &&
      cubicMeter !== undefined
    ) {
      const availableCubicMeter =
        Number(
          openingStock.cubicMeter || 0
        );

      if (
        Number(cubicMeter) >
        availableCubicMeter
      ) {
        const error = new Error(
          "Insufficient cubic meter stock"
        );
        error.statusCode = 400;
        throw error;
      }

      openingStock.cubicMeter =
        availableCubicMeter -
        Number(cubicMeter);
    }

    // ------------------------------------------------
    // VALIDATE NEW PIECES
    // ------------------------------------------------

    if (
      type === "item" &&
      Array.isArray(pieces)
    ) {
      for (const newPiece of pieces) {
        const stockPiece =
          openingStock.pieces.find(
            (piece) =>
              piece.pieceSizeId.toString() ===
              newPiece.pieceSizeId.toString()
          );

        if (!stockPiece) {
          const error = new Error(
            "Piece size not found in opening stock"
          );
          error.statusCode = 404;
          throw error;
        }

        const availableCount =
          Number(
            stockPiece.count || 0
          );

        if (
          Number(newPiece.count || 0) >
          availableCount
        ) {
          const error = new Error(
            "Insufficient piece stock"
          );
          error.statusCode = 400;
          throw error;
        }

        stockPiece.count =
          availableCount -
          Number(
            newPiece.count || 0
          );
      }
    }

    // ------------------------------------------------
    // NEW DATA
    // ------------------------------------------------

    const newUpdateData = {
      type,

      referenceId,

      ...(type === "item" && {
        category,
      }),

      ...(quantity !== undefined && {
        quantity,
      }),

      ...(unit && {
        unit,
      }),

      ...(cft !== undefined && {
        cft,
      }),

      ...(cubicMeter !== undefined && {
        cubicMeter,
      }),

      ...(pieces !== undefined && {
        pieces,
      }),

      ...(remark && {
        remark,
      }),
    };

    const now = new Date();

    // ------------------------------------------------
    // UPDATE CURRENT RECORD
    // ------------------------------------------------

    consumptionUpdate.data =
      newUpdateData;

    consumptionUpdate.updatedBy =
      userId;

    consumptionUpdate.updatedAt =
      now;

    // ------------------------------------------------
    // AUDIT HISTORY - UPDATED
    // ------------------------------------------------

    dailyHistory.updatesHistory.push({
      type: "consumption",

      action: "updated",

      updateId:
        consumptionUpdate._id,

      locationId,

      updatedBy: userId,

      updatedAt: now,

      oldData,

      newData: {
        ...newUpdateData,
      },
    });
  }

  // ==================================================
  // OPENING STOCK HISTORY - CONSUMPTION
  // ==================================================

  const afterStockSnapshot =
    getConsumptionStockSnapshot(openingStock);

  const toNumber = (value) => Number(value || 0);

  const oldData = oldConsumptionData || {};

  // New consumption compares against zero.
  const oldQuantity = toNumber(oldData.quantity);
  const newQuantity = toNumber(quantity);
  const oldCft = toNumber(oldData.cft);
  const newCft = toNumber(cft);
  const oldCubicMeter = toNumber(oldData.cubicMeter);
  const newCubicMeter = toNumber(cubicMeter);

  // Positive difference means more consumption (REMOVE).
  // Negative difference means less consumption (ADD back).
  const quantityDifference = newQuantity - oldQuantity;
  const cftDifference = newCft - oldCft;
  const cubicMeterDifference = newCubicMeter - oldCubicMeter;

  const oldPieceMap = new Map(
    (oldData.pieces || []).map((piece) => [
      String(piece.pieceSizeId),
      toNumber(piece.count),
    ])
  );

  const newPieceMap = new Map(
    (pieces || []).map((piece) => [
      String(piece.pieceSizeId),
      toNumber(piece.count),
    ])
  );

  const addMovement = {
    quantity: quantityDifference < 0
      ? Math.abs(quantityDifference)
      : 0,
    cft: cftDifference < 0
      ? Math.abs(cftDifference)
      : 0,
    cubicMeter: cubicMeterDifference < 0
      ? Math.abs(cubicMeterDifference)
      : 0,
    pieces: [],
  };

  const removeMovement = {
    quantity: quantityDifference > 0
      ? quantityDifference
      : 0,
    cft: cftDifference > 0
      ? cftDifference
      : 0,
    cubicMeter: cubicMeterDifference > 0
      ? cubicMeterDifference
      : 0,
    pieces: [],
  };

  for (const pieceSizeId of new Set([
    ...oldPieceMap.keys(),
    ...newPieceMap.keys(),
  ])) {
    const difference =
      (newPieceMap.get(pieceSizeId) || 0) -
      (oldPieceMap.get(pieceSizeId) || 0);

    if (difference < 0) {
      addMovement.pieces.push({
        pieceSizeId,
        count: Math.abs(difference),
      });
    } else if (difference > 0) {
      removeMovement.pieces.push({
        pieceSizeId,
        count: difference,
      });
    }
  }

  const hasMovement = (movement) =>
    movement.quantity > 0 ||
    movement.cft > 0 ||
    movement.cubicMeter > 0 ||
    movement.pieces.length > 0;

  const consumptionUpdateId = updateId
    ? updateId
    : dailyHistory.updates[
        dailyHistory.updates.length - 1
      ]?._id;

  const historyBase = {
    date: new Date(),
    referenceId: consumptionUpdateId,
    referenceType: "DailyHistory",
    updatedBy: userId || null,
    beforeStock: beforeStockSnapshot,
    afterStock: afterStockSnapshot,
    unit: unit || oldData.unit || openingStock.unit || undefined,
  };

  if (hasMovement(addMovement)) {
    openingStock.stockHistory.push({
      ...historyBase,
      movementType: updateId
        ? "CONSUMPTION_EDIT"
        : "CONSUMPTION",
      movementDirection: "ADD",
      quantity: addMovement.quantity,
      pieces: addMovement.pieces,
      remark:
        remark ||
        `Consumption reduced; stock returned (CFT: ${addMovement.cft}, Cubic Meter: ${addMovement.cubicMeter})`,
    });
  }

  if (hasMovement(removeMovement)) {
    openingStock.stockHistory.push({
      ...historyBase,
      movementType: updateId
        ? "CONSUMPTION_EDIT"
        : "CONSUMPTION",
      movementDirection: "REMOVE",
      quantity: removeMovement.quantity,
      pieces: removeMovement.pieces,
      remark:
        remark ||
        `Consumption added/increased; stock deducted (CFT: ${removeMovement.cft}, Cubic Meter: ${removeMovement.cubicMeter})`,
    });
  }

  // ==================================================
  // RECALCULATE DAILY HISTORY CONSUMPTION
  // ==================================================

  const effectiveConsumption = {};

  const consumptionLocation =
    dailyHistory.consumption.find(
      (item) =>
        item.locationId.toString() ===
        locationId.toString()
    );

  if (!consumptionLocation) {
    const error = new Error(
      "Consumption location not found"
    );
    error.statusCode = 404;
    throw error;
  }

  // --------------------------------------------------
  // FIND ALL CURRENT CONSUMPTION UPDATES
  // --------------------------------------------------

  for (const update of dailyHistory.updates) {
    if (
      update.type !== "consumption"
    ) {
      continue;
    }

    if (
      update.locationId.toString() !==
      locationId.toString()
    ) {
      continue;
    }

    const updateData =
      update.data || {};

    if (
      updateData.type !== type
    ) {
      continue;
    }

    if (
      updateData.referenceId?.toString() !==
      referenceId.toString()
    ) {
      continue;
    }

    if (type === "item") {
      if (
        updateData.category?.toString() !==
        category.toString()
      ) {
        continue;
      }
    }

    // ------------------------------------------------
    // QUANTITY BASED
    // ------------------------------------------------

    if (
      type === "nail" ||
      type === "consumable"
    ) {
      effectiveConsumption.quantity =
        (
          effectiveConsumption.quantity ||
          0
        ) +
        Number(
          updateData.quantity || 0
        );

      effectiveConsumption.unit =
        updateData.unit;

      continue;
    }

    // ------------------------------------------------
    // ITEM
    // ------------------------------------------------

    if (type === "item") {
      // Used Item
      if (
        updateData.quantity !==
        undefined
      ) {
        effectiveConsumption.quantity =
          (
            effectiveConsumption.quantity ||
            0
          ) +
          Number(
            updateData.quantity || 0
          );

        effectiveConsumption.unit =
          updateData.unit;
      }

      // New Item - CFT
      if (
        updateData.cft !==
        undefined
      ) {
        effectiveConsumption.cft =
          (
            effectiveConsumption.cft ||
            0
          ) +
          Number(
            updateData.cft || 0
          );
      }

      // New Item - Cubic Meter
      if (
        updateData.cubicMeter !==
        undefined
      ) {
        effectiveConsumption.cubicMeter =
          (
            effectiveConsumption.cubicMeter ||
            0
          ) +
          Number(
            updateData.cubicMeter || 0
          );
      }

      // New Item - Pieces
      if (
        updateData.pieces
      ) {
        if (
          !effectiveConsumption.pieces
        ) {
          effectiveConsumption.pieces =
            [];
        }

        for (
          const updatePiece of
          updateData.pieces
        ) {
          const existingPiece =
            effectiveConsumption.pieces.find(
              (piece) =>
                piece.pieceSizeId.toString() ===
                updatePiece.pieceSizeId.toString()
            );

          if (existingPiece) {
            existingPiece.count +=
              Number(
                updatePiece.count || 0
              );
          } else {
            effectiveConsumption.pieces.push(
              {
                ...updatePiece,
              }
            );
          }
        }
      }
    }
  }

  // --------------------------------------------------
  // UPDATE DAILY HISTORY CONSUMPTION
  // --------------------------------------------------

  const consumptionItem =
    consumptionLocation.items.find(
      (item) => {
        if (
          item.type !== type
        ) {
          return false;
        }

        if (
          item.referenceId.toString() !==
          referenceId.toString()
        ) {
          return false;
        }

        if (type === "item") {
          return (
            item.category?.toString() ===
            category.toString()
          );
        }

        return true;
      }
    );

  if (!consumptionItem) {
    const error = new Error(
      "Consumption item not found"
    );
    error.statusCode = 404;
    throw error;
  }

  // --------------------------------------------------
  // APPLY EFFECTIVE VALUES
  // --------------------------------------------------

  if (
    effectiveConsumption.quantity !==
    undefined
  ) {
    consumptionItem.quantity =
      effectiveConsumption.quantity;

    consumptionItem.unit =
      effectiveConsumption.unit;
  }

  if (
    effectiveConsumption.cft !==
    undefined
  ) {
    consumptionItem.cft =
      effectiveConsumption.cft;
  }

  if (
    effectiveConsumption.cubicMeter !==
    undefined
  ) {
    consumptionItem.cubicMeter =
      effectiveConsumption.cubicMeter;
  }

  if (
    effectiveConsumption.pieces
  ) {
    consumptionItem.pieces =
      effectiveConsumption.pieces;
  }

  // ==================================================
  // MARK MODIFIED
  // ==================================================

  dailyHistory.markModified(
    "updates"
  );

  dailyHistory.markModified(
    "updatesHistory"
  );

  dailyHistory.markModified(
    "consumption"
  );

  // ==================================================
  // SAVE
  // ==================================================

  openingStock.markModified("stockHistory");

  await openingStock.save({ session });

  await dailyHistory.save({ session });

  // ==================================================
  // RETURN
  // ==================================================

  return {
    dailyHistory,

    consumption:
      dailyHistory.consumption,

    openingStock,
  };
};

const updateCustomerDelivery = async (
  dailyHistoryId,
  data,
  userId
) => {
  // Customer Delivery update logic
};
// ================================================
// EXPORT
// ================================================

module.exports = {
  createDailyHistory,
  getTodayDailyHistory,
  updateDailyHistory,
  getDailyHistories,
  updateCustomerDelivery
};