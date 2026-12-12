const Supplier = require("./supplier.model");

// CREATE SUPPLIER
const createSupplier = async (data) => {
  const supplierName = data.supplierName.trim();

  const existingSupplier = await Supplier.findOne({
    supplierName: {
      $regex: `^${supplierName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
      $options: "i",
    },
  });

  if (existingSupplier) {
    throw new Error("Supplier already exists");
  }

  return await Supplier.create({
    ...data,
    supplierName,
  });
};

// GET ALL SUPPLIERS
const getAllSuppliers = async () => {
  return await Supplier.find().sort({ createdAt: 1 });
};

// GET SUPPLIER BY ID
const getSupplierById = async (supplierId) => {
  const supplier = await Supplier.findById(supplierId);

  if (!supplier) {
    throw new Error("Supplier not found");
  }

  return supplier;
};

// UPDATE SUPPLIER
const updateSupplier = async (supplierId, data) => {
  const supplier = await Supplier.findById(supplierId);

  if (!supplier) {
    throw new Error("Supplier not found");
  }

  if (data.supplierName !== undefined) {
    const supplierName = data.supplierName.trim();

    const existingSupplier = await Supplier.findOne({
      supplierName: {
        $regex: `^${supplierName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
        $options: "i",
      },
      _id: { $ne: supplierId },
    });

    if (existingSupplier) {
      throw new Error("Supplier already exists");
    }

    supplier.supplierName = supplierName;
  }

  if (data.phoneNumber !== undefined) {
    supplier.phoneNumber = data.phoneNumber;
  }

  if (data.address !== undefined) {
    supplier.address = data.address;
  }

  if (data.isActive !== undefined) {
    supplier.isActive = data.isActive;
  }

  await supplier.save();

  return supplier;
};

// DELETE SUPPLIER - SOFT DELETE
const deleteSupplier = async (supplierId) => {
  const supplier = await Supplier.findById(supplierId);

  if (!supplier) {
    throw new Error("Supplier not found");
  }

  supplier.isActive = false;
  await supplier.save();

  return {
    id: supplier._id,
    message: "Supplier deactivated successfully",
  };
};

module.exports = {
  createSupplier,
  getAllSuppliers,
  getSupplierById,
  updateSupplier,
  deleteSupplier,
};