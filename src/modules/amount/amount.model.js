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
    category: {
      type: String,
      required: true,
      trim: true,
    },

    fieldName: {
      type: String,
      required: true,
      trim: true,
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

// Category + Field Name must be unique
amountSchema.index(
  { category: 1, fieldName: 1 },
  { unique: true, collation: { locale: "en", strength: 2 } }
);

module.exports = mongoose.model("Amount", amountSchema);