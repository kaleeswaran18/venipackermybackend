
const express = require("express");
const router = express.Router();

const nailPackingController = require("./nail-packing.controller");

const authMiddleware = require("../../middleware/auth.middleware");
const roleMiddleware = require("../../middleware/role.middleware");
const validationMiddleware = require("../../middleware/validation.middleware");

const {
  createNailPackingSchema,
  updateNailPackingSchema,
} = require("./nail-packing.validation");

// CREATE Nail Packing
router.post(
  "/",
  authMiddleware,
  roleMiddleware("admin", "owner"),
  validationMiddleware(createNailPackingSchema),
  nailPackingController.createNailPacking
);

// GET ALL Nail Packing
router.get(
  "/",
  authMiddleware,
  roleMiddleware("admin", "owner"),
  nailPackingController.getAllNailPacking
);

// GET Nail Packing DETAILS BY ID
router.get(
  "/:id",
  authMiddleware,
  roleMiddleware("admin", "owner"),
  nailPackingController.getNailPackingById
);

// UPDATE Nail Packing BY ID
router.put(
  "/:id",
  authMiddleware,
  roleMiddleware("admin", "owner"),
  validationMiddleware(updateNailPackingSchema),
  nailPackingController.updateNailPackingById
);

module.exports = router;
