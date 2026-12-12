const Joi = require("joi");

// CREATE SUPPLIER
const createSupplierSchema = Joi.object({
  supplierName: Joi.string()
    .trim()
    .min(2)
    .max(100)
    .required(),

  phoneNumber: Joi.string()
    .trim()
    .max(20)
    .allow("")
    .optional(),

  address: Joi.string()
    .trim()
    .max(500)
    .allow("")
    .optional(),
});

// UPDATE SUPPLIER
const updateSupplierSchema = Joi.object({
  supplierName: Joi.string()
    .trim()
    .min(2)
    .max(100)
    .optional(),

  phoneNumber: Joi.string()
    .trim()
    .max(20)
    .allow("")
    .optional(),

  address: Joi.string()
    .trim()
    .max(500)
    .allow("")
    .optional(),

  isActive: Joi.boolean().optional(),
}).min(1);

module.exports = {
  createSupplierSchema,
  updateSupplierSchema,
};