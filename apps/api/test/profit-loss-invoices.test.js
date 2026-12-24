const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
require('../src/database/registerModels');
const Invoice = require('../src/modules/invoices/invoice.model');
const Overhead = require('../src/modules/overheads/overhead.model');
const oauth2ClientService = require('../src/modules/finance/oauth2-client.service');
const coffeeInventoryService = require('../src/modules/integrations/coffee-inventory.service');
const profitLossService = require('../src/modules/finance/profit-loss.service');
const Supplier = require('../src/modules/suppliers/supplier.model');
const Product = require('../src/modules/products/product.model');
const Unit = require('../src/modules/products/unit.model');
const Purchase = require('../src/modules/purchases/purchase.model');
const PurchaseItem = require('../src/modules/purchases/purchase-item.model');

async function run() {
  const mongo = await MongoMemoryServer.create({
    binary: { version: '7.0.11' }
  });
  const originalFetchExternalSalesData = oauth2ClientService.fetchExternalSalesData;
  const originalFetchProductSales = oauth2ClientService.fetchProductSales;
  const originalGetCoffeeRecipes = coffeeInventoryService.getCoffeeRecipes;
  const originalOverheadFind = Overhead.find;

  try {
    await mongoose.connect(mongo.getUri());
    oauth2ClientService.fetchExternalSalesData = async () => ({
      total_sales: 218382562,
      sales_breakdown: [],
      payment_breakdown: []
    });
    oauth2ClientService.fetchProductSales = async () => ({
      products: [{
        menuItemId: 'menu-coffee',
        productName: 'Kopi Susu',
        quantity: 3,
        subtotal: 75000,
        recipeCostAvailable: true,
        toppings: [],
        addons: []
      }]
    });
    coffeeInventoryService.getCoffeeRecipes = async () => ({
      recipes: [{
        menuItemId: { _id: 'menu-coffee' },
        baseIngredients: [{
          productId: { _id: 'coffee-ingredient' },
          quantity: 0.5,
          unit: 'Gram'
        }]
      }],
      products: [{
        product_id: 'coffee-ingredient',
        sku: 'COGS-TEST-COFFEE',
        name: 'Biji kopi',
        unit: 'Gram',
        recipe_unit: 'Gram',
        recipe_conversion_factor: 1
      }],
      mixes: []
    });
    Overhead.find = () => Promise.resolve([]);

    const [supplier, unit] = await Promise.all([
      Supplier.create({ name: 'COGS Test Supplier', code: 'COGS-TEST' }),
      Unit.create({ name: 'Gram', abbreviation: 'g' })
    ]);
    const product = await Product.create({
      name: 'Biji kopi',
      sku: 'COGS-TEST-COFFEE',
      unit_id: unit._id
    });
    const purchase = await Purchase.create({
      purchase_number: 'COGS-TEST-1',
      supplier_id: supplier._id,
      purchased_at: new Date('2025-01-02T03:00:00.000Z'),
      total_actual: 20000,
      status: 'verified'
    });
    await PurchaseItem.create({
      purchase_id: purchase._id,
      product_id: product._id,
      product_name: product.name,
      unit_name: 'Gram',
      actual_qty: 2,
      actual_unit_price: 10000,
      actual_subtotal: 20000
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

    const monthlyReport = await profitLossService.calculateProfitLoss({
      period: 'monthly',
      startDate: '2025-01-01',
      endDate: '2025-01-31'
    });
    assert.strictEqual(monthlyReport.summary.total_cogs, 15000);
    assert.strictEqual(monthlyReport.summary.known_cogs, 15000);
    assert.strictEqual(monthlyReport.summary.cogs_complete, true);
    assert.strictEqual(monthlyReport.summary.cogs_invoice_count, 2);
    assert.strictEqual(monthlyReport.summary.purchase_invoice_total, 540000);
    assert.strictEqual(monthlyReport.summary.gross_profit, 218367562);
    assert.strictEqual(monthlyReport.product_cogs_breakdown[0].total_hpp, 15000);
    assert.deepStrictEqual(
      monthlyReport.invoice_cogs_breakdown.map((invoice) => invoice.invoice_number),
      ['INV-WEEK-1', 'INV-WEEK-2']
    );

    const weeklyReport = await profitLossService.calculateProfitLoss({
      period: 'weekly',
      startDate: '2025-01-01',
      endDate: '2025-01-07'
    });
    assert.strictEqual(weeklyReport.summary.total_cogs, 15000);
    assert.strictEqual(weeklyReport.summary.cogs_invoice_count, 1);

    oauth2ClientService.fetchProductSales = async () => ({
      products: [{
        menuItemId: 'menu-without-recipe',
        productName: 'Menu belum dipetakan',
        quantity: 1,
        subtotal: 20000,
        recipeCostAvailable: true
      }]
    });
    const incompleteReport = await profitLossService.calculateProfitLoss({
      period: 'monthly',
      startDate: '2025-01-01',
      endDate: '2025-01-31'
    });
    assert.strictEqual(incompleteReport.summary.cogs_complete, false);
    assert.strictEqual(incompleteReport.summary.total_cogs, null);
    assert.strictEqual(incompleteReport.summary.known_cogs, 0);
    assert.strictEqual(incompleteReport.summary.gross_profit, null);
    assert.strictEqual(incompleteReport.summary.net_profit, null);
    assert.strictEqual(incompleteReport.summary.cogs_missing_products.length, 1);

    console.log('Recipe-based profit-loss COGS tests passed.');
  } finally {
    oauth2ClientService.fetchExternalSalesData = originalFetchExternalSalesData;
    oauth2ClientService.fetchProductSales = originalFetchProductSales;
    coffeeInventoryService.getCoffeeRecipes = originalGetCoffeeRecipes;
    Overhead.find = originalOverheadFind;
    await mongoose.disconnect();
    await mongo.stop();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
