
const express = require("express");

const router = express.Router();

const {
  createPurchaseController,
  getPurchasesController,
  getPurchaseByIdController,
  updatePurchaseController,
  // deletePurchaseController,
} = require("./Purchase.controller");

// Bulk Payment Controllers
const {
  getPendingPurchasesController,
  previewBulkPaymentController,
  createBulkPaymentController,
  getAllBulkPaymentsController,
  getBulkPaymentByIdController,
  updateBulkPaymentController,
} = require("./PurchaseBulkPayment.controller");

const authMiddleware = require("../../middleware/auth.middleware");
const roleMiddleware = require("../../middleware/role.middleware");

// =========================
// BULK PAYMENT ROUTES
// =========================

// GET SUPPLIER PENDING PURCHASES
// Admin + Owner
router.get(
  "/bulk-payment/pending/:supplierName",
  authMiddleware,
  roleMiddleware("admin", "owner"),
  getPendingPurchasesController
);

// PREVIEW BULK PAYMENT
// Admin Only
router.post(
  "/bulk-payment/preview",
  authMiddleware,
  roleMiddleware("admin"),
  previewBulkPaymentController
);

// CREATE BULK PAYMENT
// Admin Only
router.post(
  "/bulk-payment",
  authMiddleware,
  roleMiddleware("admin"),
  createBulkPaymentController
);

// GET ALL BULK PAYMENTS
// Admin + Owner
router.get(
  "/bulk-payment",
  authMiddleware,
  roleMiddleware("admin", "owner"),
  getAllBulkPaymentsController
);

// GET BULK PAYMENT BY ID
// Admin + Owner
router.get(
  "/bulk-payment/:id",
  authMiddleware,
  roleMiddleware("admin", "owner"),
  getBulkPaymentByIdController
);

// UPDATE BULK PAYMENT
// Admin Only
router.patch(
  "/bulk-payment/:id",
  authMiddleware,
  roleMiddleware("admin"),
  updateBulkPaymentController
);

// =========================
// EXISTING PURCHASE ROUTES
// =========================

// CREATE PURCHASE
// Admin Only
router.post(
  "/",
  authMiddleware,
  roleMiddleware("admin"),
  createPurchaseController
);

// GET ALL PURCHASES
// Admin + Owner
router.get(
  "/",
  authMiddleware,
  roleMiddleware("admin", "owner"),
  getPurchasesController
);

// GET PURCHASE BY ID
// Admin + Owner
router.get(
  "/:id",
  authMiddleware,
  roleMiddleware("admin", "owner"),
  getPurchaseByIdController
);

// UPDATE PURCHASE
// Admin Only
router.patch(
  "/:id",
  authMiddleware,
  roleMiddleware("admin"),
  updatePurchaseController
);

// =========================
// DELETE PURCHASE
// Admin Only
// =========================

// router.delete(
//   "/:id",
//   authMiddleware,
//   roleMiddleware("admin"),
//   deletePurchaseController
// );

module.exports = router;
