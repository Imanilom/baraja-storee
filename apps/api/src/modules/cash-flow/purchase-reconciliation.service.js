const crypto = require('crypto');
const Purchase = require('../purchases/purchase.model');
const PurchaseItem = require('../purchases/purchase-item.model');
const DebtPayment = require('../purchases/debt-payment.model');
const Overhead = require('../overheads/overhead.model');
const OverheadPayment = require('../overheads/overhead-payment.model');
const SupplierBankAlias = require('./supplier-bank-alias.model');
const PurchaseReconciliation = require('./purchase-reconciliation.model');

const MAX_STATEMENT_ROWS = 2000;
const MAX_MANUAL_CANDIDATES = 30;
const MANUAL_DATE_WINDOW_DAYS = 90;
const MAX_AUTO_COMBINATION_CANDIDATES = 40;
const MAX_AUTO_COMBINATION_SUMS = 10000;
const INITIAL_DOWN_PAYMENT_NOTE = 'Uang muka / DP saat transaksi';

const normalizePhrase = (value) => String(value || '')
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

const isCashWithdrawalDescription = (description) => {
  const phrase = normalizePhrase(description);
  return /\b(?:tarik\s+(?:tunai|cash)|penarikan\s+(?:tunai|cash)|cash\s+withdrawal|atm\s+withdrawal|cardless\s+withdrawal)\b/
    .test(phrase);
};

const containsPhrase = (text, phrase) => {
  const normalizedPhrase = normalizePhrase(phrase);
  if (normalizedPhrase.length < 4) return false;
  return ` ${normalizePhrase(text)} `.includes(` ${normalizedPhrase} `);
};

const getBeneficiarySuggestion = (description) => {
  const segments = String(description || '').split(/\bTO\b/i);
  if (segments.length < 2) return '';
  return String(segments[segments.length - 1])
    .split(/\s+\d{6,}/)[0]
    .replace(/[|,;]+$/g, '')
    .trim()
    .slice(0, 100);
};

const normalizeDirection = (value) => normalizePhrase(value).replace(/\s/g, '');

const isDebitDirection = (value) => ['d', 'db', 'dr', 'debit', 'debet', 'out', 'keluar']
  .includes(normalizeDirection(value));

const isCreditDirection = (value) => ['c', 'cr', 'credit', 'kredit', 'in', 'masuk']
  .includes(normalizeDirection(value));

const parseAmount = (value) => {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? Math.sign(value) * Math.round(Math.abs(value)) : null;
  }
  if (typeof value !== 'string' || !value.trim()) return null;

  const raw = value.trim();
  const negative = /^\s*-/.test(raw) || /^\s*\(.*\)\s*$/.test(raw) || /-\s*$/.test(raw);
  const numeric = raw.replace(/[^\d.,]/g, '');
  if (!/\d/.test(numeric)) return null;

  const lastSeparator = Math.max(numeric.lastIndexOf('.'), numeric.lastIndexOf(','));
  let normalized;
  if (lastSeparator < 0) {
    normalized = numeric;
  } else {
    const separators = (numeric.match(/[.,]/g) || []).length;
    const decimalLength = numeric.length - lastSeparator - 1;
    if (separators > 1 && decimalLength === 3) {
      normalized = numeric.replace(/[.,]/g, '');
    } else if (decimalLength > 0 && decimalLength <= 2) {
      normalized = `${numeric.slice(0, lastSeparator).replace(/[.,]/g, '')}.${numeric.slice(lastSeparator + 1)}`;
    } else {
      normalized = numeric.replace(/[.,]/g, '');
    }
  }

  const amount = Number(normalized);
  if (!Number.isFinite(amount)) return null;
  return (negative ? -1 : 1) * Math.round(amount);
};

const parseStatementDate = (value) => {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value !== 'string' || !value.trim()) return null;

  const raw = value.trim();
  const dayFirst = raw.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (dayFirst) {
    const date = new Date(Number(dayFirst[3]), Number(dayFirst[2]) - 1, Number(dayFirst[1]));
    if (
      date.getFullYear() === Number(dayFirst[3]) &&
      date.getMonth() === Number(dayFirst[2]) - 1 &&
      date.getDate() === Number(dayFirst[1])
    ) return date;
    return null;
  }

  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
};

const createStatementFingerprint = (row, { includeRowNumberWithReference = false } = {}) => {
  const date = parseStatementDate(row.date);
  const day = date ? date.toISOString().slice(0, 10) : '';
  const reference = normalizePhrase(row.reference);
  const identity = reference
    ? includeRowNumberWithReference
      ? `${reference}:${normalizePhrase(row.description)}:${row.rowNumber}`
      : reference
    : `${normalizePhrase(row.description)}:${row.rowNumber}`;
  return crypto.createHash('sha256')
    .update(`${day}|${identity}|${parseAmount(row.amount)}`)
    .digest('hex');
};

