const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
require('../src/database/registerModels');
const Category = require('../src/modules/products/category.model');
const Product = require('../src/modules/products/product.model');
const Unit = require('../src/modules/products/unit.model');
const Supplier = require('../src/modules/suppliers/supplier.model');
const Purchase = require('../src/modules/purchases/purchase.model');
const PurchaseItem = require('../src/modules/purchases/purchase-item.model');
const inventoryService = require('../src/modules/inventory/inventory.service');

const run = async () => {
  const mongod = await MongoMemoryServer.create({
    binary: { version: '7.0.11' }
  });

  try {
    await mongoose.connect(mongod.getUri());
    const [category, unit, supplier] = await Promise.all([
      Category.create({ name: 'Bahan Kering' }),
      Unit.create({ name: 'Gram', abbreviation: 'GR' }),
      Supplier.create({ name: 'Inventory Category Test Supplier', code: 'INV-CAT-TEST' })
    ]);
    const [categorizedProduct, uncategorizedProduct] = await Product.create([
      {
        name: 'Tepung',
        sku: 'INV-CAT-FLOUR',
        category_id: category._id,
        unit_id: unit._id
      },
      {
        name: 'Gula',
        sku: 'INV-CAT-SUGAR',
        unit_id: unit._id
      }
    ]);
    const purchase = await Purchase.create({
      purchase_number: 'INV-CAT-TEST-001',
      supplier_id: supplier._id,
      total_actual: 300,
      purchased_at: new Date('2026-11-15T03:00:00.000Z')
    });
    await PurchaseItem.create([
      {
        purchase_id: purchase._id,
        product_id: categorizedProduct._id,
        product_name: categorizedProduct.name,
        unit_name: 'Gram',
        actual_qty: 1,
        actual_unit_price: 100,
        actual_subtotal: 100
      },
      {
        purchase_id: purchase._id,
        product_id: uncategorizedProduct._id,
        product_name: uncategorizedProduct.name,
        unit_name: 'Gram',
        actual_qty: 2,
        actual_unit_price: 100,
        actual_subtotal: 200
      }
    ]);

    const report = await inventoryService.getDailyReconciliation({
      startDate: '2026-11-01T00:00:00.000Z',
      endDate: '2026-11-30T23:59:59.999Z'
    });
    const itemById = new Map(report.items.map((item) => [item.product_id.toString(), item]));

    assert.equal(itemById.get(categorizedProduct._id.toString()).category, 'Bahan Kering');
    assert.equal(itemById.get(uncategorizedProduct._id.toString()).category, 'Tanpa kategori');
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
};

run()
  .then(() => console.log('Inventory product category report tests passed.'))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
