const supplierService = require("./supplier.service");

// CREATE SUPPLIER
const createSupplier = async (req, res, next) => {
  try {
    const supplier = await supplierService.createSupplier(req.body);

    res.status(201).json({
      success: true,
      message: "Supplier created successfully",
      data: supplier,
    });
  } catch (error) {
    next(error);
  }
};

// GET ALL SUPPLIERS
const getAllSuppliers = async (req, res, next) => {
  try {
    const suppliers = await supplierService.getAllSuppliers();

    res.status(200).json({
      success: true,
      message: "Suppliers fetched successfully",
      data: suppliers,
    });
  } catch (error) {
    next(error);
  }
};

// GET SUPPLIER BY ID
const getSupplierById = async (req, res, next) => {
  try {
    const supplier = await supplierService.getSupplierById(
      req.params.id
    );

    res.status(200).json({
      success: true,
      message: "Supplier fetched successfully",
      data: supplier,
    });
  } catch (error) {
    next(error);
  }
};

// UPDATE SUPPLIER
const updateSupplier = async (req, res, next) => {
  try {
    const supplier = await supplierService.updateSupplier(
      req.params.id,
      req.body
    );

    res.status(200).json({
      success: true,
      message: "Supplier updated successfully",
      data: supplier,
    });
  } catch (error) {
    next(error);
  }
};

// DELETE SUPPLIER
const deleteSupplier = async (req, res, next) => {
  try {
    const result = await supplierService.deleteSupplier(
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
  createSupplier,
  getAllSuppliers,
  getSupplierById,
  updateSupplier,
  deleteSupplier,
};