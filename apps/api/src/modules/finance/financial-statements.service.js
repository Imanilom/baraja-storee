const mongoose = require('mongoose');
const FinancialJournal = require('./financial-journal.model');
const CashTransaction = require('../cash-flow/cash-transaction.model');
const Purchase = require('../purchases/purchase.model');
const DebtPayment = require('../purchases/debt-payment.model');
const Overhead = require('../overheads/overhead.model');
const OverheadPayment = require('../overheads/overhead-payment.model');
const profitLossService = require('./profit-loss.service');
const invoiceService = require('../invoices/invoice.service');

const accounts = [
  { code: '1010', name: 'Kas tunai', group: 'Aset lancar', type: 'asset', normal_side: 'debit', opening: true },
  { code: '1020', name: 'Rekening bank', group: 'Aset lancar', type: 'asset', normal_side: 'debit', opening: true },
  { code: '1030', name: 'Piutang usaha', group: 'Aset lancar', type: 'asset', normal_side: 'debit', opening: true },
  { code: '1040', name: 'Persediaan bahan baku', group: 'Aset lancar', type: 'asset', normal_side: 'debit', opening: true },
  { code: '1050', name: 'Kredit pemasok', group: 'Aset lancar', type: 'asset', normal_side: 'debit', opening: true },
  { code: '1060', name: 'Aset tetap', group: 'Aset tetap', type: 'asset', normal_side: 'debit', opening: true },
  { code: '1090', name: 'Dana dalam proses / clearing', group: 'Aset lancar', type: 'asset', normal_side: 'debit', opening: true },
  { code: '1590', name: 'Akumulasi penyusutan', group: 'Aset tetap', type: 'asset', normal_side: 'credit', opening: true },
  { code: '2010', name: 'Utang pemasok', group: 'Liabilitas jangka pendek', type: 'liability', normal_side: 'credit', opening: true },
  { code: '2020', name: 'Utang overhead', group: 'Liabilitas jangka pendek', type: 'liability', normal_side: 'credit', opening: true },
  { code: '2030', name: 'Utang / penerimaan belum teridentifikasi', group: 'Liabilitas jangka pendek', type: 'liability', normal_side: 'credit', opening: true },
  { code: '3010', name: 'Modal pemilik', group: 'Ekuitas', type: 'equity', normal_side: 'credit', opening: true },
  { code: '3020', name: 'Saldo laba awal', group: 'Ekuitas', type: 'equity', normal_side: 'credit', opening: true },
  { code: '4010', name: 'Penjualan', group: 'Pendapatan', type: 'revenue', normal_side: 'credit', opening: false },
  { code: '4020', name: 'Pendapatan lain-lain', group: 'Pendapatan', type: 'revenue', normal_side: 'credit', opening: false },
  { code: '5010', name: 'Beban pokok penjualan', group: 'Beban', type: 'expense', normal_side: 'debit', opening: false },
  { code: '6010', name: 'Beban overhead', group: 'Beban', type: 'expense', normal_side: 'debit', opening: false },
  { code: '6020', name: 'Beban operasional lainnya', group: 'Beban', type: 'expense', normal_side: 'debit', opening: false }
];

const accountByCode = new Map(accounts.map((account) => [account.code, account]));
const localSourceTypes = [
  'cash_transaction',
  'purchase',
  'debt_payment',
  'overhead',
  'overhead_payment'
];
const roundMoney = (value) => Math.round((Number(value) || 0) * 100) / 100;
const idString = (value) => value?._id?.toString() || value?.toString() || '';
const normalizeAccount = (account) => account === 'petty_cash' ? 'cash' : account;
const dateToLocalIso = (date) => [
  date.getFullYear(),
  String(date.getMonth() + 1).padStart(2, '0'),
  String(date.getDate()).padStart(2, '0')
].join('-');

async function getInvoiceTotal(startDate, endDate) {
  const invoices = await invoiceService.getInvoicesForDateRange(
    dateToLocalIso(startDate),
    dateToLocalIso(endDate)
  );
  return {
    amount: roundMoney(invoices.reduce(
      (total, invoice) => total + (Number(invoice.grand_total) || 0),
      0
    )),
    count: invoices.length
  };
}

function parseDate(value, field) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) {
    const error = new Error(`${field} wajib diisi dengan tanggal yang valid.`);
    error.statusCode = 400;
    throw error;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) {
    date.setHours(0, 0, 0, 0);
  }
  return date;
}

