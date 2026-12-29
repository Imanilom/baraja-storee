const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const Product = require('../src/modules/products/product.model');
const StandaloneStockItem = require('../src/modules/inventory/standalone-stock-item.model');
const StandaloneStockOpname = require('../src/modules/inventory/standalone-stock-opname.model');
const standaloneStockService = require('../src/modules/inventory/standalone-stock.service');

async function run() {
  const mongo = await MongoMemoryServer.create();
  try {
    await mongoose.connect(mongo.getUri());
    const created = await standaloneStockService.createItem({
      name: 'Kantong kertas',
      sku: 'BAG-01',
      category: 'Kemasan',
      unit: 'pcs',
      currentStock: 30,
      minimumStock: 5,
      unitPrice: 1200
    });

    assert.equal(await Product.countDocuments(), 0);
    assert.equal((await standaloneStockService.listItems()).length, 1);
    await assert.rejects(
      standaloneStockService.createItem({
        name: 'Kantong lain',
        sku: 'BAG-01',
        unit: 'pcs',
        currentStock: 1
      }),
      /SKU sudah digunakan/
    );
    await standaloneStockService.updateItem(created._id.toString(), {
      name: 'Kantong kertas',
      sku: '',
      category: 'Kemasan',
      unit: 'pcs',
      currentStock: 32,
      minimumStock: 5,
      unitPrice: 1200
    });
    assert.equal((await StandaloneStockItem.findById(created._id).lean()).sku, undefined);

    const record = await standaloneStockService.recordOpname({
      countedAt: '2026-12-29T12:00:00',
      note: 'Hitung awal',
      recordedBy: 'operator@test',
      items: [{ itemId: created._id.toString(), countedQuantity: 27 }]
    });
    assert.equal(record.items[0].system_quantity, 32);
    assert.equal(record.items[0].counted_quantity, 27);
    assert.equal(record.items[0].difference, -5);
    assert.equal((await StandaloneStockItem.findById(created._id).lean()).current_stock, 27);
    assert.equal(await StandaloneStockOpname.countDocuments(), 1);

    await standaloneStockService.createItem({
      name: 'Kardus',
      unit: 'pcs',
      currentStock: 10
    });
    await assert.rejects(
      standaloneStockService.recordOpname({
        items: [{ itemId: created._id.toString(), countedQuantity: 20 }]
      }),
      /mencakup semua barang aktif/
    );
    await assert.rejects(
      standaloneStockService.recordOpname({
        items: [
          { itemId: created._id.toString(), countedQuantity: 20 },
          { itemId: created._id.toString(), countedQuantity: 20 }
        ]
      }),
      /tidak valid/
    );
    await assert.rejects(
      standaloneStockService.createItem({
        name: 'Barang kosong',
        unit: 'pcs',
        currentStock: ''
      }),
      /Saldo stok wajib diisi/
    );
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
