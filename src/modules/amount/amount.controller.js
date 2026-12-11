const amountService = require("./amount.service");

// =========================
// CREATE AMOUNT
// =========================

const createAmount = async (req, res, next) => {
  try {
    const amount = await amountService.createAmount(
      req.body
    );

    res.status(201).json({
      success: true,
      message: "Amount created successfully",
      data: amount,
    });
  } catch (error) {
    next(error);
  }
};

// =========================
// GET ALL AMOUNTS
// =========================

const getAllAmounts = async (req, res, next) => {
  try {
    const amounts =
      await amountService.getAllAmounts();

    res.status(200).json({
      success: true,
      message: "Amounts fetched successfully",
      data: amounts,
    });
  } catch (error) {
    next(error);
  }
};

// =========================
// GET AMOUNT BY ID
// =========================

const getAmountById = async (req, res, next) => {
  try {
    const amount =
      await amountService.getAmountById(
        req.params.id
      );

    res.status(200).json({
      success: true,
      message: "Amount fetched successfully",
      data: amount,
    });
  } catch (error) {
    next(error);
  }
};

// =========================
// UPDATE AMOUNT
// =========================

const updateAmount = async (req, res, next) => {
  try {
    const changedBy =
      req.user?._id || req.user?.id || null;

    const amount =
      await amountService.updateAmount(
        req.params.id,
        req.body,
        changedBy
      );

    res.status(200).json({
      success: true,
      message: "Amount updated successfully",
      data: amount,
    });
  } catch (error) {
    next(error);
  }
};

// =========================
// DELETE AMOUNT
// =========================

const deleteAmount = async (req, res, next) => {
  try {
    const result =
      await amountService.deleteAmount(
        req.params.id
      );

    res.status(200).json({
      success: true,
      message: result.message,
      data: {
        id: result.id,
      },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createAmount,
  getAllAmounts,
  getAmountById,
  updateAmount,
  deleteAmount,
};