function makeLine(accountCode, amount, side, cashFlowActivity = null, cashFlowDirection = null) {
  const value = roundMoney(amount);
  if (!accountByCode.has(accountCode)) {
    throw new Error(`Akun buku besar ${accountCode} tidak ditemukan.`);
  }
  if (value <= 0) return null;
  return {
    account_code: accountCode,
    debit: side === 'debit' ? value : 0,
    credit: side === 'credit' ? value : 0,
    cash_flow_activity: cashFlowActivity,
    cash_flow_direction: cashFlowDirection
  };
}

function makeEntry({ sourceKey, sourceType, sourceId, date, description, lines, warnings = [] }) {
  const cleanLines = lines.filter(Boolean);
  const totals = cleanLines.reduce((sum, line) => ({
    debit: sum.debit + line.debit,
    credit: sum.credit + line.credit
  }), { debit: 0, credit: 0 });
  if (cleanLines.length < 2 || Math.abs(totals.debit - totals.credit) > 0.01) {
    throw new Error(`Jurnal sumber ${sourceKey} tidak seimbang.`);
  }
  return {
    source_key: sourceKey,
    source_type: sourceType,
    source_id: sourceId || '',
    entry_date: date,
    description,
    lines: cleanLines,
    completeness_warnings: warnings
  };
}

function accountCodeForCash(account) {
  return normalizeAccount(account) === 'bank' ? '1020' : '1010';
}

function buildCashTransactionEntry(transaction) {
  const amount = Number(transaction.amount) || 0;
  const sourceAccount = accountCodeForCash(transaction.source_account);
  const destinationAccount = accountCodeForCash(transaction.to_account);
  const category = String(transaction.category || '').trim().toLowerCase();
  const sourceId = idString(transaction._id);
  const sourceKey = `cash-transaction:${sourceId}`;
  let lines = [];
  let warning = [];

  if (transaction.type === 'in') {
    if (['penjualan_pos', 'penjualan'].includes(category)) return null;
    const account = destinationAccount;
    const capitalCategory = ['modal', 'setoran_modal', 'modal_awal'].includes(category);
    const creditAccount = capitalCategory ? '3010' : '2030';
    const activity = capitalCategory ? 'financing' : null;
    lines = [
      makeLine(account, amount, 'debit', activity, activity ? 'in' : null),
      makeLine(creditAccount, amount, 'credit')
    ];
    if (!capitalCategory) {
      warning.push(`Penerimaan "${transaction.description}" belum diklasifikasikan sebagai penjualan atau modal.`);
    }
  } else if (transaction.type === 'withdrawal') {
    lines = [
      makeLine('1010', amount, 'debit'),
      makeLine('1020', amount, 'credit')
    ];
  } else if (transaction.type === 'account_transfer' || transaction.type === 'petty_transfer') {
    lines = [
      makeLine(destinationAccount, amount, 'debit'),
      makeLine(sourceAccount, amount, 'credit')
    ];
  } else if (transaction.type === 'out') {
    lines = [
      makeLine('6020', amount, 'debit'),
      makeLine(sourceAccount, amount, 'credit', 'operating', 'out')
    ];
  } else {
    return null;
  }

  return makeEntry({
    sourceKey,
    sourceType: 'cash_transaction',
    sourceId,
    date: transaction.date,
    description: transaction.description || 'Transaksi kas/bank',
    lines,
    warnings: warning
  });
}

function buildPurchaseEntry(purchase) {
  const total = roundMoney(purchase.total_actual);
  if (total <= 0) return null;
  const paid = Math.min(total, roundMoney(purchase.amount_paid));
  const supplierCredit = Math.min(
    Math.max(0, total - paid),
    roundMoney(purchase.credit_applied)
  );
  const payable = roundMoney(Math.max(0, total - paid - supplierCredit));
  const cashCode = accountCodeForCash(
    purchase.payment_source || (purchase.payment_method === 'transfer' ? 'bank' : 'cash')
  );
  const sourceId = idString(purchase._id);
  const lines = [
    makeLine('1040', total, 'debit'),
    makeLine(cashCode, paid, 'credit', 'operating', 'out'),
    makeLine('2010', payable, 'credit'),
    makeLine('1050', supplierCredit, 'credit')
  ];
  return makeEntry({
    sourceKey: `purchase:${sourceId}`,
    sourceType: 'purchase',
    sourceId,
    date: purchase.purchased_at,
    description: `Pembelian ${purchase.purchase_number || sourceId}`,
    lines
  });
}

