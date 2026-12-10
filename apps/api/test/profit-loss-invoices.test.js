const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
require('../src/database/registerModels');
const Invoice = require('../src/modules/invoices/invoice.model');
const Overhead = require('../src/modules/overheads/overhead.model');
const oauth2ClientService = require('../src/modules/finance/oauth2-client.service');
const profitLossService = require('../src/modules/finance/profit-loss.service');

async function run() {
  const mongo = await MongoMemoryServer.create({
    binary: { version: '7.0.11' }
  });
  const originalFetchExternalSalesData = oauth2ClientService.fetchExternalSalesData;
  const originalOverheadFind = Overhead.find;

  try {
    await mongoose.connect(mongo.getUri());
    oauth2ClientService.fetchExternalSalesData = async () => ({
      total_sales: 218382562,
      sales_breakdown: [],
      payment_breakdown: []
    });
    Overhead.find = () => Promise.resolve([]);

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

    const monthlyReport = await profitLossService.calculateProfitLoss({
      period: 'monthly',
      startDate: '2025-01-01',
      endDate: '2025-01-31'
    });
    assert.strictEqual(monthlyReport.summary.total_cogs, 540000);
    assert.strictEqual(monthlyReport.summary.known_cogs, 540000);
    assert.strictEqual(monthlyReport.summary.cogs_complete, true);
    assert.strictEqual(monthlyReport.summary.cogs_invoice_count, 2);
    assert.strictEqual(monthlyReport.summary.gross_profit, 217842562);
    assert.deepStrictEqual(
      monthlyReport.invoice_cogs_breakdown.map((invoice) => invoice.invoice_number),
      ['INV-WEEK-1', 'INV-WEEK-2']
    );

    const weeklyReport = await profitLossService.calculateProfitLoss({
      period: 'weekly',
      startDate: '2025-01-01',
      endDate: '2025-01-07'
    });
    assert.strictEqual(weeklyReport.summary.total_cogs, 230000);
    assert.strictEqual(weeklyReport.summary.cogs_invoice_count, 1);

    console.log('Profit-loss invoice HPP tests passed.');
  } finally {
    oauth2ClientService.fetchExternalSalesData = originalFetchExternalSalesData;
    Overhead.find = originalOverheadFind;
    await mongoose.disconnect();
    await mongo.stop();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
