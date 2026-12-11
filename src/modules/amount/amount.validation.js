
const Joi = require("joi");

// AMOUNT VALIDATION
const amountValidation = Joi.string()
  .pattern(/^\d+(\.\d+)?$/)
  .required()
  .messages({
    "string.empty": "Amount is required",
    "string.pattern.base": "Amount must be a valid non-negative number",
    "any.required": "Amount is required",
  });

// CREATE AMOUNT
const createAmountSchema = Joi.object({
  categoryId: Joi.string()
    .hex()
    .length(24)
    .required()
    .messages({
      "string.hex": "Category ID must be a valid MongoDB ObjectId",
      "string.length": "Category ID must be 24 characters",
      "any.required": "Category ID is required",
    }),

  fieldNameId: Joi.string()
    .hex()
    .length(24)
    .required()
    .messages({
      "string.hex": "Field Name ID must be a valid MongoDB ObjectId",
      "string.length": "Field Name ID must be 24 characters",
      "any.required": "Field Name ID is required",
    }),

  amount: amountValidation,
});

// UPDATE AMOUNT
const updateAmountSchema = Joi.object({
  categoryId: Joi.string()
    .hex()
    .length(24)
    .optional(),

  fieldNameId: Joi.string()
    .hex()
    .length(24)
    .optional(),

  amount: Joi.string()
    .pattern(/^\d+(\.\d+)?$/)
    .optional()
    .messages({
      "string.pattern.base": "Amount must be a valid non-negative number",
    }),

  isActive: Joi.boolean()
    .optional(),
}).min(1);

module.exports = {
  createAmountSchema,
  updateAmountSchema,
};