function buildDebtPaymentEntry(payment) {
  const amount = roundMoney(payment.amount);
  const appliedAmount = roundMoney(payment.applied_amount ?? payment.amount);
  const sourceId = idString(payment._id);
  const cashCode = payment.payment_method === 'transfer' ? '1020' : '1010';
  return makeEntry({
    sourceKey: `debt-payment:${sourceId}`,
    sourceType: 'debt_payment',
    sourceId,
    date: payment.paid_at,
    description: `Pembayaran utang pemasok ${idString(payment.purchase_id)}`,
    lines: [
      makeLine('2010', appliedAmount, 'debit'),
      makeLine('6020', Math.max(0, amount - appliedAmount), 'debit'),
      makeLine(cashCode, amount, 'credit', 'operating', 'out'),
      makeLine('1050', Math.max(0, appliedAmount - amount), 'credit')
    ]
  });
}

function buildOverheadEntry(overhead) {
  const amount = roundMoney(overhead.amount);
  if (amount <= 0) return null;
  const isCredit = overhead.payment_method === 'tempo';
  const sourceId = idString(overhead._id);
  return makeEntry({
    sourceKey: `overhead:${sourceId}`,
    sourceType: 'overhead',
    sourceId,
    date: overhead.expense_date,
    description: `Beban ${overhead.title}`,
    lines: [
      makeLine('6010', amount, 'debit'),
      makeLine(isCredit ? '2020' : overhead.payment_method === 'transfer' ? '1020' : '1010',
        amount,
        'credit',
        isCredit ? null : 'operating',
        isCredit ? null : 'out')
    ]
  });
}

function buildOverheadPaymentEntry(payment) {
  const amount = roundMoney(payment.amount);
  const sourceId = idString(payment._id);
  const cashCode = payment.payment_method === 'transfer' ? '1020' : '1010';
  return makeEntry({
    sourceKey: `overhead-payment:${sourceId}`,
    sourceType: 'overhead_payment',
    sourceId,
    date: payment.paid_at,
    description: 'Pembayaran utang overhead',
    lines: [
      makeLine('2020', amount, 'debit'),
      makeLine(cashCode, amount, 'credit', 'operating', 'out')
    ]
  });
}

async function replaceSourceEntries(entries, sourceType, startDate, endDate) {
  const sourceKeys = entries.map((entry) => entry.source_key);
  if (entries.length) {
    await FinancialJournal.bulkWrite(entries.map((entry) => ({
      updateOne: {
        filter: { source_key: entry.source_key },
        update: { $set: entry },
        upsert: true
      }
    })));
  }
  await FinancialJournal.deleteMany({
    source_type: sourceType,
    entry_date: { $gte: startDate, $lte: endDate },
    source_key: { $nin: sourceKeys }
  });
}

async function syncLocalJournal(openingDate, endDate) {
  const dateRange = { $gte: openingDate, $lte: endDate };
  const [transactions, purchases, debtPayments, overheads, overheadPayments] = await Promise.all([
    CashTransaction.find({ date: dateRange }).lean(),
    Purchase.find({ status: 'verified', purchased_at: dateRange }).lean(),
    DebtPayment.find({
      paid_at: dateRange,
      notes: { $ne: 'Uang muka / DP saat transaksi' }
    }).lean(),
    Overhead.find({ expense_date: dateRange }).lean(),
    OverheadPayment.find({ paid_at: dateRange }).lean()
  ]);
  const entries = [
    ...transactions.map(buildCashTransactionEntry).filter(Boolean),
    ...purchases.map(buildPurchaseEntry),
    ...debtPayments.map(buildDebtPaymentEntry),
    ...overheads.map(buildOverheadEntry).filter(Boolean),
    ...overheadPayments.map(buildOverheadPaymentEntry)
  ];
  await Promise.all(localSourceTypes.map((sourceType) =>
    replaceSourceEntries(
      entries.filter((entry) => entry.source_type === sourceType),
      sourceType,
      openingDate,
      endDate
    )
  ));
  return entries;
}

function summarizeLines(entries, cutoff, startDate = null) {
  const balances = new Map(accounts.map((account) => [account.code, { debit: 0, credit: 0 }]));
  const periodBalances = new Map(accounts.map((account) => [account.code, { debit: 0, credit: 0 }]));
  const cashFlows = new Map();
  for (const entry of entries) {
    const entryDate = new Date(entry.entry_date);
    if (entryDate > cutoff) continue;
    for (const line of entry.lines) {
      const current = balances.get(line.account_code);
      if (!current) continue;
      current.debit += Number(line.debit) || 0;
      current.credit += Number(line.credit) || 0;
      if (!startDate || entryDate >= startDate) {
        const periodBalance = periodBalances.get(line.account_code);
        periodBalance.debit += Number(line.debit) || 0;
        periodBalance.credit += Number(line.credit) || 0;
        if (line.cash_flow_activity && line.cash_flow_direction) {
          const key = `${line.cash_flow_activity}:${line.cash_flow_direction}`;
          const amount = Number(line.debit || line.credit) || 0;
          cashFlows.set(key, (cashFlows.get(key) || 0) + amount);
        }
      }
    }
  }
  return { balances, periodBalances, cashFlows };
}

