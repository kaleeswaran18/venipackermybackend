const mongoose = require("mongoose");

const wageHistorySchema = new mongoose.Schema(
  {
    wage: {
      type: Number,
      required: true,
      min: 0,
    },

    // Indha date-la irundhu indha wage
    effectiveFrom: {
      type: Date,
      required: true,
    },

    // Entry eppo system-la pottaanga
    changedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const employeeSchema = new mongoose.Schema(
  {
    employeeCode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    name: {
      type: String,
      required: true,
      trim: true,
    },

    phone: {
      type: String,
      required: true,
      trim: true,
    },

    permanentLocationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Location",
      required: true,
    },

    joiningDate: {
      type: Date,
      required: true,
    },

    // Current wage
    dailyWage: {
      type: Number,
      required: true,
      min: 0,
    },

    // Wage maaritha ella history
    wageHistory: {
      type: [wageHistorySchema],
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

module.exports = mongoose.model("Employee", employeeSchema);