const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const Product = require('../src/modules/products/product.model');
const Unit = require('../src/modules/products/unit.model');
const coffeeInventoryService = require('../src/modules/integrations/coffee-inventory.service');
const stockOpnameService = require('../src/modules/inventory/stock-opname.service');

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
    assert.equal(result.adjusted, 3);
    assert.equal(result.synced_coffee, 1);
    assert.equal(mappings.length, 1);
    assert.equal(mappings[0].store_product_id, almond._id.toString());
    assert.equal(mappings[0].source_unit, 'Kilogram');
    assert.equal(mappings[0].conversion_factor, 1000);
    assert.equal(adjustments[0].actualStock, 2000);
    assert.equal(adjustments[1].actualStock, 500);
    assert.equal(adjustments[2].productId, vanillaCoffeeId);
    assert.equal(adjustments[2].actualStock, 1.5);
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
