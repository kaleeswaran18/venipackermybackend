
const nailPackingService = require("./nail-packing.service");

// ==========================================
// CREATE NAIL PACKING
// POST /api/nail-packing
// ==========================================

const createNailPacking = async (req, res, next) => {
  try {
    const result = await nailPackingService.createNailPacking(
      req.body
    );

    res.status(201).json({
      success: true,
      message: "Nail packing created successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// GET ALL NAIL PACKING
// GET /api/nail-packing
// ==========================================

const getAllNailPacking = async (req, res, next) => {
  try {
    const result = await nailPackingService.getAllNailPacking();

    res.status(200).json({
      success: true,
      message: "Nail packing records fetched successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// GET NAIL PACKING DETAILS BY ID
// GET /api/nail-packing/:id
// ==========================================

const getNailPackingById = async (req, res, next) => {
  try {
    const result = await nailPackingService.getNailPackingById(
      req.params.id
    );

    res.status(200).json({
      success: true,
      message: "Nail packing details fetched successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// UPDATE NAIL PACKING BY ID
// PUT /api/nail-packing/:id
// ==========================================

const updateNailPackingById = async (req, res, next) => {
  try {
    const result = await nailPackingService.updateNailPackingById(
      req.params.id,
      req.body
    );

    res.status(200).json({
      success: true,
      message: "Nail packing updated successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createNailPacking,
  getAllNailPacking,
  getNailPackingById,
  updateNailPackingById,
};
