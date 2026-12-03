const normalize = (value) => String(value ?? '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .trim()
  .replace(/\s+/g, ' ')
  .toLocaleLowerCase('id-ID');

const normalizeHeader = (value) => normalize(value).replace(/[^a-z0-9]/g, '');
const moneyRound = (value) => Math.round((Number(value) || 0) * 100) / 100;
const MAX_SHEETS = 30;
const MAX_ROWS = 15000;

const headers = {
  material: ['namabahanbaku', 'namabahan', 'bahanbaku', 'bahan', 'material', 'ingredient', 'namaitem', 'item'],
  alias: ['aliasnama', 'alias', 'namalain', 'aliases'],
  menu: ['namamenu', 'menu', 'namaproduk', 'produkpos', 'product', 'menuitem'],
  unit: ['satuanbeli', 'unitbeli', 'satuan', 'unit', 'uom'],
  recipeUnit: ['satuanresep', 'satuanbahan', 'unitbahan', 'recipeunit', 'materialunit'],
  yield: ['yieldporsiperunit', 'porsiperunit', 'yield', 'hasilperunit', 'hasil'],
  quantityPerPortion: ['jumlahbahanperporsi', 'qtybahanperporsi', 'qtyperporsi', 'jumlahperporsi', 'quantityperportion', 'pemakaianperporsi'],
  portionUnit: ['satuanporsi', 'satuanmenu', 'unitmenu', 'outputunit', 'portionunit'],
  date: ['tanggaltransaksi', 'tanggal', 'date', 'waktu'],
  quantity: ['qty', 'qtybeli', 'qtyterjual', 'jumlah', 'kuantitas', 'quantity', 'stok', 'so'],
  unitPrice: ['hargasatuan', 'hargasatuanbeli', 'hargabeli', 'hargabelisatuan', 'unitprice', 'price'],
  total: ['totalrupiah', 'totalpenjualan', 'total', 'subtotal', 'revenue', 'omzet'],
  phase: ['jenisopname', 'fase', 'tahap', 'tipeopname', 'periodeso', 'jenis'],
  category: ['kategoriwaste', 'kategori', 'jeniswaste', 'wastecategory'],
  description: ['keterangan', 'deskripsi', 'catatan', 'description', 'notes'],
  openingQuantity: ['soawal', 'stokawal', 'saldoawal', 'openingstock', 'openingqty'],
  endingQuantity: ['soakhir', 'stokakhir', 'saldoakhir', 'closingstock', 'endingqty']
};

const unitAliases = {
  kilogram: 'kg',
  kilograms: 'kg',
  kilo: 'kg',
  gr: 'g',
  gram: 'g',
  grams: 'g',
  milligram: 'mg',
  milligrams: 'mg',
  litre: 'l',
  liter: 'l',
  liters: 'l',
  millilitre: 'ml',
  milliliter: 'ml',
  milliliters: 'ml',
  piece: 'pcs',
  pieces: 'pcs',
  pc: 'pcs',
  buah: 'pcs'
};

const unitScales = {
  kg: { family: 'mass', scale: 1000 },
  g: { family: 'mass', scale: 1 },
  mg: { family: 'mass', scale: 0.001 },
  l: { family: 'volume', scale: 1000 },
  ml: { family: 'volume', scale: 1 }
};

function valueFor(row, headerRow, field) {
  const expected = new Set(headers[field] || []);
  const index = headerRow.findIndex((header) => expected.has(normalizeHeader(header)));
  return index < 0 ? undefined : row[index];
}

function parseNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value === null || value === undefined || String(value).trim() === '') return null;
  let number = String(value).trim().replace(/[^\d,.-]/g, '');
  if (!number || number === '-' || number === ',') return null;

  if (number.includes(',') && number.includes('.')) {
    if (number.lastIndexOf(',') > number.lastIndexOf('.')) {
      number = number.replace(/\./g, '').replace(',', '.');
    } else {
      number = number.replace(/,/g, '');
    }
  } else if (number.includes(',')) {
    number = number.replace(/\./g, '').replace(',', '.');
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(number)) {
    number = number.replace(/\./g, '');
  }

  const parsed = Number(number);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  const text = String(value ?? '').trim();
  if (!text) return null;
  const localDate = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (localDate) {
    return new Date(Date.UTC(Number(localDate[3]), Number(localDate[2]) - 1, Number(localDate[1])));
  }
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

