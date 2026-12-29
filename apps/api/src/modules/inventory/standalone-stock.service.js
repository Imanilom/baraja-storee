const mongoose = require('mongoose');
const ExcelJS = require('exceljs');
const Product = require('../products/product.model');
const StandaloneStockSettings = require('./standalone-stock-settings.model');
const PurchaseItem = require('../purchases/purchase-item.model');
const StandaloneStockItem = require('./standalone-stock-item.model');
const StandaloneStockOpname = require('./standalone-stock-opname.model');

const invalidInput = (message) => Object.assign(new Error(message), { statusCode: 400 });

async function getStockItems(products, asOfDate) {
  if (!products.length) return [];

  const productIds = products.map((product) => product._id);
  const opnameFilter = asOfDate ? { createdAt: { $lte: asOfDate } } : {};
  const [latestOpname, trackingSettings, settings] = await Promise.all([
    StandaloneStockOpname.findOne(opnameFilter).sort({ createdAt: -1, _id: -1 }).lean(),
    StandaloneStockSettings.findById('stock').lean(),
    StandaloneStockItem.find({ product_id: { $in: productIds } }).lean()
  ]);
  const purchaseCutoffValues = [
    latestOpname?.createdAt,
    trackingSettings?.tracking_started_at
  ].filter(Boolean).map((value) => new Date(value).getTime());
  const purchaseCutoff = purchaseCutoffValues.length
    ? new Date(Math.max(...purchaseCutoffValues))
    : null;
  const purchaseTotals = purchaseCutoff
    ? await PurchaseItem.aggregate([
      { $match: { product_id: { $in: productIds } } },
      {
        $lookup: {
          from: 'purchases',
          localField: 'purchase_id',
          foreignField: '_id',
          as: 'purchase'
        }
      },
      { $unwind: '$purchase' },
      {
        $match: {
          'purchase.createdAt': {
            $gt: purchaseCutoff,
            ...(asOfDate ? { $lte: asOfDate } : {})
          }
        }
      },
      { $group: { _id: '$product_id', quantity: { $sum: '$actual_qty' } } }
    ])
    : [];
  const settingByProduct = new Map(settings.map((item) => [item.product_id.toString(), item]));
  const countedByProduct = new Map((latestOpname?.items || [])
    .filter((item) => item.product_id)
    .map((item) => [item.product_id.toString(), Number(item.counted_quantity) || 0]));
  const purchaseByProduct = new Map(purchaseTotals
    .map((item) => [item._id.toString(), Number(item.quantity) || 0]));

  return products.map((product) => {
    const productId = product._id.toString();
    const setting = settingByProduct.get(productId);
    const startingCount = countedByProduct.get(productId) || 0;
    const laterPurchases = purchaseByProduct.get(productId) || 0;
    return {
      _id: productId,
      product_id: productId,
      name: product.name,
      sku: product.sku || '',
      category: product.category_id?.name || 'Umum',
      unit: product.unit_id?.name || product.unit_id?.abbreviation || 'pcs',
      current_stock: startingCount + laterPurchases,
      minimum_stock: Number(setting?.minimum_stock) || 0,
      unit_price: Number(product.last_purchase_price) || 0
    };
  });
}

async function ensurePurchaseTrackingStarted() {
  await StandaloneStockSettings.updateOne(
    { _id: 'stock' },
    { $setOnInsert: { tracking_started_at: new Date() } },
    { upsert: true }
  );
}

async function listItems(asOfDate) {
  const products = await Product.find({ is_active: true })
    .populate('category_id', 'name')
    .populate('unit_id', 'name abbreviation')
    .sort({ name: 1 })
    .lean();
  return getStockItems(products, asOfDate);
}

async function updateItem(productId, input) {
  if (!mongoose.isValidObjectId(productId)) throw invalidInput('ID barang master tidak valid.');
  const minimumStock = Number(input?.minimumStock);
  if (input?.minimumStock === null || input?.minimumStock === undefined ||
      String(input.minimumStock).trim() === '' ||
      !Number.isFinite(minimumStock) || minimumStock < 0) {
    throw invalidInput('Stok minimum harus berupa angka nol atau lebih.');
  }
  const product = await Product.findOne({ _id: productId, is_active: true }).select('_id');
  if (!product) throw Object.assign(new Error('Barang master tidak ditemukan atau tidak aktif.'), { statusCode: 404 });

  return StandaloneStockItem.findOneAndUpdate(
    { product_id: product._id },
    {
      $set: { minimum_stock: minimumStock },
      $setOnInsert: { product_id: product._id }
    },
    { new: true, upsert: true, runValidators: true }
  );
}

