const mongoose = require('mongoose');

const journalLineSchema = new mongoose.Schema({
  account_code: {
    type: String,
    required: true,
    trim: true
  },
  debit: {
    type: Number,
    default: 0,
    min: 0
  },
  credit: {
    type: Number,
    default: 0,
    min: 0
  },
  cash_flow_activity: {
    type: String,
    enum: ['operating', 'investing', 'financing', 'transfer', null],
    default: null
  },
  cash_flow_direction: {
    type: String,
    enum: ['in', 'out', null],
    default: null
  }
}, { _id: false });

const financialJournalSchema = new mongoose.Schema({
  source_key: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  source_type: {
    type: String,
    required: true,
    index: true
  },
  source_id: {
    type: String,
    default: ''
  },
  entry_date: {
    type: Date,
    required: true,
    index: true
  },
  description: {
    type: String,
    required: true,
    trim: true
  },
  lines: {
    type: [journalLineSchema],
    required: true,
    validate: {
      validator(lines) {
        if (!Array.isArray(lines) || lines.length < 2) return false;
        const totals = lines.reduce((sum, line) => ({
          debit: sum.debit + Number(line.debit || 0),
          credit: sum.credit + Number(line.credit || 0)
        }), { debit: 0, credit: 0 });
        return Math.abs(totals.debit - totals.credit) <= 0.01;
      },
      message: 'Jurnal harus memiliki minimal dua baris dan total debit harus sama dengan kredit.'
    }
  },
  is_opening_balance: {
    type: Boolean,
    default: false
  },
  completeness_warnings: {
    type: [String],
    default: []
  },
  created_by: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  }
}, { timestamps: true });

module.exports = mongoose.models.FinancialJournal ||
  mongoose.model('FinancialJournal', financialJournalSchema);
