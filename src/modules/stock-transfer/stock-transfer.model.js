
const mongoose = require("mongoose");

const stockTransferSchema = new mongoose.Schema(
  {
    // Common transfer details
    transferGroupId: {
      type: mongoose.Schema.Types.ObjectId,
      default: () => new mongoose.Types.ObjectId(),
      index: true,
    },

    fromLocation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Location",
      required: true,
    },

    toLocation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Location",
      required: true,
    },

    // Existing stock transfer type
    itemType: {
      type: String,
      enum: [
        "item",
        "nail",
        "consumable",
        "finished_material",
      ],
      required: true,
    },

    // Existing Item category
    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ItemCategory",
      required: function () {
        return this.itemType === "item";
      },
    },

    // Existing dynamic reference
    referenceId: {
      type: mongoose.Schema.Types.ObjectId,
      refPath: "referenceModel",
      required: function () {
        return this.itemType !== "finished_material";
      },
    },

    referenceModel: {
      type: String,
      enum: [
        "Nail",
        "Item",
        "Consumable",
        "FinishedMaterialProduct",
      ],
      required: function () {
        return this.itemType !== "finished_material";
      },
    },

    // Finished Material category and product
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "FinishedMaterial",
      required: function () {
        return this.itemType === "finished_material";
      },
    },

    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "FinishedMaterialProduct",
      required: function () {
        return this.itemType === "finished_material";
      },
    },

    // Dynamic fields:
    // M CITY: base, top, reaper, otherreaper, pallet
    // OTHERS COMPANY: box, pallet
    values: {
      type: Map,
      of: Number,
      default: undefined,
      validate: {
        validator: function (value) {
          if (this.itemType !== "finished_material") {
            return true;
          }

          if (!value || value.size === 0) {
            return false;
          }

          return [...value.values()].every(
            (amount) =>
              Number.isFinite(Number(amount)) &&
              Number(amount) >= 0
          );
        },
        message: "Valid finished material transfer values are required.",
      },
    },

    // Existing normal stock
    quantity: {
      type: Number,
      min: 0,
    },

    unit: {
      type: String,
      enum: ["kg", "g", "pcs", "roll", "pkt"],
    },

    // Existing New Item piece transfer
    pieces: [
      {
        pieceSizeId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "PieceSize",
          required: true,
        },

        count: {
          type: Number,
          required: true,
          min: 1,
        },
      },
    ],

    transferredBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    transferDate: {
      type: Date,
      required: true,
      default: Date.now,
      validate: {
        validator: function (value) {
          return (
            value instanceof Date &&
            !Number.isNaN(value.getTime())
          );
        },
        message: "Please provide a valid stock transfer date.",
      },
    },

    remarks: {
      type: String,
      trim: true,
      default: "",
    },
  },
  { timestamps: true }
);

// Indexes
stockTransferSchema.index({
  fromLocation: 1,
  transferDate: -1,
});

stockTransferSchema.index({
  toLocation: 1,
  transferDate: -1,
});

stockTransferSchema.index({
  itemType: 1,
  referenceId: 1,
  transferDate: -1,
});

stockTransferSchema.index({
  categoryId: 1,
  productId: 1,
  transferDate: -1,
});

stockTransferSchema.index({
  transferGroupId: 1,
});

module.exports = mongoose.model(
  "StockTransfer",
  stockTransferSchema
);