function balanceFor(account, totals) {
  const total = totals.get(account.code) || { debit: 0, credit: 0 };
  return roundMoney(account.normal_side === 'debit'
    ? total.debit - total.credit
    : total.credit - total.debit);
}

function summarizeJournalIncome(entries, startDate = null, endDate = null) {
  return entries.reduce((summary, entry) => {
    const entryDate = new Date(entry.entry_date);
    if ((startDate && entryDate < startDate) || (endDate && entryDate > endDate)) return summary;
    for (const line of entry.lines) {
      const account = accountByCode.get(line.account_code);
      if (account?.type === 'revenue') {
        const amount = Number(line.credit || 0) - Number(line.debit || 0);
        summary.revenue += amount;
      } else if (account?.type === 'expense') {
        const amount = Number(line.debit || 0) - Number(line.credit || 0);
        summary.expenses += amount;
        if (account.code === '5010') summary.cost_of_goods_sold += amount;
        else summary.operating_expenses += amount;
      }
    }
    return summary;
  }, { revenue: 0, expenses: 0, cost_of_goods_sold: 0, operating_expenses: 0 });
}

function normalizePaymentMethod(method) {
  return String(method || '').trim().toLowerCase();
}

function addPaymentBreakdown(cashFlows, breakdown = []) {
  for (const payment of breakdown) {
    const method = normalizePaymentMethod(payment.method);
    const amount = Number(payment.total_income) || 0;
    const activity = 'operating';
    const direction = 'in';
    const accountCode = /cash|tunai/.test(method)
      ? '1010'
      : /bank|transfer|qris|card|debit|credit|edc|online|ewallet|e-wallet/.test(method)
        ? '1020'
        : '1090';
    const key = `${activity}:${direction}:${accountCode}`;
    cashFlows.set(key, (cashFlows.get(key) || 0) + amount);
  }
}

function getPaymentTotals(breakdown = []) {
  const totals = { cash: 0, bank: 0, clearing: 0, received: 0 };
  for (const payment of breakdown) {
    const method = normalizePaymentMethod(payment.method);
    const amount = Number(payment.total_income) || 0;
    totals.received += amount;
    if (/cash|tunai/.test(method)) totals.cash += amount;
    else if (/bank|transfer|qris|card|debit|credit|edc|online|ewallet|e-wallet/.test(method)) {
      totals.bank += amount;
    } else {
      totals.clearing += amount;
    }
  }
  return Object.fromEntries(
    Object.entries(totals).map(([key, value]) => [key, roundMoney(value)])
  );
}

class FinancialStatementsService {
  async getOpeningBalance() {
    const entry = await FinancialJournal.findOne({
      source_key: 'company-opening-balance',
      is_opening_balance: true
    }).lean();
    return entry;
  }

  async saveOpeningBalance(input = {}, user) {
    const effectiveDate = parseDate(input.effective_date, 'Tanggal saldo awal');
    const balances = input.balances;
    if (!Array.isArray(balances) || balances.length === 0) {
      const error = new Error('Isi saldo awal untuk akun neraca terlebih dahulu.');
      error.statusCode = 400;
      throw error;
    }
    const seenAccounts = new Set();
    const lines = [];
    for (const balance of balances) {
      const account = accountByCode.get(String(balance.account_code || ''));
      const amount = Number(balance.amount);
      if (!account || !account.opening || !Number.isFinite(amount) || amount < 0 ||
          seenAccounts.has(account.code)) {
        const error = new Error('Baris saldo awal tidak valid atau akun tercatat lebih dari sekali.');
        error.statusCode = 400;
        throw error;
      }
      seenAccounts.add(account.code);
      if (amount > 0) {
        lines.push(makeLine(account.code, amount, account.normal_side));
      }
    }
    const totals = lines.reduce((sum, line) => ({
      debit: sum.debit + line.debit,
      credit: sum.credit + line.credit
    }), { debit: 0, credit: 0 });
    if (lines.length < 2 || Math.abs(totals.debit - totals.credit) > 0.01) {
      const error = new Error(
        `Saldo awal belum seimbang. Total debit Rp ${roundMoney(totals.debit).toLocaleString('id-ID')} dan kredit Rp ${roundMoney(totals.credit).toLocaleString('id-ID')}.`
      );
      error.statusCode = 422;
      throw error;
    }

    const entry = makeEntry({
      sourceKey: 'company-opening-balance',
      sourceType: 'opening_balance',
      sourceId: 'company',
      date: effectiveDate,
      description: 'Saldo awal pembukuan SAK EMKM',
      lines
    });
    entry.is_opening_balance = true;
    entry.created_by = user?._id;
    await FinancialJournal.findOneAndUpdate(
      { source_key: entry.source_key },
      { $set: entry },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
    );
    await FinancialJournal.deleteMany({
      source_type: { $in: localSourceTypes },
      entry_date: { $lt: effectiveDate }
    });
    return this.getOpeningBalance();
  }

