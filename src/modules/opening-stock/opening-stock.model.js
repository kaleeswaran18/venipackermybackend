
const mongoose = require("mongoose");

// ==========================================
// STOCK HISTORY SCHEMA
// ==========================================

const stockHistorySchema = new mongoose.Schema(
  {
    date: {
      type: Date,
      default: Date.now,
      required: true,
    },

    movementType: {
      type: String,
      enum: [
        "OPENING_STOCK",
        "PURCHASE",
        "CONSUMPTION",
        "TRANSFER_IN",
        "TRANSFER_OUT",
        "PURCHASE_RETURN",
        "CONSUMPTION_EDIT",
        "PURCHASE_EDIT",
        "CONSUMPTION_EDIT",
        "ADJUSTMENT",
      ],
      required: true,
    },

    movementDirection: {
      type: String,
      enum: ["ADD", "REMOVE"],
      required: true,
    },

    // Used Item / Nail / Consumable quantity
    quantity: {
      type: Number,
      min: 0,
      default: 0,
    },

    unit: {
      type: String,
      enum: ["kg", "g", "pcs", "roll", "pkt"],
    },

    // New Item piece-wise movement
    pieces: [
      {
        pieceSizeId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "PieceSize",
        },

        count: {
          type: Number,
          min: 0,
          default: 0,
        },
      },
    ],

    // Before and After Stock
    beforeStock: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },

    afterStock: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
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

    remark: {
      type: String,
      default: "",
    },
  },
  {
    _id: true,
  }
);

// ==========================================
// OPENING STOCK SCHEMA
// ==========================================

const openingStockSchema = new mongoose.Schema(
  {
    location: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Location",
      required: true,
    },

    type: {
      type: String,
      enum: ["item", "nail", "consumable"],
      required: true,
    },

    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ItemCategory",
      required: function () {
        return this.type === "item";
      },
    },

    referenceId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },

    // =========================
    // New Item
    // =========================

    cft: {
      type: Number,
      min: 0,
    },

    cubicMeter: {
      type: Number,
      min: 0,
    },

    pieces: [
      {
        pieceSizeId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "PieceSize",
          required: true,
        },
        width: {
          type: Number,
          required: true,
          min: 0,
        },
        height: {
          type: Number,
          required: true,
          min: 0,
        },
        inch: {
          type: Number,
          required: true,
          min: 0,
        },
        count: {
          type: Number,
          required: true,
          min: 0,
          default: 0,
        },
      },
    ],

    // =========================
    // Used Item
    // =========================

    quantity: {
      type: Number,
      min: 0,
    },

    currentStock: {
      type: Number,
      min: 0,
    },

    unit: {
      type: String,
      enum: ["kg", "g", "pcs", "roll", "pkt"],
    },

    // =========================
    // Stock History
    // =========================

    stockHistory: {
      type: [stockHistorySchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

// ==========================================
// INDEX
// ==========================================

openingStockSchema.index(
  {
    location: 1,
    type: 1,
    category: 1,
    referenceId: 1,
  },
  {
    unique: true,
  }
);

module.exports = mongoose.model(
  "OpeningStock",
  openingStockSchema
);
