const mongoose = require('mongoose');

const StandaloneStockItemSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    sku: { type: String, trim: true, sparse: true, unique: true },
    category: { type: String, trim: true, default: 'Umum' },
    unit: { type: String, required: true, trim: true },
    current_stock: { type: Number, required: true, min: 0, default: 0 },
    minimum_stock: { type: Number, min: 0, default: 0 },
    unit_price: { type: Number, min: 0, default: 0 },
    is_active: { type: Boolean, default: true }
  },
  { timestamps: true }
);

StandaloneStockItemSchema.index({ is_active: 1, category: 1, name: 1 });

module.exports = mongoose.model('StandaloneStockItem', StandaloneStockItemSchema);
