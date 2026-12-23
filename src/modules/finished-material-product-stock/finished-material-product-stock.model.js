
const mongoose = require("mongoose");

// Stock History Schema
const stockHistorySchema = new mongoose.Schema(
  {
    date: {
      type: Date,
      required: true,
    },

    movementType: {
      type: String,
      enum: [
        "OPENING_STOCK",
        "PRODUCTION",
        "PRODUCTION_EDIT", // New
        "DISPATCH",
        "RETURN",
        "TRANSFER_IN",
        "TRANSFER_OUT",
        "ADJUSTMENT",
      ],
      required: true,
    },

    movementDirection: {
      type: String,
      enum: ["ADD", "REMOVE"],
      required: true,
    },

    // Changed quantities
    values: {
      type: Map,
      of: mongoose.Schema.Types.Mixed,
      default: {},
    },

    // Stock before movement
    beforeStock: {
      type: Map,
      of: mongoose.Schema.Types.Mixed,
      default: {},
    },

    // Stock after movement
    afterStock: {
      type: Map,
      of: mongoose.Schema.Types.Mixed,
      default: {},
    },

    remark: {
      type: String,
      default: "",
    },

    referenceId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },

    referenceType: {
      type: String,
      default: null,
    },

    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Overall Stock Schema
const overallStockSchema = new mongoose.Schema(
  {
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "FinishedMaterial",
      required: true,
    },

    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "FinishedMaterialProduct",
      required: true,
    },

    locationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Location",
      required: true,
    },

    // Current Stock
    values: {
      type: Map,
      of: mongoose.Schema.Types.Mixed,
      default: {},
    },

    // Date-wise Stock History
    stockHistory: {
      type: [stockHistorySchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

// Same category + product + location should not be duplicated
overallStockSchema.index(
  {
    categoryId: 1,
    productId: 1,
    locationId: 1,
  },
  {
    unique: true,
  }
);

// Date-wise history lookup
overallStockSchema.index({
  locationId: 1,
  "stockHistory.date": 1,
});

module.exports = mongoose.model(
  "OverallStock",
  overallStockSchema
);
