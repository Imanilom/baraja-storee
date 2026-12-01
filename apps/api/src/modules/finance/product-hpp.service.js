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

async function getLatestPurchaseCosts(asOfDate) {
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
  purchaseItems.sort((left, right) => {
    const purchaseDateDifference =
      new Date(purchaseById.get(String(right.purchase_id))?.purchased_at) -
      new Date(purchaseById.get(String(left.purchase_id))?.purchased_at);
    if (purchaseDateDifference !== 0) return purchaseDateDifference;
    return new Date(right.createdAt || 0) - new Date(left.createdAt || 0);
  });
  const latestCostsByStoreProductId = new Map();
  const latestCostsBySku = new Map();
  for (const item of purchaseItems) {
    const sku = normalize(item.product_id?.sku);
    const storeProductId = item.product_id?._id?.toString();
    if ((!sku || latestCostsBySku.has(sku)) &&
        (!storeProductId || latestCostsByStoreProductId.has(storeProductId))) continue;
    const quantity = Number(item.actual_qty);
    const unitPrice = Number(item.actual_unit_price);
    const purchase = purchaseById.get(String(item.purchase_id));
    const cost = {
      unitPrice,
      unitName: normalize(item.unit_name),
      purchaseUnit: item.unit_name,
      purchaseQuantity: quantity,
      purchasedAt: purchase?.purchased_at || null,
      purchaseNumber: purchase?.purchase_number || '',
      supplierName: purchase?.supplier_id?.name || '',
      available: Number.isFinite(quantity) && quantity > 0 &&
        Number.isFinite(unitPrice) && unitPrice >= 0
    };
    if (sku && !latestCostsBySku.has(sku)) latestCostsBySku.set(sku, cost);
    if (storeProductId && !latestCostsByStoreProductId.has(storeProductId)) {
      latestCostsByStoreProductId.set(storeProductId, cost);
    }
  }
  return { latestCostsByStoreProductId, latestCostsBySku };
}

async function calculateProductHpp({ sales, recipesData, end }) {
  const { latestCostsByStoreProductId, latestCostsBySku } = await getLatestPurchaseCosts(end);
  const recipesByMenuId = new Map(
    (recipesData.recipes || []).map((recipe) => [
      String(recipe.menuItemId?._id || recipe.menuItemId),
      recipe
    ])
  );
  const productsById = new Map(
    (recipesData.products || []).map((product) => [String(product.product_id), product])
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

    let unitCost = 0;
    const ingredientDetails = [];
    let unavailableReason = '';
    for (const ingredient of selectedRecipeIngredients(recipe, sale)) {
      const productId = String(ingredient.productId?._id || ingredient.productId || '');
      const product = productsById.get(productId) || ingredient.productId;
      const sku = normalize(product?.sku);
      const storeProductId = String(product?.store_product_id || '');
      const cost = storeProductId
        ? latestCostsByStoreProductId.get(storeProductId)
        : latestCostsBySku.get(sku);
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
        latest_purchase_quantity: cost.purchaseQuantity,
        latest_purchase_date: cost.purchasedAt,
        latest_purchase_number: cost.purchaseNumber,
        latest_supplier_name: cost.supplierName,
        latest_purchase_unit_price: money(cost.unitPrice),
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
