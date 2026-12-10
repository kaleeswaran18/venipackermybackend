
const {
  getPendingPurchases,
  previewBulkPayment,
  createBulkPayment,
  getAllBulkPayments,
  getBulkPaymentById,
  updateBulkPayment,
} = require("./PurchaseBulkPayment.service");

// ==========================================
// GET PENDING PURCHASES BY SUPPLIER
// ==========================================

const getPendingPurchasesController = async (req, res) => {
  try {
    const { supplierName } = req.params;

    const purchases = await getPendingPurchases(supplierName);

    return res.status(200).json({
      success: true,
      message: "Pending purchases fetched successfully",
      data: purchases,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};

// ==========================================
// PREVIEW BULK PAYMENT FIFO
// ==========================================

const previewBulkPaymentController = async (req, res) => {
  try {
    const { supplierName, amount } = req.body;

    const preview = await previewBulkPayment(
      supplierName,
      amount
    );

    return res.status(200).json({
      success: true,
      message: "Bulk payment preview generated successfully",
      data: preview,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};

// ==========================================
// CREATE BULK PAYMENT
// ==========================================

const createBulkPaymentController = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id || null;

    const bulkPayment = await createBulkPayment(
      req.body,
      userId
    );

    return res.status(201).json({
      success: true,
      message: "Bulk payment created successfully",
      data: bulkPayment,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};

// ==========================================
// GET ALL BULK PAYMENTS
// ==========================================

const getAllBulkPaymentsController = async (req, res) => {
  try {
    const bulkPayments = await getAllBulkPayments();

    return res.status(200).json({
      success: true,
      message: "Bulk payment history fetched successfully",
      data: bulkPayments,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// ==========================================
// GET BULK PAYMENT BY ID
// ==========================================

const getBulkPaymentByIdController = async (req, res) => {
  try {
    const { id } = req.params;

    const bulkPayment = await getBulkPaymentById(id);

    return res.status(200).json({
      success: true,
      message: "Bulk payment fetched successfully",
      data: bulkPayment,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};

// ==========================================
// UPDATE BULK PAYMENT
// ==========================================

const updateBulkPaymentController = async (req, res) => {
  try {
    const { id } = req.params;

    const userId = req.user?._id || req.user?.id || null;

    const bulkPayment = await updateBulkPayment(
      id,
      req.body,
      userId
    );

    return res.status(200).json({
      success: true,
      message: "Bulk payment updated successfully",
      data: bulkPayment,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};

// ==========================================
// EXPORTS
// ==========================================

module.exports = {
  getPendingPurchasesController,
  previewBulkPaymentController,
  createBulkPaymentController,
  getAllBulkPaymentsController,
  getBulkPaymentByIdController,
  updateBulkPaymentController,
};
