const mongoose = require('mongoose');

const StandaloneStockOpnameItemSchema = new mongoose.Schema(
  {
    product_id: { type: mongoose.Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
    sku: { type: String, default: '' },
    category: { type: String, default: 'Umum' },
    unit: { type: String, required: true },
    system_quantity: { type: Number, required: true, min: 0 },
    counted_quantity: { type: Number, required: true, min: 0 },
    difference: { type: Number, required: true },
    unit_price: { type: Number, min: 0, default: 0 }
  },
  { _id: false }
);

const StandaloneStockOpnameSchema = new mongoose.Schema(
  {
    counted_at: { type: Date, required: true, index: true },
    note: { type: String, trim: true, default: '' },
    recorded_by: { type: String, trim: true, default: 'Pengguna' },
    items: { type: [StandaloneStockOpnameItemSchema], required: true }
  },
  { timestamps: true }
);

StandaloneStockOpnameSchema.index({ createdAt: -1 });

module.exports = mongoose.model('StandaloneStockOpname', StandaloneStockOpnameSchema);