const makeCandidate = ({
  key,
  kind,
  purchase,
  amount,
  date,
  reference,
  items = []
}) => ({
  key,
  kind,
  amount: Math.round(Number(amount) || 0),
  date,
  purchaseId: String(purchase._id),
  supplierId: String(purchase.supplier_id?._id || purchase.supplier_id || ''),
  purchaseNumber: purchase.purchase_number || '',
  invoiceReference: purchase.invoice_ref || '',
  supplierName: purchase.supplier_id?.name || '',
  purchaseTotal: Math.round(Number(purchase.total_actual) || 0),
  marketlistId: String(purchase.marketlist_id?._id || purchase.marketlist_id || ''),
  marketlistNumber: purchase.marketlist_id?.marketlist_number || '',
  marketlistDate: purchase.marketlist_id?.date || null,
  items,
  reference: reference || '',
  purchaseDate: purchase.purchased_at || null
});

const scoreCandidate = (row, candidate) => {
  const narrative = `${row.description} ${row.reference}`;
  const supplierMatch = containsPhrase(narrative, candidate.supplierName);
  const supplierAliasMatch = (candidate.supplierAliases || [])
    .some((alias) => containsPhrase(narrative, alias));
  const invoiceReferenceMatch = containsPhrase(narrative, candidate.invoiceReference);
  const candidateReferences = [
    candidate.reference,
    candidate.purchaseNumber,
    candidate.invoiceReference,
    candidate.title,
    candidate.vendorRecipient
  ].filter(Boolean);
  const referenceMatch = candidateReferences.some((reference) => containsPhrase(narrative, reference));
  if (!supplierMatch && !supplierAliasMatch && !referenceMatch) return null;

  let score = (referenceMatch ? 100 : 0) +
    (supplierAliasMatch ? 120 : 0) +
    (supplierMatch ? 50 : 0);
  const statementDate = parseStatementDate(row.date);
  const candidateDate = parseStatementDate(candidate.date);
  if (statementDate && candidateDate) {
    const daysApart = Math.abs(statementDate.getTime() - candidateDate.getTime()) / 86400000;
    if (daysApart <= 1) score += 20;
    else if (daysApart <= 7) score += 10;
  }

  return { score, supplierMatch, supplierAliasMatch, referenceMatch, invoiceReferenceMatch };
};

const indexCandidates = (candidates) => {
  const index = new Map();
  candidates.forEach((candidate) => {
    const identifiers = [
      candidate.supplierName,
      ...(candidate.supplierAliases || []),
      candidate.reference,
      candidate.purchaseNumber,
      candidate.invoiceReference,
      candidate.title,
      candidate.vendorRecipient
    ];
    const phrases = new Set(identifiers.map(normalizePhrase).filter((phrase) => phrase.length >= 4));
    phrases.forEach((phrase) => {
      const entries = index.get(phrase) || [];
      entries.push(candidate);
      index.set(phrase, entries);
    });
  });
  return index;
};

const getCandidatePool = (row, index) => {
  const words = normalizePhrase(`${row.description} ${row.reference}`).split(' ').filter(Boolean);
  const candidates = new Set();
  const maxPhraseWords = 24;
  for (let start = 0; start < words.length; start += 1) {
    const endLimit = Math.min(words.length, start + maxPhraseWords);
    for (let end = start + 1; end <= endLimit; end += 1) {
      (index.get(words.slice(start, end).join(' ')) || [])
        .forEach((candidate) => candidates.add(candidate));
    }
  }
  return [...candidates];
};

const createManualCandidateIndex = (candidates) => {
  const byAmount = new Map();
  const byDate = [];
  candidates.forEach((candidate) => {
    const amountCandidates = byAmount.get(candidate.amount) || [];
    amountCandidates.push(candidate);
    byAmount.set(candidate.amount, amountCandidates);
    const date = parseStatementDate(candidate.date);
    if (date) byDate.push({ candidate, timestamp: date.getTime() });
  });
  byDate.sort((first, second) => first.timestamp - second.timestamp);
  return { byAmount, byDate };
};

const createSupplierDateCandidateIndex = (candidates) => {
  const index = new Map();
  candidates.forEach((candidate) => {
    const date = parseStatementDate(candidate.date);
    if (!date || !candidate.supplierId) return;
    const key = `${candidate.supplierId}|${date.toISOString().slice(0, 10)}`;
    const entries = index.get(key) || [];
    entries.push(candidate);
    index.set(key, entries);
  });
  return index;
};

const findUniqueExactCombination = (candidates, targetAmount) => {
  if (
    candidates.length < 2 ||
    candidates.length > MAX_AUTO_COMBINATION_CANDIDATES
  ) return null;

  const sums = new Map([[0, [[]]]]);
  for (const candidate of candidates) {
    if (candidate.amount <= 0 || candidate.amount > targetAmount) continue;
    const currentSums = [...sums.entries()].map(([sum, combinations]) => [
      sum,
      combinations.map((combination) => [...combination])
    ]);
    for (const [sum, combinations] of currentSums) {
      const nextSum = sum + candidate.amount;
      if (nextSum > targetAmount) continue;
      const existing = sums.get(nextSum) || [];
      for (const combination of combinations) {
        if (existing.length < 2) existing.push([...combination, candidate]);
      }
      sums.set(nextSum, existing);
      if (sums.size > MAX_AUTO_COMBINATION_SUMS) return null;
    }
  }

  const combinations = sums.get(targetAmount) || [];
  return combinations.length === 1 && combinations[0].length > 1
    ? combinations[0]
    : null;
};

