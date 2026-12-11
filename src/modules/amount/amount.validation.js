const Joi = require("joi");

// CREATE AMOUNT
const createAmountSchema = Joi.object({
  category: Joi.string()
    .trim()
    .min(2)
    .max(100)
    .required(),

  fieldName: Joi.string()
    .trim()
    .min(2)
    .max(100)
    .required(),

  amount: Joi.number()
    .min(0)
    .required(),
});

// UPDATE AMOUNT
const updateAmountSchema = Joi.object({
  category: Joi.string()
    .trim()
    .min(2)
    .max(100)
    .optional(),

  fieldName: Joi.string()
    .trim()
    .min(2)
    .max(100)
    .optional(),

  amount: Joi.number()
    .min(0)
    .optional(),

  isActive: Joi.boolean()
    .optional(),
}).min(1);

module.exports = {
  createAmountSchema,
  updateAmountSchema,
};