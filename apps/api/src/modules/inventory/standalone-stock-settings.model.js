const mongoose = require('mongoose');

const StandaloneStockSettingsSchema = new mongoose.Schema(
  {
    _id: { type: String, default: 'stock' },
    tracking_started_at: { type: Date, required: true }
  },
  { timestamps: true }
);

module.exports = mongoose.model('StandaloneStockSettings', StandaloneStockSettingsSchema);