const candidateSummary = (candidate, signals, amountDifference = 0, includeItems = true) => ({
  key: candidate.key,
  type: candidate.kind,
  title: candidate.title || '',
  category: candidate.category || '',
  purchase_id: candidate.purchaseId,
  supplier_id: candidate.supplierId,
  purchase_number: candidate.purchaseNumber,
  marketlist_id: candidate.marketlistId || '',
  marketlist_number: candidate.marketlistNumber || '',
  marketlist_date: candidate.marketlistDate || null,
  supplier_name: candidate.supplierName,
  reference: candidate.reference || candidate.invoiceReference,
  date: candidate.date,
  amount: candidate.amount,
  amount_difference: amountDifference,
  purchase_total: candidate.purchaseTotal,
  invoice_reference: candidate.invoiceReference,
  items: includeItems ? candidate.items : [],
  checks: {
    supplier_name: signals.supplierMatch,
    supplier_alias: signals.supplierAliasMatch,
    supplier_reference: signals.invoiceReferenceMatch,
    amount: amountDifference === 0
  },
  matched_by: [
    ...(signals.invoiceReferenceMatch ? ['no. nota supplier'] : []),
    ...(signals.supplierAliasMatch ? ['nama penerima transfer'] : []),
    ...(signals.referenceMatch && !signals.invoiceReferenceMatch ? ['referensi transaksi'] : []),
    ...(signals.supplierMatch ? ['nama supplier'] : [])
  ]
});

const getManualCandidateOptions = (row, candidateIndex, manualIndex) => {
  const date = parseStatementDate(row.date);
  const windowMs = MANUAL_DATE_WINDOW_DAYS * 86400000;
  const options = new Set([
    ...getCandidatePool(row, candidateIndex),
    ...(manualIndex.byAmount.get(row.amount) || [])
  ]);
  if (date) {
    let low = 0;
    let high = manualIndex.byDate.length;
    const minimum = date.getTime() - windowMs;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (manualIndex.byDate[middle].timestamp < minimum) low = middle + 1;
      else high = middle;
    }
    for (let index = low; index < manualIndex.byDate.length; index += 1) {
      const entry = manualIndex.byDate[index];
      if (entry.timestamp > date.getTime() + windowMs) break;
      options.add(entry.candidate);
    }
  }

  return [...options]
    .map((candidate) => {
      const signals = scoreCandidate(row, candidate);
      const candidateDate = parseStatementDate(candidate.date);
      const daysApart = date && candidateDate
        ? Math.abs(date.getTime() - candidateDate.getTime()) / 86400000
        : Number.POSITIVE_INFINITY;
      return { candidate, signals, daysApart };
    })
    .sort((first, second) => (
      Number(second.candidate.amount === row.amount) - Number(first.candidate.amount === row.amount) ||
      (second.signals?.score || 0) - (first.signals?.score || 0) ||
      first.daysApart - second.daysApart
    ))
    .slice(0, MAX_MANUAL_CANDIDATES)
    .map(({ candidate, signals }) => candidateSummary(
      candidate,
      signals || {
        supplierMatch: false,
        supplierAliasMatch: false,
        referenceMatch: false,
        invoiceReferenceMatch: false
      },
      row.amount - candidate.amount,
      false
    ));
};

