const mongoose = require('mongoose');

const StandaloneStockItemSchema = new mongoose.Schema(
  {
    product_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
      unique: true
    },
    minimum_stock: { type: Number, min: 0, default: 0 },
  },
  { timestamps: true }
);

module.exports = mongoose.model('StandaloneStockItem', StandaloneStockItemSchema);
