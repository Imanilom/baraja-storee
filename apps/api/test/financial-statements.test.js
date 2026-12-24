const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
require('../src/database/registerModels');
const financialStatements = require('../src/modules/finance/financial-statements.service');
const profitLossService = require('../src/modules/finance/profit-loss.service');
const FinancialJournal = require('../src/modules/finance/financial-journal.model');
const Invoice = require('../src/modules/invoices/invoice.model');

const run = async () => {
  const mongod = await MongoMemoryServer.create({
    binary: { version: '7.0.11' }
  });
  const originalCalculateProfitLoss = profitLossService.calculateProfitLoss;
  let includeClearingPayment = false;
  let incompleteCogs = false;

  try {
    await mongoose.connect(mongod.getUri());
    profitLossService.calculateProfitLoss = async ({ endDate }) => {
      const cogs = new Date(endDate).getDate() <= 7 ? 100000 : 200000;
      return {
        summary: {
          total_revenue: includeClearingPayment ? 100 : 0,
          total_cogs: incompleteCogs ? null : cogs,
          known_cogs: incompleteCogs ? 100000 : cogs,
          cogs_complete: !incompleteCogs,
          cogs_product_count: 1,
          cogs_missing_products: incompleteCogs
            ? [{ product_name: 'Menu belum dipetakan', reason: 'Resep tidak tersedia.' }]
            : [],
          operating_expenses: 0,
          net_profit: null
        },
        payment_breakdown: includeClearingPayment
          ? [{ method: 'unknown-method', total_income: 100 }]
          : []
      };
    };

    await assert.rejects(
      financialStatements.service.saveOpeningBalance({
        effective_date: '2025-01-01',
        balances: [
          { account_code: '1020', amount: 1000 },
          { account_code: '3010', amount: 900 }
        ]
      }),
      /Saldo awal belum seimbang/
    );

    await financialStatements.service.saveOpeningBalance({
      effective_date: '2025-01-01',
      balances: [
        { account_code: '1020', amount: 1000 },
        { account_code: '1040', amount: 540000 },
        { account_code: '3010', amount: 541000 }
      ]
    });

    await financialStatements.service.createManualJournal({
      entry_date: '2025-01-02',
      description: 'Pembelian aset tetap',
      lines: [
        { account_code: '1060', debit: 100, credit: 0 },
        {
          account_code: '1020',
          debit: 0,
          credit: 100,
          cash_flow_activity: 'investing'
        }
      ]
    });
    await financialStatements.service.createManualJournal({
      entry_date: '2025-01-03',
      description: 'Penyusutan aset tetap',
      lines: [
        { account_code: '6010', debit: 20, credit: 0 },
        { account_code: '1590', debit: 0, credit: 20 }
      ]
    });
    await financialStatements.service.createManualJournal({
      entry_date: '2025-01-04',
      description: 'Transfer bank ke kas',
      lines: [
        {
          account_code: '1010',
          debit: 50,
          credit: 0,
          cash_flow_activity: 'transfer'
        },
        {
          account_code: '1020',
          debit: 0,
          credit: 50,
          cash_flow_activity: 'transfer'
        }
      ]
    });
    await Invoice.create([
      {
        invoice_number: 'INV-WEEK-1',
        marketlist_id: new mongoose.Types.ObjectId(),
        marketlist_version: 1,
        invoice_date: new Date('2025-01-05T12:00:00.000Z'),
        items: [],
        subtotal: 230000,
        grand_total: 230000,
        status: 'generated'
      },
      {
        invoice_number: 'INV-WEEK-2',
        marketlist_id: new mongoose.Types.ObjectId(),
        marketlist_version: 1,
        invoice_date: new Date('2025-01-12T12:00:00.000Z'),
        items: [],
        subtotal: 310000,
        grand_total: 310000,
        status: 'verified'
      },
      {
        invoice_number: 'INV-CANCELLED',
        marketlist_id: new mongoose.Types.ObjectId(),
        marketlist_version: 1,
        invoice_date: new Date('2025-01-19T12:00:00.000Z'),
        items: [],
        subtotal: 900000,
        grand_total: 900000,
        status: 'cancelled'
      },
      {
        invoice_number: 'INV-OUTSIDE-PERIOD',
        marketlist_id: new mongoose.Types.ObjectId(),
        marketlist_version: 1,
        invoice_date: new Date('2024-12-31T12:00:00.000Z'),
        items: [],
        subtotal: 800000,
        grand_total: 800000,
        status: 'generated'
      }
    ]);

    await assert.rejects(
      financialStatements.service.createManualJournal({
        entry_date: '2024-12-31',
        description: 'Tanggal sebelum saldo awal',
        lines: [
          { account_code: '1060', debit: 10, credit: 0 },
          { account_code: '1020', debit: 0, credit: 10 }
        ]
      }),
      /Tanggal jurnal tidak boleh sebelum tanggal saldo awal/
    );

    await assert.rejects(
      financialStatements.service.createManualJournal({
        entry_date: '2025-01-04',
        description: 'Jurnal tidak seimbang',
        lines: [
          { account_code: '1060', debit: 10, credit: 0 },
          { account_code: '1020', debit: 0, credit: 9 }
        ]
      }),
      /tidak seimbang/
    );

    const report = await financialStatements.service.getStatements({
      startDate: '2025-01-01',
      endDate: '2025-01-31'
    });
    assert.strictEqual(report.income_statement.cost_of_goods_sold, 200000);
    assert.strictEqual(report.income_statement.invoice_count, 2);
    assert.strictEqual(report.income_statement.hpp_complete, true);
    assert.strictEqual(report.balance_sheet.balanced, true);
    assert.strictEqual(report.balance_sheet.total_assets, 340980);
    assert.strictEqual(report.balance_sheet.total_equity, 340980);
    assert.strictEqual(report.income_statement.net_profit, -200020);
    assert.strictEqual(report.cash_flow_statement.opening_cash_and_bank, 1000);
    assert.strictEqual(report.cash_flow_statement.ending_cash_and_bank, 900);
    assert.strictEqual(report.cash_flow_statement.net_change, -100);
    assert.strictEqual(report.cash_flow_statement.activities[1].outflow, 100);
    assert.strictEqual(
      report.warnings.some((warning) => warning.includes('tanpa klasifikasi arus kas')),
      false
    );
    assert.strictEqual(await FinancialJournal.countDocuments({ source_type: 'manual_journal' }), 3);

    const weeklyReport = await financialStatements.service.getStatements({
      startDate: '2025-01-01',
      endDate: '2025-01-07'
    });
    assert.strictEqual(weeklyReport.income_statement.cost_of_goods_sold, 100000);
    assert.strictEqual(weeklyReport.income_statement.invoice_count, 1);

    incompleteCogs = true;
    const reportWithIncompleteCogs = await financialStatements.service.getStatements({
      startDate: '2025-01-01',
      endDate: '2025-01-31'
    });
    assert.strictEqual(reportWithIncompleteCogs.income_statement.cost_of_goods_sold, null);
    assert.strictEqual(reportWithIncompleteCogs.income_statement.known_cost_of_goods_sold, 100000);
    assert.strictEqual(reportWithIncompleteCogs.income_statement.hpp_complete, false);
    assert.strictEqual(reportWithIncompleteCogs.income_statement.net_profit, null);
    assert.strictEqual(
      reportWithIncompleteCogs.warnings.some((warning) => warning.includes('HPP periode belum lengkap')),
      true
    );

    incompleteCogs = false;
    includeClearingPayment = true;
    const reportWithClearing = await financialStatements.service.getStatements({
      startDate: '2025-01-01',
      endDate: '2025-01-31'
    });
    assert.strictEqual(reportWithClearing.balance_sheet.balanced, true);
    assert.strictEqual(reportWithClearing.cash_flow_statement.opening_cash_and_bank, 1000);
    assert.strictEqual(reportWithClearing.cash_flow_statement.ending_cash_and_bank, 1000);
    assert.strictEqual(reportWithClearing.cash_flow_statement.net_change, 0);
    assert.strictEqual(reportWithClearing.cash_flow_statement.activities[0].inflow, 100);

    console.log('Financial statements and manual journal tests passed.');
  } finally {
    profitLossService.calculateProfitLoss = originalCalculateProfitLoss;
    await mongoose.disconnect();
    await mongod.stop();
  }
};

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