const buildCandidates = async () => {
  const [purchases, debtPayments, aliases, transferOverheads, transferOverheadPayments] = await Promise.all([
    Purchase.find()
      .populate('supplier_id', 'name')
      .populate('marketlist_id', 'marketlist_number date')
      .select('_id purchase_number invoice_ref payment_method payment_source amount_paid total_actual purchased_at supplier_id marketlist_id')
      .lean(),
    DebtPayment.find()
      .populate({
        path: 'purchase_id',
        populate: { path: 'supplier_id', select: 'name' }
      })
      .select('_id purchase_id amount paid_at reference_number payment_method notes')
      .lean(),
    SupplierBankAlias.find()
      .select('normalized_alias supplier_id')
      .lean(),
    Overhead.find({ payment_method: 'transfer' })
      .select('_id title category amount expense_date vendor_recipient invoice_ref')
      .lean(),
    OverheadPayment.find({ payment_method: 'transfer' })
      .populate('overhead_id', 'title category')
      .select('_id overhead_id amount paid_at reference_number')
      .lean()
  ]);
  const aliasesBySupplier = new Map();
  aliases.forEach((alias) => {
    const supplierId = String(alias.supplier_id);
    const supplierAliases = aliasesBySupplier.get(supplierId) || [];
    supplierAliases.push(alias.normalized_alias);
    aliasesBySupplier.set(supplierId, supplierAliases);
  });

  const purchaseItems = await PurchaseItem.find({
    purchase_id: { $in: purchases.map((purchase) => purchase._id) }
  })
    .select('purchase_id product_name unit_name actual_qty actual_unit_price actual_subtotal')
    .lean();
  const itemsByPurchase = new Map();
  purchaseItems.forEach((item) => {
    const key = String(item.purchase_id);
    const items = itemsByPurchase.get(key) || [];
    items.push({
      name: item.product_name || '',
      unit: item.unit_name || '',
      quantity: Number(item.actual_qty) || 0,
      unit_price: Math.round(Number(item.actual_unit_price) || 0),
      subtotal: Math.round(Number(item.actual_subtotal) || 0)
    });
    itemsByPurchase.set(key, items);
  });

  const candidates = [];
  const manualCandidates = [];
  const paymentsByPurchase = new Map();
  debtPayments.forEach((payment) => {
    const purchaseId = payment.purchase_id?._id;
    if (!purchaseId) return;
    const key = String(purchaseId);
    const payments = paymentsByPurchase.get(key) || [];
    payments.push(payment);
    paymentsByPurchase.set(key, payments);
  });

  purchases.forEach((purchase) => {
    const paymentSource = purchase.payment_source ||
      (purchase.payment_method === 'transfer' ? 'bank' : 'cash');

    if (purchase.payment_method === 'tempo') {
      const downPayment = Number(purchase.amount_paid) || 0;
      const purchasePayments = paymentsByPurchase.get(String(purchase._id)) || [];
      if (downPayment > 0 && purchasePayments.length === 0) {
        const candidate = makeCandidate({
          key: `purchase-dp-purchase:${purchase._id}`,
          kind: 'Uang muka pembelian',
          purchase,
          amount: downPayment,
          date: purchase.purchased_at,
          reference: purchase.invoice_ref,
          items: itemsByPurchase.get(String(purchase._id)) || []
        });

        manualCandidates.push(candidate);
        if (paymentSource === 'bank') candidates.push(candidate);
      }
      return;
    }

    const candidate = makeCandidate({
      key: `purchase:${purchase._id}`,
      kind: 'Pembelian langsung',
      purchase,
      amount: purchase.total_actual,
      date: purchase.purchased_at,
      reference: purchase.invoice_ref,
      items: itemsByPurchase.get(String(purchase._id)) || []
    });
    manualCandidates.push(candidate);
    if (paymentSource === 'bank') candidates.push(candidate);
  });

  transferOverheads.forEach((overhead) => {
    const candidate = {
      key: `overhead-transfer:${overhead._id}`,
      kind: 'Overhead transfer',
      amount: Math.round(Number(overhead.amount) || 0),
      date: overhead.expense_date,
      reference: overhead.invoice_ref || '',
      title: overhead.title || '',
      vendorRecipient: overhead.vendor_recipient || '',
      category: overhead.category || '',
      supplierId: '',
      supplierName: '',
      supplierAliases: [],
      purchaseNumber: '',
      invoiceReference: '',
      purchaseTotal: Math.round(Number(overhead.amount) || 0),
      items: []
    };
    candidates.push(candidate);
    manualCandidates.push(candidate);
  });

  transferOverheadPayments.forEach((payment) => {
    if (!payment.overhead_id) return;
    const candidate = {
      key: `overhead-payment-transfer:${payment._id}`,
      kind: 'Pembayaran overhead transfer',
      amount: Math.round(Number(payment.amount) || 0),
      date: payment.paid_at,
      reference: payment.reference_number || '',
      title: payment.overhead_id.title || '',
      category: payment.overhead_id.category || '',
      supplierId: '',
      supplierName: '',
      supplierAliases: [],
      purchaseNumber: '',
      invoiceReference: '',
      purchaseTotal: Math.round(Number(payment.amount) || 0),
      items: []
    };
    candidates.push(candidate);
    manualCandidates.push(candidate);
  });

  debtPayments.forEach((payment) => {
    const purchase = payment.purchase_id;
    if (!purchase) return;
    if (payment.payment_method !== 'transfer') return;
    if (payment.notes === INITIAL_DOWN_PAYMENT_NOTE) {
      const candidate = makeCandidate({
        key: `purchase-dp-payment:${payment._id}`,
        kind: 'Uang muka pembelian',
        purchase,
        amount: payment.amount,
        date: payment.paid_at,
        reference: payment.reference_number || purchase.invoice_ref,
        items: itemsByPurchase.get(String(purchase._id)) || []
      });
      candidates.push(candidate);
      manualCandidates.push(candidate);
      return;
    }
    const candidate = makeCandidate({
      key: `debt-payment:${payment._id}`,
      kind: 'Pembayaran hutang',
      purchase,
      amount: payment.amount,
      date: payment.paid_at,
      reference: payment.reference_number || purchase.invoice_ref,
      items: itemsByPurchase.get(String(purchase._id)) || []
    });
    candidates.push(candidate);
    manualCandidates.push(candidate);
  });

  const attachSupplierAliases = (candidate) => ({
    ...candidate,
    supplierAliases: aliasesBySupplier.get(candidate.supplierId) || []
  });
  const manualPurchaseCandidatesByKey = new Map(
    manualCandidates
      .filter((candidate) => candidate.key.startsWith('purchase:'))
      .map((candidate) => [candidate.key, candidate])
  );
  const splitPurchaseCandidates = purchases.map((purchase) => {
    const directPurchaseKey = `purchase:${purchase._id}`;
    return manualPurchaseCandidatesByKey.get(directPurchaseKey) || makeCandidate({
      key: `purchase-total:${purchase._id}`,
      kind: 'Total PO',
      purchase,
      amount: purchase.total_actual,
      date: purchase.purchased_at,
      reference: purchase.invoice_ref,
      items: itemsByPurchase.get(String(purchase._id)) || []
    });
  });
  return {
    candidates: candidates.map(attachSupplierAliases),
    manualCandidates: manualCandidates.map(attachSupplierAliases),
    splitPurchaseCandidates: splitPurchaseCandidates.map(attachSupplierAliases)
  };
};

