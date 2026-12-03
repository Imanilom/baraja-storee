const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');
const mongoose = require('mongoose');
const ExcelJS = require('exceljs');
const { MongoMemoryServer } = require('mongodb-memory-server');
const Invoice = require('../src/modules/invoices/invoice.model');
const invoiceService = require('../src/modules/invoices/invoice.service');
const invoicePdfService = require('../src/modules/invoices/invoice-pdf.service');
const invoiceExcelService = require('../src/modules/invoices/invoice-excel.service');

const run = async () => {
  const mongod = await MongoMemoryServer.create({
    binary: { version: '7.0.11' }
  });

  try {
    await mongoose.connect(mongod.getUri());
    const marketlistId = new mongoose.Types.ObjectId();
    const supplierId = new mongoose.Types.ObjectId();
    const startBoundary = new Date('2026-02-28T17:00:00.000Z');
    const endBoundary = new Date('2026-03-01T16:59:59.999Z');
    const makeInvoice = (invoiceNumber, invoiceDate, status = 'generated') => ({
      invoice_number: invoiceNumber,
      marketlist_id: marketlistId,
      supplier_id: supplierId,
      marketlist_version: 1,
      invoice_date: invoiceDate,
      items: [{
        supplier_name: 'Supplier Uji',
        product_name: 'Biji Kopi',
        sku: 'KOPI-01',
        quantity: 2,
        purchased: true,
        unit: 'kg',
        unit_price: 50000,
        subtotal: 100000,
        price_source: 'marketlist'
      }],
      subtotal: 100000,
      discount: 0,
      tax: 0,
      grand_total: 100000,
      status
    });

    await Invoice.collection.insertMany([
      makeInvoice('INV-AT-WIB-START', startBoundary),
      makeInvoice('INV-AT-WIB-END', endBoundary),
      makeInvoice('INV-BEFORE-WIB-DAY', new Date(startBoundary.getTime() - 1)),
      makeInvoice('INV-AFTER-WIB-DAY', new Date(endBoundary.getTime() + 1)),
      makeInvoice('INV-CANCELLED', new Date('2026-03-01T08:00:00.000Z'), 'cancelled')
    ]);

    const invoices = await invoiceService.getInvoicesForDateRange('2026-03-01', '2026-03-01');
    assert.deepEqual(
      invoices.map((invoice) => invoice.invoice_number),
      ['INV-AT-WIB-START', 'INV-AT-WIB-END']
    );
    await assert.rejects(
      invoiceService.getInvoicesForDateRange('2026-02-30', '2026-03-01'),
      /Rentang tanggal invoice tidak valid/
    );
    await assert.rejects(
      invoiceService.getInvoicesForDateRange('2026-03-02', '2026-03-01'),
      /Tanggal awal tidak boleh melewati tanggal akhir/
    );

    const workbookBuffer = await invoiceExcelService.generateInvoicesExcel(
      invoices,
      { startDate: '2026-03-01', endDate: '2026-03-01' }
    );
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(workbookBuffer);
    assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), [
      'Ringkasan',
      'Invoice',
      'Detail Item'
    ]);
    assert.equal(workbook.getWorksheet('Ringkasan').getCell('B5').value, 2);
    assert.equal(workbook.getWorksheet('Invoice').rowCount, 3);
    assert.equal(workbook.getWorksheet('Detail Item').rowCount, 3);

    const invoiceText = [];
    const invoiceDoc = {
      fontSize() { return this; },
      font() { return this; },
      text(value) {
        invoiceText.push(String(value));
        return this;
      },
      moveTo() { return this; },
      lineTo() { return this; },
      stroke() { return this; },
      addPage() { return this; }
    };
    invoicePdfService.renderInvoice(invoiceDoc, {
      invoice_number: 'INV-CREDIT',
      invoice_date: new Date('2026-03-01T00:00:00.000Z'),
      marketlist_id: 'ML-CREDIT',
      status: 'generated',
      supplier_id: { name: 'Supplier Uji' },
      items: [{
        product_name: 'Biji Kopi',
        supplier_name: 'Supplier Uji',
        quantity: 2,
        purchased: true,
        unit: 'kg',
        unit_price: 50000,
        subtotal: 100000
      }],
      subtotal: 100000,
      discount: 0,
      tax: 0,
      grand_total: 100000,
      period_credit_discount: 25000
    });
    assert.ok(invoiceText.includes('Potongan Kredit Periode:'));
    assert.ok(invoiceText.includes('Total setelah kredit:'));
    assert.ok(invoiceText.includes('- Rp 25.000'));
    assert.ok(invoiceText.includes('Rp 75.000'));

    const pdfStream = new PassThrough();
    const pdfChunks = [];
    pdfStream.on('data', (chunk) => pdfChunks.push(chunk));
    const pdfFinished = new Promise((resolve, reject) => {
      pdfStream.on('finish', resolve);
      pdfStream.on('error', reject);
    });
    invoicePdfService.generateInvoicePeriodPdf(
      invoices,
      pdfStream,
      { startDate: '2026-03-01', endDate: '2026-03-01' }
    );
    await pdfFinished;
    assert.match(Buffer.concat(pdfChunks).toString('ascii', 0, 5), /^%PDF-/);
    console.log('Invoice period PDF and Excel export tests passed.');
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
};

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
