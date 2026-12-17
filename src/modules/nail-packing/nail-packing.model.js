
const mongoose = require("mongoose");

// =========================================
// PRODUCT ENTRY SCHEMA
// =========================================

const nailPackingProductSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "FinishedMaterialProduct",
      required: true,
    },

    // Dynamic fields: base, top, reaper, box, pallet etc.
    values: {
      type: Map,
      of: {
        type: Number,
        min: 0,
        default: 0,
      },
      default: {},
    },
  },
  { _id: false }
);

// =========================================
// MAIN NAIL PACKING SCHEMA
// =========================================

const nailPackingSchema = new mongoose.Schema(
  {
    // Packing Date
    date: {
      type: Date,
      required: true,
    },

    // Mcity / Other Company
    categoryType: {
      type: String,
      enum: ["Mcity", "OtherCompany"],
      required: true,
    },

    // Selected Company
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
    },

    // Multiple Products for same company and date
    products: {
      type: [nailPackingProductSchema],
      default: [],
    },

    remarks: {
      type: String,
      trim: true,
      default: "",
    },
  },
  {
    timestamps: true,
  }
);

// =========================================
// UNIQUE RECORD
// Same Date + Category + Company = One Record
// =========================================

nailPackingSchema.index(
  {
    date: 1,
    categoryType: 1,
    companyId: 1,
  },
  {
    unique: true,
  }
);

module.exports = mongoose.model(
  "NailPacking",
  nailPackingSchema
);