async function listOpnames() {
  return StandaloneStockOpname.find().sort({ createdAt: -1 }).limit(20).lean();
}

function styleReportHeader(row) {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
  row.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
}

function getReportDate(value) {
  const date = String(value || new Date().toISOString().slice(0, 10));
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? new Date(`${date}T00:00:00.000Z`)
    : null;
  if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw invalidInput('Tanggal laporan tidak valid.');
  }
  return date;
}

function addStandaloneInventorySheet(workbook, { items, reportDate, pic }) {
  const sheet = workbook.addWorksheet('Stok Mandiri');
  sheet.columns = [
    { width: 3 },
    { width: 8 },
    { width: 42 },
    { width: 16 },
    { width: 14 },
    { width: 18 },
    { width: 20 }
  ];
  ['B2:G2', 'B3:G3', 'B4:G4', 'B5:G5', 'E6:G6', 'E7:G7', 'B9:F9'].forEach((range) => sheet.mergeCells(range));
  sheet.getCell('B2').value = 'Laporan Inventori';
  sheet.getCell('B3').value = 'Stok Mandiri';
  sheet.getCell('B4').value = 'Barang Master Bahan';
  sheet.getCell('B5').value = 'Inventaris Mandiri';
  sheet.getCell('E6').value = `HARI/TGL : ${new Date(`${reportDate}T00:00:00`).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  })}`;
  sheet.getCell('E7').value = `PIC : ${pic || '-'}`;
  sheet.getCell('B2').font = { bold: true, size: 15, color: { argb: 'FF0F172A' } };
  sheet.getCell('B3').font = { bold: true, size: 12, color: { argb: 'FF0F766E' } };
  sheet.getCell('B4').font = { bold: true, size: 12 };
  sheet.getCell('B5').font = { italic: true, color: { argb: 'FF475569' } };
  sheet.getCell('E6').alignment = { horizontal: 'right' };
  sheet.getCell('E7').alignment = { horizontal: 'right' };
  sheet.getCell('B9').value = 'TOTAL';

  const total = items.reduce((sum, item) =>
    sum + Number(item.current_stock || 0) * Number(item.unit_price || 0), 0
  );
  const header = sheet.addRow([]);
  ['NO', 'Item', 'STOCK', 'SATUAN', 'HARGA SATUAN', 'NILAI'].forEach((value, index) => {
    header.getCell(index + 2).value = value;
  });
  styleReportHeader(header);

  const grouped = new Map();
  items.forEach((item) => {
    const category = String(item.category || 'Umum').trim() || 'Umum';
    if (!grouped.has(category)) grouped.set(category, []);
    grouped.get(category).push(item);
  });

  let itemNumber = 1;
  grouped.forEach((categoryItems, category) => {
    const categoryRow = sheet.addRow([]);
    sheet.mergeCells(`B${categoryRow.number}:F${categoryRow.number}`);
    categoryRow.getCell(2).value = category;
    categoryRow.getCell(7).value = categoryItems.reduce((sum, item) =>
      sum + Number(item.current_stock || 0) * Number(item.unit_price || 0), 0
    );
    styleReportHeader(categoryRow);

    categoryItems.forEach((item) => {
      const quantity = Number(item.current_stock) || 0;
      const unitPrice = Number(item.unit_price) || 0;
      const row = sheet.addRow([]);
      [
        itemNumber++,
        String(item.name || ''),
        quantity,
        String(item.unit || ''),
        unitPrice,
        quantity * unitPrice
      ].forEach((value, index) => {
        row.getCell(index + 2).value = value;
      });
      row.getCell(4).numFmt = '#,##0.###';
      row.getCell(6).numFmt = '"Rp" #,##0.00';
      row.getCell(7).numFmt = '"Rp" #,##0.00';
      row.alignment = { vertical: 'middle', wrapText: true };
    });
  });

  sheet.getCell('G9').value = total;
  sheet.getCell('G9').numFmt = '"Rp" #,##0.00';
  sheet.getRow(9).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
  sheet.getRow(9).font = { bold: true };
  sheet.views = [{ state: 'frozen', ySplit: 10 }];
  sheet.autoFilter = { from: 'B10', to: `G${Math.max(sheet.rowCount, 10)}` };
  return total;
}

