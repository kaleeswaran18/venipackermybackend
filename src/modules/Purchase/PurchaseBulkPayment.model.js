
const mongoose = require("mongoose");

const PurchaseBulkPaymentSchema = new mongoose.Schema(
  {
    supplierName: {
      type: String,
      required: true,
      trim: true,
    },

    paymentDate: {
      type: Date,
      required: true,
      default: Date.now,
    },

    amount: {
      type: Number,
      required: true,
      min: 0,
    },

    paymentMode: {
      type: String,
      enum: ["Cash", "UPI", "Bank Transfer", "Cheque"],
      required: true,
      default: "Cash",
    },

    referenceNumber: {
      type: String,
      trim: true,
      default: "",
    },

    remarks: {
      type: String,
      trim: true,
      default: "",
    },

    // FIFO allocation details
    allocations: [
      {
        purchaseId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Purchase",
          required: true,
        },

        purchaseNo: {
          type: String,
          required: true,
        },

        allocatedAmount: {
          type: Number,
          required: true,
          min: 0,
        },
      },
    ],

    // Amount not allocated to any purchase
    unallocatedAmount: {
      type: Number,
      default: 0,
      min: 0,
    },

    // Finance transaction reference
    financeTransactionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "FinanceTransaction",
      default: null,
    },

    // Bulk payment edit history
    editHistory: [
      {
        oldAmount: {
          type: Number,
        },

        newAmount: {
          type: Number,
        },

        oldPaymentDate: {
          type: Date,
        },

        newPaymentDate: {
          type: Date,
        },

        oldPaymentMode: {
          type: String,
        },

        newPaymentMode: {
          type: String,
        },

        oldReferenceNumber: {
          type: String,
        },

        newReferenceNumber: {
          type: String,
        },

        oldRemarks: {
          type: String,
        },

        newRemarks: {
          type: String,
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
    ],

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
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

module.exports = mongoose.model(
  "PurchaseBulkPayment",
  PurchaseBulkPaymentSchema
);
