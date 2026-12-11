const express = require("express");

const router = express.Router();

const {
  createAmount,
  getAllAmounts,
  getAmountById,
  updateAmount,
  deleteAmount,
} = require("./amount.controller");

const authMiddleware = require("../../middleware/auth.middleware");
const roleMiddleware = require("../../middleware/role.middleware");
const validationMiddleware = require("../../middleware/validation.middleware");

const {
  createAmountSchema,
  updateAmountSchema,
} = require("./amount.validation");

// =========================
// CREATE AMOUNT
// Admin Only
// =========================

router.post(
  "/",
  authMiddleware,
  roleMiddleware("admin"),
  validationMiddleware(createAmountSchema),
  createAmount
);

// =========================
// GET ALL AMOUNTS
// Admin + Owner
// =========================

router.get(
  "/",
  authMiddleware,
  roleMiddleware("admin", "owner"),
  getAllAmounts
);

// =========================
// GET AMOUNT BY ID
// Admin + Owner
// =========================

router.get(
  "/:id",
  authMiddleware,
  roleMiddleware("admin", "owner"),
  getAmountById
);

// =========================
// UPDATE AMOUNT
// Admin Only
// =========================

router.patch(
  "/:id",
  authMiddleware,
  roleMiddleware("admin"),
  validationMiddleware(updateAmountSchema),
  updateAmount
);

// =========================
// DELETE AMOUNT
// Admin Only
// =========================

router.delete(
  "/:id",
  authMiddleware,
  roleMiddleware("admin"),
  deleteAmount
);

module.exports = router;