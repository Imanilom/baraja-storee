const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
require('../src/database/registerModels');
const InvoicePeriodCreditLedger = require('../src/modules/invoices/invoice-period-credit.model');
const invoicePeriodCreditService = require('../src/modules/invoices/invoice-period-credit.service');

const run = async () => {
  const mongod = await MongoMemoryServer.create({
    binary: { version: '7.0.11' }
  });

  try {
    await mongoose.connect(mongod.getUri());
    const sourceCredit = await invoicePeriodCreditService.recordCredit({
      source_period_start: '2026-11-21',
      source_period_end: '2026-11-27',
      amount: 4609000,
      reference_number: 'BANK-OVERPAY-001'
    });
    assert.strictEqual(sourceCredit.amount, 4609000);
    await assert.rejects(
      invoicePeriodCreditService.recordCredit({
        source_period_start: '2026-11-21',
        source_period_end: '2026-11-27',
        amount: 4609000
      }),
      /sudah pernah dicatat/
    );

    const sourcePeriodSummary = await invoicePeriodCreditService.applyCreditsToWeek(
      '2026-11-21',
      '2026-11-27',
      57172867.22
    );
    assert.strictEqual(sourcePeriodSummary.applied_amount, 0);
    assert.strictEqual(sourcePeriodSummary.remaining_balance, 4609000);

    const nextPeriodSummary = await invoicePeriodCreditService.applyCreditsToWeek(
      '2026-11-28',
      '2026-12-04',
      57496867.22
    );
    assert.strictEqual(nextPeriodSummary.applied_amount, 4609000);
    assert.strictEqual(nextPeriodSummary.remaining_balance, 0);
    const repeatedSummary = await invoicePeriodCreditService.applyCreditsToWeek(
      '2026-11-28',
      '2026-12-04',
      57496867.22
    );
    assert.deepStrictEqual(repeatedSummary, nextPeriodSummary);

    await invoicePeriodCreditService.recordCredit({
      source_period_start: '2026-11-28',
      source_period_end: '2026-12-04',
      amount: 1000000
    });
    const partialApplication = await invoicePeriodCreditService.applyCreditsToWeek(
      '2026-12-05',
      '2026-12-11',
      600000
    );
    assert.strictEqual(partialApplication.applied_amount, 600000);
    assert.strictEqual(partialApplication.remaining_balance, 400000);
    const carriedApplication = await invoicePeriodCreditService.applyCreditsToWeek(
      '2026-12-12',
      '2026-12-18',
      900000
    );
    assert.strictEqual(carriedApplication.applied_amount, 400000);
    assert.strictEqual(carriedApplication.remaining_balance, 0);

    await invoicePeriodCreditService.recordCredit({
      source_period_start: '2026-12-19',
      source_period_end: '2026-12-25',
      amount: 1000000
    });
    const invoiceOne = new mongoose.Types.ObjectId();
    const invoiceTwo = new mongoose.Types.ObjectId();
    const allocations = [
      { invoice_id: invoiceOne, invoice_total: 750000, amount: 300000 },
      { invoice_id: invoiceTwo, invoice_total: 500000, amount: 200000 }
    ];
    const invoiceApplications = await invoicePeriodCreditService.applyCreditsToInvoices(
      '2026-12-19',
      '2026-12-25',
      allocations
    );
    assert.deepEqual(invoiceApplications.map((entry) => entry.amount), [300000, 200000]);
    assert.equal(
      await invoicePeriodCreditService.getAvailableBalanceForWeek(
        '2026-12-19',
        '2026-12-25'
      ),
      500000
    );
    const repeatedInvoiceApplications = await invoicePeriodCreditService.applyCreditsToInvoices(
      '2026-12-19',
      '2026-12-25',
      allocations
    );
    assert.deepEqual(repeatedInvoiceApplications.map((entry) => entry.amount), [300000, 200000]);
    await assert.rejects(
      invoicePeriodCreditService.applyCreditsToInvoices(
        '2026-12-19',
        '2026-12-25',
        [{ invoice_id: invoiceOne, invoice_total: 750000, amount: 400000 }]
      ),
      /sudah diterbitkan/
    );
    await assert.rejects(
      invoicePeriodCreditService.applyCreditsToInvoices(
        '2026-12-19',
        '2026-12-25',
        [{ invoice_id: new mongoose.Types.ObjectId(), invoice_total: 100, amount: 101 }]
      ),
      /tidak boleh melebihi nilai invoice/
    );

    const ledger = await InvoicePeriodCreditLedger.findOne({ ledger_key: 'single-partner' });
    assert.strictEqual(ledger.applications.length, 3);
    await assert.rejects(
      invoicePeriodCreditService.recordCredit({
        source_period_start: '2026-11-22',
        source_period_end: '2026-11-28',
        amount: 100
      }),
      /Sabtu dan berakhir hari Jumat/
    );
    console.log('Weekly invoice partner credit carry-forward tests passed.');
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
};

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
