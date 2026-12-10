const ExcelJS = require('exceljs');
const Product = require('../products/product.model');
const Category = require('../products/category.model');
const Unit = require('../products/unit.model');
const coffeeInventoryService = require('../integrations/coffee-inventory.service');

const normalizeName = (value) => String(value || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .trim()
  .replace(/\s+/g, ' ')
  .toLocaleLowerCase('id-ID');

const normalizeUnit = (value) => String(value || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .trim()
  .toLocaleLowerCase('id-ID')
  .replace(/[^a-z0-9]/g, '');

function getKnownUnitFactor(sourceUnit, targetUnit) {
  const aliases = {
    kilogram: 'kg', kilograms: 'kg', kilo: 'kg', kilos: 'kg',
    gram: 'g', grams: 'g', gr: 'g',
    milligram: 'mg', milligrams: 'mg',
    litre: 'l', liter: 'l', liters: 'l', litres: 'l', ltr: 'l',
    millilitre: 'ml', milliliter: 'ml', milliliters: 'ml', millilitres: 'ml',
    ons: 'ons',
    piece: 'pcs', pieces: 'pcs', pc: 'pcs', buah: 'pcs',
    btl: 'pcs', botol: 'pcs', bottle: 'pcs', bottles: 'pcs',
    bks: 'bungkus'
  };
  const canonicalize = (value) => {
    const key = normalizeUnit(value);
    return aliases[key] || key;
  };
  const source = canonicalize(sourceUnit);
  const target = canonicalize(targetUnit);
  if (!source || !target) return null;
  if (source === target) return 1;
  const scales = {
    kg: ['mass', 1000], ons: ['mass', 100], g: ['mass', 1], mg: ['mass', 0.001],
    l: ['volume', 1000], ml: ['volume', 1], pcs: ['count', 1]
  };
  const sourceScale = scales[source];
  const targetScale = scales[target];
  if (!sourceScale || !targetScale || sourceScale[0] !== targetScale[0]) return null;
  return sourceScale[1] / targetScale[1];
}

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function findOrCreateUnit(name) {
  const cleanName = String(name || '').trim();
  if (!cleanName) throw new Error('Satuan bahan wajib diisi untuk membuat produk Store.');

  const abbreviation = cleanName.replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 10);
  let unit = await Unit.findOne({
    $or: [
      { name: { $regex: `^${escapeRegex(cleanName)}$`, $options: 'i' } },
      ...(abbreviation ? [{ abbreviation }] : [])
    ]
  });
  if (unit) {
    if (!unit.is_active) {
      unit.is_active = true;
      await unit.save();
    }
    return unit;
  }

  if (!abbreviation) throw new Error(`Satuan "${cleanName}" tidak dapat dibuat.`);
  unit = await Unit.create({
    name: cleanName,
    abbreviation,
    is_active: true
  });
  return unit;
}

async function findOrCreateCategory(name) {
  const cleanName = String(name || 'Stock Opname').trim();
  let category = await Category.findOne({
    name: { $regex: `^${escapeRegex(cleanName)}$`, $options: 'i' }
  });
  if (!category) {
    category = await Category.create({ name: cleanName, type: 'all', is_active: true });
  } else if (!category.is_active) {
    category.is_active = true;
    await category.save();
  }
  return category;
}

async function findOrCreateStoreProduct(item, department) {
  const cleanName = String(item.name || '').trim();
  const sku = String(item.sku || '').trim();
  let product = sku
    ? await Product.findOne({ sku: { $regex: `^${escapeRegex(sku)}$`, $options: 'i' } })
    : null;
  if (product && normalizeName(product.name) !== normalizeName(cleanName)) {
    throw new Error(`SKU "${sku}" sudah digunakan oleh produk "${product.name}".`);
  }
  if (!product) {
    product = await Product.findOne({
      name: { $regex: `^${escapeRegex(cleanName)}$`, $options: 'i' }
    });
  }
  if (product) return { product, created: false };

  const [unit, category] = await Promise.all([
    findOrCreateUnit(item.unit),
    findOrCreateCategory(item.category)
  ]);
  const productSku = sku || `OPN-${Date.now().toString(36).toUpperCase()}-${(await Product.countDocuments()) + 1}`;
  product = await Product.create({
    name: cleanName,
    sku: productSku,
    category_id: category._id,
    unit_id: unit._id,
    item_type: 'groceries',
    department,
    last_purchase_price: Number(item.unitPrice) || 0,
    is_active: true
  });
  return { product, created: true };
}

function findCoffeeIngredient(ingredients, item, product) {
  const mapped = ingredients.find((ingredient) =>
    String(ingredient.store_product_id || '') === product._id.toString()
  );
  if (mapped) return mapped;
  const sku = normalizeName(item.sku || product.sku);
  const name = normalizeName(item.name);
  return ingredients.find((ingredient) => {
    if (ingredient.store_product_id) return false;
    return (sku && normalizeName(ingredient.sku) === sku) ||
      normalizeName(ingredient.name) === name;
  });
}

function getCoffeeCategory(category) {
  const value = normalizeName(category);
  if (/cup|plastic|plastik|paper|kertas|packaging/.test(value)) return 'packaging';
  if (/cake|bread|pastry|instan/.test(value)) return 'instan';
  if (/beverage|kopi|teh|susu|coklat|sirup/.test(value)) return 'beverages';
  if (/perlengkapan/.test(value)) return 'perlengkapan';
  return 'food';
}

async function importStockOpname({ items, handledBy }) {
  if (!Array.isArray(items) || items.length === 0 || items.length > 2000) {
    throw Object.assign(new Error('Impor harus berisi 1 sampai 2.000 baris bahan.'), { statusCode: 400 });
  }

  const inventory = await coffeeInventoryService.getCoffeeInventory();
  if (!Array.isArray(inventory?.ingredients) || !Array.isArray(inventory?.warehouses)) {
    throw Object.assign(new Error('Data gudang atau bahan Baraja Coffee tidak valid.'), { statusCode: 502 });
  }

  const warehouseIds = new Set(inventory.warehouses.map((warehouse) => String(warehouse.warehouse_id)));
  const results = { created_store: 0, synced_coffee: 0, adjusted: 0, errors: [] };
  const productCache = new Map();
  const ingredientCache = [...inventory.ingredients];

  for (const [index, item] of items.entries()) {
    const name = String(item?.name || '').trim();
    const warehouseId = String(item?.warehouseId || '');
    const actualStock = item?.actualStock;
    if (!name || !warehouseIds.has(warehouseId) ||
        (actualStock !== null && actualStock !== undefined &&
          (!Number.isFinite(Number(actualStock)) || Number(actualStock) < 0)) ||
        (item?.unitPrice !== null && item?.unitPrice !== undefined &&
          (!Number.isFinite(Number(item.unitPrice)) || Number(item.unitPrice) < 0))) {
      results.errors.push({
        row: index + 1,
        sheet: item?.sheet || '',
        item: name || '(tanpa nama)',
        message: 'Nama, gudang, stok, atau harga satuan tidak valid.'
      });
      continue;
    }

    try {
      const key = normalizeName(item.sku || name);
      let cached = productCache.get(key);
      if (!cached) {
        const found = await findOrCreateStoreProduct(item, item.department);
        cached = { ...found, coffeeSynced: false };
        if (cached.created) results.created_store += 1;
        if (!cached.product.is_active) {
          cached.product.is_active = true;
          await cached.product.save();
        }
        productCache.set(key, cached);
      }

      let ingredient = findCoffeeIngredient(ingredientCache, item, cached.product);
      const storeUnitRecord = await Unit.findById(cached.product.unit_id)
        .select('name')
        .lean();
      const storeUnit = storeUnitRecord?.name || '';
      if (!storeUnit) throw new Error('Satuan produk Store belum diatur.');
      if (!cached.coffeeSynced) {
        let conversionFactor = 1;
        const alreadyMapped = ingredient?.store_product_id === cached.product._id.toString();
        const coffeeUnit = ingredient?.unit || storeUnit;
        if (ingredient && !alreadyMapped) {
          conversionFactor = getKnownUnitFactor(storeUnit, coffeeUnit);
          if (conversionFactor === null) {
            throw new Error(
              `Belum ada konversi otomatis dari ${storeUnit} ke ${coffeeUnit}. Atur faktor konversi pada halaman Konversi Bahan Baku terlebih dahulu.`
            );
          }
        }
        if (ingredient && !alreadyMapped) {
          await coffeeInventoryService.mapStoreProductToCoffeeIngredient({
            store_product_id: cached.product._id.toString(),
            amphitheater_product_id: ingredient.product_id,
            source_unit: storeUnit,
            conversion_factor: conversionFactor
          });
        } else if (!ingredient) {
          const synced = await coffeeInventoryService.syncStoreProductToCoffeeIngredient({
            store_product_id: cached.product._id.toString(),
            sku: cached.product.sku,
            name: cached.product.name,
            category: getCoffeeCategory(item.category),
            unit: storeUnit,
            source_unit: storeUnit
          });
          if (synced?.created) results.synced_coffee += 1;
          ingredient = {
            ...synced,
            unit: storeUnit,
            store_product_id: cached.product._id.toString(),
            store_unit_name: storeUnit,
            store_inventory_unit: storeUnit,
            store_unit_conversion_factor: 1
          };
          ingredientCache.push(ingredient);
        } else if (alreadyMapped) {
          conversionFactor = Number(ingredient.store_unit_conversion_factor);
          if (!Number.isFinite(conversionFactor) || conversionFactor <= 0) {
            throw new Error(`Faktor konversi untuk "${cached.product.name}" tidak valid.`);
          }
        } else {
          ingredient = {
            ...ingredient,
            store_product_id: cached.product._id.toString(),
            store_unit_name: storeUnit,
            store_inventory_unit: coffeeUnit,
            store_unit_conversion_factor: conversionFactor
          };
          const ingredientIndex = ingredientCache.findIndex((entry) =>
            String(entry.product_id) === String(ingredient.product_id)
          );
          if (ingredientIndex >= 0) ingredientCache[ingredientIndex] = ingredient;
        }
        cached.coffeeSynced = true;
      }

      if (!ingredient?.product_id) {
        throw new Error('Bahan belum muncul di Baraja Coffee setelah sinkronisasi.');
      }

      if (actualStock !== null && actualStock !== undefined && actualStock !== '') {
        const coffeeUnit = ingredient.unit || ingredient.store_inventory_unit || storeUnit;
        const sourceUnit = item.unit || storeUnit;
        const mappedSourceUnit = ingredient.store_unit_name || storeUnit;
        const mappedFactor = Number(ingredient.store_unit_conversion_factor);
        let stockConversionFactor = 1;
        if (normalizeUnit(sourceUnit) !== normalizeUnit(coffeeUnit)) {
          if (normalizeUnit(sourceUnit) === normalizeUnit(mappedSourceUnit) &&
              Number.isFinite(mappedFactor) && mappedFactor > 0) {
            stockConversionFactor = mappedFactor;
          } else {
            stockConversionFactor = getKnownUnitFactor(sourceUnit, coffeeUnit);
            if (stockConversionFactor === null) {
              const sourceToStoreFactor = getKnownUnitFactor(sourceUnit, mappedSourceUnit);
              if (sourceToStoreFactor !== null &&
                  Number.isFinite(mappedFactor) && mappedFactor > 0) {
                stockConversionFactor = sourceToStoreFactor * mappedFactor;
              }
            }
            if (stockConversionFactor === null) {
              throw new Error(
                `Satuan stock opname "${sourceUnit}" belum dapat dikonversi ke satuan stok Baraja Coffee "${coffeeUnit}".`
              );
            }
          }
        }
        await coffeeInventoryService.adjustCoffeeIngredientStock(ingredient.product_id, {
          warehouseId,
          actualStock: Number(actualStock) * stockConversionFactor,
          handledBy: handledBy || 'Baraja Store',
          notes: `Stock opname import${item.sheet ? ` dari sheet ${item.sheet}` : ''}; ${sourceUnit} ke ${coffeeUnit} x ${stockConversionFactor}`
        });
        results.adjusted += 1;
      }
    } catch (error) {
      results.errors.push({
        row: index + 1,
        sheet: item?.sheet || '',
        item: name,
        message: error.message || 'Gagal memproses bahan.'
      });
    }
  }

  return results;
}

const setSectionStyle = (row) => {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
};

async function generateStockOpnameExcel({ sheets, reportDate }) {
  if (!Array.isArray(sheets) || sheets.length === 0 || sheets.length > 30) {
    throw Object.assign(new Error('Ekspor harus berisi 1 sampai 30 sheet gudang.'), { statusCode: 400 });
  }
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Baraja Store';
  workbook.subject = 'Laporan stock opname';
  const date = String(reportDate || new Date().toISOString().slice(0, 10));

  sheets.forEach((source, sheetIndex) => {
    const sheetName = String(source.name || `Gudang ${sheetIndex + 1}`)
      .replace(/[\\/*?:\[\]]/g, ' ')
      .slice(0, 31) || `Gudang ${sheetIndex + 1}`;
    const sheet = workbook.addWorksheet(sheetName);
    sheet.columns = [
      { width: 8 },
      { width: 42 },
      { width: 16 },
      { width: 14 },
      { width: 18 },
      { width: 20 }
    ];
    ['A2:F2', 'A3:F3', 'A4:F4', 'A5:F5', 'A6:F6'].forEach((range) => sheet.mergeCells(range));
    sheet.getCell('A2').value = 'LAPORAN INVENTORI';
    sheet.getCell('A3').value = 'Baraja Coffee';
    sheet.getCell('A4').value = source.name || sheetName;
    sheet.getCell('A5').value = 'PT Sari Coffee Nusantara';
    sheet.getCell('A6').value = /^\d{4}-\d{2}-\d{2}$/.test(date)
      ? new Date(`${date}T00:00:00`)
      : date;
    sheet.getCell('A2').font = { bold: true, size: 15, color: { argb: 'FF0F172A' } };
    sheet.getCell('A3').font = { bold: true, size: 12 };
    sheet.getCell('A4').font = { bold: true, size: 12, color: { argb: 'FF0F766E' } };
    sheet.getCell('A5').font = { italic: true, color: { argb: 'FF475569' } };
    sheet.getCell('A6').numFmt = 'dd mmmm yyyy';
    sheet.getCell('A8').value = 'TOTAL';
    sheet.getCell('F8').value = 0;
    sheet.getCell('A8').font = { bold: true };
    sheet.getCell('F8').numFmt = '"Rp" #,##0.00';
    const header = sheet.addRow(['NO', 'Item', 'STOK AKHIR', 'SATUAN', 'HARGA SATUAN', 'NILAI']);
    setSectionStyle(header);
    header.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };

    let total = 0;
    let rowNumber = 1;
    const grouped = new Map();
    (Array.isArray(source.items) ? source.items : []).forEach((item) => {
      const category = String(item.category || 'Bahan Baku').trim();
      if (!grouped.has(category)) grouped.set(category, []);
      grouped.get(category).push(item);
    });
    grouped.forEach((items, category) => {
      const section = sheet.addRow(['', category, '', '', '', '']);
      setSectionStyle(section);
      items.forEach((item) => {
        const quantity = Number(item.quantity) || 0;
        const unitPrice = Number(item.unitPrice) || 0;
        const value = quantity * unitPrice;
        total += value;
        const row = sheet.addRow([
          rowNumber++,
          String(item.name || ''),
          quantity,
          String(item.unit || ''),
          unitPrice,
          value
        ]);
        row.getCell(3).numFmt = '#,##0.###';
        row.getCell(5).numFmt = '"Rp" #,##0.00';
        row.getCell(6).numFmt = '"Rp" #,##0.00';
      });
    });
    sheet.getCell('F8').value = total;
    sheet.getRow(8).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    sheet.views = [{ state: 'frozen', ySplit: 9 }];
    sheet.autoFilter = { from: 'A9', to: 'F9' };
    sheet.eachRow((row, number) => {
      if (number >= 9) row.alignment = { vertical: 'middle', wrapText: true };
    });
  });

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

module.exports = {
  importStockOpname,
  generateStockOpnameExcel,
  getKnownUnitFactor
};
