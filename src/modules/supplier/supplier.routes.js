const express = require("express");
const router = express.Router();

const {
  createSupplier,
  getAllSuppliers,
  getSupplierById,
  updateSupplier,
  deleteSupplier,
} = require("./supplier.controller");

const authMiddleware = require("../../middleware/auth.middleware");
const roleMiddleware = require("../../middleware/role.middleware");
const validationMiddleware = require("../../middleware/validation.middleware");

const {
  createSupplierSchema,
  updateSupplierSchema,
} = require("./supplier.validation");

// CREATE SUPPLIER - Admin Only
router.post(
  "/",
  authMiddleware,
  roleMiddleware("admin"),
  validationMiddleware(createSupplierSchema),
  createSupplier
);

// GET ALL SUPPLIERS - Admin + Owner
router.get(
  "/",
  authMiddleware,
  roleMiddleware("admin", "owner"),
  getAllSuppliers
);

// GET SUPPLIER BY ID - Admin + Owner
router.get(
  "/:id",
  authMiddleware,
  roleMiddleware("admin", "owner"),
  getSupplierById
);

// UPDATE SUPPLIER - Admin Only
router.patch(
  "/:id",
  authMiddleware,
  roleMiddleware("admin"),
  validationMiddleware(updateSupplierSchema),
  updateSupplier
);

// DELETE SUPPLIER - Admin Only
router.delete(
  "/:id",
  authMiddleware,
  roleMiddleware("admin"),
  deleteSupplier
);

module.exports = router;