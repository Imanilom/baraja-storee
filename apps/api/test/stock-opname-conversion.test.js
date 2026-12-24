const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const Product = require('../src/modules/products/product.model');
const Unit = require('../src/modules/products/unit.model');
const coffeeInventoryService = require('../src/modules/integrations/coffee-inventory.service');
const stockOpnameService = require('../src/modules/inventory/stock-opname.service');
const StockOpnameRecord = require('../src/modules/inventory/stock-opname-record.model');

async function run() {
  assert.equal(stockOpnameService.getKnownUnitFactor('Kilogram', 'ons'), 10);
  assert.equal(stockOpnameService.getKnownUnitFactor('Gram', 'ons'), 0.01);
  assert.equal(stockOpnameService.getKnownUnitFactor('Bungkus', 'Bks'), 1);
  assert.equal(stockOpnameService.getKnownUnitFactor('BTL', 'Pieces'), 1);
  assert.equal(stockOpnameService.getKnownUnitFactor('Pack', 'Bks'), null);
  assert.equal(stockOpnameService.getKnownUnitFactor('Dus', 'Dus/Karton'), null);
  assert.equal(stockOpnameService.getKnownUnitFactor('Liter', 'pcs'), null);

  const mongo = await MongoMemoryServer.create();
  const originalGetInventory = coffeeInventoryService.getCoffeeInventory;
  const originalMapIngredient = coffeeInventoryService.mapStoreProductToCoffeeIngredient;
  const originalSyncIngredient = coffeeInventoryService.syncStoreProductToCoffeeIngredient;
  const originalAdjustStock = coffeeInventoryService.adjustCoffeeIngredientStock;
  try {
    await mongoose.connect(mongo.getUri());
    const kg = await Unit.create({ name: 'Kilogram', abbreviation: 'KG' });
    const pack = await Unit.create({ name: 'Pack', abbreviation: 'PACK' });
    const almond = await Product.create({ name: 'Almond', sku: 'ALMOND-01', unit_id: kg._id });
    const cocoa = await Product.create({ name: 'Cocoa', sku: 'COCOA-01', unit_id: pack._id });
    const vanilla = await Product.create({ name: 'Vanilla', sku: 'VANILLA-01', unit_id: kg._id });
    const warehouseId = new mongoose.Types.ObjectId().toString();
    const almondCoffeeId = new mongoose.Types.ObjectId().toString();
    const cocoaCoffeeId = new mongoose.Types.ObjectId().toString();
    const vanillaCoffeeId = new mongoose.Types.ObjectId().toString();
    const mappedIngredients = [
      { product_id: almondCoffeeId, name: 'Almond', sku: 'ALMOND-01', unit: 'gram' },
      {
        product_id: cocoaCoffeeId,
        name: 'Cocoa',
        sku: 'COCOA-01',
        unit: 'gram',
        store_product_id: cocoa._id.toString(),
        store_unit_name: 'Pack',
        store_inventory_unit: 'gram',
        store_unit_conversion_factor: 250
      }
    ];
    const mappings = [];
    const adjustments = [];
    coffeeInventoryService.getCoffeeInventory = async () => ({
      warehouses: [{ warehouse_id: warehouseId }],
      ingredients: mappedIngredients
    });
    coffeeInventoryService.mapStoreProductToCoffeeIngredient = async (mapping) => {
      mappings.push(mapping);
      return mapping;
    };
    coffeeInventoryService.syncStoreProductToCoffeeIngredient = async (input) => ({
      product_id: vanillaCoffeeId,
      sku: input.sku,
      name: input.name,
      created: true
    });
    coffeeInventoryService.adjustCoffeeIngredientStock = async (productId, data) => {
      adjustments.push({ productId, ...data });
    };

    const result = await stockOpnameService.importStockOpname({
      weekStart: '2026-10-24T00:00:00.000Z',
      weekEnd: '2026-10-30T23:59:59.999Z',
      items: [
        {
          name: 'Almond',
          sku: almond.sku,
          unit: 'kg',
          actualStock: 2,
          unitPrice: 10000,
          warehouseId
        },
        {
          name: 'Cocoa',
          sku: cocoa.sku,
          unit: 'Pack',
          actualStock: 2,
          unitPrice: 50000,
          warehouseId
        },
        {
          name: 'Vanilla',
          sku: vanilla.sku,
          unit: 'kg',
          actualStock: 1.5,
          unitPrice: 30000,
          warehouseId
        }
      ]
    });

    assert.deepEqual(result.errors, []);
    assert.equal(result.recorded, 3);
    assert.equal(result.created_store, 0);
    assert.equal(mappings.length, 0);
    assert.equal(adjustments.length, 0);
    const saved = await StockOpnameRecord.findOne().lean();
    assert.equal(saved.items.length, 3);
    assert.deepEqual(saved.items.map((item) => item.quantity), [2, 2, 1.5]);
    assert.equal(saved.items[0].name, 'Almond');
    assert.equal(saved.items[1].name, 'Cocoa');
    assert.equal(saved.items[2].name, 'Vanilla');
    console.log('Stock opname unit conversion tests passed.');
  } finally {
    coffeeInventoryService.getCoffeeInventory = originalGetInventory;
    coffeeInventoryService.mapStoreProductToCoffeeIngredient = originalMapIngredient;
    coffeeInventoryService.syncStoreProductToCoffeeIngredient = originalSyncIngredient;
    coffeeInventoryService.adjustCoffeeIngredientStock = originalAdjustStock;
    await mongoose.disconnect();
    await mongo.stop();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
