
const Joi = require("joi");

// =====================================
// COMMON VALIDATION
// =====================================

const paymentModes = [
  "Cash",
  "UPI",
  "Bank Transfer",
  "Cheque",
];

const supplierNameSchema = Joi.string()
  .trim()
  .min(2)
  .max(150);

const amountSchema = Joi.number()
  .positive()
  .precision(2);

// =====================================
// CREATE BULK PAYMENT
// =====================================

const createBulkPaymentSchema = Joi.object({
  supplierName: supplierNameSchema.required(),

  amount: amountSchema.required(),

  paymentDate: Joi.date()
    .iso()
    .optional(),

  paymentMode: Joi.string()
    .valid(...paymentModes)
    .required(),

  referenceNumber: Joi.string()
    .trim()
    .allow("")
    .max(100)
    .optional(),

  remarks: Joi.string()
    .trim()
    .allow("")
    .max(500)
    .optional(),
});

// =====================================
// PREVIEW BULK PAYMENT
// =====================================

const previewBulkPaymentSchema = Joi.object({
  supplierName: supplierNameSchema.required(),

  amount: amountSchema.required(),
});

// =====================================
// UPDATE BULK PAYMENT
// =====================================

const updateBulkPaymentSchema = Joi.object({
  supplierName: supplierNameSchema.optional(),

  amount: amountSchema.optional(),

  paymentDate: Joi.date()
    .iso()
    .optional(),

  paymentMode: Joi.string()
    .valid(...paymentModes)
    .optional(),

  referenceNumber: Joi.string()
    .trim()
    .allow("")
    .max(100)
    .optional(),

  remarks: Joi.string()
    .trim()
    .allow("")
    .max(500)
    .optional(),
}).min(1);

// =====================================
// EXPORT
// =====================================

module.exports = {
  createBulkPaymentSchema,
  previewBulkPaymentSchema,
  updateBulkPaymentSchema,
};
