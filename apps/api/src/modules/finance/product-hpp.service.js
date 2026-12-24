const PurchaseItem = require('../purchases/purchase-item.model');
const Purchase = require('../purchases/purchase.model');

const normalize = (value) => String(value || '').trim().toLowerCase();
const money = (value) => Math.round((Number(value) || 0) * 100) / 100;

const selectedRecipeIngredients = (recipe, sale) => {
  const ingredients = [...(recipe.baseIngredients || [])];
  const selectedToppings = new Set((sale.toppings || []).map((item) => normalize(item.name)));
  (recipe.toppingOptions || []).forEach((option) => {
    if (selectedToppings.has(normalize(option.toppingName))) {
      ingredients.push(...(option.ingredients || []));
    }
  });

  const selectedAddons = new Map((sale.addons || []).map((addon) => [
    normalize(addon.name),
    new Set((addon.options || []).map((option) => normalize(option.label)))
  ]));
  (recipe.addonOptions || []).forEach((option) => {
    const labels = selectedAddons.get(normalize(option.addonName));
    if (labels?.has(normalize(option.optionLabel))) {
      ingredients.push(...(option.ingredients || []));
    }
  });
  return ingredients;
};

function expandRecipeIngredients(recipe, sale, mixesById) {
  const ingredients = selectedRecipeIngredients(recipe, sale);
  for (const recipeMix of recipe.mixIngredients || []) {
    const mixId = String(recipeMix.mixId?._id || recipeMix.mixId || '');
    const mix = mixesById.get(mixId);
    const quantity = Number(recipeMix.quantity);
    const outputQuantity = Number(mix?.outputQuantity);
    if (!mix || mix.isDraft || !Number.isFinite(quantity) || quantity < 0 ||
        !Number.isFinite(outputQuantity) || outputQuantity <= 0 ||
        normalize(recipeMix.unit) !== normalize(mix.outputUnit) ||
        !Array.isArray(mix.ingredients) || mix.ingredients.length === 0) {
      return {
        ingredients,
        unavailableReason: `Bumbu campuran ${recipeMix.mixName || 'produk'} belum lengkap atau satuannya tidak sesuai.`
      };
    }

    const batchRatio = quantity / outputQuantity;
    for (const mixIngredient of mix.ingredients) {
      const mixIngredientQuantity = Number(mixIngredient.quantity);
      if (!Number.isFinite(mixIngredientQuantity) || mixIngredientQuantity < 0 ||
          !mixIngredient.productId || !mixIngredient.unit) {
        return {
          ingredients,
          unavailableReason: `Komposisi bumbu campuran ${mix.name || recipeMix.mixName || 'produk'} belum lengkap.`
        };
      }
      ingredients.push({
        ...mixIngredient,
        quantity: mixIngredientQuantity * batchRatio
      });
    }
  }
  return { ingredients, unavailableReason: '' };
}

