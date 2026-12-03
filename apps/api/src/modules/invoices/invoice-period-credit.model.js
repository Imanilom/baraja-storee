const mongoose = require('mongoose');

const InvoicePeriodCreditSchema = new mongoose.Schema(
  {
    amount: {
      type: Number,
      required: true,
      min: 0.000001
    },
    source_period_start: {
      type: String,
      required: true
    },
    source_period_end: {
      type: String,
      required: true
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
    recorded_at: {
      type: Date,
      default: Date.now
    }
  },
  { _id: true }
);

const InvoicePeriodApplicationSchema = new mongoose.Schema(
  {
    period_start: {
      type: String,
      required: true
    },
    period_end: {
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
      default: Date.now
    },
    credits: [{
      credit_id: {
        type: mongoose.Schema.Types.ObjectId,
        required: true
      },
      amount: {
        type: Number,
        required: true,
        min: 0.000001
      }
    }]
  },
  { _id: false }
);

const InvoiceCreditApplicationSchema = new mongoose.Schema(
  {
    invoice_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Invoice',
      required: true
    },
    period_start: {
      type: String,
      required: true
    },
    period_end: {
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
      default: Date.now
    },
    applied_by: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    credits: [{
      credit_id: {
        type: mongoose.Schema.Types.ObjectId,
        required: true
      },
      amount: {
        type: Number,
        required: true,
        min: 0.000001
      }
    }]
  },
  { _id: false }
);

const InvoicePeriodCreditLedgerSchema = new mongoose.Schema(
  {
    ledger_key: {
      type: String,
      required: true,
      unique: true,
      default: 'single-partner'
    },
    balance: {
      type: Number,
      min: 0,
      default: 0
    },
    revision: {
      type: Number,
      default: 0
    },
    credits: {
      type: [InvoicePeriodCreditSchema],
      default: []
    },
    applications: {
      type: [InvoicePeriodApplicationSchema],
      default: []
    },
    invoice_applications: {
      type: [InvoiceCreditApplicationSchema],
      default: []
    }
  },
  { timestamps: true }
);

module.exports = mongoose.model('InvoicePeriodCreditLedger', InvoicePeriodCreditLedgerSchema);
