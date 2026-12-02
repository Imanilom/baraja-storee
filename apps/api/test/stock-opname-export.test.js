const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const stockOpnameService = require('../src/modules/inventory/stock-opname.service');

async function run() {
  const buffer = await stockOpnameService.generateStockOpnameExcel({
    reportDate: '2026-10-31',
    sheets: [{
      name: 'Gudang Pusat',
      items: [
        { category: 'Produk Pelengkap', name: 'Beras', quantity: 75, unit: 'Kg', unitPrice: 14600 },
        { category: 'Produk Pelengkap', name: 'Aqua 660ml', quantity: 25, unit: 'Dus', unitPrice: 45300 }
      ]
    }, {
      name: 'Kitchen',
      items: [{ category: 'Produk Daging', name: 'Daging Ayam', quantity: 2, unit: 'Kg', unitPrice: 50000 }]
    }]
  });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), ['Gudang Pusat', 'Kitchen']);
  const sheet = workbook.getWorksheet('Gudang Pusat');
  assert.equal(sheet.getCell('A2').value, 'LAPORAN INVENTORI');
  assert.equal(sheet.getCell('A4').value, 'Gudang Pusat');
  assert.equal(sheet.getCell('A9').value, 'NO');
  assert.equal(sheet.getCell('C9').value, 'STOK AKHIR');
  assert.equal(sheet.getCell('B10').value, 'Produk Pelengkap');
  assert.equal(sheet.getCell('B11').value, 'Beras');
  assert.equal(sheet.getCell('F11').value, 1095000);
  assert.equal(sheet.getCell('F8').value, 2227500);
  assert.equal(workbook.getWorksheet('Kitchen').getCell('F8').value, 100000);
  await assert.rejects(
    stockOpnameService.importStockOpname({ items: [] }),
    /1 sampai 2.000 baris bahan/
  );
  console.log('Stock opname Excel export tests passed.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