  async createManualJournal(input = {}, user) {
    const opening = await this.getOpeningBalance();
    if (!opening) {
      const error = new Error('Simpan saldo awal pembukuan sebelum mencatat jurnal penyesuaian.');
      error.statusCode = 409;
      throw error;
    }
    const entryDate = parseDate(input.entry_date, 'Tanggal jurnal');
    const openingDate = new Date(opening.entry_date);
    openingDate.setHours(0, 0, 0, 0);
    if (entryDate < openingDate) {
      const error = new Error('Tanggal jurnal tidak boleh sebelum tanggal saldo awal.');
      error.statusCode = 422;
      throw error;
    }
    const description = String(input.description || '').trim();
    if (!description || !Array.isArray(input.lines) || input.lines.length < 2) {
      const error = new Error('Keterangan dan minimal dua baris jurnal wajib diisi.');
      error.statusCode = 400;
      throw error;
    }
    const lines = input.lines.map((line) => {
      const account = accountByCode.get(String(line.account_code || ''));
      const debit = roundMoney(line.debit);
      const credit = roundMoney(line.credit);
      const activity = line.cash_flow_activity || null;
      if (!account || !Number.isFinite(Number(line.debit || 0)) ||
          !Number.isFinite(Number(line.credit || 0)) || debit < 0 || credit < 0 ||
          (debit > 0 && credit > 0) || (debit === 0 && credit === 0) ||
          (activity && !['operating', 'investing', 'financing', 'transfer'].includes(activity)) ||
          (activity && !['1010', '1020', '1090'].includes(account.code))) {
        const error = new Error('Baris jurnal tidak valid. Pilih akun, isi debit atau kredit, dan klasifikasikan arus kas hanya pada akun kas/bank.');
        error.statusCode = 400;
        throw error;
      }
      return {
        account_code: account.code,
        debit,
        credit,
        cash_flow_activity: activity,
        cash_flow_direction: activity ? debit > 0 ? 'in' : 'out' : null
      };
    });
    const sourceId = new mongoose.Types.ObjectId().toString();
    const entry = makeEntry({
      sourceKey: `manual-journal:${sourceId}`,
      sourceType: 'manual_journal',
      sourceId,
      date: entryDate,
      description,
      lines
    });
    entry.created_by = user?._id;
    return FinancialJournal.create(entry);
  }

  async listManualJournals(query = {}) {
    const filter = { source_type: 'manual_journal' };
    if (query.startDate || query.endDate) {
      filter.entry_date = {};
      if (query.startDate) filter.entry_date.$gte = parseDate(query.startDate, 'Tanggal awal jurnal');
      if (query.endDate) {
        const end = parseDate(query.endDate, 'Tanggal akhir jurnal');
        end.setHours(23, 59, 59, 999);
        filter.entry_date.$lte = end;
      }
    }
    return FinancialJournal.find(filter)
      .sort({ entry_date: -1, createdAt: -1 })
      .limit(100)
      .populate('created_by', 'name email')
      .lean();
  }