const reconcilePurchaseMutations = async ({
  rows,
  debitMode = 'positive',
  manualSelections = {}
} = {}) => {
  if (!Array.isArray(rows) || rows.length === 0) {
    const error = new Error('Data baris rekening koran wajib diisi.');
    error.statusCode = 400;
    throw error;
  }
  if (rows.length > MAX_STATEMENT_ROWS) {
    const error = new Error(`Maksimal ${MAX_STATEMENT_ROWS} baris rekening koran per rekonsiliasi.`);
    error.statusCode = 413;
    throw error;
  }
  if (!['positive', 'negative'].includes(debitMode)) {
    const error = new Error('Mode nominal debit tidak valid.');
    error.statusCode = 400;
    throw error;
  }
  if (!manualSelections || typeof manualSelections !== 'object' || Array.isArray(manualSelections)) {
    const error = new Error('Pilihan transaksi manual tidak valid.');
    error.statusCode = 400;
    throw error;
  }

  const statementRows = [];
  let excludedRows = 0;
  const excludedRowsDetails = [];
  rows.forEach((input, index) => {
    const source = input && typeof input === 'object' ? input : {};
    const amountValue = source.amount;
    const rowNumber = Number.isInteger(Number(source.rowNumber)) ? Number(source.rowNumber) : index + 2;
    const date = source.date instanceof Date ? source.date.toISOString() : String(source.date || '');
    const description = String(source.description || '').slice(0, 500);
    const reference = String(source.reference || '').slice(0, 200);
    const direction = String(source.direction || '').trim();
    const amount = parseAmount(amountValue);
    const excludeRow = (reason) => {
      excludedRows++;
      excludedRowsDetails.push({
        rowNumber,
        date,
        description,
        reference,
        direction,
        amount,
        reason
      });
    };

    if (amountValue === null || amountValue === undefined || String(amountValue).trim() === '') {
      excludeRow('Nominal mutasi kosong.');
      return;
    }

    if (direction && isCreditDirection(direction)) {
      excludeRow('Mutasi bertanda kredit/masuk.');
      return;
    }
    const invalidDirection = Boolean(direction) && !isDebitDirection(direction);
    if (!direction && amount !== null && (debitMode === 'positive' ? amount <= 0 : amount >= 0)) {
      excludeRow('Nominal berlawanan dengan mode debit yang dipilih.');
      return;
    }
    statementRows.push({
      rowNumber,
      date,
      description,
      reference,
      status: invalidDirection
        ? 'invalid_direction'
        : amount === null
          ? 'invalid_amount'
          : isCashWithdrawalDescription(source.description)
            ? 'cash_withdrawal'
            : 'unmatched',
      amount: amount === null ? null : Math.abs(amount),
      reason: invalidDirection
        ? 'Penanda debit/kredit tidak dikenali.'
        : amount === null
          ? 'Nominal debit tidak dapat dibaca.'
          : isCashWithdrawalDescription(source.description)
            ? 'Keterangan menyebut tarik tunai; cocokkan sebagai transfer internal Bank → Kas.'
            : 'Tidak ditemukan transaksi pembelian yang cocok.'
    });
  });

  if (statementRows.length === 0) {
    const error = new Error('Tidak ada baris debit yang dapat direkonsiliasi. Periksa pemetaan kolom dan mode nominal.');
    error.statusCode = 400;
    throw error;
  }

  const { candidates, manualCandidates, splitPurchaseCandidates } = await buildCandidates();
  const candidateIndex = indexCandidates(candidates);
  const manualCandidateTextIndex = indexCandidates(manualCandidates);
  const manualCandidateIndex = createManualCandidateIndex(manualCandidates);
  const candidatesByKey = new Map(
    [...manualCandidates, ...splitPurchaseCandidates].map((candidate) => [candidate.key, candidate])
  );
  const rowsByNumber = new Map(statementRows.map((row) => [String(row.rowNumber), row]));
  const selectionKeysByRow = new Map();
  const fingerprints = statementRows.flatMap((row) => [
    createStatementFingerprint(row),
    createStatementFingerprint(row, { includeRowNumberWithReference: true })
  ]);
  const savedReconciliations = await PurchaseReconciliation.find({
    fingerprint: { $in: fingerprints }
  })
    .select('fingerprint candidate_keys split_transfer_match')
    .lean();
  const savedReconciliationsByFingerprint = new Map(
    savedReconciliations.map((saved) => [saved.fingerprint, saved])
  );
  const supplierDateCandidateIndex = createSupplierDateCandidateIndex(manualCandidates);

  statementRows.forEach((row) => {
    if (row.status !== 'unmatched') return;
    const saved = savedReconciliationsByFingerprint.get(
      createStatementFingerprint(row, { includeRowNumberWithReference: true })
    ) || savedReconciliationsByFingerprint.get(createStatementFingerprint(row));
    if (!saved) return;
    row.status = 'already_reconciled';
    row.reason = 'Mutasi ini sudah pernah direkonsiliasi dan tersimpan.';
    row.splitTransferMatch = Boolean(saved.split_transfer_match);
    row.matchCandidates = (saved.candidate_keys || [])
      .map((key) => candidatesByKey.get(key))
      .filter(Boolean);
    row.combinationMatch = row.matchCandidates.length > 1 &&
      row.matchCandidates.reduce((total, candidate) => total + candidate.amount, 0) === row.amount;
    row.matchSignals = row.matchCandidates.map((candidate) => scoreCandidate(row, candidate) || {
      supplierMatch: false,
      supplierAliasMatch: false,
      referenceMatch: false,
      invoiceReferenceMatch: false
    });
  });

  Object.entries(manualSelections).forEach(([rowNumber, selectedKeys]) => {
    const row = rowsByNumber.get(rowNumber);
    if (!row || row.status !== 'unmatched' || row.amount === null) {
      const error = new Error('Pilihan manual merujuk ke baris rekening koran yang tidak tersedia.');
      error.statusCode = 400;
      throw error;
    }
    const candidateKeys = Array.isArray(selectedKeys) ? [...new Set(selectedKeys)] : [selectedKeys];
    if (candidateKeys.length === 0 || candidateKeys.some((key) =>
      typeof key !== 'string' || !candidatesByKey.has(key)
    )) {
      const error = new Error('Transaksi yang dipilih tidak tersedia untuk rekonsiliasi.');
      error.statusCode = 400;
      throw error;
    }
    selectionKeysByRow.set(rowNumber, candidateKeys);
  });
  statementRows.forEach((row) => {
    if (row.status !== 'unmatched' || row.amount === null) return;
    const selectedCandidateKeys = selectionKeysByRow.get(String(row.rowNumber));
    if (selectedCandidateKeys) {
      row.matchCandidates = selectedCandidateKeys.map((key) => candidatesByKey.get(key));
      row.matchSignals = row.matchCandidates.map((candidate) => scoreCandidate(row, candidate) || {
        supplierMatch: false,
        supplierAliasMatch: false,
        referenceMatch: false,
        invoiceReferenceMatch: false
      });
      row.manualPurchaseTotal = row.matchCandidates.reduce(
        (total, candidate) => total + candidate.amount,
        0
      );
      row.manualAmountDifference = row.amount - row.manualPurchaseTotal;
      row.status = 'manual_matched';
      row.reason = row.manualAmountDifference === 0
        ? 'Transaksi dipilih manual; total pilihan sama dengan nominal mutasi.'
        : 'Transaksi dipilih manual; periksa kembali selisih nominal.';
      return;
    }
    const identified = getCandidatePool(row, candidateIndex)
      .map((candidate) => {
        const signals = scoreCandidate(row, candidate);
        return signals ? { candidate, signals } : null;
      })
      .filter(Boolean);

    const referenceMatches = identified.filter(({ signals }) => signals.referenceMatch);
    const identityMatches = referenceMatches.length > 0 ? referenceMatches : identified;
    const exactAmount = identityMatches.filter(({ candidate }) => candidate.amount === row.amount);
    const matches = exactAmount.length > 0 ? exactAmount : identityMatches;
    const highestScore = Math.max(...matches.map(({ signals }) => signals.score));
    const topMatches = matches.filter(({ signals }) => signals.score === highestScore);

    if (exactAmount.length > 0 && topMatches.length === 1) {
      row.matchCandidate = topMatches[0].candidate;
      row.matchSignals = topMatches[0].signals;
      row.status = 'matched';
      row.reason = 'Nominal sama persis dan identitas transaksi cocok.';
    } else if (exactAmount.length > 0) {
      row.status = 'ambiguous';
      row.reason = 'Lebih dari satu transaksi memiliki nominal dan identitas yang cocok.';
      row.candidates = topMatches.slice(0, 3).map(({ candidate, signals }) => candidateSummary(candidate, signals));
    } else {
      const statementDate = parseStatementDate(row.date);
      const statementDay = statementDate?.toISOString().slice(0, 10);
      const matchingSuppliers = new Set(
        getCandidatePool(row, manualCandidateTextIndex)
          .filter((candidate) => {
            const signals = scoreCandidate(row, candidate);
            return signals && (signals.supplierMatch || signals.supplierAliasMatch);
          })
          .map((candidate) => candidate.supplierId)
          .filter(Boolean)
      );
      const combination = statementDay && matchingSuppliers.size === 1 && referenceMatches.length === 0
        ? findUniqueExactCombination(
          supplierDateCandidateIndex.get(`${[...matchingSuppliers][0]}|${statementDay}`) || [],
          row.amount
        )
        : null;
      if (combination) {
        row.matchCandidates = combination;
        row.matchSignals = combination.map((candidate) => scoreCandidate(row, candidate));
        row.combinationMatch = true;
        row.status = 'matched';
        row.reason = 'Total beberapa transaksi supplier yang sama pada tanggal yang sama cocok dengan nominal mutasi.';
      } else if (identified.length === 0) {
        return;
      } else if (topMatches.length === 1) {
        const { candidate, signals } = topMatches[0];
        row.status = 'amount_mismatch';
        row.reason = 'Nama atau referensi cocok, tetapi nominal berbeda.';
        row.candidates = [candidateSummary(candidate, signals, row.amount - candidate.amount)];
      } else {
        row.status = 'ambiguous';
        row.reason = 'Identitas transaksi cocok dengan beberapa kandidat, tetapi nominal tidak sama.';
        row.candidates = topMatches.slice(0, 3).map(({ candidate, signals }) => (
          candidateSummary(candidate, signals, row.amount - candidate.amount)
        ));
      }
    }
  });

  const possibleSplitTransferGroups = splitPurchaseCandidates
    .map((candidate) => {
      const entries = statementRows
        .filter((row) => ['unmatched', 'amount_mismatch', 'ambiguous'].includes(row.status))
        .map((row) => {
          const signals = scoreCandidate(row, candidate);
          return signals &&
            signals.referenceMatch &&
            (signals.supplierMatch || signals.supplierAliasMatch)
            ? { row, signals }
            : null;
        })
        .filter(Boolean);
      const total = entries.reduce((sum, entry) => sum + entry.row.amount, 0);
      return entries.length > 1 && total === candidate.amount
        ? { candidate, entries, total }
        : null;
    })
    .filter(Boolean);
  const splitGroupCountByRow = new Map();
  possibleSplitTransferGroups.forEach(({ entries }) => {
    entries.forEach(({ row }) => {
      splitGroupCountByRow.set(row, (splitGroupCountByRow.get(row) || 0) + 1);
    });
  });
  possibleSplitTransferGroups.forEach(({ candidate, entries, total }) => {
    if (entries.some(({ row }) => splitGroupCountByRow.get(row) !== 1)) return;
    entries.forEach(({ row, signals }) => {
      row.matchCandidate = candidate;
      row.matchSignals = signals;
      row.splitTransferMatch = true;
      row.splitTransferTotal = total;
      row.splitTransferCount = entries.length;
      row.status = 'matched';
      row.reason = 'Beberapa transfer dengan supplier dan referensi PO yang sama cocok dengan total PO.';
    });
  });

  const claimed = new Map();
  statementRows.forEach((row) => {
    if (row.status === 'matched' && row.matchCandidate) {
      const matches = claimed.get(row.matchCandidate.key) || [];
      matches.push({ row, candidate: row.matchCandidate, signals: row.matchSignals });
      claimed.set(row.matchCandidate.key, matches);
    } else if (
      (row.status === 'matched' && row.matchCandidates) ||
      row.status === 'manual_matched' ||
      row.status === 'already_reconciled'
    ) {
      row.matchCandidates.forEach((candidate, index) => {
        const matches = claimed.get(candidate.key) || [];
        matches.push({ row, candidate, signals: row.matchSignals[index] });
        claimed.set(candidate.key, matches);
      });
    }
  });
  claimed.forEach((matchingEntries) => {
    const matchingRows = [...new Set(matchingEntries.map((entry) => entry.row))];
    if (matchingRows.length < 2) return;
    const splitTransferMatch = matchingEntries.every(({ row, candidate }) =>
      row.splitTransferMatch && row.matchCandidate?.key === candidate.key
    ) && matchingRows.reduce((total, row) => total + row.amount, 0) === matchingEntries[0].candidate.amount;
    if (splitTransferMatch) {
      matchingRows.forEach((row) => {
        row.splitTransferCount = matchingRows.length;
        row.splitTransferTotal = matchingEntries[0].candidate.amount;
      });
      return;
    }
    matchingEntries.forEach(({ row, candidate, signals }) => {
      if (row.status === 'already_reconciled') return;
      row.status = 'ambiguous';
      row.reason = 'Beberapa baris mutasi mengarah ke transaksi pembelian yang sama.';
      row.candidates = [candidateSummary(candidate, signals)];
      delete row.matchCandidate;
      delete row.matchSignals;
      delete row.matchCandidates;
      delete row.manualPurchaseTotal;
      delete row.manualAmountDifference;
    });
  });

  const matchedCount = statementRows.filter((row) => row.status === 'matched').length;
  const manualMatchedCount = statementRows.filter((row) => row.status === 'manual_matched').length;
  const alreadyReconciledCount = statementRows.filter((row) => row.status === 'already_reconciled').length;
  const cashWithdrawalCount = statementRows.filter((row) => row.status === 'cash_withdrawal').length;
  const unmatchedCount = statementRows.length - matchedCount - manualMatchedCount -
    alreadyReconciledCount - cashWithdrawalCount;
  const manualAmountMismatchCount = statementRows.filter((row) =>
    row.status === 'manual_matched' && row.manualAmountDifference !== 0
  ).length;
  const counts = statementRows.reduce((result, row) => {
    result[row.status] = (result[row.status] || 0) + 1;
    return result;
  }, {});
  const reconciliationRows = statementRows.length - cashWithdrawalCount;
  const mismatchPercentage = reconciliationRows
    ? Number((((unmatchedCount + manualAmountMismatchCount) / reconciliationRows) * 100).toFixed(2))
    : 0;

  return {
    summary: {
      statement_rows: rows.length,
      debit_rows: statementRows.length,
      excluded_rows: excludedRows,
      matched_rows: matchedCount,
      manual_matched_rows: manualMatchedCount,
      already_reconciled_rows: alreadyReconciledCount,
      cash_withdrawal_rows: cashWithdrawalCount,
      unmatched_rows: unmatchedCount,
      mismatch_percentage: mismatchPercentage,
      mismatch_denominator: 'baris debit rekening koran selain tarik tunai',
      counts
    },
    excluded_rows_details: excludedRowsDetails,
    rows: statementRows.map((row) => {
      const result = { ...row };
      result.beneficiary_suggestion = getBeneficiarySuggestion(row.description);
      if (row.status === 'matched') {
        if (row.matchCandidate) {
          result.purchase = candidateSummary(
            row.matchCandidate,
            row.matchSignals,
            row.splitTransferMatch ? row.amount - row.matchCandidate.amount : 0
          );
          result.split_transfer_match = Boolean(row.splitTransferMatch);
          if (row.splitTransferMatch) {
            result.split_transfer_total = row.splitTransferTotal;
            result.split_transfer_count = row.splitTransferCount;
          }
        }
        if (row.matchCandidates) {
          result.purchases = row.matchCandidates.map((candidate, index) => candidateSummary(
            candidate,
            row.matchSignals[index]
          ));
          result.combination_match = Boolean(row.combinationMatch);
          result.match_total = row.matchCandidates.reduce((total, candidate) => total + candidate.amount, 0);
        }
        delete result.matchCandidate;
        delete result.matchSignals;
        delete result.matchCandidates;
      }
      if (row.status === 'manual_matched') {
        result.purchases = row.matchCandidates.map((candidate, index) => candidateSummary(
          candidate,
          row.matchSignals[index]
        ));
        result.manual_purchase_total = row.manualPurchaseTotal;
        result.manual_amount_difference = row.manualAmountDifference;
        delete result.matchCandidates;
        delete result.matchSignals;
        delete result.manualPurchaseTotal;
        delete result.manualAmountDifference;
        delete result.matchCandidate;
        delete result.matchSignals;
      }
      if (row.status === 'already_reconciled') {
        result.purchases = row.matchCandidates.map((candidate, index) => candidateSummary(
          candidate,
          row.matchSignals[index]
        ));
        result.combination_match = row.combinationMatch;
        result.split_transfer_match = row.splitTransferMatch;
        if (row.splitTransferMatch && row.matchCandidates.length === 1) {
          result.split_transfer_total = row.matchCandidates[0].amount;
        }
        if (row.combinationMatch) {
          result.match_total = row.matchCandidates.reduce((total, candidate) => total + candidate.amount, 0);
        }
        delete result.matchCandidates;
        delete result.matchSignals;
      }
      if (row.amount !== null &&
          !['invalid_amount', 'invalid_direction', 'cash_withdrawal'].includes(row.status)) {
        result.manual_candidates = getManualCandidateOptions(
          row,
          manualCandidateTextIndex,
          manualCandidateIndex
        );
      }
      return result;
    })
  };
};

module.exports = {
  reconcilePurchaseMutations,
  parseAmount,
  normalizePhrase,
  isCashWithdrawalDescription,
  parseStatementDate,
  createStatementFingerprint,
  getBeneficiarySuggestion,
  scoreCandidate,
  isDebitDirection,
  isCreditDirection,
  MAX_STATEMENT_ROWS
};
