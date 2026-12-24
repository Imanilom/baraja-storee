const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const Supplier = require('../src/modules/suppliers/supplier.model');
const Product = require('../src/modules/products/product.model');
const Unit = require('../src/modules/products/unit.model');
const Purchase = require('../src/modules/purchases/purchase.model');
const PurchaseItem = require('../src/modules/purchases/purchase-item.model');
const { calculateProductHpp } = require('../src/modules/finance/product-hpp.service');

const run = async () => {
  const mongod = await MongoMemoryServer.create({ binary: { version: '7.0.11' } });
  try {
    await mongoose.connect(mongod.getUri());
    const [supplier, unit] = await Promise.all([
      Supplier.create({ name: 'HPP Test Supplier', code: 'HPP-TEST' }),
      Unit.create({ name: 'Gram', abbreviation: 'GR' })
    ]);
    const product = await Product.create({
      name: 'Coffee beans',
      sku: 'COFFEE-HPP-TEST',
      unit_id: unit._id
    });
    const purchases = await Purchase.create([
      {
        purchase_number: 'HPP-TEST-1',
        supplier_id: supplier._id,
        total_actual: 20000,
        purchased_at: new Date('2026-11-02T03:00:00.000Z')
      },
      {
        purchase_number: 'HPP-TEST-2',
        supplier_id: supplier._id,
        total_actual: 15000,
        purchased_at: new Date('2026-11-03T03:00:00.000Z')
      },
      {
        purchase_number: 'HPP-TEST-3',
        supplier_id: supplier._id,
        total_actual: 30000,
        purchased_at: new Date('2026-12-01T03:00:00.000Z')
      }
    ]);
    await PurchaseItem.create([
      {
        purchase_id: purchases[0]._id,
        product_id: product._id,
        product_name: product.name,
        unit_name: 'Gram',
        actual_qty: 2,
        actual_unit_price: 10000,
        actual_subtotal: 20000
      },
      {
        purchase_id: purchases[1]._id,
        product_id: product._id,
        product_name: product.name,
        unit_name: 'Gram',
        actual_qty: 1,
        actual_unit_price: 15000,
        actual_subtotal: 15000
      },
      {
        purchase_id: purchases[2]._id,
        product_id: product._id,
        product_name: product.name,
        unit_name: 'Gram',
        actual_qty: 1,
        actual_unit_price: 30000,
        actual_subtotal: 30000
      }
    ]);
    const storeOnlyProduct = await Product.create({
      name: 'Store catalog coffee beans',
      sku: 'STORE-COFFEE-HPP-TEST',
      unit_id: (await Unit.create({ name: 'Kilogram', abbreviation: 'KG' }))._id
    });
    const mappedPurchase = await Purchase.create({
      purchase_number: 'HPP-MAPPED-1',
      supplier_id: supplier._id,
      total_actual: 30000,
      purchased_at: new Date('2026-11-04T03:00:00.000Z')
    });
    await PurchaseItem.create({
      purchase_id: mappedPurchase._id,
      product_id: storeOnlyProduct._id,
      product_name: storeOnlyProduct.name,
      unit_name: 'Kilogram',
      actual_qty: 1,
      actual_unit_price: 30000,
      actual_subtotal: 30000
    });

    const result = await calculateProductHpp({
      start: new Date('2026-11-01T00:00:00.000Z'),
      end: new Date('2026-11-30T23:59:59.999Z'),
      sales: [{
        menuItemId: 'menu-1',
        productName: 'Kopi',
        quantity: 3,
        subtotal: 75000,
        recipeCostAvailable: true,
        toppings: [],
        addons: []
      }],
      recipesData: {
        recipes: [{
          menuItemId: { _id: 'menu-1' },
          baseIngredients: [{
            productId: { _id: 'amphi-product-1' },
            quantity: 0.5,
            unit: 'Gram'
          }]
        }],
        products: [{
          product_id: 'amphi-product-1',
          sku: product.sku,
          name: product.name,
          unit: 'Gram',
          recipe_unit: 'Gram',
          recipe_conversion_factor: 1
        }]
      }
    });
    assert.strictEqual(result.complete, true);
    assert.strictEqual(result.total_cogs, 17500);
    assert.strictEqual(result.product_breakdown[0].unit_hpp, 5833.33);
    assert.strictEqual(
      result.product_breakdown[0].ingredients[0].weighted_average_purchase_unit_price,
      11666.67
    );
    assert.strictEqual(result.product_breakdown[0].ingredients[0].verified_purchase_count, 2);
    assert.strictEqual(result.product_breakdown[0].ingredients[0].total_purchase_quantity, 3);
    assert.strictEqual(result.product_breakdown[0].ingredients[0].purchase_unit, 'Gram');
    assert.strictEqual(result.product_breakdown[0].ingredients[0].latest_supplier_name, supplier.name);
    assert.strictEqual(result.product_breakdown[0].ingredients[0].latest_purchase_number, 'HPP-TEST-2');
    assert.strictEqual(result.product_breakdown[0].ingredients[0].quantity_for_sold, 1.5);
    assert.strictEqual(result.product_breakdown[0].ingredients[0].total_cost, 17500);
    assert.strictEqual(result.product_breakdown[0].gross_profit, 57500);
    assert.strictEqual(result.product_breakdown[0].gross_margin_percentage, 76.67);

    const mappedResult = await calculateProductHpp({
      end: new Date('2026-11-30T23:59:59.999Z'),
      sales: [{
        menuItemId: 'menu-mapped',
        productName: 'Kopi dengan SKU berbeda',
        quantity: 2,
        subtotal: 50000,
        recipeCostAvailable: true
      }],
      recipesData: {
        recipes: [{
          menuItemId: { _id: 'menu-mapped' },
          baseIngredients: [{
            productId: { _id: 'amphi-product-mapped' },
            quantity: 0.5,
            unit: 'Gram'
          }]
        }],
        products: [{
          product_id: 'amphi-product-mapped',
          store_product_id: storeOnlyProduct._id.toString(),
          store_unit_name: 'Kilogram',
          store_inventory_unit: 'Gram',
          store_unit_conversion_factor: 1000,
          sku: 'AMPHI-COFFEE-HPP-TEST',
          name: 'Amphitheater coffee beans',
          unit: 'Gram',
          recipe_unit: 'Gram',
          recipe_conversion_factor: 1
        }]
      }
    });
    assert.strictEqual(mappedResult.complete, true);
    assert.strictEqual(mappedResult.total_cogs, 30);

    const optionHpp = await calculateProductHpp({
      end: new Date('2026-11-30T23:59:59.999Z'),
      sales: [{
        menuItemId: 'menu-1',
        productName: 'Kopi Oat Large',
        quantity: 2,
        subtotal: 60000,
        recipeCostAvailable: true,
        toppings: [{ name: 'Oat' }],
        addons: [{ name: 'Size', options: [{ label: 'Large' }] }]
      }],
      recipesData: {
        recipes: [{
          menuItemId: { _id: 'menu-1' },
          baseIngredients: [{
            productId: { _id: 'amphi-product-1' },
            quantity: 0.5,
            unit: 'Gram'
          }],
          toppingOptions: [{
            toppingName: 'Oat',
            ingredients: [{
              productId: { _id: 'amphi-product-1' },
              quantity: 0.25,
              unit: 'Gram'
            }]
          }],
          addonOptions: [{
            addonName: 'Size',
            optionLabel: 'Large',
            ingredients: [{
              productId: { _id: 'amphi-product-1' },
              quantity: 0.1,
              unit: 'Gram'
            }]
          }]
        }],
        products: [{
          product_id: 'amphi-product-1',
          sku: product.sku,
          name: product.name,
          unit: 'Gram',
          recipe_unit: 'Gram',
          recipe_conversion_factor: 1
        }]
      }
    });
    assert.strictEqual(optionHpp.total_cogs, 19833.33);
    assert.strictEqual(optionHpp.product_breakdown[0].ingredients.length, 3);

    const mixHpp = await calculateProductHpp({
      end: new Date('2026-11-30T23:59:59.999Z'),
      sales: [{
        menuItemId: 'menu-mix',
        productName: 'Kopi dengan bumbu',
        quantity: 2,
        subtotal: 50000,
        recipeCostAvailable: true
      }],
      recipesData: {
        recipes: [{
          menuItemId: { _id: 'menu-mix' },
          baseIngredients: [],
          mixIngredients: [{
            mixId: { _id: 'mix-1' },
            mixName: 'Konsentrat',
            quantity: 50,
            unit: 'ml'
          }]
        }],
        mixes: [{
          _id: 'mix-1',
          name: 'Konsentrat',
          outputQuantity: 100,
          outputUnit: 'ml',
          isDraft: false,
          ingredients: [{
            productId: { _id: 'amphi-product-1' },
            quantity: 1,
            unit: 'Gram'
          }]
        }],
        products: [{
          product_id: 'amphi-product-1',
          sku: product.sku,
          name: product.name,
          unit: 'Gram',
          recipe_unit: 'Gram',
          recipe_conversion_factor: 1
        }]
      }
    });
    assert.strictEqual(mixHpp.complete, true);
    assert.strictEqual(mixHpp.total_cogs, 11666.67);
    assert.strictEqual(mixHpp.product_breakdown[0].ingredients[0].quantity_per_sale, 0.5);

    const invalidUnit = await calculateProductHpp({
      start: new Date('2026-11-01T00:00:00.000Z'),
      end: new Date('2026-11-30T23:59:59.999Z'),
      sales: [{
        menuItemId: 'menu-1',
        productName: 'Kopi',
        quantity: 1,
        subtotal: 25000,
        recipeCostAvailable: true
      }],
      recipesData: {
        recipes: [{
          menuItemId: { _id: 'menu-1' },
          baseIngredients: [{
            productId: { _id: 'amphi-product-1' },
            quantity: 1,
            unit: 'Liter'
          }]
        }],
        products: [{
          product_id: 'amphi-product-1',
          sku: product.sku,
          name: product.name,
          unit: 'Gram',
          recipe_unit: 'Gram',
          recipe_conversion_factor: 1
        }]
      }
    });
    assert.strictEqual(invalidUnit.complete, false);
    assert.match(invalidUnit.missing_products[0].reason, /satuan bahan/);

    const incomplete = await calculateProductHpp({
      start: new Date('2026-10-01T00:00:00.000Z'),
      end: new Date('2026-10-31T23:59:59.999Z'),
      sales: [{
        menuItemId: 'menu-1',
        productName: 'Kopi',
        quantity: 1,
        recipeCostAvailable: true
      }],
      recipesData: {
        recipes: [{
          menuItemId: { _id: 'menu-1' },
          baseIngredients: [{
            productId: { _id: 'amphi-product-1' },
            quantity: 1,
            unit: 'Gram'
          }]
        }],
        products: [{
          product_id: 'amphi-product-1',
          sku: product.sku,
          name: product.name,
          unit: 'Gram',
          recipe_unit: 'Gram',
          recipe_conversion_factor: 1
        }]
      }
    });
    assert.strictEqual(incomplete.complete, false);
    assert.strictEqual(incomplete.total_cogs, null);
    assert.strictEqual(incomplete.missing_products.length, 1);

    const invalidMix = await calculateProductHpp({
      end: new Date('2026-11-30T23:59:59.999Z'),
      sales: [{
        menuItemId: 'menu-invalid-mix',
        productName: 'Kopi mix belum siap',
        quantity: 1,
        recipeCostAvailable: true
      }],
      recipesData: {
        recipes: [{
          menuItemId: { _id: 'menu-invalid-mix' },
          mixIngredients: [{
            mixId: { _id: 'draft-mix' },
            mixName: 'Draft mix',
            quantity: 5,
            unit: 'ml'
          }]
        }],
        mixes: [{
          _id: 'draft-mix',
          outputQuantity: 10,
          outputUnit: 'ml',
          isDraft: true,
          ingredients: []
        }],
        products: []
      }
    });
    assert.strictEqual(invalidMix.complete, false);
    assert.match(invalidMix.missing_products[0].reason, /Bumbu campuran/);
    console.log('Recipe-based product HPP tests passed.');
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
};

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
