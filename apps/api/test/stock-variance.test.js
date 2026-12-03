const assert = require('node:assert/strict');
const { calculateStockVariance } = require('../src/modules/inventory/stock-variance.service');
const stockVariancePdfService = require('../src/modules/inventory/stock-variance-pdf.service');

const period = {
  startDate: '2026-11-01',
  endDate: '2026-11-30',
  recipient: 'Manajer Inventori',
  issueDate: '2026-12-01',
  dueDate: '2026-12-10',
  unitConversions: [],
  confirmedOutlierRows: []
};

const acceptanceSheets = () => {
  const materials = [
    ['Nama Bahan', 'Satuan Beli', 'Alias'],
    ['Ayam', 'porsi', ''],
    ['Croissant', 'pcs', ''],
    ['Iga', 'porsi', ''],
    ['Buntut', 'porsi', ''],
    ['Bebek', 'porsi', '']
  ];
  const recipes = [
    ['Bahan', 'Menu', 'Jumlah Bahan per Porsi', 'Satuan Bahan', 'Satuan Porsi'],
    ['Ayam', 'Ayam', 1, 'porsi', 'porsi'],
    ['Croissant', 'Croissant', 1, 'pcs', 'pcs'],
    ['Iga', 'Sop Iga', 1, 'porsi', 'porsi'],
    ['Buntut', 'Sop Buntut', 1, 'porsi', 'porsi'],
    ['Bebek', 'Bebek', 1, 'porsi', 'porsi']
  ];
  const buntutHppPerPortion = 2397307 / 77;
  const bebekHppPerPortion = (
    24129700 -
    (63 * 50000 + 283 * 10000 + 123 * 40000 + 127 * buntutHppPerPortion)
  ) / 24;
  const purchases = [
    ['Tanggal', 'Bahan', 'Qty', 'Satuan', 'Harga Satuan'],
    ['2026-11-05', 'Ayam', 63, 'porsi', 50000],
    ['2026-11-05', 'Croissant', 283, 'pcs', 10000],
    ['2026-11-05', 'Iga', 123, 'porsi', 40000],
    ['2026-11-05', 'Buntut', 127, 'porsi', buntutHppPerPortion],
    ['2026-11-05', 'Bebek', 24, 'porsi', bebekHppPerPortion]
  ];
  const sales = [
    ['Tanggal', 'Menu', 'Qty', 'Total Rupiah'],
    ['2026-11-12', 'Ayam', 100, 2000000],
    ['2026-11-12', 'Croissant', 200, 8000000],
    ['2026-11-12', 'Sop Iga', 100, 7000000],
    ['2026-11-12', 'Sop Buntut', 50, (4660074 / 77) * 50],
    ['2026-11-12', 'Bebek', 26, 2600000]
  ];
  const opening = [
    ['Bahan', 'Qty', 'Satuan'],
    ['Ayam', 0, 'porsi'],
    ['Croissant', 0, 'pcs'],
    ['Iga', 0, 'porsi'],
    ['Buntut', 0, 'porsi'],
    ['Bebek', 0, 'porsi']
  ];
  const ending = [
    ['Bahan', 'Qty', 'Satuan'],
    ['Ayam', 0, 'porsi'],
    ['Croissant', 0, 'pcs'],
    ['Iga', 0, 'porsi'],
    ['Buntut', 0, 'porsi'],
    ['Bebek', 0, 'porsi']
  ];
  const waste = [
    ['Tanggal', 'Item', 'Kategori', 'Qty', 'Satuan', 'Keterangan']
  ];
  return [
    { name: 'Master Bahan', rows: materials },
    { name: 'Master Resep', rows: recipes },
    { name: 'Pembelian', rows: purchases },
    { name: 'Penjualan POS', rows: sales },
    { name: 'SO Awal', rows: opening },
    { name: 'SO Akhir', rows: ending },
    { name: 'Waste', rows: waste }
  ];
};

const acceptanceReport = calculateStockVariance({
  sheets: acceptanceSheets(),
  settings: period
});

assert.equal(acceptanceReport.summary.totalPurchaseHpp, 24129700);
assert.equal(acceptanceReport.summary.potentialSales, 9590074);
assert.equal(acceptanceReport.summary.lossValue, 4147307);
assert.deepEqual(
  Object.fromEntries(acceptanceReport.items.map((item) => [item.menu, `${item.status} ${Math.abs(item.difference)}`])),
  {
    Ayam: 'Lebih 37',
    Croissant: 'Kurang 83',
    'Sop Iga': 'Kurang 23',
    'Sop Buntut': 'Kurang 77',
    Bebek: 'Lebih 2'
  }
);

