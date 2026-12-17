
const Joi = require("joi");

// ==========================================
// COMMON SCHEMAS
// ==========================================

const objectIdSchema = Joi.string()
  .hex()
  .length(24);

const dateSchema = Joi.string()
  .pattern(/^\d{4}-\d{2}-\d{2}$/)
  .required();

const categoryTypeSchema = Joi.string()
  .valid("Mcity", "OtherCompany");

const productSchema = Joi.object({
  productId: objectIdSchema.required(),

  values: Joi.object()
    .pattern(
      Joi.string().trim().min(1),
      Joi.number().min(0).required()
    )
    .min(1)
    .required(),
});

// ==========================================
// CREATE NAIL PACKING
// POST /api/nail-packing
// ==========================================

const createNailPackingSchema = Joi.object({
  date: dateSchema,

  categoryType: categoryTypeSchema.required(),

  companyId: objectIdSchema.required(),

  products: Joi.array()
    .items(productSchema)
    .min(1)
    .required(),

  remarks: Joi.string()
    .trim()
    .allow("")
    .max(500)
    .default(""),
});

// ==========================================
// UPDATE NAIL PACKING
// PUT /api/nail-packing/:id
// ==========================================

const updateNailPackingSchema = Joi.object({
  date: dateSchema.optional(),

  categoryType: categoryTypeSchema.optional(),

  companyId: objectIdSchema.optional(),

  products: Joi.array()
    .items(productSchema)
    .min(1)
    .optional(),

  remarks: Joi.string()
    .trim()
    .allow("")
    .max(500)
    .optional(),
}).min(1);

// ==========================================
// EXPORTS
// ==========================================

module.exports = {
  createNailPackingSchema,
  updateNailPackingSchema,
};
