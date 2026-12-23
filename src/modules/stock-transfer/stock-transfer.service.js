const mongoose = require("mongoose");

const OpeningStock = require("../opening-stock/opening-stock.model");
const StockTransfer = require("./stock-transfer.model");
const Nail = require("../nails/nail.model");
const Item = require("../items/item.model");
const Consumable = require("../consumables/consumable.model");
const FinishedMaterialProductStock = require(
  "../finished-material-product-stock/finished-material-product-stock.model"
);

// ==========================================
// HELPERS
// ==========================================

const createError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const isValidId = (id) =>
  mongoose.Types.ObjectId.isValid(id);

const isNewItemCategory = (category) => {
  const name = String(category?.name || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");

  return name === "newitem";
};

const getCategory = async (categoryId, session) => {
  return mongoose
    .model("ItemCategory")
    .findById(categoryId)
    .select("name")
    .session(session);
};

const getStockFilter = ({
  location,
  itemType,
  category,
  referenceId,
}) => {
  const filter = {
    location,
    type: itemType,
    referenceId,
  };

  if (itemType === "item") {
    filter.category = category;
  }

  return filter;
};

const getStockRecords = async (transfer, session) => {
  const filter = {
    itemType: transfer.itemType,
    category: transfer.category,
    referenceId: transfer.referenceId,
  };

  // Execute sequentially because parallel operations on one
  // MongoDB transaction session are not supported.
  const sourceStock = await OpeningStock.findOne(
    getStockFilter({
      ...filter,
      location: transfer.fromLocation,
    })
  ).session(session);

  const destinationStock = await OpeningStock.findOne(
    getStockFilter({
      ...filter,
      location: transfer.toLocation,
    })
  ).session(session);

  if (!sourceStock) {
    throw createError("Source location stock not found", 404);
  }

  if (!destinationStock) {
    throw createError("Destination location stock not found", 404);
  }

  return { sourceStock, destinationStock };
};

// ==========================================
// VALIDATE TRANSFER TYPE
// ==========================================

const getTransferDetails = async (itemType, category, session) => {
  if (!["item", "nail", "consumable"].includes(itemType)) {
    throw createError("Invalid stock type");
  }

  if (itemType === "item") {
    if (!isValidId(category)) {
      throw createError("Valid item category is required");
    }

    const itemCategory = await getCategory(category, session);

    if (!itemCategory) {
      throw createError("Item category not found", 404);
    }

    return {
      isNewItem: isNewItemCategory(itemCategory),
    };
  }

  return { isNewItem: false };
};

// ==========================================
// NORMALIZE PIECES
// ==========================================

const normalizePieces = (pieces = []) => {
  if (!Array.isArray(pieces)) {
    throw createError("Pieces must be an array");
  }

  const map = new Map();

  for (const piece of pieces) {
    if (
      !isValidId(piece.pieceSizeId) ||
      !Number.isInteger(Number(piece.count)) ||
      Number(piece.count) <= 0
    ) {
      throw createError("Invalid piece details");
    }

    const id = String(piece.pieceSizeId);

    map.set(id, (map.get(id) || 0) + Number(piece.count));
  }

  return Array.from(map, ([pieceSizeId, count]) => ({
    pieceSizeId,
    count,
  }));
};

// ==========================================
// OPENING STOCK HISTORY HELPERS
// ==========================================

const createOpeningStockSnapshot = (stock) => ({
  quantity: Number(stock?.quantity || 0),
  currentStock: Number(stock?.currentStock || 0),
  unit: stock?.unit || null,
  cft: Number(stock?.cft || 0),
  cubicMeter: Number(stock?.cubicMeter || 0),
  pieces: (stock?.pieces || []).map((piece) => ({
    pieceSizeId: piece.pieceSizeId,
    width: piece.width,
    height: piece.height,
    inch: piece.inch,
    count: Number(piece.count || 0),
  })),
});

const recordOpeningStockTransferHistory = async ({
  stockId,
  movementType,
  movementDirection,
  quantity = 0,
  unit,
  pieces = [],
  beforeStock,
  referenceId,
  userId,
  transferDate,
  remarks,
  session,
}) => {
  const stock = await OpeningStock.findById(stockId).session(session);

  if (!stock) {
    throw createError("Opening stock not found while saving transfer history", 404);
  }

  stock.stockHistory.push({
    date: transferDate || new Date(),
    movementType,
    movementDirection,
    quantity: Number(quantity || 0),
    ...(unit && { unit }),
    pieces: (pieces || []).map((piece) => ({
      pieceSizeId: piece.pieceSizeId,
      count: Number(piece.count || 0),
    })),
    beforeStock,
    afterStock: createOpeningStockSnapshot(stock),
    referenceId,
    referenceType: "StockTransfer",
    updatedBy: userId,
    remark: remarks || "Stock transfer",
  });

  await stock.save({ session });
};

// ==========================================
// NORMAL STOCK UPDATE
// direction: -1 = decrease
// direction: +1 = increase
// ==========================================

const adjustNormalStock = async (stockId, quantity, direction, session) => {
  if (quantity <= 0) return;

  const filter = {
    _id: stockId,
  };

  if (direction === -1) {
    filter.currentStock = {
      $gte: quantity,
    };
  }

  const result = await OpeningStock.updateOne(
    filter,
    {
      $inc: {
        currentStock: direction * quantity,
      },
    },
    { session }
  );

  if (!result.modifiedCount) {
    throw createError(
      direction === -1
        ? "Insufficient stock"
        : "Normal stock update failed"
    );
  }
};

// ==========================================
// NEW ITEM PIECE STOCK UPDATE
// direction: -1 = decrease
// direction: +1 = increase
// ==========================================

const adjustPieceStock = async (stockId, pieces, direction, session) => {
  const changes = pieces.filter((piece) => piece.count > 0);

  if (!changes.length) return;

  const increment = {};
  const arrayFilters = [];
  const conditions = [];

  changes.forEach((piece, index) => {
    const key = `piece${index}`;

    increment[`pieces.$[${key}].count`] =
      direction * piece.count;

    arrayFilters.push({
      [`${key}.pieceSizeId`]: new mongoose.Types.ObjectId(
        piece.pieceSizeId
      ),
    });

    conditions.push({
      pieces: {
        $elemMatch: {
          pieceSizeId: new mongoose.Types.ObjectId(
            piece.pieceSizeId
          ),
          ...(direction === -1
            ? { count: { $gte: piece.count } }
            : {}),
        },
      },
    });
  });

  const result = await OpeningStock.updateOne(
    {
      _id: stockId,
      $and: conditions,
    },
    {
      $inc: increment,
    },
    {
      arrayFilters,
      session,
    }
  );

  if (!result.modifiedCount) {
    throw createError(
      direction === -1
        ? "Insufficient piece stock or piece size not found"
        : "Piece stock update failed"
    );
  }
};

// ==========================================
// MOVE NORMAL STOCK
// transferDirection:
// +1 = increase transfer quantity
// -1 = decrease transfer quantity
// ==========================================

const moveNormalStock = async (
  sourceStockId,
  destinationStockId,
  quantity,
  transferDirection,
  session
) => {
  const sourceDirection = -transferDirection;
  const destinationDirection = transferDirection;

  await adjustNormalStock(
    sourceStockId,
    quantity,
    sourceDirection,
    session
  );

  try {
    await adjustNormalStock(
      destinationStockId,
      quantity,
      destinationDirection,
      session
    );
  } catch (error) {
    // Restore source if destination update fails
    try {
      await adjustNormalStock(
        sourceStockId,
        quantity,
        -sourceDirection,
        session
      );
    } catch (rollbackError) {
      error.rollbackError = rollbackError;
    }

    throw error;
  }

  return {
    sourceStockId,
    destinationStockId,
    quantity,
    transferDirection,
  };
};

// ==========================================
// MOVE NEW ITEM PIECES
// ==========================================

const movePieceStock = async (
  sourceStockId,
  destinationStockId,
  piece,
  transferDirection,
  session
) => {
  const sourceDirection = -transferDirection;
  const destinationDirection = transferDirection;

  const pieceData = [
    {
      pieceSizeId: piece.pieceSizeId,
      count: piece.count,
    },
  ];

  await adjustPieceStock(
    sourceStockId,
    pieceData,
    sourceDirection,
    session
  );

  try {
    await adjustPieceStock(
      destinationStockId,
      pieceData,
      destinationDirection,
      session
    );
  } catch (error) {
    // Restore source if destination update fails
    try {
      await adjustPieceStock(
        sourceStockId,
        pieceData,
        -sourceDirection,
        session
      );
    } catch (rollbackError) {
      error.rollbackError = rollbackError;
    }

    throw error;
  }

  return {
    sourceStockId,
    destinationStockId,
    piece: pieceData[0],
    transferDirection,
  };
};

// ==========================================
// ROLLBACK MOVEMENTS
// ==========================================

const rollbackMovements = async (movements, isNewItem, session) => {
  const errors = [];

  for (const movement of [...movements].reverse()) {
    try {
      if (isNewItem) {
        await movePieceStock(
          movement.sourceStockId,
          movement.destinationStockId,
          movement.piece,
          -movement.transferDirection,
          session
        );
      } else {
        await moveNormalStock(
          movement.sourceStockId,
          movement.destinationStockId,
          movement.quantity,
          -movement.transferDirection,
          session
        );
      }
    } catch (error) {
      errors.push(error);
    }
  }

  if (errors.length) {
    const error = createError(
      "Stock rollback failed. Please verify both location stocks.",
      500
    );

    error.rollbackErrors = errors;
    throw error;
  }
};
// ==========================================
// FINISHED MATERIAL HELPERS
// ==========================================

const ALLOWED_FINISHED_MATERIAL_FIELDS = [
  "base",
  "top",
  "reaper",
  "otherreaper",
  "pallet",
  "box",
];

const normalizeFinishedMaterialValues = (values = {}) => {
  if (!values || typeof values !== "object" || Array.isArray(values)) {
    throw createError("Finished material values must be an object");
  }

  const normalized = {};

  for (const [field, rawAmount] of Object.entries(values)) {
    if (!ALLOWED_FINISHED_MATERIAL_FIELDS.includes(field)) {
      throw createError(`Invalid finished material field: ${field}`);
    }

    if (rawAmount === "" || rawAmount === null || rawAmount === undefined) {
      throw createError(`Invalid amount for ${field}`);
    }

    const amount = Number(rawAmount);

    if (!Number.isFinite(amount) || amount < 0) {
      throw createError(`Invalid amount for ${field}`);
    }

    normalized[field] = amount;
  }

  if (!Object.values(normalized).some((amount) => amount > 0)) {
    throw createError("At least one finished material value must be greater than 0");
  }

  return normalized;
};

const getFinishedMaterialValuesObject = (values) => {
  if (!values) return {};

  if (values instanceof Map || typeof values.entries === "function") {
    return Object.fromEntries(
      [...values.entries()].map(([field, amount]) => [field, Number(amount) || 0])
    );
  }

  return Object.fromEntries(
    Object.entries(values).map(([field, amount]) => [field, Number(amount) || 0])
  );
};

const createStockSnapshot = (values) => ({
  ...getFinishedMaterialValuesObject(values),
});

const recordFinishedMaterialTransferHistory = async ({
  stockId,
  movementType,
  movementDirection,
  values,
  beforeStock,
  referenceId,
  userId,
  transferDate,
  remarks,
  session,
}) => {
  const stock = await FinishedMaterialProductStock.findById(stockId).session(session);

  if (!stock) {
    throw createError("Finished material stock not found while saving history", 404);
  }

  const afterStock = createStockSnapshot(stock.values);

  stock.stockHistory.push({
    date: transferDate || new Date(),
    movementType,
    movementDirection,
    values,
    beforeStock,
    afterStock,
    referenceId,
    referenceType: "StockTransfer",
    updatedBy: userId,
    remark: remarks || "Stock transfer",
  });

  await stock.save({ session });
};

const getFinishedMaterialStockRecords = async (
  categoryId,
  productId,
  fromLocation,
  toLocation,
  session
) => {
  const sourceStock = await FinishedMaterialProductStock.findOne({
    categoryId,
    productId,
    locationId: fromLocation,
  }).session(session);

  const destinationStock = await FinishedMaterialProductStock.findOne({
    categoryId,
    productId,
    locationId: toLocation,
  }).session(session);

  if (!sourceStock) {
    throw createError("Source finished material stock not found", 404);
  }

  if (!destinationStock) {
    throw createError("Destination finished material stock not found", 404);
  }

  return { sourceStock, destinationStock };
};

// direction: -1 = decrease, +1 = increase
const adjustFinishedMaterialStock = async (
  stockId,
  field,
  amount,
  direction,
  session
) => {
  if (amount <= 0) return;

  const filter = { _id: stockId };

  if (direction === -1) {
    filter[`values.${field}`] = { $gte: amount };
  }

  const result = await FinishedMaterialProductStock.updateOne(
    filter,
    {
      $inc: {
        [`values.${field}`]: direction * amount,
      },
    },
    { session }
  );

  if (!result.modifiedCount) {
    throw createError(
      direction === -1
        ? `Insufficient finished material ${field} stock`
        : `Failed to update finished material ${field} stock`
    );
  }
};

const moveFinishedMaterialStock = async (
  sourceStockId,
  destinationStockId,
  field,
  amount,
  transferDirection,
  session
) => {
  if (amount <= 0) return;

  const sourceDirection = -transferDirection;
  const destinationDirection = transferDirection;

  await adjustFinishedMaterialStock(
    sourceStockId,
    field,
    amount,
    sourceDirection,
    session
  );

  await adjustFinishedMaterialStock(
    destinationStockId,
    field,
    amount,
    destinationDirection,
    session
  );
};

const normalizeTransferDate = (transferDate) => {
  if (transferDate === undefined || transferDate === null || transferDate === "") {
    return undefined;
  }

  const parsedDate = new Date(transferDate);

  if (Number.isNaN(parsedDate.getTime())) {
    throw createError("Invalid transfer date");
  }

  return parsedDate;
};

const createFinishedMaterialTransfers = async (data, userId, session) => {
  const {
    fromLocation,
    toLocation,
    categoryId,
    products,
    transferDate,
    remarks,
  } = data;

  if (!isValidId(categoryId)) {
    throw createError("Valid finished material category is required");
  }

  if (!Array.isArray(products) || products.length === 0) {
    throw createError("At least one finished material product is required");
  }

  const productIds = products.map((product) => String(product.productId));

  if (new Set(productIds).size !== productIds.length) {
    throw createError("Duplicate finished material products are not allowed");
  }

  const transferGroupId = new mongoose.Types.ObjectId();
  const createdTransfers = [];
  const parsedTransferDate = normalizeTransferDate(transferDate);

  for (const product of products) {
    if (!isValidId(product.productId)) {
      throw createError("Invalid finished material product ID");
    }

    const values = normalizeFinishedMaterialValues(product.values);

    const { sourceStock, destinationStock } =
      await getFinishedMaterialStockRecords(
        categoryId,
        product.productId,
        fromLocation,
        toLocation,
        session
      );

    const sourceValues = getFinishedMaterialValuesObject(sourceStock.values);
    const sourceBeforeStock = createStockSnapshot(sourceStock.values);
    const destinationBeforeStock = createStockSnapshot(destinationStock.values);

    for (const [field, amount] of Object.entries(values)) {
      const available = Number(sourceValues[field]) || 0;

      if (available < amount) {
        throw createError(
          `Insufficient source ${field} stock. Available: ${available}, Requested: ${amount}`
        );
      }
    }

    for (const [field, amount] of Object.entries(values)) {
      await moveFinishedMaterialStock(
        sourceStock._id,
        destinationStock._id,
        field,
        amount,
        1,
        session
      );
    }

    const transfer = new StockTransfer({
      transferGroupId,
      fromLocation,
      toLocation,
      itemType: "finished_material",
      categoryId,
      productId: product.productId,
      values,
      ...(parsedTransferDate && { transferDate: parsedTransferDate }),
      transferredBy: userId,
      remarks: remarks || "",
    });

    await transfer.save({ session });

    await recordFinishedMaterialTransferHistory({
      stockId: sourceStock._id,
      movementType: "TRANSFER_OUT",
      movementDirection: "REMOVE",
      values,
      beforeStock: sourceBeforeStock,
      referenceId: transfer._id,
      userId,
      transferDate: parsedTransferDate,
      remarks: remarks || `Transfer out - ${transfer._id}`,
      session,
    });

    await recordFinishedMaterialTransferHistory({
      stockId: destinationStock._id,
      movementType: "TRANSFER_IN",
      movementDirection: "ADD",
      values,
      beforeStock: destinationBeforeStock,
      referenceId: transfer._id,
      userId,
      transferDate: parsedTransferDate,
      remarks: remarks || `Transfer in - ${transfer._id}`,
      session,
    });

    createdTransfers.push(transfer);
  }

  return createdTransfers;
};

const updateFinishedMaterialTransfer = async (transfer, data, session, userId) => {
  if (
    data.categoryId &&
    String(data.categoryId) !== String(transfer.categoryId)
  ) {
    throw createError("Changing finished material category is not allowed");
  }

  if (
    data.productId &&
    String(data.productId) !== String(transfer.productId)
  ) {
    throw createError("Changing finished material product is not allowed");
  }

  const oldValues = getFinishedMaterialValuesObject(transfer.values);
  const newValues =
    data.values !== undefined
      ? normalizeFinishedMaterialValues({ ...oldValues, ...data.values })
      : oldValues;

  const { sourceStock, destinationStock } =
    await getFinishedMaterialStockRecords(
      transfer.categoryId,
      transfer.productId,
      transfer.fromLocation,
      transfer.toLocation,
      session
    );

  const sourceBeforeStock = createStockSnapshot(sourceStock.values);
  const destinationBeforeStock = createStockSnapshot(destinationStock.values);
  const increasedTransferValues = {};
  const decreasedTransferValues = {};

  const allFields = new Set([
    ...Object.keys(oldValues),
    ...Object.keys(newValues),
  ]);

  for (const field of allFields) {
    const oldAmount = Number(oldValues[field]) || 0;
    const newAmount = Number(newValues[field]) || 0;
    const difference = newAmount - oldAmount;

    if (difference === 0) continue;

    await moveFinishedMaterialStock(
      sourceStock._id,
      destinationStock._id,
      field,
      Math.abs(difference),
      difference > 0 ? 1 : -1,
      session
    );

    if (difference > 0) {
      increasedTransferValues[field] = difference;
    } else {
      decreasedTransferValues[field] = Math.abs(difference);
    }
  }

  transfer.values = newValues;

  if (data.transferDate !== undefined) {
    const parsedTransferDate = normalizeTransferDate(data.transferDate);
    if (!parsedTransferDate) {
      throw createError("Valid transfer date is required");
    }
    transfer.transferDate = parsedTransferDate;
  }

  if (data.remarks !== undefined) {
    transfer.remarks = data.remarks;
  }

  await transfer.save({ session });

  const transferDateForHistory = transfer.transferDate || new Date();

  if (Object.keys(increasedTransferValues).length > 0) {
    // Transfer quantity increased: source REMOVE, destination ADD.
    await recordFinishedMaterialTransferHistory({
      stockId: sourceStock._id,
      movementType: "TRANSFER_OUT",
      movementDirection: "REMOVE",
      values: increasedTransferValues,
      beforeStock: sourceBeforeStock,
      referenceId: transfer._id,
      userId,
      transferDate: transferDateForHistory,
      remarks: data.remarks || `Transfer increased - ${transfer._id}`,
      session,
    });

    await recordFinishedMaterialTransferHistory({
      stockId: destinationStock._id,
      movementType: "TRANSFER_IN",
      movementDirection: "ADD",
      values: increasedTransferValues,
      beforeStock: destinationBeforeStock,
      referenceId: transfer._id,
      userId,
      transferDate: transferDateForHistory,
      remarks: data.remarks || `Transfer increased - ${transfer._id}`,
      session,
    });
  }

  if (Object.keys(decreasedTransferValues).length > 0) {
    // Transfer quantity decreased: source ADD, destination REMOVE.
    await recordFinishedMaterialTransferHistory({
      stockId: sourceStock._id,
      movementType: "TRANSFER_OUT",
      movementDirection: "ADD",
      values: decreasedTransferValues,
      beforeStock: sourceBeforeStock,
      referenceId: transfer._id,
      userId,
      transferDate: transferDateForHistory,
      remarks: data.remarks || `Transfer reduced - ${transfer._id}`,
      session,
    });

    await recordFinishedMaterialTransferHistory({
      stockId: destinationStock._id,
      movementType: "TRANSFER_IN",
      movementDirection: "REMOVE",
      values: decreasedTransferValues,
      beforeStock: destinationBeforeStock,
      referenceId: transfer._id,
      userId,
      transferDate: transferDateForHistory,
      remarks: data.remarks || `Transfer reduced - ${transfer._id}`,
      session,
    });
  }

  return transfer;
};

// ==========================================
// CREATE STOCK TRANSFER
// ==========================================

const createStockTransfer = async (data, userId) => {
  const session = await mongoose.startSession();
  let createdTransfer;

  try {
    await session.withTransaction(async () => {
      const {
        fromLocation,
        toLocation,
        itemType,
        category,
        referenceId,
        quantity,
        unit,
        pieces,
        transferDate,
        remarks,
      } = data;

      if (
        !isValidId(fromLocation) ||
        !isValidId(toLocation) ||
        !isValidId(userId)
      ) {
        throw createError("Invalid location or user ID");
      }

      if (String(fromLocation) === String(toLocation)) {
        throw createError("From and To locations cannot be same");
      }

      // Finished Material does not use referenceId.
      if (itemType === "finished_material") {
        createdTransfer = await createFinishedMaterialTransfers(
          data,
          userId,
          session
        );
        return;
      }

      if (!isValidId(referenceId)) {
        throw createError("Invalid reference ID");
      }

      const { isNewItem } = await getTransferDetails(
        itemType,
        category,
        session
      );

      const referenceModel = {
        nail: "Nail",
        item: "Item",
        consumable: "Consumable",
      }[itemType];

      if (!referenceModel) {
        throw createError("Invalid reference model");
      }

      const transferData = {
        fromLocation,
        toLocation,
        itemType,
        ...(itemType === "item" && { category }),
        referenceId,
        referenceModel,
      };

      const { sourceStock, destinationStock } =
        await getStockRecords(transferData, session);

      const sourceBeforeStock = createOpeningStockSnapshot(sourceStock);
      const destinationBeforeStock = createOpeningStockSnapshot(destinationStock);

      let transferQuantity;
      let normalizedPieces = [];

      if (isNewItem) {
        normalizedPieces = normalizePieces(pieces);

        if (!normalizedPieces.length) {
          throw createError("Piece details are required");
        }

        for (const piece of normalizedPieces) {
          const sourcePiece = sourceStock.pieces.find(
            (p) => String(p.pieceSizeId) === piece.pieceSizeId
          );

          const destinationPiece = destinationStock.pieces.find(
            (p) => String(p.pieceSizeId) === piece.pieceSizeId
          );

          if (!sourcePiece || sourcePiece.count < piece.count) {
            throw createError("Insufficient source piece stock");
          }

          if (!destinationPiece) {
            throw createError("Destination piece size not found");
          }
        }
      } else {
        transferQuantity = Number(quantity);

        if (!Number.isFinite(transferQuantity) || transferQuantity <= 0) {
          throw createError("Valid transfer quantity is required");
        }

        if (!["kg", "g", "pcs", "roll", "pkt"].includes(unit)) {
          throw createError("Valid stock unit is required");
        }

        if (Number(sourceStock.currentStock || 0) < transferQuantity) {
          throw createError("Insufficient source stock");
        }
      }

      const movements = [];

      try {
        if (isNewItem) {
          for (const piece of normalizedPieces) {
            const movement = await movePieceStock(
              sourceStock._id,
              destinationStock._id,
              piece,
              1,
              session
            );
            movements.push(movement);
          }
        } else {
          const movement = await moveNormalStock(
            sourceStock._id,
            destinationStock._id,
            transferQuantity,
            1,
            session
          );
          movements.push(movement);
        }

        const parsedTransferDate = normalizeTransferDate(transferDate);

        const transfer = new StockTransfer({
          ...transferData,
          ...(isNewItem
            ? { pieces: normalizedPieces }
            : { quantity: transferQuantity, unit }),
          ...(parsedTransferDate && { transferDate: parsedTransferDate }),
          transferredBy: userId,
          remarks: remarks || "",
        });

        await transfer.save({ session });

        const historyDate = parsedTransferDate || new Date();
        if (isNewItem) {
          await recordOpeningStockTransferHistory({
            stockId: sourceStock._id,
            movementType: "TRANSFER_OUT",
            movementDirection: "REMOVE",
            pieces: normalizedPieces,
            beforeStock: sourceBeforeStock,
            referenceId: transfer._id,
            userId,
            transferDate: historyDate,
            remarks: remarks || `Transfer out - ${transfer._id}`,
            session,
          });
          await recordOpeningStockTransferHistory({
            stockId: destinationStock._id,
            movementType: "TRANSFER_IN",
            movementDirection: "ADD",
            pieces: normalizedPieces,
            beforeStock: destinationBeforeStock,
            referenceId: transfer._id,
            userId,
            transferDate: historyDate,
            remarks: remarks || `Transfer in - ${transfer._id}`,
            session,
          });
        } else {
          await recordOpeningStockTransferHistory({
            stockId: sourceStock._id,
            movementType: "TRANSFER_OUT",
            movementDirection: "REMOVE",
            quantity: transferQuantity,
            unit,
            beforeStock: sourceBeforeStock,
            referenceId: transfer._id,
            userId,
            transferDate: historyDate,
            remarks: remarks || `Transfer out - ${transfer._id}`,
            session,
          });
          await recordOpeningStockTransferHistory({
            stockId: destinationStock._id,
            movementType: "TRANSFER_IN",
            movementDirection: "ADD",
            quantity: transferQuantity,
            unit,
            beforeStock: destinationBeforeStock,
            referenceId: transfer._id,
            userId,
            transferDate: historyDate,
            remarks: remarks || `Transfer in - ${transfer._id}`,
            session,
          });
        }

        createdTransfer = transfer;
      } catch (error) {
        try {
          await rollbackMovements(movements, isNewItem, session);
        } catch (rollbackError) {
          error.rollbackError = rollbackError;
        }
        throw error;
      }
    });

    return createdTransfer;
  } finally {
    await session.endSession();
  }
};

// ==========================================
// GET ALL STOCK TRANSFERS
// ==========================================

const getAllStockTransfers = async (filters = {}) => {
  const query = {};

  // From Location Filter
  if (filters.fromLocation) {
    if (!isValidId(filters.fromLocation)) {
      throw createError("Invalid from location ID");
    }

    query.fromLocation = filters.fromLocation;
  }

  // To Location Filter
  if (filters.toLocation) {
    if (!isValidId(filters.toLocation)) {
      throw createError("Invalid to location ID");
    }

    query.toLocation = filters.toLocation;
  }

  // Item Type Filter
  if (filters.itemType) {
    if (!["item", "nail", "consumable", "finished_material"].includes(filters.itemType)) {
      throw createError("Invalid stock type");
    }

    query.itemType = filters.itemType;
  }

  // Reference ID Filter
  if (filters.referenceId) {
    if (!isValidId(filters.referenceId)) {
      throw createError("Invalid reference ID");
    }

    query.referenceId = filters.referenceId;
  }

  if (filters.categoryId) {
    if (!isValidId(filters.categoryId)) {
      throw createError("Invalid finished material category ID");
    }
    query.categoryId = filters.categoryId;
  }

  if (filters.productId) {
    if (!isValidId(filters.productId)) {
      throw createError("Invalid finished material product ID");
    }
    query.productId = filters.productId;
  }

  // Date Filter
  if (filters.startDate || filters.endDate) {
    query.transferDate = {};

    if (filters.startDate) {
      const startDate = new Date(filters.startDate);

      if (Number.isNaN(startDate.getTime())) {
        throw createError("Invalid start date");
      }

      query.transferDate.$gte = startDate;
    }

    if (filters.endDate) {
      const endDate = new Date(filters.endDate);

      if (Number.isNaN(endDate.getTime())) {
        throw createError("Invalid end date");
      }

      endDate.setHours(23, 59, 59, 999);
      query.transferDate.$lte = endDate;
    }
  }

  // Fetch Stock Transfers
  const transfers = await StockTransfer.find(query)
    .populate("fromLocation", "name")
    .populate("toLocation", "name")
    .populate("category", "name")
    .populate("categoryId", "name")
    .populate("productId", "name categoryId")
    .populate("transferredBy", "name email")
    .sort({
      transferDate: -1,
      createdAt: -1,
    })
    .lean();

  // Resolve referenceId based on itemType
  const formattedTransfers = await Promise.all(
    transfers.map(async (transfer) => {
      let Model;

      switch (transfer.itemType) {
        case "nail":
          Model = Nail;
          break;

        case "consumable":
          Model = Consumable;
          break;

        case "item":
          Model = Item;
          break;

        case "finished_material":
          return {
            ...transfer,
            itemName: transfer.productId?.name || "-",
          };

        default:
          return {
            ...transfer,
            itemName: "-",
          };
      }

      const reference = await Model.findById(transfer.referenceId)
        .select("name")
        .lean();

      return {
        ...transfer,
        referenceId: reference || transfer.referenceId,
        itemName: reference?.name || "-",
      };
    })
  );

  return formattedTransfers;
};
// ==========================================
// GET STOCK TRANSFERS BY LOCATION
// ==========================================

const getStockTransfersByLocation = async (
  locationId,
  filters = {}
) => {
  if (!isValidId(locationId)) {
    throw createError("Invalid location ID");
  }

  const query = {
    $or: [
      { fromLocation: locationId },
      { toLocation: locationId },
    ],
  };

  if (filters.itemType) {
    if (!["item", "nail", "consumable", "finished_material"].includes(filters.itemType)) {
      throw createError("Invalid stock type");
    }

    query.itemType = filters.itemType;
  }

  if (filters.categoryId) {
    if (!isValidId(filters.categoryId)) {
      throw createError("Invalid finished material category ID");
    }
    query.categoryId = filters.categoryId;
  }

  if (filters.productId) {
    if (!isValidId(filters.productId)) {
      throw createError("Invalid finished material product ID");
    }
    query.productId = filters.productId;
  }

  if (filters.startDate || filters.endDate) {
    query.transferDate = {};

    if (filters.startDate) {
      const startDate = new Date(filters.startDate);

      if (Number.isNaN(startDate.getTime())) {
        throw createError("Invalid start date");
      }

      query.transferDate.$gte = startDate;
    }

    if (filters.endDate) {
      const endDate = new Date(filters.endDate);

      if (Number.isNaN(endDate.getTime())) {
        throw createError("Invalid end date");
      }

      endDate.setHours(23, 59, 59, 999);
      query.transferDate.$lte = endDate;
    }
  }

  const transfers = await StockTransfer.find(query)
    .populate("fromLocation", "name")
    .populate("toLocation", "name")
    .populate("category", "name")
    .populate("categoryId", "name")
    .populate("productId", "name categoryId")
    .populate("transferredBy", "name email")
    .sort({
      transferDate: -1,
      createdAt: -1,
    })
    .lean();

  return transfers.map((transfer) => ({
    ...transfer,

    movementType:
      String(transfer.fromLocation?._id) === String(locationId)
        ? "transfer_out"
        : "transfer_in",
  }));
};

// ==========================================
// UPDATE STOCK TRANSFER
// ==========================================

const updateStockTransfer = async (id, data, userId) => {
  const session = await mongoose.startSession();
  let updatedTransfer;

  try {
    await session.withTransaction(async () => {
  if (!isValidId(id)) {
    throw createError("Invalid transfer ID");
  }

  if (!isValidId(userId)) {
    throw createError("Invalid user ID");
  }

  const transfer = await StockTransfer.findById(id).session(session);

  if (!transfer) {
    throw createError("Stock transfer not found", 404);
  }

  // Finished Material update uses field-wise stock differences.
  if (transfer.itemType === "finished_material") {
    updatedTransfer = await updateFinishedMaterialTransfer(
      transfer,
      data,
      session,
      userId
    );
    return;
  }

  // ------------------------------------------
  // REFERENCE MODEL
  // ------------------------------------------

  if (!transfer.referenceModel) {
    transfer.referenceModel = {
      nail: "Nail",
      item: "Item",
      consumable: "Consumable",
    }[transfer.itemType];
  }

  if (!transfer.referenceModel) {
    throw createError("Invalid reference model");
  }

  // ------------------------------------------
  // VALIDATE TRANSFER TYPE
  // ------------------------------------------

  const { isNewItem } = await getTransferDetails(
    transfer.itemType,
    transfer.category,
    session
  );

  const { sourceStock, destinationStock } =
    await getStockRecords(transfer, session);

  const sourceBeforeStock = createOpeningStockSnapshot(sourceStock);
  const destinationBeforeStock = createOpeningStockSnapshot(destinationStock);

  let oldQuantity = 0;
  let newQuantity = 0;

  let oldPieces = [];
  let newPieces = [];

  // ------------------------------------------
  // NEW ITEM UPDATE
  // ------------------------------------------

  if (isNewItem) {
    oldPieces = normalizePieces(transfer.pieces);

    newPieces =
      data.pieces !== undefined
        ? normalizePieces(data.pieces)
        : oldPieces;

    if (!newPieces.length) {
      throw createError("Piece details are required");
    }
  } else {
    // ------------------------------------------
    // NORMAL STOCK UPDATE
    // ------------------------------------------

    oldQuantity = Number(transfer.quantity);

    newQuantity =
      data.quantity !== undefined
        ? Number(data.quantity)
        : oldQuantity;

    if (
      !Number.isFinite(newQuantity) ||
      newQuantity <= 0
    ) {
      throw createError("Valid transfer quantity is required");
    }

    if (
      data.unit !== undefined &&
      data.unit !== transfer.unit
    ) {
      throw createError("Changing stock unit is not allowed");
    }
  }

  // ------------------------------------------
  // CALCULATE PIECE DIFFERENCES
  // ------------------------------------------

  const pieceChanges = [];

  if (isNewItem) {
    const oldMap = new Map(
      oldPieces.map((p) => [p.pieceSizeId, p.count])
    );

    const newMap = new Map(
      newPieces.map((p) => [p.pieceSizeId, p.count])
    );

    const allPieceIds = new Set([
      ...oldMap.keys(),
      ...newMap.keys(),
    ]);

    for (const pieceSizeId of allPieceIds) {
      const oldCount = oldMap.get(pieceSizeId) || 0;
      const newCount = newMap.get(pieceSizeId) || 0;

      const difference = newCount - oldCount;

      if (difference !== 0) {
        pieceChanges.push({
          pieceSizeId,
          count: Math.abs(difference),

          // +1 = transfer increased
          // -1 = transfer decreased
          transferDirection: difference > 0 ? 1 : -1,
        });
      }
    }

    // Validate destination piece sizes
    for (const piece of newPieces) {
      const destinationPiece = destinationStock.pieces.find(
        (p) =>
          String(p.pieceSizeId) === piece.pieceSizeId
      );

      const sourcePiece = sourceStock.pieces.find(
        (p) =>
          String(p.pieceSizeId) === piece.pieceSizeId
      );

      if (!destinationPiece || !sourcePiece) {
        throw createError(
          "Piece size not found in both locations"
        );
      }
    }
  } else {
    const difference = newQuantity - oldQuantity;

    // When reducing transfer quantity,
    // destination must have enough stock to return.
    if (
      difference < 0 &&
      Number(destinationStock.currentStock || 0) <
        Math.abs(difference)
    ) {
      throw createError(
        "Destination does not have enough stock for this update"
      );
    }
  }

  // ------------------------------------------
  // APPLY STOCK CHANGES
  // ------------------------------------------

  const movements = [];

  try {
    if (isNewItem) {
      for (const change of pieceChanges) {
        const movement = await movePieceStock(
          sourceStock._id,
          destinationStock._id,
          {
            pieceSizeId: change.pieceSizeId,
            count: change.count,
          },
          change.transferDirection,
          session
        );

        movements.push(movement);
      }

      transfer.pieces = newPieces;
    } else {
      const difference = newQuantity - oldQuantity;

      if (difference !== 0) {
        const movement = await moveNormalStock(
          sourceStock._id,
          destinationStock._id,
          Math.abs(difference),
          difference > 0 ? 1 : -1,
          session
        );

        movements.push(movement);
      }

      transfer.quantity = newQuantity;
    }

    // Update transfer date
    if (data.transferDate !== undefined) {
      const parsedTransferDate = normalizeTransferDate(data.transferDate);
      if (!parsedTransferDate) {
        throw createError("Valid transfer date is required");
      }
      transfer.transferDate = parsedTransferDate;
    }

    // Update remarks
    if (data.remarks !== undefined) {
      transfer.remarks = data.remarks;
    }

    // Save transfer
    await transfer.save({ session });

    const historyDate = transfer.transferDate || new Date();
    if (isNewItem) {
      const increasedPieces = pieceChanges
        .filter((change) => change.transferDirection > 0)
        .map((change) => ({
          pieceSizeId: change.pieceSizeId,
          count: change.count,
        }));
      const decreasedPieces = pieceChanges
        .filter((change) => change.transferDirection < 0)
        .map((change) => ({
          pieceSizeId: change.pieceSizeId,
          count: change.count,
        }));

      if (increasedPieces.length) {
        await recordOpeningStockTransferHistory({
          stockId: sourceStock._id,
          movementType: "TRANSFER_OUT",
          movementDirection: "REMOVE",
          pieces: increasedPieces,
          beforeStock: sourceBeforeStock,
          referenceId: transfer._id,
          userId,
          transferDate: historyDate,
          remarks: data.remarks || `Transfer increased - ${transfer._id}`,
          session,
        });
        await recordOpeningStockTransferHistory({
          stockId: destinationStock._id,
          movementType: "TRANSFER_IN",
          movementDirection: "ADD",
          pieces: increasedPieces,
          beforeStock: destinationBeforeStock,
          referenceId: transfer._id,
          userId,
          transferDate: historyDate,
          remarks: data.remarks || `Transfer increased - ${transfer._id}`,
          session,
        });
      }

      if (decreasedPieces.length) {
        await recordOpeningStockTransferHistory({
          stockId: sourceStock._id,
          movementType: "TRANSFER_OUT",
          movementDirection: "ADD",
          pieces: decreasedPieces,
          beforeStock: sourceBeforeStock,
          referenceId: transfer._id,
          userId,
          transferDate: historyDate,
          remarks: data.remarks || `Transfer reduced - ${transfer._id}`,
          session,
        });
        await recordOpeningStockTransferHistory({
          stockId: destinationStock._id,
          movementType: "TRANSFER_IN",
          movementDirection: "REMOVE",
          pieces: decreasedPieces,
          beforeStock: destinationBeforeStock,
          referenceId: transfer._id,
          userId,
          transferDate: historyDate,
          remarks: data.remarks || `Transfer reduced - ${transfer._id}`,
          session,
        });
      }
    } else {
      const difference = newQuantity - oldQuantity;
      if (difference !== 0) {
        const quantity = Math.abs(difference);
        const sourceDirection = difference > 0 ? "REMOVE" : "ADD";
        const destinationDirection = difference > 0 ? "ADD" : "REMOVE";

        await recordOpeningStockTransferHistory({
          stockId: sourceStock._id,
          movementType: "TRANSFER_OUT",
          movementDirection: sourceDirection,
          quantity,
          unit: transfer.unit,
          beforeStock: sourceBeforeStock,
          referenceId: transfer._id,
          userId,
          transferDate: historyDate,
          remarks: data.remarks || `Transfer updated - ${transfer._id}`,
          session,
        });
        await recordOpeningStockTransferHistory({
          stockId: destinationStock._id,
          movementType: "TRANSFER_IN",
          movementDirection: destinationDirection,
          quantity,
          unit: transfer.unit,
          beforeStock: destinationBeforeStock,
          referenceId: transfer._id,
          userId,
          transferDate: historyDate,
          remarks: data.remarks || `Transfer updated - ${transfer._id}`,
          session,
        });
      }
    }

    updatedTransfer = transfer;
  } catch (error) {
    // Rollback stock movements if save/update fails
    try {
      await rollbackMovements(movements, isNewItem, session);
    } catch (rollbackError) {
      error.rollbackError = rollbackError;
    }

    throw error;
  }
    });

    return updatedTransfer;
  } finally {
    await session.endSession();
  }
};

// ==========================================
// EXPORTS
// ==========================================

module.exports = {
  createStockTransfer,
  getAllStockTransfers,
  getStockTransfersByLocation,
  updateStockTransfer,
};