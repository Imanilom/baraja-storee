const mongoose = require('mongoose');

const StockOpnameItemSchema = new mongoose.Schema(
  {
    product_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true
    },
    name: { type: String, required: true, trim: true },
    sku: { type: String, trim: true },
    quantity: { type: Number, required: true, min: 0 },
    unit: { type: String, trim: true },
    unit_price: { type: Number, min: 0 },
    category: { type: String, trim: true },
    department: { type: String, enum: ['kitchen', 'bar', null], default: null },
    sheet: { type: String, trim: true }
  },
  { _id: false }
);

const StockOpnameRecordSchema = new mongoose.Schema(
  {
    week_start: { type: Date, required: true },
    week_end: { type: Date, required: true },
    source_sheet: { type: String, trim: true },
    items: {
      type: [StockOpnameItemSchema],
      required: true,
      validate: {
        validator: (items) => Array.isArray(items) && items.length > 0,
        message: 'Minimal satu item stock opname.'
      }
    },
    recorded_by: { type: String, trim: true }
  },
  { timestamps: true }
);

StockOpnameRecordSchema.index({ week_start: 1, week_end: 1 }, { unique: true });

module.exports = mongoose.model('StockOpnameRecord', StockOpnameRecordSchema);