async function getWeightedAveragePurchaseCosts(asOfDate) {
  const purchases = await Purchase.find({
    status: 'verified',
    purchased_at: { $lte: asOfDate }
  })
    .sort({ purchased_at: -1, _id: -1 })
    .select('_id purchased_at purchase_number supplier_id')
    .populate('supplier_id', 'name')
    .lean();
  const purchaseItems = purchases.length
    ? await PurchaseItem.find({ purchase_id: { $in: purchases.map((purchase) => purchase._id) } })
    .populate({
      path: 'product_id',
      select: 'sku unit_id',
      populate: { path: 'unit_id', select: 'name abbreviation' }
    })
    .lean()
    : [];
  const purchaseById = new Map(
    purchases.map((purchase) => [String(purchase._id), purchase])
  );
  const costMaps = {
    byStoreProductId: new Map(),
    bySku: new Map()
  };
  const addPurchaseCost = (map, key, item, purchase) => {
    if (!key) return;
    const quantity = Number(item.actual_qty);
    const unitPrice = Number(item.actual_unit_price);
    const unitName = String(item.unit_name || '').trim();
    const existing = map.get(key) || {
      totalCost: 0,
      totalQuantity: 0,
      purchaseIds: new Set(),
      unitName: '',
      purchaseUnit: '',
      unitsConsistent: true,
      hasInvalidPurchase: false,
      latestPurchase: null
    };
    if (!Number.isFinite(quantity) || quantity < 0 ||
        !Number.isFinite(unitPrice) || unitPrice < 0 || !unitName) {
      existing.hasInvalidPurchase = true;
    } else if (quantity > 0) {
      const normalizedUnit = normalize(unitName);
      if (existing.unitName && existing.unitName !== normalizedUnit) {
        existing.unitsConsistent = false;
      } else {
        existing.unitName = normalizedUnit;
        if (!existing.purchaseUnit) existing.purchaseUnit = unitName;
      }
      existing.totalQuantity += quantity;
      existing.totalCost += quantity * unitPrice;
      existing.purchaseIds.add(String(item.purchase_id));
    }

    const purchasedAt = purchase?.purchased_at || null;
    if (!existing.latestPurchase ||
        new Date(purchasedAt) > new Date(existing.latestPurchase.purchasedAt)) {
      existing.latestPurchase = {
        purchasedAt,
        purchaseNumber: purchase?.purchase_number || '',
        supplierName: purchase?.supplier_id?.name || ''
      };
    }
    map.set(key, existing);
  };

  for (const item of purchaseItems) {
    const sku = normalize(item.product_id?.sku);
    const storeProductId = item.product_id?._id?.toString();
    const purchase = purchaseById.get(String(item.purchase_id));
    addPurchaseCost(costMaps.bySku, sku, item, purchase);
    addPurchaseCost(costMaps.byStoreProductId, storeProductId, item, purchase);
  }

  const finalizeCostMap = (map) => new Map([...map.entries()].map(([key, cost]) => [
    key,
    {
      unitPrice: cost.totalQuantity > 0 ? cost.totalCost / cost.totalQuantity : 0,
      unitName: cost.unitName,
      purchaseUnit: cost.purchaseUnit,
      purchaseQuantity: cost.totalQuantity,
      purchaseCount: cost.purchaseIds.size,
      purchasedAt: cost.latestPurchase?.purchasedAt || null,
      purchaseNumber: cost.latestPurchase?.purchaseNumber || '',
      supplierName: cost.latestPurchase?.supplierName || '',
      available: cost.totalQuantity > 0 &&
        cost.unitsConsistent &&
        !cost.hasInvalidPurchase
    }
  ]));

  return {
    weightedCostsByStoreProductId: finalizeCostMap(costMaps.byStoreProductId),
    weightedCostsBySku: finalizeCostMap(costMaps.bySku)
  };
}

