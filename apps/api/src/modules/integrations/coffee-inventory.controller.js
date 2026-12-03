const mongoose = require('mongoose');
const coffeeInventoryService = require('./coffee-inventory.service');
const Product = require('../products/product.model');

const respond = (operation, successStatus = 200) => async (req, res) => {
  try {
    const data = await operation(req);
    return res.status(successStatus).json({ success: true, data });
  } catch (error) {
    return res.status(error.statusCode || 502).json({
      success: false,
      message: error.message || 'Integrasi stok Baraja Coffee gagal.'
    });
  }
};

module.exports = {
  getInventory: respond(() => coffeeInventoryService.getCoffeeInventory()),
  getRecipes: respond(() => coffeeInventoryService.getCoffeeRecipes()),
  createIngredient: respond(
    (req) => coffeeInventoryService.createCoffeeIngredient(req.body || {}),
    201
  ),
  updateIngredient: respond(
    (req) => coffeeInventoryService.updateCoffeeIngredient(req.params.productId, req.body || {})
  ),
  deleteIngredient: respond(
    (req) => coffeeInventoryService.deleteCoffeeIngredient(req.params.productId)
  ),
  createRecipe: respond(
    (req) => coffeeInventoryService.createCoffeeRecipe(req.body || {}),
    201
  ),
  updateRecipe: respond(
    (req) => coffeeInventoryService.updateCoffeeRecipe(req.params.recipeId, req.body || {})
  ),
  createRecipeMix: respond(
    (req) => coffeeInventoryService.createCoffeeRecipeMix(req.body || {}),
    201
  ),
  updateRecipeMix: respond(
    (req) => coffeeInventoryService.updateCoffeeRecipeMix(req.params.mixId, req.body || {})
  ),
  deleteRecipeMix: respond(
    (req) => coffeeInventoryService.deleteCoffeeRecipeMix(req.params.mixId)
  ),
  adjustIngredientStock: respond(
    (req) => coffeeInventoryService.adjustCoffeeIngredientStock(req.params.productId, {
      ...(req.body || {}),
      handledBy: req.user?.email || req.user?.name || req.user?._id?.toString() || 'Baraja Store user'
    })
  ),
  mapStoreProduct: respond(
    (req) => coffeeInventoryService.mapStoreProductToCoffeeIngredient(req.body || {})
  ),
  syncStoreProduct: async (req, res) => {
    try {
      const storeProductId = String(req.body?.store_product_id || '').trim();
      if (!mongoose.Types.ObjectId.isValid(storeProductId)) {
        return res.status(400).json({ success: false, message: 'ID produk Store tidak valid.' });
      }
      const product = await Product.findById(storeProductId)
        .populate('unit_id', 'name')
        .lean();
      if (!product) {
        return res.status(404).json({ success: false, message: 'Produk Store tidak ditemukan.' });
      }
      const sourceUnit = product.unit_id?.name || '';
      const inventoryUnit = String(req.body?.inventory_unit || sourceUnit).trim();
      const data = await coffeeInventoryService.syncStoreProductToCoffeeIngredient({
        store_product_id: product._id.toString(),
        sku: product.sku,
        name: product.name,
        category: req.body?.category,
        unit: inventoryUnit,
        inventory_unit: inventoryUnit,
        source_unit: sourceUnit,
        conversion_factor: req.body?.conversion_factor ?? 1
      });
      return res.status(data.created ? 201 : 200).json({ success: true, data });
    } catch (error) {
      return res.status(error.statusCode || 500).json({
        success: false,
        message: error.message || 'Sinkronisasi produk ke Baraja Amphitheater gagal.'
      });
    }
  },
  getPrepWorkspace: respond((req) =>
    coffeeInventoryService.getCoffeePrepWorkspace({
      id: req.user?._id?.toString(),
      name: req.user?.name
    })
  ),
  getPrepDefinitions: respond((req) =>
    coffeeInventoryService.getCoffeePrepDefinitions(req.query.outletId, {
      id: req.user?._id?.toString(),
      name: req.user?.name
    })
  ),
  getPrepBatches: respond((req) =>
    coffeeInventoryService.getCoffeePrepBatches(req.query.outletId, {
      id: req.user?._id?.toString(),
      name: req.user?.name
    })
  ),
  createPrepBatch: respond((req) =>
    coffeeInventoryService.createCoffeePrepBatch({
      ...(req.body || {}),
      notes: [req.body?.notes, `Dibuat melalui Baraja Store oleh ${req.user?.name || 'pengguna Store'}`]
        .filter(Boolean)
        .join(' — ')
    }, {
      id: req.user?._id?.toString(),
      name: req.user?.name
    }),
    201
  ),
  submitPrepBatch: respond((req) =>
    coffeeInventoryService.submitCoffeePrepBatch(req.params.batchId, req.body || {}, {
      id: req.user?._id?.toString(),
      name: req.user?.name
    })
  ),
  decidePrepBatch: respond((req) =>
    coffeeInventoryService.decideCoffeePrepBatch(req.params.batchId, req.body || {}, {
      id: req.user?._id?.toString(),
      name: req.user?.name
    })
  ),
  postPrepBatch: respond((req) =>
    coffeeInventoryService.postCoffeePrepBatch(req.params.batchId, {
      id: req.user?._id?.toString(),
      name: req.user?.name
    })
  ),
  getPrepBatchLabels: respond((req) =>
    coffeeInventoryService.getCoffeePrepBatchLabels(req.params.batchId, {
      id: req.user?._id?.toString(),
      name: req.user?.name
    })
  )
};