const validationReport = calculateStockVariance({
  sheets: [
    { name: 'Master Bahan', rows: [['Nama Bahan', 'Satuan Beli', 'Alias'], ['Ayam', 'kg', 'Paha ayam']] },
    { name: 'Master Resep', rows: [['Bahan', 'Menu', 'Jumlah Bahan per Porsi', 'Satuan Bahan'], ['Ayam', 'Ayam bakar', 0.2, 'kg']] },
    { name: 'Pembelian', rows: [['Tanggal', 'Bahan', 'Qty', 'Satuan', 'Harga Satuan']] },
    { name: 'Penjualan POS', rows: [['Tanggal', 'Menu', 'Qty', 'Total Rupiah']] },
    { name: 'SO Akhir', rows: [['Bahan', 'Qty', 'Satuan'], ['Paha ayam', 2, 'kg']] },
    { name: 'Waste', rows: [
      ['Tanggal', 'Item', 'Kategori', 'Qty', 'Satuan', 'Keterangan'],
      ['2026-11-13', 'Paha ayam', 'Proses', 1, 'kg', 'Tulang dan kulit bukan porsi']
    ] }
  ],
  settings: period
});
assert.ok(validationReport.warnings.some((warning) => warning.code === 'opening_stock_missing'));
assert.ok(validationReport.warnings.some((warning) => warning.code === 'waste_non_portion'));
assert.equal(validationReport.appendix.waste[0].counted, false);

const sharedMaterialReport = calculateStockVariance({
  sheets: [
    { name: 'Master Bahan', rows: [['Nama Bahan', 'Satuan Beli'], ['Susu', 'kg']] },
    { name: 'Master Resep', rows: [
      ['Bahan', 'Menu', 'Jumlah Bahan per Porsi', 'Satuan Bahan'],
      ['Susu', 'Latte', 0.1, 'kg'],
      ['Susu', 'Pudding', 0.5, 'kg']
    ] },
    { name: 'Pembelian', rows: [['Tanggal', 'Bahan', 'Qty', 'Satuan', 'Harga Satuan'], ['2026-11-05', 'Susu', 14, 'kg', 10000]] },
    { name: 'Penjualan POS', rows: [
      ['Tanggal', 'Menu', 'Qty', 'Total Rupiah'],
      ['2026-11-12', 'Latte', 100, 2000000],
      ['2026-11-12', 'Pudding', 4, 120000]
    ] },
    { name: 'SO Awal', rows: [['Bahan', 'Qty', 'Satuan'], ['Susu', 0, 'kg']] },
    { name: 'SO Akhir', rows: [['Bahan', 'Qty', 'Satuan'], ['Susu', 0, 'kg']] }
  ],
  settings: period
});
const latte = sharedMaterialReport.items.find((item) => item.menu === 'Latte');
const pudding = sharedMaterialReport.items.find((item) => item.menu === 'Pudding');
assert.equal(latte.difference, 17);
assert.equal(pudding.difference, 1);
assert.ok(Math.abs(latte.allocatedPurchaseQuantity + pudding.allocatedPurchaseQuantity - 14) < 1e-10);

const outlierSheets = [
  { name: 'Master Bahan', rows: [['Nama Bahan', 'Satuan Beli'], ['Kopi', 'kg']] },
  { name: 'Master Resep', rows: [['Bahan', 'Menu', 'Jumlah Bahan per Porsi', 'Satuan Bahan'], ['Kopi', 'Kopi Susu', 0.02, 'kg']] },
  { name: 'Pembelian', rows: [
    ['Tanggal', 'Bahan', 'Qty', 'Satuan', 'Harga Satuan'],
    ['2026-11-02', 'Kopi', 1, 'kg', 10000],
    ['2026-11-03', 'Kopi', 1, 'kg', 10000],
    ['2026-11-04', 'Kopi', 1, 'kg', 100000]
  ] },
  { name: 'Penjualan POS', rows: [['Tanggal', 'Menu', 'Qty', 'Total Rupiah']] },
  { name: 'SO Awal', rows: [['Bahan', 'Qty', 'Satuan'], ['Kopi', 0, 'kg']] },
  { name: 'SO Akhir', rows: [['Bahan', 'Qty', 'Satuan'], ['Kopi', 0, 'kg']] }
];
const unconfirmedOutlierReport = calculateStockVariance({ sheets: outlierSheets, settings: period });
assert.equal(unconfirmedOutlierReport.confirmationRequired, true);
assert.equal(unconfirmedOutlierReport.outliers.length, 1);
const confirmedOutlierReport = calculateStockVariance({
  sheets: outlierSheets,
  settings: { ...period, confirmedOutlierRows: [unconfirmedOutlierReport.outliers[0].rowId] }
});
assert.equal(confirmedOutlierReport.confirmationRequired, false);

(async () => {
  const pdf = await stockVariancePdfService.generate(acceptanceReport);
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.ok(pdf.length > 1000);
  console.log('Stock variance acceptance and validation tests passed.');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