async function calculateProductHpp({ sales, recipesData, end }) {
  const { weightedCostsByStoreProductId, weightedCostsBySku } =
    await getWeightedAveragePurchaseCosts(end);
  const recipesByMenuId = new Map(
    (recipesData.recipes || []).map((recipe) => [
      String(recipe.menuItemId?._id || recipe.menuItemId),
      recipe
    ])
  );
  const productsById = new Map(
    (recipesData.products || []).map((product) => [String(product.product_id), product])
  );
  const mixesById = new Map(
    (recipesData.mixes || []).map((mix) => [String(mix._id), mix])
  );
  const missing = [];
  const productBreakdown = [];
  let knownCogs = 0;

  for (const sale of sales || []) {
    const quantitySold = Number(sale.quantity) || 0;
    const menuItemId = String(sale.menuItemId || '');
    const recipe = recipesByMenuId.get(menuItemId);
    if (!sale.recipeCostAvailable || !recipe || quantitySold <= 0) {
      missing.push({ product_name: sale.productName, reason: 'Resep produk tidak tersedia.' });
      continue;
    }

    const expandedRecipe = expandRecipeIngredients(recipe, sale, mixesById);
    if (expandedRecipe.unavailableReason) {
      missing.push({ product_name: sale.productName, reason: expandedRecipe.unavailableReason });
      continue;
    }
    if (expandedRecipe.ingredients.length === 0) {
      missing.push({
        product_name: sale.productName,
        reason: 'Resep produk belum memiliki bahan baku yang dapat dihitung.'
      });
      continue;
    }

    let unitCost = 0;
    const ingredientDetails = [];
    let unavailableReason = '';
    for (const ingredient of expandedRecipe.ingredients) {
      const productId = String(ingredient.productId?._id || ingredient.productId || '');
      const product = productsById.get(productId) || ingredient.productId;
      const sku = normalize(product?.sku);
      const storeProductId = String(product?.store_product_id || '');
      const cost = storeProductId
        ? weightedCostsByStoreProductId.get(storeProductId)
        : weightedCostsBySku.get(sku);
      const recipeUnit = normalize(product?.recipe_unit ?? product?.recipeUnit);
      const stockUnit = normalize(product?.unit);
      const storeUnit = normalize(product?.store_unit_name);
      const mappedInventoryUnit = normalize(product?.store_inventory_unit);
      const ingredientUnit = normalize(ingredient.unit);
      const purchaseToStockFactor = Number(product?.store_unit_conversion_factor ?? 1);
      const declaredFactor = Number(
        product?.recipe_conversion_factor ?? product?.recipeConversionFactor ?? 1
      );
      const factor = ingredientUnit === recipeUnit
        ? declaredFactor
        : ingredientUnit === stockUnit
          ? 1
          : null;
      const recipeQuantity = Number(ingredient.quantity);
      if (!sku || !cost || !cost.available || !stockUnit ||
        !cost.unitName || cost.unitName !== (storeUnit || stockUnit) ||
        (storeUnit && mappedInventoryUnit && mappedInventoryUnit !== stockUnit) ||
        !Number.isFinite(recipeQuantity) || recipeQuantity < 0 ||
        !Number.isFinite(purchaseToStockFactor) || purchaseToStockFactor <= 0 ||
        !Number.isFinite(factor) || factor <= 0) {
        unavailableReason = `Biaya pembelian/satuan bahan ${product?.name || ingredient.productName || 'tanpa nama'} tidak tersedia atau tidak konsisten.`;
        break;
      }

      const ingredientUnitCost = (cost.unitPrice / purchaseToStockFactor) *
        (recipeQuantity / factor);
      unitCost += ingredientUnitCost;
      ingredientDetails.push({
        ingredient: product.name || ingredient.productName || '',
        sku: product.sku,
        quantity_per_sale: recipeQuantity,
        recipe_unit: ingredient.unit,
        purchase_unit: cost.purchaseUnit,
        purchase_to_stock_conversion_factor: purchaseToStockFactor,
        stock_unit: product?.unit,
        total_purchase_quantity: cost.purchaseQuantity,
        verified_purchase_count: cost.purchaseCount,
        weighted_average_purchase_unit_price: money(cost.unitPrice),
        latest_purchase_date: cost.purchasedAt,
        latest_purchase_number: cost.purchaseNumber,
        latest_supplier_name: cost.supplierName,
        cost_per_sale: money(ingredientUnitCost),
        quantity_for_sold: recipeQuantity * quantitySold,
        total_cost: money(ingredientUnitCost * quantitySold)
      });
    }

    if (unavailableReason) {
      missing.push({ product_name: sale.productName, reason: unavailableReason });
      continue;
    }
    const totalCost = unitCost * quantitySold;
    const salesAmount = Number(sale.subtotal) || 0;
    knownCogs += totalCost;
    productBreakdown.push({
      product_name: sale.productName,
      menu_item_id: menuItemId,
      quantity_sold: quantitySold,
      sales_amount: salesAmount,
      unit_hpp: money(unitCost),
      total_hpp: money(totalCost),
      gross_profit: money(salesAmount - totalCost),
      gross_margin_percentage: salesAmount > 0
        ? Number((((salesAmount - totalCost) / salesAmount) * 100).toFixed(2))
        : null,
      ingredients: ingredientDetails
    });
  }

  return {
    complete: missing.length === 0,
    total_cogs: missing.length === 0 ? money(knownCogs) : null,
    known_cogs: money(knownCogs),
    product_breakdown: productBreakdown,
    missing_products: missing
  };
}

module.exports = { calculateProductHpp };
