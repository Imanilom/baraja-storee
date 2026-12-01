const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { OVERHEAD_CATEGORIES, PAYMENT_METHOD } = require('@purchasing/constants');
const Supplier = require('../src/modules/suppliers/supplier.model');
const Marketlist = require('../src/modules/marketlists/marketlist.model');
const Overhead = require('../src/modules/overheads/overhead.model');
const OverheadPayment = require('../src/modules/overheads/overhead-payment.model');
const Purchase = require('../src/modules/purchases/purchase.model');
const PurchaseItem = require('../src/modules/purchases/purchase-item.model');
const DebtPayment = require('../src/modules/purchases/debt-payment.model');
const PurchaseReconciliation = require('../src/modules/cash-flow/purchase-reconciliation.model');
const SupplierBankAlias = require('../src/modules/cash-flow/supplier-bank-alias.model');
const { savePurchaseReconciliations } = require('../src/modules/cash-flow/purchase-reconciliation-persistence.service');
const {
  reconcilePurchaseMutations,
  parseAmount,
  getBeneficiarySuggestion
} = require('../src/modules/cash-flow/purchase-reconciliation.service');

const run = async () => {
  assert.strictEqual(parseAmount('Rp 1.234.567'), 1234567);
  assert.strictEqual(parseAmount('-1,234.50'), -1235);
  assert.strictEqual(parseAmount('nominal tidak valid'), null);
  assert.strictEqual(
    getBeneficiarySuggestion('TR TO REMITT OCTOmobile TO ADRIAN BUDIANTO 001461405029 CENAIDJA syrup davinci'),
    'ADRIAN BUDIANTO'
  );

  const mongod = await MongoMemoryServer.create({
    binary: { version: '7.0.11' }
  });

  try {
    await mongoose.connect(mongod.getUri());
    const supplier = await Supplier.create({ name: 'PT Biji Kopi', code: 'SUP-01' });
    const purchaseDate = new Date('2026-04-01T04:00:00.000Z');
    const directPurchase = await Purchase.create({
      purchase_number: 'TRX-20260401-0001',
      supplier_id: supplier._id,
      invoice_ref: 'INV-778',
      payment_method: 'transfer',
      payment_source: 'bank',
      total_actual: 125000,
      purchased_at: purchaseDate
    });
    await PurchaseItem.create({
      purchase_id: directPurchase._id,
      product_name: 'Biji Kopi Arabika',
      unit_name: 'kg',
      actual_qty: 5,
      actual_unit_price: 25000,
      actual_subtotal: 125000
    });
    await Purchase.create({
      purchase_number: 'TRX-20260401-0002',
      supplier_id: supplier._id,
      invoice_ref: 'INV-780',
      payment_method: 'transfer',
      payment_source: 'bank',
      total_actual: 125000,
      purchased_at: purchaseDate
    });
    const tempoPurchase = await Purchase.create({
      purchase_number: 'TRX-20260401-0003',
      supplier_id: supplier._id,
      invoice_ref: 'INV-779',
      payment_method: 'tempo',
      payment_source: 'bank',
      amount_paid: 50000,
      total_actual: 150000,
      purchased_at: purchaseDate
    });
    await DebtPayment.create({
      purchase_id: tempoPurchase._id,
      amount: 50000,
      payment_method: 'transfer',
      paid_at: purchaseDate,
      notes: 'Uang muka / DP saat transaksi'
    });
    await DebtPayment.create({
      purchase_id: tempoPurchase._id,
      amount: 100000,
      payment_method: 'transfer',
      paid_at: new Date('2026-04-02T04:00:00.000Z'),
      reference_number: 'PAY-202'
    });

    const result = await reconcilePurchaseMutations({
      debitMode: 'positive',
      rows: [
        { rowNumber: 2, date: '2026-04-01', description: 'TRANSFER PT BIJI KOPI INV-778', amount: 'Rp 125.000' },
        { rowNumber: 3, date: '2026-04-01', description: 'PT BIJI KOPI', amount: 50000 },
        { rowNumber: 4, date: '2026-04-02', description: 'PT BIJI KOPI BAYAR INV-779', reference: 'PAY-202', amount: 100000 },
        { rowNumber: 5, date: '2026-04-01', description: 'PT BIJI KOPI INV-778', amount: 130000 },
        { rowNumber: 6, date: '2026-04-01', description: 'PT BIJI KOPI', amount: 125000 },
        { rowNumber: 7, date: '2026-04-01', description: 'PT BIJI KOPI', amount: 'tidak-valid' },
        { rowNumber: 8, date: '2026-04-01', description: 'SETORAN', amount: -20000 },
        { rowNumber: 9, date: '2026-04-01', description: 'SETORAN', amount: 20000, direction: 'CR' },
        { rowNumber: 10, date: '2026-04-01', description: 'PT BIJI KOPI', amount: 1000, direction: 'X' },
        { rowNumber: 11, date: '2026-04-01', description: 'Mutasi tanpa nominal', amount: '' }
      ]
    });

    assert.strictEqual(result.summary.debit_rows, 7);
    assert.strictEqual(result.summary.excluded_rows, 3);
    assert.deepStrictEqual(
      result.excluded_rows_details.map((row) => [row.rowNumber, row.reason, row.amount]),
      [
        [8, 'Nominal berlawanan dengan mode debit yang dipilih.', -20000],
        [9, 'Mutasi bertanda kredit/masuk.', 20000],
        [11, 'Nominal mutasi kosong.', null]
      ]
    );
    assert.strictEqual(result.summary.matched_rows, 3);
    assert.strictEqual(result.summary.unmatched_rows, 4);
    assert.strictEqual(result.summary.mismatch_percentage, 57.14);
    assert.strictEqual(result.rows[0].status, 'matched');
    assert.strictEqual(result.rows[0].purchase.purchase_id, String(directPurchase._id));
    assert.strictEqual(result.rows[0].purchase.invoice_reference, 'INV-778');
    assert.deepStrictEqual(result.rows[0].purchase.checks, {
      supplier_name: true,
      supplier_alias: false,
      supplier_reference: true,
      amount: true
    });
    assert.deepStrictEqual(result.rows[0].purchase.items, [{
      name: 'Biji Kopi Arabika',
      unit: 'kg',
      quantity: 5,
      unit_price: 25000,
      subtotal: 125000
    }]);
    assert.strictEqual(result.rows[2].status, 'matched');
    assert.strictEqual(result.rows[3].status, 'amount_mismatch');
    assert.strictEqual(result.rows[3].candidates[0].checks.supplier_reference, true);
    assert.strictEqual(result.rows[3].candidates[0].checks.amount, false);
    assert.strictEqual(result.rows[4].status, 'ambiguous');
    assert.strictEqual(result.rows[4].candidates[0].checks.supplier_reference, false);
    assert.strictEqual(result.rows[5].status, 'invalid_amount');
    assert.strictEqual(result.rows[6].status, 'invalid_direction');

    const davinciSupplier = await Supplier.create({ name: 'DAVINCI', code: 'SUP-DAVINCI' });
    const toffinSupplier = await Supplier.create({ name: 'TOFFIN', code: 'SUP-TOFFIN' });
    const davinciPurchase = await Purchase.create({
      purchase_number: 'TRX-20260412-0018',
      supplier_id: davinciSupplier._id,
      payment_method: 'transfer',
      payment_source: 'bank',
      total_actual: 372000,
      purchased_at: new Date('2026-04-12T04:00:00.000Z')
    });
    const toffinPurchase = await Purchase.create({
      purchase_number: 'TRX-20260401-0004',
      supplier_id: toffinSupplier._id,
      payment_method: 'transfer',
      payment_source: 'bank',
      total_actual: 1170000,
      purchased_at: new Date('2026-04-01T04:00:00.000Z')
    });
    const statementRow = {
      rowNumber: 511,
      date: '2026-04-12',
      description: 'TR TO REMITT OCTOmobile TO ADRIAN CENAIDJA syrup davinci',
      amount: 'Rp 1.170.000'
    };
    const initialResult = await reconcilePurchaseMutations({
      debitMode: 'positive',
      rows: [statementRow]
    });
    assert.strictEqual(initialResult.rows[0].status, 'amount_mismatch');
    assert.strictEqual(initialResult.rows[0].candidates[0].amount, 372000);
    assert.ok(initialResult.rows[0].manual_candidates.some(
      (candidate) => candidate.key === `purchase:${toffinPurchase._id}`
    ));

    const manuallyMatched = await reconcilePurchaseMutations({
      debitMode: 'positive',
      rows: [statementRow],
      manualSelections: { 511: [`purchase:${toffinPurchase._id}`] }
    });
    assert.strictEqual(manuallyMatched.rows[0].status, 'manual_matched');
    assert.strictEqual(manuallyMatched.rows[0].purchases[0].purchase_id, String(toffinPurchase._id));
    assert.strictEqual(manuallyMatched.rows[0].manual_amount_difference, 0);
    assert.strictEqual(manuallyMatched.summary.manual_matched_rows, 1);
    assert.strictEqual(manuallyMatched.summary.unmatched_rows, 0);
    assert.strictEqual(manuallyMatched.summary.mismatch_percentage, 0);

    const manuallySelectedWithDifferentAmount = await reconcilePurchaseMutations({
      debitMode: 'positive',
      rows: [statementRow],
      manualSelections: { 511: [`purchase:${davinciPurchase._id}`] }
    });
    assert.strictEqual(manuallySelectedWithDifferentAmount.rows[0].status, 'manual_matched');
    assert.strictEqual(manuallySelectedWithDifferentAmount.rows[0].manual_amount_difference, 798000);
    assert.strictEqual(manuallySelectedWithDifferentAmount.summary.mismatch_percentage, 100);

    const sanitasSupplier = await Supplier.create({ name: 'Sanitas', code: 'SUP-SANITAS' });
    const smallSanitasPurchase = await Purchase.create({
      purchase_number: 'TRX-20260412-0010',
      supplier_id: sanitasSupplier._id,
      payment_method: 'cash',
      payment_source: 'cash',
      total_actual: 40000,
      purchased_at: new Date('2026-04-12T00:00:00.000Z')
    });
    const largeSanitasPurchase = await Purchase.create({
      purchase_number: 'TRX-20260412-0009',
      supplier_id: sanitasSupplier._id,
      payment_method: 'cash',
      payment_source: 'cash',
      total_actual: 625000,
      purchased_at: new Date('2026-04-12T00:00:00.000Z')
    });
    const reimbursementRow = {
      rowNumber: 6,
      date: '2026-04-12',
      description: 'TR TO REMITT OCTOmobile TO IMAN WIGUNA belanja sanitas',
      amount: 'Rp 665.000'
    };
    const reimbursementPreview = await reconcilePurchaseMutations({
      debitMode: 'positive',
      rows: [reimbursementRow]
    });
    assert.strictEqual(reimbursementPreview.rows[0].status, 'matched');
    assert.strictEqual(reimbursementPreview.rows[0].combination_match, true);
    assert.strictEqual(reimbursementPreview.rows[0].match_total, 665000);
    assert.strictEqual(reimbursementPreview.rows[0].purchases.length, 2);
    assert.ok(reimbursementPreview.rows[0].manual_candidates.some(
      (candidate) => candidate.key === `purchase:${smallSanitasPurchase._id}`
    ));
    assert.ok(reimbursementPreview.rows[0].manual_candidates.some(
      (candidate) => candidate.key === `purchase:${largeSanitasPurchase._id}`
    ));

    const reimbursementMatch = await reconcilePurchaseMutations({
      debitMode: 'positive',
      rows: [reimbursementRow],
      manualSelections: {
        6: [`purchase:${smallSanitasPurchase._id}`, `purchase:${largeSanitasPurchase._id}`]
      }
    });
    assert.strictEqual(reimbursementMatch.rows[0].status, 'manual_matched');
    assert.strictEqual(reimbursementMatch.rows[0].purchases.length, 2);
    assert.strictEqual(reimbursementMatch.rows[0].manual_purchase_total, 665000);
    assert.strictEqual(reimbursementMatch.rows[0].manual_amount_difference, 0);

    const ambiguousSupplier = await Supplier.create({ name: 'Supplier Pilihan', code: 'SUP-PILIHAN' });
    for (const [index, amount] of [100000, 200000, 150000, 150000].entries()) {
      await Purchase.create({
        purchase_number: `TRX-20260412-01${index}`,
        supplier_id: ambiguousSupplier._id,
        payment_method: 'cash',
        payment_source: 'cash',
        total_actual: amount,
        purchased_at: new Date('2026-04-12T00:00:00.000Z')
      });
    }
    const ambiguousCombination = await reconcilePurchaseMutations({
      debitMode: 'positive',
      rows: [{
        rowNumber: 20,
        date: '2026-04-12',
        description: 'TRANSFER belanja supplier pilihan',
        amount: 300000
      }]
    });
    assert.strictEqual(ambiguousCombination.rows[0].status, 'unmatched');

    const savedResult = await savePurchaseReconciliations({
      rows: [{
        rowNumber: 511,
        date: statementRow.date,
        description: statementRow.description,
        reference: '',
        amount: 1170000,
        candidateKeys: [`purchase:${toffinPurchase._id}`],
        matchType: 'manual',
        beneficiaryName: 'Adrian Budianto'
      }]
    });
    assert.deepStrictEqual(savedResult, {
      saved_count: 1,
      alias_saved_count: 1,
      alias_conflict_count: 0,
      alias_skipped_count: 0
    });
    assert.strictEqual(await PurchaseReconciliation.countDocuments(), 1);
    const alias = await SupplierBankAlias.findOne({ normalized_alias: 'adrian budianto' }).lean();
    assert.strictEqual(String(alias.supplier_id), String(toffinSupplier._id));

    const recognizedAlias = await reconcilePurchaseMutations({
      debitMode: 'positive',
      rows: [{
        rowNumber: 512,
        date: statementRow.date,
        description: 'TR TO REMITT OCTOmobile TO ADRIAN BUDIANTO 001461405029 CENAIDJA',
        amount: 1170000
      }]
    });
    assert.strictEqual(recognizedAlias.rows[0].status, 'matched');
    assert.strictEqual(recognizedAlias.rows[0].purchase.supplier_id, String(toffinSupplier._id));
    assert.strictEqual(recognizedAlias.rows[0].purchase.checks.supplier_alias, true);

    const aliasConflict = await savePurchaseReconciliations({
      rows: [{
        rowNumber: 513,
        date: '2026-04-12',
        description: 'TR TO ADRIAN BUDIYANTO',
        amount: 372000,
        candidateKeys: [`purchase:${davinciPurchase._id}`],
        matchType: 'manual',
        beneficiaryName: 'Adrian Budianto'
      }]
    });
    assert.strictEqual(aliasConflict.alias_conflict_count, 1);
    assert.strictEqual(String((await SupplierBankAlias.findOne({ normalized_alias: 'adrian budianto' })).supplier_id), String(toffinSupplier._id));
    assert.strictEqual(await PurchaseReconciliation.countDocuments(), 2);

    const downPayment = await DebtPayment.findOne({ notes: 'Uang muka / DP saat transaksi' });
    const savedDownPayment = await savePurchaseReconciliations({
      rows: [{
        rowNumber: 514,
        date: '2026-04-01',
        description: 'PEMBAYARAN UANG MUKA',
        amount: 50000,
        candidateKeys: [`purchase-dp-payment:${downPayment._id}`],
        matchType: 'automatic'
      }]
    });
    assert.strictEqual(savedDownPayment.saved_count, 1);
    const savedDownPaymentRecord = await PurchaseReconciliation.findOne({
      statement_description: 'PEMBAYARAN UANG MUKA'
    }).lean();
    assert.deepStrictEqual(savedDownPaymentRecord.debt_payment_ids.map(String), [String(downPayment._id)]);
    assert.deepStrictEqual(savedDownPaymentRecord.purchase_ids.map(String), [String(tempoPurchase._id)]);

    const overheadUserId = new mongoose.Types.ObjectId();
    const marketlistSupplier = await Supplier.create({
      name: 'Supplier Marketlist',
      code: 'SUP-MARKETLIST'
    });
    const marketlist = await Marketlist.create({
      marketlist_number: 'ML-20260415-0001',
      date: new Date('2026-04-15T00:00:00.000Z'),
      required_date: new Date('2026-04-16T00:00:00.000Z'),
      created_by: overheadUserId
    });
    const marketlistPurchase = await Purchase.create({
      purchase_number: 'TRX-20260415-0001',
      marketlist_id: marketlist._id,
      supplier_id: marketlistSupplier._id,
      payment_method: 'transfer',
      payment_source: 'bank',
      total_actual: 225000,
      purchased_at: new Date('2026-04-15T04:00:00.000Z')
    });
    await PurchaseItem.create({
      purchase_id: marketlistPurchase._id,
      product_name: 'Susu UHT 1L',
      unit_name: 'kotak',
      actual_qty: 5,
      actual_unit_price: 45000,
      actual_subtotal: 225000
    });
    const marketlistPreview = await reconcilePurchaseMutations({
      debitMode: 'positive',
      rows: [{
        rowNumber: 39,
        date: '2026-04-15',
        description: 'TRANSFER SUPPLIER MARKETLIST',
        amount: 225000
      }]
    });
    assert.strictEqual(marketlistPreview.rows[0].status, 'matched');
    assert.strictEqual(marketlistPreview.rows[0].purchase.marketlist_number, 'ML-20260415-0001');
    assert.deepStrictEqual(marketlistPreview.rows[0].purchase.items, [{
      name: 'Susu UHT 1L',
      unit: 'kotak',
      quantity: 5,
      unit_price: 45000,
      subtotal: 225000
    }]);

    const transferOverhead = await Overhead.create({
      title: 'Tagihan listrik toko',
      category: OVERHEAD_CATEGORIES.LISTRIK_AIR_GAS,
      amount: 450000,
      payment_method: PAYMENT_METHOD.TRANSFER,
      expense_date: new Date('2026-04-15T04:00:00.000Z'),
      recorded_by: overheadUserId
    });
    const overheadPreview = await reconcilePurchaseMutations({
      debitMode: 'positive',
      rows: [{
        rowNumber: 40,
        date: '2026-04-15',
        description: 'TRANSFER TAGIHAN LISTRIK TOKO',
        amount: 450000
      }]
    });
    assert.strictEqual(overheadPreview.rows[0].status, 'matched');
    assert.strictEqual(overheadPreview.rows[0].purchase.key, `overhead-transfer:${transferOverhead._id}`);
    const manuallyCheckedOverhead = await reconcilePurchaseMutations({
      debitMode: 'positive',
      rows: [{
        rowNumber: 42,
        date: '2026-04-15',
        description: 'TR TO REMITT OCTOMOBILE',
        amount: 450000
      }],
      manualSelections: {
        42: [`overhead-transfer:${transferOverhead._id}`]
      }
    });
    assert.strictEqual(manuallyCheckedOverhead.rows[0].status, 'manual_matched');
    assert.strictEqual(
      manuallyCheckedOverhead.rows[0].purchases[0].key,
      `overhead-transfer:${transferOverhead._id}`
    );
    const cashWithdrawalPreview = await reconcilePurchaseMutations({
      debitMode: 'positive',
      rows: [{
        rowNumber: 43,
        date: '2026-04-15',
        description: 'TR TO REMITT OCTOMOBILE tarik cash',
        amount: 200000
      }]
    });
    assert.strictEqual(cashWithdrawalPreview.rows[0].status, 'cash_withdrawal');
    assert.strictEqual(cashWithdrawalPreview.rows[0].purchase, undefined);
    assert.strictEqual(cashWithdrawalPreview.rows[0].manual_candidates, undefined);
    const cardlessWithdrawalPreview = await reconcilePurchaseMutations({
      debitMode: 'positive',
      rows: [{
        rowNumber: 44,
        date: '2026-04-15',
        description: 'ATM CARDLESS WITHDRAWAL ATM/CDM 0000000709279094200 7094 ZZQ4 OCTO Mobile VIDYA IKAWATI tarik tunai',
        amount: 200000
      }]
    });
    assert.strictEqual(cardlessWithdrawalPreview.rows[0].status, 'cash_withdrawal');
    assert.strictEqual(cardlessWithdrawalPreview.rows[0].purchase, undefined);
    assert.strictEqual(cardlessWithdrawalPreview.rows[0].manual_candidates, undefined);
    const savedOverhead = await savePurchaseReconciliations({
      rows: [{
        rowNumber: 40,
        date: '2026-04-15',
        description: 'TRANSFER TAGIHAN LISTRIK TOKO',
        amount: 450000,
        candidateKeys: [`overhead-transfer:${transferOverhead._id}`],
        matchType: 'automatic'
      }]
    });
    assert.strictEqual(savedOverhead.saved_count, 1);
    const savedOverheadRecord = await PurchaseReconciliation.findOne({
      statement_description: 'TRANSFER TAGIHAN LISTRIK TOKO'
    }).lean();
    assert.deepStrictEqual(savedOverheadRecord.overhead_ids.map(String), [String(transferOverhead._id)]);

    const tempoOverhead = await Overhead.create({
      title: 'Perbaikan mesin',
      category: OVERHEAD_CATEGORIES.PEMELIHARAAN_ASET,
      amount: 800000,
      payment_method: PAYMENT_METHOD.TEMPO,
      expense_date: new Date('2026-04-10T04:00:00.000Z'),
      recorded_by: overheadUserId
    });
    const overheadPayment = await OverheadPayment.create({
      overhead_id: tempoOverhead._id,
      amount: 300000,
      payment_method: PAYMENT_METHOD.TRANSFER,
      paid_at: new Date('2026-04-16T04:00:00.000Z'),
      reference_number: 'OVH-PAY-01',
      recorded_by: overheadUserId
    });
    const overheadPaymentPreview = await reconcilePurchaseMutations({
      debitMode: 'positive',
      rows: [{
        rowNumber: 41,
        date: '2026-04-16',
        description: 'TRANSFER OVH-PAY-01',
        amount: 300000
      }]
    });
    assert.strictEqual(overheadPaymentPreview.rows[0].status, 'matched');
    assert.strictEqual(
      overheadPaymentPreview.rows[0].purchase.key,
      `overhead-payment-transfer:${overheadPayment._id}`
    );
    await savePurchaseReconciliations({
      rows: [{
        rowNumber: 41,
        date: '2026-04-16',
        description: 'TRANSFER OVH-PAY-01',
        amount: 300000,
        candidateKeys: [`overhead-payment-transfer:${overheadPayment._id}`],
        matchType: 'automatic'
      }]
    });
    const savedOverheadPaymentRecord = await PurchaseReconciliation.findOne({
      statement_description: 'TRANSFER OVH-PAY-01'
    }).lean();
    assert.deepStrictEqual(
      savedOverheadPaymentRecord.overhead_payment_ids.map(String),
      [String(overheadPayment._id)]
    );

    const duplicateRows = await reconcilePurchaseMutations({
      debitMode: 'positive',
      rows: [
        { rowNumber: 2, date: '2026-04-01', description: 'PT BIJI KOPI INV-778', amount: 125000 },
        { rowNumber: 3, date: '2026-04-01', description: 'PT BIJI KOPI INV-778', amount: 125000 }
      ]
    });
    assert.strictEqual(duplicateRows.summary.matched_rows, 0);
    assert.strictEqual(duplicateRows.summary.mismatch_percentage, 100);
    assert.deepStrictEqual(duplicateRows.rows.map((row) => row.status), ['ambiguous', 'ambiguous']);

    const splitSupplier = await Supplier.create({ name: 'Supplier Split', code: 'SUP-SPLIT' });
    const splitPurchase = await Purchase.create({
      purchase_number: 'TRX-20260401-0001-SPLIT',
      supplier_id: splitSupplier._id,
      invoice_ref: 'PO-SPLIT-665',
      payment_method: 'transfer',
      payment_source: 'bank',
      total_actual: 665000,
      purchased_at: new Date('2026-04-01T04:00:00.000Z')
    });
    const splitTransferRows = [
      {
        rowNumber: 30,
        date: '2026-04-12',
        description: 'TRANSFER TO SUPPLIER SPLIT PO-SPLIT-665',
        reference: 'PO-SPLIT-665',
        amount: 200000
      },
      {
        rowNumber: 31,
        date: '2026-04-12',
        description: 'TRANSFER TO SUPPLIER SPLIT PO-SPLIT-665',
        reference: 'PO-SPLIT-665',
        amount: 200000
      },
      {
        rowNumber: 32,
        date: '2026-04-14',
        description: 'TRANSFER TO SUPPLIER SPLIT PO-SPLIT-665',
        reference: 'PO-SPLIT-665',
        amount: 265000
      }
    ];
    const splitTransferPreview = await reconcilePurchaseMutations({
      debitMode: 'positive',
      rows: splitTransferRows
    });
    assert.deepStrictEqual(splitTransferPreview.rows.map((row) => row.status), [
      'matched',
      'matched',
      'matched'
    ]);
    assert.ok(splitTransferPreview.rows.every((row) =>
      row.split_transfer_match &&
      row.purchase.purchase_id === String(splitPurchase._id) &&
      row.split_transfer_total === 665000 &&
      row.split_transfer_count === 3
    ));

    const savedSplitTransfers = await savePurchaseReconciliations({
      rows: splitTransferPreview.rows.map((row) => ({
        rowNumber: row.rowNumber,
        date: row.date,
        description: row.description,
        reference: row.reference,
        amount: row.amount,
        candidateKeys: [row.purchase.key],
        matchType: 'automatic',
        splitTransferMatch: row.split_transfer_match
      }))
    });
    assert.strictEqual(savedSplitTransfers.saved_count, 3);
    const splitTransferRecords = await PurchaseReconciliation.find({
      split_transfer_match: true
    }).lean();
    assert.strictEqual(splitTransferRecords.length, 3);
    assert.strictEqual(new Set(splitTransferRecords.map((record) => record.fingerprint)).size, 3);

    const repeatedSplitUpload = await reconcilePurchaseMutations({
      debitMode: 'positive',
      rows: splitTransferRows
    });
    assert.deepStrictEqual(repeatedSplitUpload.rows.map((row) => row.status), [
      'already_reconciled',
      'already_reconciled',
      'already_reconciled'
    ]);
    assert.ok(repeatedSplitUpload.rows.every((row) => row.split_transfer_match));

    const savedCombination = await savePurchaseReconciliations({
      rows: [{
        rowNumber: reimbursementRow.rowNumber,
        date: reimbursementRow.date,
        description: reimbursementRow.description,
        reference: '',
        amount: 665000,
        candidateKeys: [
          `purchase:${smallSanitasPurchase._id}`,
          `purchase:${largeSanitasPurchase._id}`
        ],
        matchType: 'automatic'
      }]
    });
    assert.strictEqual(savedCombination.saved_count, 1);
    const repeatedUpload = await reconcilePurchaseMutations({
      debitMode: 'positive',
      rows: [reimbursementRow]
    });
    assert.strictEqual(repeatedUpload.rows[0].status, 'already_reconciled');
    assert.strictEqual(repeatedUpload.rows[0].combination_match, true);
    assert.strictEqual(repeatedUpload.rows[0].match_total, 665000);
    assert.strictEqual(repeatedUpload.summary.already_reconciled_rows, 1);
    assert.strictEqual(repeatedUpload.summary.unmatched_rows, 0);

    console.log('Purchase mutation reconciliation tests passed.');
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
};

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
