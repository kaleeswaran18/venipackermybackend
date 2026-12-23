
const stockTransferService = require("./stock-transfer.service");

// ==========================================
// CREATE STOCK TRANSFER
// ==========================================
const createStockTransfer = async (req, res, next) => {
  try {
    const userId = req.user?.userId || req.user?._id;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Authenticated user ID not found",
      });
    }

    const transfer = await stockTransferService.createStockTransfer(
      req.body,
      userId
    );

    const isMultiple = Array.isArray(transfer);

    return res.status(201).json({
      success: true,
      message: "Stock transfer completed successfully",
      count: isMultiple ? transfer.length : 1,
      data: transfer,
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// GET ALL STOCK TRANSFERS
// ==========================================
const getAllStockTransfers = async (req, res, next) => {
  try {
    const transfers =
      await stockTransferService.getAllStockTransfers(req.query);

    return res.status(200).json({
      success: true,
      message: "Stock transfers fetched successfully",
      count: transfers.length,
      data: transfers,
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// GET TRANSFERS BY LOCATION
// ==========================================
const getStockTransfersByLocation = async (req, res, next) => {
  try {
    const { locationId } = req.params;

    const transfers =
      await stockTransferService.getStockTransfersByLocation(
        locationId,
        req.query
      );

    return res.status(200).json({
      success: true,
      message: "Location stock transfers fetched successfully",
      count: transfers.length,
      data: transfers,
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// UPDATE STOCK TRANSFER
// ==========================================
const updateStockTransfer = async (req, res, next) => {
  try {
    const { id } = req.params;

    const userId = req.user?.userId || req.user?._id;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Authenticated user ID not found",
      });
    }

    const transfer = await stockTransferService.updateStockTransfer(
      id,
      req.body,
      userId
    );

    return res.status(200).json({
      success: true,
      message: "Stock transfer updated successfully",
      data: transfer,
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// EXPORT
// ==========================================
module.exports = {
  createStockTransfer,
  getAllStockTransfers,
  getStockTransfersByLocation,
  updateStockTransfer,
};
