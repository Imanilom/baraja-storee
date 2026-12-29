const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const ExcelJS = require('exceljs');
const { MongoMemoryServer } = require('mongodb-memory-server');
const Product = require('../src/modules/products/product.model');
const Purchase = require('../src/modules/purchases/purchase.model');
const PurchaseItem = require('../src/modules/purchases/purchase-item.model');
const Category = require('../src/modules/products/category.model');
const Unit = require('../src/modules/products/unit.model');
const Supplier = require('../src/modules/suppliers/supplier.model');
const StandaloneStockItem = require('../src/modules/inventory/standalone-stock-item.model');
const StandaloneStockOpname = require('../src/modules/inventory/standalone-stock-opname.model');
const standaloneStockService = require('../src/modules/inventory/standalone-stock.service');
const purchaseService = require('../src/modules/purchases/purchase.service');

async function run() {
  const mongo = await MongoMemoryServer.create();
  try {
    await mongoose.connect(mongo.getUri());
    const [unit, category] = await Promise.all([
      Unit.create({ name: 'Piece', abbreviation: 'PCS' }),
      Category.create({ name: 'Kemasan', type: 'all' })
    ]);
    const [bag, label] = await Promise.all([
      Product.create({ name: 'Kantong kertas', sku: 'BAG-01', category_id: category._id, unit_id: unit._id }),
      Product.create({ name: 'Label produk', sku: 'LABEL-01', category_id: category._id, unit_id: unit._id })
    ]);
    const supplier = await Supplier.create({ name: 'Supplier kemasan', code: 'SUP-01' });
    const oldPurchase = await Purchase.create({
      purchase_number: 'TRX-OLD-0001',
      supplier_id: supplier._id,
      total_actual: 1200
    });
    await PurchaseItem.create({
      purchase_id: oldPurchase._id,
      product_id: bag._id,
      actual_qty: 100,
      actual_unit_price: 12,
      actual_subtotal: 1200
    });

    let items = await standaloneStockService.listItems();
    assert.equal(items.length, 2);
    assert.equal(items.find((item) => item.product_id === bag._id.toString()).current_stock, 0);

    await standaloneStockService.updateItem(bag._id.toString(), { minimumStock: 3 });
    assert.equal((await StandaloneStockItem.findOne({ product_id: bag._id }).lean()).minimum_stock, 3);

    const firstPurchase = await purchaseService.createPurchase({
      supplier_id: supplier._id,
      items: [{ product_id: bag._id, actual_qty: 5, actual_unit_price: 1200 }]
    });
    items = await standaloneStockService.listItems();
    assert.equal(items.find((item) => item.product_id === bag._id.toString()).current_stock, 5);
    assert.equal((await Product.findById(bag._id).lean()).current_stock, 0);

    await assert.rejects(
      standaloneStockService.recordOpname({
        items: [{ productId: bag._id.toString(), countedQuantity: 2 }]
      }),
      /mencakup semua barang master yang aktif/
    );
    const record = await standaloneStockService.recordOpname({
      countedAt: '2026-12-29T12:00:00',
      note: 'Hitung awal',
      recordedBy: 'operator@test',
      items: [
        { productId: bag._id.toString(), countedQuantity: 2 },
        { productId: label._id.toString(), countedQuantity: 0 }
      ]
    });
    assert.equal(record.items.find((item) => item.product_id.toString() === bag._id.toString()).system_quantity, 5);
    assert.equal(record.items.find((item) => item.product_id.toString() === bag._id.toString()).difference, -3);
    assert.equal(await StandaloneStockOpname.countDocuments(), 1);

    const nextPurchase = await purchaseService.createPurchase({
      supplier_id: supplier._id,
      items: [{ product_id: bag._id, actual_qty: 4, actual_unit_price: 1200 }]
    });
    items = await standaloneStockService.listItems();
    assert.equal(items.find((item) => item.product_id === bag._id.toString()).current_stock, 6);

    await purchaseService.deletePurchase(nextPurchase._id);
    items = await standaloneStockService.listItems();
    assert.equal(items.find((item) => item.product_id === bag._id.toString()).current_stock, 2);

    const reportBuffer = await standaloneStockService.generateStandaloneStockReport({
      reportDate: '2026-12-29',
      pic: 'Operator'
    });
    const report = new ExcelJS.Workbook();
    await report.xlsx.load(reportBuffer);
    assert.deepEqual(report.worksheets.map((sheet) => sheet.name), ['Stok Mandiri', 'Keseluruhan']);
    const inventorySheet = report.getWorksheet('Stok Mandiri');
    assert.equal(inventorySheet.getCell('B2').value, 'Laporan Inventori');
    assert.equal(inventorySheet.getCell('B3').value, 'Stok Mandiri');
    assert.equal(inventorySheet.getCell('E7').value, 'PIC : Operator');
    assert.equal(inventorySheet.getCell('B10').value, 'NO');
    assert.equal(inventorySheet.getCell('B11').value, 'Kemasan');
    assert.equal(inventorySheet.getCell('G9').value, 2400);
    assert.equal(inventorySheet.getCell('G11').value, 2400);
    assert.equal(report.getWorksheet('Keseluruhan').getCell('D8').value, 2400);

    const historicalBuffer = await standaloneStockService.generateStandaloneStockReport({
      reportDate: '2026-12-28',
      pic: 'Operator'
    });
    const historicalReport = new ExcelJS.Workbook();
    await historicalReport.xlsx.load(historicalBuffer);
    assert.equal(historicalReport.getWorksheet('Stok Mandiri').getCell('G9').value, 0);

    assert.ok(firstPurchase._id);
    console.log('Standalone stock tests passed.');
  } finally {
    await mongoose.disconnect();
    await mongo.stop();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
