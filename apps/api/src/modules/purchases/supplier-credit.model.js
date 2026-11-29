const mongoose = require('mongoose');

const SupplierCreditApplicationSchema = new mongoose.Schema(
  {
    purchase_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Purchase',
      required: true
    },
    purchase_number: {
      type: String,
      required: true
    },
    amount: {
      type: Number,
      required: true,
      min: 0.000001
    },
    applied_at: {
      type: Date,
      required: true
    }
  },
  { _id: false }
);

const SupplierCreditSchema = new mongoose.Schema(
  {
    supplier_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Supplier',
      required: true,
      index: true
    },
    source_purchase_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Purchase',
      default: null
    },
    source_purchase_number: {
      type: String,
      default: ''
    },
    amount: {
      type: Number,
      required: true,
      min: 0.000001
    },
    remaining_amount: {
      type: Number,
      required: true,
      min: 0,
      default: function () {
        return this.amount;
      }
    },
    payment_method: {
      type: String,
      enum: ['cash', 'transfer'],
      required: true
    },
    paid_at: {
      type: Date,
      default: Date.now
    },
    reference_number: {
      type: String,
      default: ''
    },
    notes: {
      type: String,
      default: ''
    },
    recorded_by: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    applications: {
      type: [SupplierCreditApplicationSchema],
      default: []
    }
  },
  { timestamps: true }
);

module.exports = mongoose.model('SupplierCredit', SupplierCreditSchema);
