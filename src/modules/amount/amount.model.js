
const mongoose = require("mongoose");

const amountHistorySchema = new mongoose.Schema(
  {
    previousAmount: {
      type: Number,
      required: true,
    },

    newAmount: {
      type: Number,
      required: true,
    },

    changedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    changedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: true }
);

const amountSchema = new mongoose.Schema(
  {
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "FinishedMaterialProduct",
      required: true,
    },

    fieldNameId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CategoryField",
      required: true,
    },

    amount: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },

    history: {
      type: [amountHistorySchema],
      default: [],
    },

    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

// Active Category + Field Name must be unique
amountSchema.index(
  { categoryId: 1, fieldNameId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      isActive: true,
    },
  }
);

module.exports = mongoose.model("Amount", amountSchema);