  async getStatements(query = {}) {
    const opening = await this.getOpeningBalance();
    if (!opening) {
      return {
        setup_required: true,
        accounts: accounts.filter((account) => account.opening),
        standard: 'SAK EMKM'
      };
    }
    const endDate = parseDate(query.endDate || query.asOfDate, 'Tanggal akhir laporan');
    endDate.setHours(23, 59, 59, 999);
    const startDate = parseDate(query.startDate || opening.entry_date, 'Tanggal awal laporan');
    startDate.setHours(0, 0, 0, 0);
    const openingDate = new Date(opening.entry_date);
    openingDate.setHours(0, 0, 0, 0);
    if (startDate > endDate) {
      const error = new Error('Tanggal awal laporan tidak boleh melewati tanggal akhir.');
      error.statusCode = 400;
      throw error;
    }
    if (startDate < openingDate) {
      const error = new Error('Tanggal awal laporan tidak boleh sebelum tanggal saldo awal pembukuan.');
      error.statusCode = 422;
      throw error;
    }
    if (endDate < openingDate) {
      const error = new Error('Tanggal laporan tidak boleh sebelum tanggal saldo awal pembukuan.');
      error.statusCode = 422;
      throw error;
    }
    const periodInvoiceTotal = await getInvoiceTotal(startDate, endDate);

    const warnings = [];
    const localEntries = await syncLocalJournal(openingDate, endDate);
    let periodProfitLoss = null;
    let cumulativeProfitLoss = null;
    let openingPeriodProfitLoss = null;
    try {
      const profitLossRequests = [
        profitLossService.calculateProfitLoss({
          period: 'custom',
          startDate: startDate.toISOString(),
          endDate: endDate.toISOString()
        }),
        profitLossService.calculateProfitLoss({
          period: 'custom',
          startDate: openingDate.toISOString(),
          endDate: endDate.toISOString()
        })
      ];
      if (startDate > openingDate) {
        const beforePeriod = new Date(startDate.getTime() - 1);
        profitLossRequests.push(profitLossService.calculateProfitLoss({
          period: 'custom',
          startDate: openingDate.toISOString(),
          endDate: beforePeriod.toISOString()
        }));
      }
      const profitLossResults = await Promise.all(profitLossRequests);
      [periodProfitLoss, cumulativeProfitLoss, openingPeriodProfitLoss] = profitLossResults;
    } catch (error) {
      warnings.push(`Data penjualan/HPP Amphitheater tidak dapat dimuat: ${error.message}`);
    }

    const entries = await FinancialJournal.find({
      entry_date: { $lte: endDate },
      $or: [
        { source_type: 'opening_balance' },
        { entry_date: { $gte: openingDate } }
      ]
    }).lean();
    warnings.push(...entries.flatMap((entry) => entry.completeness_warnings || []));
    const { balances, periodBalances, cashFlows } = summarizeLines(entries, endDate, startDate);
    const manualEntries = entries.filter((entry) => entry.source_type === 'manual_journal');
    const otherSourceEntries = entries.filter((entry) => entry.source_type !== 'manual_journal');
    const manualPeriodIncome = summarizeJournalIncome(manualEntries, startDate, endDate);
    const manualCumulativeIncome = summarizeJournalIncome(manualEntries, null, endDate);
    const { balances: otherSourceBalances, periodBalances: otherSourcePeriodBalances } =
      summarizeLines(otherSourceEntries, endDate, startDate);
    const openingCutoff = new Date(startDate.getTime() - 1);
    const { balances: openingPeriodBalances } = summarizeLines(entries, openingCutoff);
    const openingPeriodTotals = new Map(
      accounts.map((account) => [
        account.code,
        balanceFor(account, openingPeriodBalances)
      ])
    );
    const openingLines = opening.lines || [];
    if (periodProfitLoss) addPaymentBreakdown(cashFlows, periodProfitLoss.payment_breakdown);
    const accountBalances = accounts.map((account) => ({
      ...account,
      balance: balanceFor(account, balances)
    }));
    const cumulativePayments = getPaymentTotals(cumulativeProfitLoss?.payment_breakdown);
    const cumulativeRevenue = Number(cumulativeProfitLoss?.summary?.total_revenue) || 0;
    const periodCogsComplete = periodProfitLoss?.summary?.cogs_complete === true;
    const cumulativeCogsComplete = cumulativeProfitLoss?.summary?.cogs_complete === true;
    const periodCogs = periodCogsComplete
      ? Number(periodProfitLoss.summary.total_cogs) || 0
      : null;
    const cumulativeCogs = cumulativeCogsComplete
      ? Number(cumulativeProfitLoss.summary.total_cogs) || 0
      : null;
    const knownPeriodCogs =
      (Number(periodProfitLoss?.summary?.known_cogs) || 0) +
      manualPeriodIncome.cost_of_goods_sold;
    const paymentDifference = roundMoney(cumulativePayments.received - cumulativeRevenue);
    const addAccountBalance = (accountCode, amount) => {
      const account = accountBalances.find((item) => item.code === accountCode);
      if (account) account.balance = roundMoney(account.balance + amount);
    };
    addAccountBalance('1010', cumulativePayments.cash);
    addAccountBalance('1020', cumulativePayments.bank);
    addAccountBalance('1090', cumulativePayments.clearing);
    if (paymentDifference < 0) addAccountBalance('1030', Math.abs(paymentDifference));
    if (paymentDifference > 0) addAccountBalance('2030', paymentDifference);
    if (cumulativeCogs !== null) {
      addAccountBalance('1040', -cumulativeCogs);
    } else {
      warnings.push('Saldo persediaan belum final karena HPP kumulatif belum lengkap.');
    }
    const assets = accountBalances
      .filter((account) => account.type === 'asset')
      .map((account) => ({
        ...account,
        balance: account.normal_side === 'credit' ? -account.balance : account.balance
      }));
    const liabilities = accountBalances.filter((account) => account.type === 'liability');
    const equityAccounts = accountBalances.filter((account) => account.type === 'equity');
    const revenue = accountBalances.filter((account) => account.type === 'revenue');
    const expenses = accountBalances.filter((account) => account.type === 'expense');
    const periodRevenue = revenue.reduce((sum, account) => sum + balanceFor(account, periodBalances), 0);
    const periodExpense = expenses.reduce((sum, account) => sum + balanceFor(account, periodBalances), 0);
    const currentPeriodNetIncome = periodProfitLoss && periodCogsComplete
      ? roundMoney(
        Number(periodProfitLoss.summary.total_revenue || 0) -
        periodCogs -
        Number(periodProfitLoss.summary.operating_expenses || 0) +
        balanceFor(accountByCode.get('4020'), otherSourcePeriodBalances) -
        balanceFor(accountByCode.get('6020'), otherSourcePeriodBalances) +
        manualPeriodIncome.revenue -
        manualPeriodIncome.expenses
      )
      : null;
    const cumulativeNetIncome = cumulativeProfitLoss && cumulativeCogsComplete
      ? roundMoney(
        Number(cumulativeProfitLoss.summary.total_revenue || 0) -
        cumulativeCogs -
        Number(cumulativeProfitLoss.summary.operating_expenses || 0) +
        balanceFor(accountByCode.get('4020'), otherSourceBalances) -
        balanceFor(accountByCode.get('6020'), otherSourceBalances) +
        manualCumulativeIncome.revenue -
        manualCumulativeIncome.expenses
      )
      : null;
    const totalAssets = roundMoney(assets.reduce((sum, account) => sum + account.balance, 0));
    const totalLiabilities = roundMoney(
      liabilities.reduce((sum, account) => sum + account.balance, 0)
    );
    const totalEquity = roundMoney(
      equityAccounts.reduce((sum, account) => sum + account.balance, 0) +
      (cumulativeNetIncome || 0)
    );
    const balanceDifference = roundMoney(totalAssets - totalLiabilities - totalEquity);

    if (!periodProfitLoss || !cumulativeProfitLoss) {
      warnings.push('Neraca dan arus kas belum lengkap karena data penjualan Amphitheater tidak tersedia.');
    }
    if (periodProfitLoss && !periodCogsComplete) {
      const missingCount = periodProfitLoss.summary.cogs_missing_products?.length || 0;
      warnings.push(
        `HPP periode belum lengkap${missingCount ? `: ${missingCount} produk/menu belum dapat dihitung` : ''}.`
      );
    }
    if (cumulativeProfitLoss && !cumulativeCogsComplete) {
      warnings.push('HPP kumulatif belum lengkap; laba berjalan belum dapat ditetapkan.');
    }
    if (accountBalances.find((account) => account.code === '2030')?.balance > 0) {
      warnings.push('Ada penerimaan uang yang belum diklasifikasikan sebagai pendapatan atau modal.');
    }
    if (manualEntries.some((entry) => entry.lines.some((line) =>
      ['1010', '1020', '1090'].includes(line.account_code) &&
      (!line.cash_flow_activity || !line.cash_flow_direction)
    ))) {
      warnings.push('Ada jurnal kas/bank tanpa klasifikasi arus kas; laporan arus kas belum lengkap.');
    }
    if (assets.some((account) => account.balance < -0.01)) {
      warnings.push('Ada saldo aset negatif; periksa saldo awal atau pemakaian aset/kredit pemasok.');
    }
    if (Math.abs(balanceDifference) > 0.01) {
      warnings.push('Neraca belum seimbang. Periksa saldo awal dan klasifikasi transaksi.');
    }

    const openingPaymentTotals = getPaymentTotals(openingPeriodProfitLoss?.payment_breakdown);
    const openingCashAndBank = roundMoney(
      (openingPeriodTotals.get('1010') || 0) +
      (openingPeriodTotals.get('1020') || 0) +
      (openingPeriodTotals.get('1090') || 0) +
      (startDate.getTime() <= openingDate.getTime()
        ? opening.lines.reduce((sum, line) => {
          if (!['1010', '1020', '1090'].includes(line.account_code)) return sum;
          return sum + Number(line.debit || 0) - Number(line.credit || 0);
        }, 0)
        : 0) +
      openingPaymentTotals.cash +
      openingPaymentTotals.bank +
      openingPaymentTotals.clearing
    );
    const cashFlowActivities = ['operating', 'investing', 'financing'].map((activity) => {
      const inflow = roundMoney(cashFlows.get(`${activity}:in`) || 0);
      const outflow = roundMoney(cashFlows.get(`${activity}:out`) || 0);
      const posInflow = roundMoney(
        [...cashFlows.entries()]
          .filter(([key]) => key.startsWith(`${activity}:in:`))
          .reduce((sum, [, value]) => sum + value, 0)
      );
      return {
        activity,
        inflow: roundMoney(inflow + posInflow),
        outflow,
        net: roundMoney(inflow + posInflow - outflow)
      };
    });
    const netCashFlow = roundMoney(
      cashFlowActivities.reduce((sum, activity) => sum + activity.net, 0)
    );
    const endingCashAndBank = roundMoney(
      (assets.find((account) => account.code === '1010')?.balance || 0) +
      (assets.find((account) => account.code === '1020')?.balance || 0) +
      (assets.find((account) => account.code === '1090')?.balance || 0)
    );
    if (Math.abs(endingCashAndBank - openingCashAndBank - netCashFlow) > 0.01) {
      warnings.push('Arus kas belum dapat direkonsiliasi ke saldo kas/bank; periksa penerimaan yang belum diklasifikasikan.');
    }

    return {
      setup_required: false,
      standard: 'SAK EMKM',
      currency: 'IDR',
      opening_date: opening.entry_date,
      period: { start_date: startDate, end_date: endDate },
      balance_sheet: {
        assets,
        liabilities,
        equity: equityAccounts,
        current_period_profit: currentPeriodNetIncome,
        cumulative_profit: cumulativeNetIncome,
        total_assets: totalAssets,
        total_liabilities: totalLiabilities,
        total_equity: totalEquity,
        difference: balanceDifference,
        balanced: Math.abs(balanceDifference) <= 0.01
      },
      income_statement: {
        revenue: periodProfitLoss
          ? roundMoney(
            Number(periodProfitLoss.summary.total_revenue || 0) +
            balanceFor(accountByCode.get('4020'), otherSourcePeriodBalances) +
            manualPeriodIncome.revenue
          )
          : roundMoney(periodRevenue),
        cost_of_goods_sold: periodCogsComplete
          ? roundMoney(periodCogs + manualPeriodIncome.cost_of_goods_sold)
          : null,
        known_cost_of_goods_sold: roundMoney(knownPeriodCogs),
        invoice_count: periodInvoiceTotal.count,
        product_count: Number(periodProfitLoss?.summary?.cogs_product_count) || 0,
        operating_expenses: periodProfitLoss
          ? roundMoney(
            Number(periodProfitLoss.summary.operating_expenses || 0) +
            balanceFor(accountByCode.get('6020'), otherSourcePeriodBalances) +
            manualPeriodIncome.operating_expenses
          )
          : roundMoney(periodExpense),
        other_income: roundMoney(
          balanceFor(accountByCode.get('4020'), otherSourcePeriodBalances) +
          manualPeriodIncome.revenue
        ),
        other_expenses: roundMoney(
          balanceFor(accountByCode.get('6020'), otherSourcePeriodBalances) +
          manualPeriodIncome.expenses
        ),
        net_profit: currentPeriodNetIncome,
        hpp_complete: periodCogsComplete
      },
      cash_flow_statement: {
        method: 'direct',
        opening_cash_and_bank: openingCashAndBank,
        activities: cashFlowActivities,
        net_change: netCashFlow,
        ending_cash_and_bank: endingCashAndBank
      },
      notes: [
        'Laporan menggunakan basis akrual untuk pembelian, utang, overhead, dan penjualan yang terhubung.',
        'HPP penjualan dihitung dari resep produk POS dan harga beli rata-rata tertimbang dari pembelian terverifikasi; menu/bahan yang belum terpetakan membuat HPP berstatus parsial.',
        'Invoice pembelian digunakan untuk rekonsiliasi akuisisi persediaan, bukan sebagai pengganti HPP barang yang terjual.',
        'Saldo persediaan dihitung dari saldo awal ditambah pembelian terverifikasi dikurangi HPP penjualan; koreksi stok fisik perlu dicatat sebagai jurnal penyesuaian.',
        'Aset tetap, penyusutan, piutang, pinjaman, prive, dan transaksi di luar sumber terintegrasi harus dimasukkan pada saldo awal atau jurnal penyesuaian.',
        'Laporan ini disusun dalam format SAK EMKM dan tetap memerlukan pemeriksaan serta persetujuan akuntan.'
      ],
      warnings: [...new Set(warnings)],
      source_journal_count: entries.length,
      generated_at: new Date().toISOString()
    };
  }
}

module.exports = {
  accounts,
  addPaymentBreakdown,
  summarizeJournalIncome,
  summarizeLines,
  service: new FinancialStatementsService()
};