function normalizePeriod(settings = {}) {
  const startText = String(settings.startDate || '').slice(0, 10);
  const endText = String(settings.endDate || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startText) || !/^\d{4}-\d{2}-\d{2}$/.test(endText)) {
    throw Object.assign(new Error('Tanggal awal dan akhir periode wajib diisi.'), { statusCode: 400 });
  }
  const start = new Date(`${startText}T00:00:00.000Z`);
  const end = new Date(`${endText}T23:59:59.999Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    throw Object.assign(new Error('Rentang periode tidak valid.'), { statusCode: 400 });
  }
  return { start, end, startText, endText };
}

function findHeader(rows) {
  let best = null;
  rows.slice(0, 12).forEach((row, index) => {
    if (!Array.isArray(row)) return;
    const recognized = Object.values(headers).some((aliases) =>
      row.some((cell) => aliases.includes(normalizeHeader(cell)))
    );
    if (!recognized) return;
    const score = row.reduce((total, cell) => total + Number(
      Object.values(headers).some((aliases) => aliases.includes(normalizeHeader(cell)))
    ), 0);
    if (!best || score > best.score) best = { index, row, score };
  });
  return best;
}

function classifySheet(name, headerRow) {
  const sheetName = normalizeHeader(name);
  const has = (field) => headerRow.some((cell) =>
    (headers[field] || []).includes(normalizeHeader(cell))
  );
  if (/waste|sisa|buang/.test(sheetName)) return 'waste';
  if (/penjualan|sales|pos/.test(sheetName)) return 'sales';
  if (/resep|konversi|recipe/.test(sheetName)) return 'recipes';
  if (/pembelian|purchase|belanja/.test(sheetName)) return 'purchases';
  if (/opname|stock|stok|saldoawal|saldoakhir|soawal|soakhir/.test(sheetName)) return 'stock';
  if (/masterbahan|mastermaterial|bahanbaku|master/.test(sheetName) && has('material')) return 'materials';

  if (has('menu') && has('date') && (has('total') || has('quantity'))) return 'sales';
  if (has('material') && has('menu') && (has('yield') || has('quantityPerPortion'))) return 'recipes';
  if (has('date') && has('material') && has('quantity') && has('unitPrice')) return 'purchases';
  if (has('material') && (has('openingQuantity') || has('endingQuantity') || has('phase'))) return 'stock';
  if (has('material') && has('date') && has('category') && has('quantity')) return 'waste';
  if (has('material') && has('unit')) return 'materials';
  return null;
}

function splitAliases(value) {
  return String(value || '')
    .split(/[;|,\n]/)
    .map((alias) => alias.trim())
    .filter(Boolean);
}

function parseSheets(sheets) {
  if (!Array.isArray(sheets) || !sheets.length || sheets.length > MAX_SHEETS) {
    throw Object.assign(new Error(`Impor harus berisi 1 sampai ${MAX_SHEETS} sheet.`), { statusCode: 400 });
  }
  const parsed = {
    materials: [],
    recipes: [],
    purchases: [],
    sales: [],
    stock: [],
    waste: [],
    warnings: []
  };
  let rowCount = 0;

  sheets.forEach((sheet, sheetIndex) => {
    const rows = Array.isArray(sheet?.rows) ? sheet.rows : [];
    rowCount += rows.length;
    if (rowCount > MAX_ROWS) {
      throw Object.assign(new Error(`Impor maksimal berisi ${MAX_ROWS} baris.`), { statusCode: 413 });
    }
    const name = String(sheet?.name || `Sheet ${sheetIndex + 1}`);
    const header = findHeader(rows);
    if (!header) {
      parsed.warnings.push({
        code: 'unrecognized_sheet',
        severity: 'warning',
        message: `Sheet "${name}" tidak memiliki baris header yang dikenali dan tidak diproses.`,
        source: name
      });
      return;
    }
    const kind = classifySheet(name, header.row);
    if (!kind) {
      parsed.warnings.push({
        code: 'unrecognized_sheet',
        severity: 'warning',
        message: `Jenis data sheet "${name}" tidak dikenali; sheet dilewati.`,
        source: name
      });
      return;
    }

    rows.slice(header.index + 1).forEach((row, rowOffset) => {
      if (!Array.isArray(row) || row.every((cell) => cell === null || cell === undefined || String(cell).trim() === '')) return;
      const rowId = `${name}:${header.index + rowOffset + 2}`;
      const get = (field) => valueFor(row, header.row, field);
      if (kind === 'materials') {
        const materialName = String(get('material') || '').trim();
        if (!materialName) return;
        parsed.materials.push({
          name: materialName,
          unit: String(get('unit') || '').trim(),
          aliases: splitAliases(get('alias')),
          rowId
        });
      } else if (kind === 'recipes') {
        parsed.recipes.push({
          material: String(get('material') || '').trim(),
          menu: String(get('menu') || '').trim(),
          unit: String(get('recipeUnit') || get('unit') || '').trim(),
          yield: parseNumber(get('yield')),
          quantityPerPortion: parseNumber(get('quantityPerPortion')),
          portionUnit: String(get('portionUnit') || 'porsi').trim() || 'porsi',
          rowId
        });
      } else if (kind === 'purchases') {
        parsed.purchases.push({
          date: get('date'),
          material: String(get('material') || '').trim(),
          quantity: parseNumber(get('quantity')),
          unit: String(get('unit') || '').trim(),
          unitPrice: parseNumber(get('unitPrice')),
          rowId
        });
      } else if (kind === 'sales') {
        parsed.sales.push({
          date: get('date'),
          menu: String(get('menu') || '').trim(),
          quantity: parseNumber(get('quantity')),
          total: parseNumber(get('total')),
          rowId
        });
      } else if (kind === 'stock') {
        const material = String(get('material') || '').trim();
        const unit = String(get('unit') || '').trim();
        const explicitPhase = normalize(get('phase'));
        const nameKey = normalizeHeader(name);
        const phase = /awal|opening/.test(explicitPhase) || /soawal|stokawal|saldoawal/.test(nameKey)
          ? 'opening'
          : /akhir|closing|ending/.test(explicitPhase) || /soakhir|stokakhir|saldoakhir/.test(nameKey)
            ? 'ending'
            : '';
        const openingQuantity = parseNumber(get('openingQuantity'));
        const endingQuantity = parseNumber(get('endingQuantity'));
        if (openingQuantity !== null) {
          parsed.stock.push({ material, quantity: openingQuantity, unit, phase: 'opening', date: get('date'), rowId: `${rowId}:awal` });
        }
        if (endingQuantity !== null) {
          parsed.stock.push({ material, quantity: endingQuantity, unit, phase: 'ending', date: get('date'), rowId: `${rowId}:akhir` });
        }
        if (openingQuantity === null && endingQuantity === null) {
          parsed.stock.push({
            material,
            quantity: parseNumber(get('quantity')),
            unit,
            phase,
            date: get('date'),
            rowId
          });
        }
      } else if (kind === 'waste') {
        parsed.waste.push({
          date: get('date'),
          item: String(get('material') || '').trim(),
          category: String(get('category') || '').trim(),
          quantity: parseNumber(get('quantity')),
          unit: String(get('unit') || '').trim(),
          description: String(get('description') || '').trim(),
          rowId
        });
      }
    });
  });

  if (!parsed.materials.length) {
    throw Object.assign(new Error('Sheet Master Bahan tidak ditemukan atau tidak berisi bahan.'), { statusCode: 400 });
  }
  if (!parsed.recipes.length) {
    throw Object.assign(new Error('Sheet Master Resep/Konversi tidak ditemukan atau tidak berisi resep.'), { statusCode: 400 });
  }
  return parsed;
}

function canonicalUnit(value) {
  const key = normalize(value).replace(/[^a-z0-9]/g, '');
  return unitAliases[key] || key;
}

function conversionFactor(fromUnit, toUnit, assumptions = []) {
  const from = canonicalUnit(fromUnit);
  const to = canonicalUnit(toUnit);
  if (!from || !to) return null;
  if (from === to) return 1;

  const fromScale = unitScales[from];
  const toScale = unitScales[to];
  if (fromScale && toScale && fromScale.family === toScale.family) {
    return fromScale.scale / toScale.scale;
  }

  const graph = new Map();
  const addEdge = (source, target, factor) => {
    const sourceKey = canonicalUnit(source);
    const targetKey = canonicalUnit(target);
    if (!sourceKey || !targetKey || !Number.isFinite(factor) || factor <= 0) return;
    const edges = graph.get(sourceKey) || [];
    edges.push({ unit: targetKey, factor });
    graph.set(sourceKey, edges);
  };
  (Array.isArray(assumptions) ? assumptions : []).forEach((entry) => {
    const factor = parseNumber(entry?.factor);
    addEdge(entry?.fromUnit, entry?.toUnit, factor);
    if (factor) addEdge(entry?.toUnit, entry?.fromUnit, 1 / factor);
  });

  const queue = [{ unit: from, factor: 1 }];
  const visited = new Set([from]);
  while (queue.length) {
    const current = queue.shift();
    for (const edge of graph.get(current.unit) || []) {
      if (visited.has(edge.unit)) continue;
      const factor = current.factor * edge.factor;
      if (edge.unit === to) return factor;
      visited.add(edge.unit);
      queue.push({ unit: edge.unit, factor });
    }
  }
  return null;
}

function convertQuantity(quantity, fromUnit, toUnit, assumptions) {
  const factor = conversionFactor(fromUnit, toUnit, assumptions);
  return factor === null ? null : quantity * factor;
}

function isNonPortionWaste(waste) {
  return /(kepala|kaki|bonggol|kulit|tulang|sisaan|sisa|leftover)/i
    .test(`${waste.item} ${waste.description}`);
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function transactionDateStatus(value, start, end) {
  const date = parseDate(value);
  if (!date) return 'invalid';
  return date < start || date > end ? 'outside' : 'within';
}

function parseRowDisplayDate(value) {
  const date = parseDate(value);
  return date ? date.toISOString().slice(0, 10) : '';
}

function calculateStockVariance(input = {}) {
  const settings = input.settings || {};
  const period = normalizePeriod(settings);
  const parsed = parseSheets(input.sheets);
  const warnings = [...parsed.warnings];
  const unmapped = [];
  const unmappedKeys = new Set();
  const addWarning = (code, message, rowId = '') => {
    warnings.push({ code, severity: 'warning', message, ...(rowId ? { rowId } : {}) });
  };
  const addUnmapped = (type, label, source, reason) => {
    const key = `${type}:${normalize(label)}:${source}`;
    if (unmappedKeys.has(key)) return;
    unmappedKeys.add(key);
    unmapped.push({ type, label: label || 'Tidak diketahui', source, reason });
  };

  const materials = [];
  const materialsByKey = new Map();
  parsed.materials.forEach((row) => {
    const key = normalize(row.name);
    if (!key) return;
    if (materialsByKey.has(key)) {
      addWarning('duplicate_material', `Master bahan "${row.name}" muncul lebih dari sekali. Baris ${row.rowId} tidak digabung otomatis.`, row.rowId);
      return;
    }
    const material = {
      key,
      name: row.name,
      unit: row.unit,
      aliases: row.aliases,
      rowId: row.rowId,
      recipes: [],
      purchases: [],
      stock: { opening: [], ending: [] },
      waste: [],
      purchaseQuantity: 0,
      purchaseCost: 0,
      pricedPurchaseQuantity: 0,
      weightedPurchasePrice: null,
      purchasePriceIncomplete: false,
      openingQuantity: 0,
      endingQuantity: 0,
      wasteQuantity: 0
    };
    materials.push(material);
    materialsByKey.set(key, material);
  });

  const aliasMap = new Map();
  const registerAlias = (alias, material) => {
    const key = normalize(alias);
    if (!key) return;
    const matches = aliasMap.get(key) || new Set();
    matches.add(material.key);
    aliasMap.set(key, matches);
  };
  materials.forEach((material) => {
    registerAlias(material.name, material);
    material.aliases.forEach((alias) => registerAlias(alias, material));
    if (!material.unit) addWarning('missing_material_unit', `Satuan beli bahan "${material.name}" kosong.`, material.rowId);
  });
  const resolveMaterial = (name, source, rowId) => {
    const matches = aliasMap.get(normalize(name));
    if (!matches?.size) {
      addUnmapped('bahan', name, source, 'Nama bahan tidak ditemukan pada Master Bahan/alias.');
      return null;
    }
    if (matches.size > 1) {
      addWarning('ambiguous_alias', `Nama "${name}" cocok dengan lebih dari satu bahan; baris tidak dihitung sampai alias diperjelas.`, rowId);
      addUnmapped('bahan', name, source, 'Alias cocok dengan beberapa bahan.');
      return null;
    }
    return materialsByKey.get([...matches][0]) || null;
  };

  const recipeKeys = new Set();
  parsed.recipes.forEach((row) => {
    const material = resolveMaterial(row.material, 'Master Resep/Konversi', row.rowId);
    if (!material) return;
    if (!row.menu) {
      addWarning('missing_recipe_menu', `Nama menu resep kosong pada ${row.rowId}.`, row.rowId);
      return;
    }
    if (!material.unit) return;
    let quantityPerPortion = row.quantityPerPortion;
    let recipeUnit = row.unit;
    if (quantityPerPortion === null && row.yield && row.yield > 0) {
      quantityPerPortion = 1 / row.yield;
      recipeUnit = recipeUnit || material.unit;
    }
    if (!quantityPerPortion || quantityPerPortion <= 0) {
      addWarning('missing_recipe_conversion', `Konversi atau jumlah bahan per porsi untuk "${material.name}" → "${row.menu}" kosong/tidak valid.`, row.rowId);
      return;
    }
    if (!recipeUnit) {
      addWarning('missing_recipe_unit', `Satuan resep untuk "${material.name}" → "${row.menu}" kosong.`, row.rowId);
      return;
    }
    const normalizedQuantity = convertQuantity(
      quantityPerPortion,
      recipeUnit,
      material.unit,
      settings.unitConversions
    );
    if (normalizedQuantity === null) {
      addWarning('missing_conversion', `Tidak ada konversi dari ${recipeUnit} ke ${material.unit} untuk "${material.name}".`, row.rowId);
      return;
    }
    const recipeKey = `${material.key}:${normalize(row.menu)}`;
    if (recipeKeys.has(recipeKey)) {
      addWarning('duplicate_recipe_mapping', `Pemetaan "${material.name}" → "${row.menu}" duplikat dan tidak dihitung dua kali.`, row.rowId);
      return;
    }
    recipeKeys.add(recipeKey);
    material.recipes.push({
      material,
      menu: row.menu,
      menuKey: normalize(row.menu),
      quantityPerPortion: normalizedQuantity,
      portionUnit: row.portionUnit || 'porsi',
      rowId: row.rowId
    });
  });

  const purchaseRows = parsed.purchases.map((row) => ({ ...row, counted: false, status: 'Belum diproses' }));
  const duplicatePurchases = new Map();
  let hasIncompletePurchaseData = false;
  let hasUnpricedPurchase = false;
  purchaseRows.forEach((row) => {
    const dateStatus = transactionDateStatus(row.date, period.start, period.end);
    if (dateStatus !== 'within') {
      if (dateStatus === 'invalid') {
        addWarning('purchase_date_invalid', `Tanggal pembelian tidak valid pada ${row.rowId}.`, row.rowId);
        hasIncompletePurchaseData = true;
      }
      row.status = dateStatus === 'outside' ? 'Di luar periode' : 'Tanggal tidak valid';
      return;
    }
    const material = resolveMaterial(row.material, 'Pembelian', row.rowId);
    if (!material) {
      row.status = 'Belum ter-mapping';
      hasIncompletePurchaseData = true;
      return;
    }
    if (!row.quantity || row.quantity <= 0) {
      addWarning('purchase_quantity_invalid', `Kuantitas pembelian kosong/tidak valid pada ${row.rowId}.`, row.rowId);
      row.status = 'Kuantitas tidak valid';
      hasIncompletePurchaseData = true;
      return;
    }
    if (!row.unit) {
      addWarning('purchase_unit_missing', `Satuan pembelian kosong pada ${row.rowId}; kuantitas tidak dikonversi.`, row.rowId);
      row.status = 'Satuan kosong';
      hasIncompletePurchaseData = true;
      return;
    }
    const factor = conversionFactor(row.unit, material.unit, settings.unitConversions);
    if (factor === null) {
      addWarning('purchase_unit_conversion_missing', `Tidak ada konversi dari ${row.unit} ke ${material.unit} pada ${row.rowId}.`, row.rowId);
      row.status = 'Konversi satuan belum tersedia';
      hasIncompletePurchaseData = true;
      return;
    }
    row.materialKey = material.key;
    row.quantityInMaterialUnit = row.quantity * factor;
    row.pricePerMaterialUnit = row.unitPrice === null ? null : row.unitPrice / factor;
    row.counted = true;
    row.status = row.unitPrice === null ? 'Qty dihitung; harga kosong' : 'Dihitung';
    material.purchaseQuantity += row.quantityInMaterialUnit;
    material.purchases.push(row);
    if (row.pricePerMaterialUnit === null) {
      material.purchasePriceIncomplete = true;
      hasUnpricedPurchase = true;
      addWarning('purchase_price_missing', `Harga satuan pembelian kosong pada ${row.rowId}.`, row.rowId);
    } else {
      material.purchaseCost += row.quantityInMaterialUnit * row.pricePerMaterialUnit;
      material.pricedPurchaseQuantity += row.quantityInMaterialUnit;
    }

    const duplicateKey = [
      normalize(row.material),
      parseRowDisplayDate(row.date),
      row.quantity,
      canonicalUnit(row.unit),
      row.unitPrice
    ].join('|');
    const previous = duplicatePurchases.get(duplicateKey);
    if (previous) {
      addWarning('duplicate_purchase_row', `Baris pembelian ${row.rowId} sama dengan ${previous}; keduanya tetap dihitung dan perlu diperiksa agar tidak terjadi hitung ganda.`, row.rowId);
    } else {
      duplicatePurchases.set(duplicateKey, row.rowId);
    }
  });

  const outliers = [];
  materials.forEach((material) => {
    const prices = material.purchases
      .map((row) => row.pricePerMaterialUnit)
      .filter((price) => price !== null && price > 0);
    const typicalPrice = median(prices);
    material.purchases.forEach((row) => {
      if (row.pricePerMaterialUnit !== null && typicalPrice > 0 &&
          row.pricePerMaterialUnit > typicalPrice * 5) {
        const confirmedRows = Array.isArray(settings.confirmedOutlierRows)
          ? settings.confirmedOutlierRows
          : [];
        row.outlier = true;
        row.confirmed = confirmedRows.includes(row.rowId);
        row.status = row.confirmed ? 'Outlier dikonfirmasi' : 'Outlier; menunggu konfirmasi';
        const outlier = {
          rowId: row.rowId,
          material: material.name,
          date: parseRowDisplayDate(row.date),
          price: row.pricePerMaterialUnit,
          median: typicalPrice,
          confirmed: row.confirmed
        };
        outliers.push(outlier);
        addWarning('price_outlier', `Harga ${material.name} pada ${row.rowId} lebih dari 5× median (${Math.round(typicalPrice).toLocaleString('id-ID')}); mohon tinjau/konfirmasi.`, row.rowId);
      }
    });
    if (material.pricedPurchaseQuantity > 0) {
      material.weightedPurchasePrice = material.purchaseCost / material.pricedPurchaseQuantity;
    }
  });

  const stockRows = parsed.stock.map((row) => ({ ...row, counted: false, status: 'Belum diproses' }));
  stockRows.forEach((row) => {
    if (!row.phase || !['opening', 'ending'].includes(row.phase)) {
      addWarning('stock_phase_missing', `Jenis SO awal/akhir tidak jelas pada ${row.rowId}; baris tidak dihitung.`, row.rowId);
      row.status = 'Jenis SO tidak jelas';
      return;
    }
    const material = resolveMaterial(row.material, 'Stock Opname', row.rowId);
    if (!material) {
      row.status = 'Belum ter-mapping';
      return;
    }
    if (row.quantity === null || row.quantity < 0) {
      addWarning('stock_quantity_invalid', `Kuantitas stock opname kosong/tidak valid pada ${row.rowId}.`, row.rowId);
      row.status = 'Kuantitas tidak valid';
      return;
    }
    if (!row.unit) {
      addWarning('stock_unit_missing', `Satuan stock opname kosong pada ${row.rowId}.`, row.rowId);
      row.status = 'Satuan kosong';
      return;
    }
    const quantity = convertQuantity(row.quantity, row.unit, material.unit, settings.unitConversions);
    if (quantity === null) {
      addWarning('stock_unit_conversion_missing', `Tidak ada konversi dari ${row.unit} ke ${material.unit} pada ${row.rowId}.`, row.rowId);
      row.status = 'Konversi satuan belum tersedia';
      return;
    }
    row.materialKey = material.key;
    row.quantityInMaterialUnit = quantity;
    row.parsedDate = parseDate(row.date);
    row.status = 'Menunggu pemilihan SO';
    material.stock[row.phase].push(row);
  });

  materials.forEach((material) => {
    ['opening', 'ending'].forEach((phase) => {
      const cutoff = phase === 'opening' ? period.start : period.end;
      const candidates = material.stock[phase].filter((row) => {
        if (!row.parsedDate) return true;
        if (row.parsedDate > cutoff) {
          addWarning('stock_after_cutoff', `SO ${phase === 'opening' ? 'awal' : 'akhir'} pada ${row.rowId} melewati tanggal acuan dan tidak dipilih.`, row.rowId);
          row.status = 'Tanggal melewati batas acuan';
          return false;
        }
        return true;
      });
      const dated = candidates.filter((row) => row.parsedDate);
      const chosenDate = dated.length
        ? Math.max(...dated.map((row) => row.parsedDate.getTime()))
        : null;
      const selected = candidates.filter((row) =>
        !row.parsedDate || chosenDate === null || row.parsedDate.getTime() === chosenDate
      );
      selected.forEach((row) => {
        row.counted = true;
        row.status = 'Dipakai dalam perhitungan';
        material[phase === 'opening' ? 'openingQuantity' : 'endingQuantity'] += row.quantityInMaterialUnit;
      });
      if (!selected.length) {
        addWarning(
          phase === 'opening' ? 'opening_stock_missing' : 'ending_stock_missing',
          `SO ${phase === 'opening' ? 'awal' : 'akhir'} "${material.name}" tidak ditemukan; nilai 0 dipakai dan perlu diverifikasi.`,
          material.rowId
        );
      }
    });
  });

  const wasteRows = parsed.waste.map((row) => ({
    ...row,
    counted: false,
    excludedAsNonPortion: false,
    status: 'Belum diproses'
  }));
  wasteRows.forEach((row) => {
    const dateStatus = transactionDateStatus(row.date, period.start, period.end);
    if (dateStatus !== 'within') {
      if (dateStatus === 'invalid') {
        addWarning('waste_date_invalid', `Tanggal waste tidak valid pada ${row.rowId}.`, row.rowId);
      }
      row.status = dateStatus === 'outside' ? 'Di luar periode' : 'Tanggal tidak valid';
      return;
    }
    const material = resolveMaterial(row.item, 'Waste', row.rowId);
    if (!material) {
      row.status = 'Belum ter-mapping';
      return;
    }
    row.materialKey = material.key;
    if (isNonPortionWaste(row)) {
      row.excludedAsNonPortion = true;
      row.status = 'Bukan porsi; ditampilkan, tidak dikurangi';
      addWarning('waste_non_portion', `Waste "${row.item}" pada ${row.rowId} ditandai bukan porsi dan tidak dikurangi.`, row.rowId);
      return;
    }
    if (!row.unit) {
      addWarning('waste_unit_missing', `Satuan waste kosong pada ${row.rowId}.`, row.rowId);
      row.status = 'Satuan kosong';
      return;
    }
    if (row.quantity === null || row.quantity < 0) {
      addWarning('waste_quantity_invalid', `Kuantitas waste kosong/tidak valid pada ${row.rowId}.`, row.rowId);
      row.status = 'Kuantitas tidak valid';
      return;
    }
    const quantity = convertQuantity(row.quantity, row.unit, material.unit, settings.unitConversions);
    if (quantity === null) {
      addWarning('waste_unit_conversion_missing', `Tidak ada konversi dari ${row.unit} ke ${material.unit} pada ${row.rowId}.`, row.rowId);
      row.status = 'Konversi satuan belum tersedia';
      return;
    }
    row.materialKey = material.key;
    row.quantityInMaterialUnit = quantity;
    row.counted = true;
    row.status = 'Dihitung';
    material.waste.push(row);
    material.wasteQuantity += quantity;
    if (!row.category) addWarning('waste_category_missing', `Kategori waste kosong pada ${row.rowId}.`, row.rowId);
  });

  const salesRows = parsed.sales.map((row) => ({ ...row, counted: false, status: 'Belum diproses' }));
  const salesByMenu = new Map();
  salesRows.forEach((row) => {
    const dateStatus = transactionDateStatus(row.date, period.start, period.end);
    if (dateStatus !== 'within') {
      if (dateStatus === 'invalid') {
        addWarning('sales_date_invalid', `Tanggal penjualan tidak valid pada ${row.rowId}.`, row.rowId);
      }
      row.status = dateStatus === 'outside' ? 'Di luar periode' : 'Tanggal tidak valid';
      return;
    }
    if (!row.menu || !row.quantity || row.quantity <= 0) {
      addWarning('sales_data_invalid', `Nama menu/qty penjualan kosong atau tidak valid pada ${row.rowId}.`, row.rowId);
      row.status = 'Data penjualan tidak valid';
      return;
    }
    const menuKey = normalize(row.menu);
    const entries = salesByMenu.get(menuKey) || { quantity: 0, revenue: 0, revenueComplete: true, rows: [] };
    entries.quantity += row.quantity;
    if (row.total === null) {
      entries.revenueComplete = false;
      addWarning('sales_total_missing', `Total rupiah penjualan kosong pada ${row.rowId}.`, row.rowId);
    } else {
      entries.revenue += row.total;
    }
    entries.rows.push(row);
    row.counted = true;
    row.status = 'Dihitung';
    salesByMenu.set(menuKey, entries);
  });

  const menuNames = new Map();
  materials.forEach((material) => material.recipes.forEach((recipe) => {
    if (!menuNames.has(recipe.menuKey)) menuNames.set(recipe.menuKey, recipe.menu);
  }));
  salesByMenu.forEach((_, menuKey) => {
    if (!menuNames.has(menuKey)) {
      const sale = salesByMenu.get(menuKey);
      const name = sale.rows[0]?.menu;
      addUnmapped('menu', name, 'Penjualan POS', 'Menu tidak ditemukan pada Master Resep/Konversi.');
      sale.rows.forEach((row) => {
        row.counted = false;
        row.status = 'Menu belum ter-mapping';
      });
    }
  });

  materials.forEach((material) => {
    const hasActivity = material.purchases.length || material.stock.opening.length ||
      material.stock.ending.length || material.waste.length;
    if (hasActivity && !material.recipes.length) {
      addUnmapped('bahan', material.name, 'Master Bahan/transaksi', 'Bahan belum terhubung ke menu pada Master Resep; tidak dihitung.');
    }
  });

  const calculationItems = [];
  let hasIncompletePotential = false;
  let hasIncompleteLoss = false;
  const totalPurchaseCost = materials.reduce((sum, material) => sum + material.purchaseCost, 0);
  hasUnpricedPurchase = hasUnpricedPurchase ||
    materials.some((material) => material.purchasePriceIncomplete);
  materials.forEach((material) => {
    if (!material.recipes.length) return;
    const menuUsage = material.recipes.map((recipe) => {
      const sales = salesByMenu.get(recipe.menuKey) || {
        quantity: 0,
        revenue: 0,
        revenueComplete: false,
        rows: []
      };
      return {
        recipe,
        sales,
        soldQuantity: sales.quantity,
        consumedQuantity: sales.quantity * recipe.quantityPerPortion
      };
    });
    const soldMaterialQuantity = menuUsage.reduce((sum, item) => sum + item.consumedQuantity, 0);
    const availableQuantity = material.openingQuantity + material.purchaseQuantity;
    const differenceMaterialQuantity = availableQuantity - soldMaterialQuantity -
      material.endingQuantity - material.wasteQuantity;
    const hasSalesUsage = soldMaterialQuantity > 0;
    if (!hasSalesUsage) {
      addWarning(
        'shared_material_no_sales',
        `Bahan "${material.name}" dipakai beberapa menu tanpa penjualan POS; selisih dialokasikan merata sementara dan perlu diverifikasi.`,
        material.rowId
      );
    }

    menuUsage.forEach((usage) => {
      const recipe = usage.recipe;
      const sales = usage.sales;
      const consumptionShare = hasSalesUsage
        ? usage.consumedQuantity / soldMaterialQuantity
        : 1 / menuUsage.length;
      const allocatedOpeningQuantity = material.openingQuantity * consumptionShare;
      const allocatedPurchaseQuantity = material.purchaseQuantity * consumptionShare;
      const allocatedEndingQuantity = material.endingQuantity * consumptionShare;
      const allocatedWasteQuantity = material.wasteQuantity * consumptionShare;
      const allocatedDifferenceMaterialQuantity = differenceMaterialQuantity * consumptionShare;
      const theoreticalPortionsExact = (allocatedOpeningQuantity + allocatedPurchaseQuantity) /
        recipe.quantityPerPortion;
      const endingPortionsExact = allocatedEndingQuantity / recipe.quantityPerPortion;
      const wastePortionsExact = allocatedWasteQuantity / recipe.quantityPerPortion;
      const exactDifference = allocatedDifferenceMaterialQuantity / recipe.quantityPerPortion;
      const delta = Math.round(exactDifference);
      const avgSellingPrice = sales.quantity > 0 && sales.revenueComplete
        ? sales.revenue / sales.quantity
        : null;
      const hppPerPortion = material.weightedPurchasePrice === null || material.purchasePriceIncomplete
        ? null
        : material.weightedPurchasePrice * recipe.quantityPerPortion;
      const item = {
        material: material.name,
        menu: recipe.menu,
        materialUnit: material.unit,
        portionUnit: recipe.portionUnit,
        quantityPerPortion: recipe.quantityPerPortion,
        openingQuantity: material.openingQuantity,
        purchaseQuantity: material.purchaseQuantity,
        allocatedOpeningQuantity,
        allocatedPurchaseQuantity,
        allocatedEndingQuantity,
        allocatedWasteQuantity,
        consumptionShare,
        availablePortions: Math.round(theoreticalPortionsExact),
        soldQuantity: usage.soldQuantity,
        endingQuantity: material.endingQuantity,
        wasteQuantity: material.wasteQuantity,
        theoreticalPortionsExact,
        soldPortions: usage.soldQuantity,
        endingPortionsExact,
        wastePortionsExact,
        differenceMaterialQuantity: allocatedDifferenceMaterialQuantity,
        totalMaterialDifference: differenceMaterialQuantity,
        differenceExact: exactDifference,
        difference: delta,
        status: delta > 0 ? 'Kurang' : delta < 0 ? 'Lebih' : 'Seimbang',
        differencePercent: theoreticalPortionsExact > 0
          ? Math.abs(delta) / theoreticalPortionsExact * 100
          : null,
        weightedPurchasePrice: material.weightedPurchasePrice,
        hppPerPortion,
        averageSellingPrice: avgSellingPrice,
        purchaseRows: material.purchases.map((row) => ({
          date: parseRowDisplayDate(row.date),
          quantity: row.quantity,
          unit: row.unit,
          unitPrice: row.unitPrice,
          total: row.unitPrice === null ? null : moneyRound(row.quantity * row.unitPrice),
          rowId: row.rowId,
          status: row.status
        })),
        salesRows: sales.rows.map((row) => ({
          date: parseRowDisplayDate(row.date),
          quantity: row.quantity,
          total: row.total,
          rowId: row.rowId
        })),
        stockSourceRows: [...material.stock.opening, ...material.stock.ending].map((row) => ({
          phase: row.phase === 'opening' ? 'SO awal' : 'SO akhir',
          quantity: row.quantity,
          unit: row.unit,
          rowId: row.rowId,
          status: row.status
        })),
        wasteSourceRows: wasteRows
          .filter((row) => row.materialKey === material.key)
          .map((row) => ({
            date: parseRowDisplayDate(row.date),
            quantity: row.quantity,
            unit: row.unit,
            category: row.category,
            description: row.description,
            rowId: row.rowId,
            status: row.status
          })),
        potentialSales: 0,
        lossValue: delta > 0 && hppPerPortion !== null ? moneyRound(delta * hppPerPortion) : delta > 0 ? null : 0,
        potentialCounted: false,
        potentialNote: '',
        warnings: []
      };
      if (delta < 0) {
        item.warnings.push('Kemungkinan stok awal/pembelian belum tercatat.');
        addWarning('excess_stock', `${recipe.menu}: stok lebih ${Math.abs(delta)} ${recipe.portionUnit}; kemungkinan stok awal/pembelian belum tercatat.`);
      }
      if (!hasSalesUsage) {
        item.warnings.push('Tanpa penjualan POS; alokasi bahan bersama dibagi merata sementara.');
      }
      if (delta > 0 && avgSellingPrice === null) {
        item.warnings.push('Harga jual rata-rata tidak dapat dihitung karena data POS kosong/tidak lengkap.');
        hasIncompletePotential = true;
      }
      if (delta > 0 && hppPerPortion === null) {
        item.warnings.push('HPP per porsi tidak dapat dihitung karena harga beli berbobot tidak tersedia.');
        hasIncompleteLoss = true;
      }
      if (material.purchasePriceIncomplete) {
        item.warnings.push('Sebagian harga pembelian bahan kosong.');
        hasUnpricedPurchase = true;
      }
      calculationItems.push(item);
    });
  });

  const itemsByMenu = new Map();
  calculationItems.forEach((item) => {
    const key = normalize(item.menu);
    const list = itemsByMenu.get(key) || [];
    list.push(item);
    itemsByMenu.set(key, list);
  });
  let potentialSales = 0;
  itemsByMenu.forEach((menuItems) => {
    const shortages = menuItems.filter((item) => item.difference > 0);
    if (!shortages.length) return;
    const bottleneck = [...shortages].sort((a, b) => a.difference - b.difference)[0];
    if (bottleneck.averageSellingPrice === null) {
      hasIncompletePotential = true;
      return;
    }
    const potential = moneyRound(bottleneck.difference * bottleneck.averageSellingPrice);
    bottleneck.potentialSales = potential;
    bottleneck.potentialCounted = true;
    bottleneck.potentialNote = 'Dihitung sekali per menu; bahan pembatas.';
    potentialSales += potential;
    menuItems.filter((item) => item !== bottleneck && item.difference > 0)
      .forEach((item) => {
        item.potentialNote = 'Potensi menu dihitung sekali pada bahan pembatas.';
      });
  });

  const hasUnconfirmedOutliers = outliers.some((outlier) => !outlier.confirmed);
  const totalLoss = calculationItems.reduce((sum, item) =>
    sum + (item.lossValue === null ? 0 : item.lossValue), 0);
  const purchaseHppComplete = !hasUnpricedPurchase && !hasIncompletePurchaseData;
  const summary = {
    totalPurchaseHpp: purchaseHppComplete ? moneyRound(totalPurchaseCost) : null,
    knownPurchaseHpp: moneyRound(totalPurchaseCost),
    purchaseHppComplete,
    potentialSales: hasIncompletePotential ? null : moneyRound(potentialSales),
    lossValue: hasIncompleteLoss ? null : moneyRound(totalLoss),
    mappedMaterials: new Set(calculationItems.map((item) => item.material)).size,
    mappedMenus: new Set(calculationItems.map((item) => item.menu)).size,
    unmappedCount: unmapped.length
  };

  const wasteAppendix = wasteRows.map((row) => ({
    date: parseRowDisplayDate(row.date),
    item: row.item,
    category: row.category,
    quantity: row.quantity,
    unit: row.unit,
    description: row.description,
    rowId: row.rowId,
    status: row.status,
    counted: row.counted
  }));
  const stockAppendix = stockRows.map((row) => ({
    date: parseRowDisplayDate(row.date),
    phase: row.phase === 'opening' ? 'SO awal' : row.phase === 'ending' ? 'SO akhir' : 'Tidak diketahui',
    material: row.material,
    quantity: row.quantity,
    unit: row.unit,
    rowId: row.rowId,
    status: row.status,
    counted: row.counted
  }));

  return {
    period: { startDate: period.startText, endDate: period.endText },
    settings: {
      recipient: String(settings.recipient || 'Manajer Inventori').trim(),
      issueDate: String(settings.issueDate || period.endText).slice(0, 10),
      dueDate: String(settings.dueDate || '').slice(0, 10),
      cooName: String(settings.cooName || '').trim(),
      productManagerName: String(settings.productManagerName || '').trim(),
      financeManagerName: String(settings.financeManagerName || '').trim()
    },
    summary,
    items: calculationItems,
    unmapped,
    warnings,
    outliers,
    confirmationRequired: hasUnconfirmedOutliers,
    assumptions: [
      'Pembelian, stock opname, dan waste dikonversi ke satuan beli pada Master Bahan.',
      'Bahan yang digunakan beberapa menu direkonsiliasi sekali per bahan; selisihnya dialokasikan menurut konsumsi POS aktual, sehingga satu pembelian tidak dihitung berulang.',
      'Potensi penjualan untuk menu dengan beberapa bahan dihitung sekali menggunakan bahan pembatas (selisih kurang terkecil yang positif).',
      'Harga beli dan harga jual rata-rata dihitung tertimbang berdasarkan kuantitas transaksi.',
      'Baris pembelian duplikat tetap dihitung; sistem memberi peringatan dan tidak menghapus data otomatis.',
      ...(Array.isArray(settings.unitConversions) ? settings.unitConversions
        .filter((entry) => entry?.fromUnit && entry?.toUnit && parseNumber(entry.factor) > 0)
        .map((entry) => `Asumsi konversi: 1 ${entry.fromUnit} = ${parseNumber(entry.factor)} ${entry.toUnit}${entry.note ? ` (${entry.note})` : ''}.`) : [])
    ],
    appendix: {
      stockOpname: stockAppendix,
      waste: wasteAppendix
    }
  };
}

module.exports = {
  calculateStockVariance,
  parseSheets,
  parseNumber,
  conversionFactor
};