function addStandaloneSummarySheet(workbook, { reportDate, pic, total }) {
  const sheet = workbook.addWorksheet('Keseluruhan');
  sheet.columns = [
    { width: 3 },
    { width: 8 },
    { width: 36 },
    { width: 20 },
    { width: 20 },
    { width: 20 },
    { width: 20 }
  ];
  ['B1:G1', 'B2:G2', 'B3:G3', 'B4:G4', 'B5:G5', 'B6:G6', 'E7:G7', 'E8:G8'].forEach((range) => sheet.mergeCells(range));
  sheet.getCell('B1').value = 'Laporan Inventori';
  sheet.getCell('B2').value = 'Stok Mandiri';
  sheet.getCell('B3').value = 'Nilai Keseluruhan';
  sheet.getCell('B4').value = 'Inventaris Mandiri';
  sheet.getCell('B5').value = `HARI/TGL : ${new Date(`${reportDate}T00:00:00`).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  })}`;
  sheet.getCell('B6').value = `PIC : ${pic || '-'}`;
  sheet.getCell('B1').font = { bold: true, size: 15, color: { argb: 'FF0F172A' } };
  sheet.getCell('B2').font = { bold: true, size: 12, color: { argb: 'FF0F766E' } };
  sheet.getCell('B3').font = { bold: true, size: 12 };
  sheet.getCell('B7').value = 'NO';
  sheet.getCell('C7').value = 'ITEM';
  sheet.getCell('D7').value = 'NILAI';
  sheet.getCell('E7').value = 'TOTAL';
  const header = sheet.getRow(7);
  styleReportHeader(header);

  const row = sheet.getRow(8);
  row.getCell(2).value = 1;
  row.getCell(3).value = 'Stok Mandiri';
  row.getCell(4).value = total;
  row.getCell(5).value = total;
  row.getCell(4).numFmt = '"Rp" #,##0.00';
  row.getCell(5).numFmt = '"Rp" #,##0.00';
  row.alignment = { vertical: 'middle', wrapText: true };
  return sheet;
}

async function generateStandaloneStockReport({ reportDate: inputDate, pic: inputPic }) {
  const reportDate = getReportDate(inputDate);
  const pic = String(inputPic || '').trim().slice(0, 100);
  const asOfDate = new Date(`${reportDate}T23:59:59.999+07:00`);
  const items = await listItems(asOfDate);
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Baraja Store';
  workbook.subject = 'Laporan inventori stok mandiri';
  const total = addStandaloneInventorySheet(workbook, { items, reportDate, pic });
  addStandaloneSummarySheet(workbook, { reportDate, pic, total });
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

async function recordOpname({ items, countedAt, note, recordedBy }) {
  const date = countedAt ? new Date(countedAt) : new Date();
  if (Number.isNaN(date.getTime())) throw invalidInput('Tanggal stock opname tidak valid.');
  if (!Array.isArray(items) || items.length === 0 || items.length > 2000) {
    throw invalidInput('Stock opname harus mencakup 1 sampai 2.000 barang.');
  }

  const seen = new Set();
  const counts = items.map((entry) => {
    const productId = String(entry?.productId || '');
    if (entry?.countedQuantity === null || entry?.countedQuantity === undefined ||
        String(entry.countedQuantity).trim() === '') {
      throw invalidInput('Isi jumlah hitung untuk seluruh barang.');
    }
    const countedQuantity = Number(entry.countedQuantity);
    if (!mongoose.isValidObjectId(productId) || seen.has(productId) ||
        !Number.isFinite(countedQuantity) || countedQuantity < 0) {
      throw invalidInput('Barang stock opname atau jumlah hitung tidak valid.');
    }
    seen.add(productId);
    return { productId, countedQuantity };
  });

  const products = await Product.find({
    _id: { $in: counts.map((entry) => entry.productId) },
    is_active: true
  })
    .populate('category_id', 'name')
    .populate('unit_id', 'name abbreviation')
    .lean();
  const activeProductCount = await Product.countDocuments({ is_active: true });
  if (products.length !== counts.length || counts.length !== activeProductCount) {
    throw invalidInput('Stock opname harus mencakup semua barang master yang aktif. Muat ulang halaman.');
  }

  const currentItems = await getStockItems(products);
  const countByProduct = new Map(counts.map((entry) => [entry.productId, entry.countedQuantity]));
  const opnameItems = currentItems.map((item) => {
    const countedQuantity = countByProduct.get(item.product_id);
    return {
      product_id: item.product_id,
      name: item.name,
      sku: item.sku,
      category: item.category,
      unit: item.unit,
      system_quantity: item.current_stock,
      counted_quantity: countedQuantity,
      difference: countedQuantity - item.current_stock,
      unit_price: item.unit_price
    };
  });

  const record = await StandaloneStockOpname.create({
    counted_at: date,
    note: String(note || '').trim(),
    recorded_by: String(recordedBy || 'Pengguna'),
    items: opnameItems
  });
  return record;
}

module.exports = {
  listItems,
  updateItem,
  listOpnames,
  recordOpname,
  ensurePurchaseTrackingStarted,
  generateStandaloneStockReport
};
