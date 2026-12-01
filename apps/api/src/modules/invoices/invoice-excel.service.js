const ExcelJS = require('exceljs');

const formatSupplierNames = (invoice) => {
  const names = [...new Set(
    (invoice.items || []).map((item) => item.supplier_name).filter(Boolean)
  )];
  if (names.length === 0 && invoice.supplier_id?.name) names.push(invoice.supplier_id.name);
  return names.join(', ');
};

class InvoiceExcelService {
  async generateInvoicesExcel(invoices, dateRange) {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Baraja Store';
    workbook.created = new Date();
    workbook.subject = 'Ekspor invoice supplier';

    const invoiceTotal = invoices.reduce(
      (total, invoice) => total + (Number(invoice.grand_total) || 0),
      0
    );
    const summary = workbook.addWorksheet('Ringkasan');
    summary.columns = [
      { width: 30 },
      { width: 28 }
    ];
    summary.mergeCells('A1:B1');
    summary.getCell('A1').value = 'LAPORAN INVOICE SUPPLIER';
    summary.getCell('A1').font = { bold: true, size: 16, color: { argb: 'FFFFFFFF' } };
    summary.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF047857' } };
    summary.addRow([]);
    summary.addRow(['Periode mulai', dateRange.startDate]);
    summary.addRow(['Periode akhir', dateRange.endDate]);
    summary.addRow(['Jumlah invoice', invoices.length]);
    summary.addRow(['Total invoice', invoiceTotal]);
    summary.getCell('B6').numFmt = '"Rp" #,##0.00';
    summary.getColumn(1).font = { bold: true };

    const invoiceSheet = workbook.addWorksheet('Invoice');
    invoiceSheet.columns = [
      { header: 'Nomor Invoice', key: 'invoice_number', width: 24 },
      { header: 'Tanggal Invoice', key: 'invoice_date', width: 18 },
      { header: 'Nomor Marketlist', key: 'marketlist_number', width: 22 },
      { header: 'Supplier', key: 'supplier', width: 38 },
      { header: 'Status', key: 'status', width: 18 },
      { header: 'Item Dibeli', key: 'purchased_items', width: 14 },
      { header: 'Subtotal', key: 'subtotal', width: 18 },
      { header: 'Diskon', key: 'discount', width: 18 },
      { header: 'Pajak', key: 'tax', width: 18 },
      { header: 'Grand Total', key: 'grand_total', width: 20 }
    ];
    invoiceSheet.addRows(invoices.map((invoice) => ({
      invoice_number: invoice.invoice_number,
      invoice_date: new Date(invoice.invoice_date),
      marketlist_number: invoice.marketlist_id?.marketlist_number || '',
      supplier: formatSupplierNames(invoice),
      status: invoice.status,
      purchased_items: (invoice.items || []).filter((item) => item.purchased !== false).length,
      subtotal: Number(invoice.subtotal) || 0,
      discount: Number(invoice.discount) || 0,
      tax: Number(invoice.tax) || 0,
      grand_total: Number(invoice.grand_total) || 0
    })));

    const detailSheet = workbook.addWorksheet('Detail Item');
    detailSheet.columns = [
      { header: 'Nomor Invoice', key: 'invoice_number', width: 24 },
      { header: 'Tanggal Invoice', key: 'invoice_date', width: 18 },
      { header: 'Nomor Marketlist', key: 'marketlist_number', width: 22 },
      { header: 'Supplier', key: 'supplier', width: 30 },
      { header: 'Produk', key: 'product_name', width: 36 },
      { header: 'SKU', key: 'sku', width: 18 },
      { header: 'Status Pembelian', key: 'purchased', width: 18 },
      { header: 'Kuantitas', key: 'quantity', width: 14 },
      { header: 'Satuan', key: 'unit', width: 14 },
      { header: 'Harga Satuan', key: 'unit_price', width: 18 },
      { header: 'Subtotal Item', key: 'subtotal', width: 18 },
      { header: 'Sumber Harga', key: 'price_source', width: 18 }
    ];
    detailSheet.addRows(invoices.flatMap((invoice) => (invoice.items || []).map((item) => ({
      invoice_number: invoice.invoice_number,
      invoice_date: new Date(invoice.invoice_date),
      marketlist_number: invoice.marketlist_id?.marketlist_number || '',
      supplier: item.supplier_name || invoice.supplier_id?.name || '',
      product_name: item.product_name,
      sku: item.sku || '',
      purchased: item.purchased === false ? 'Tidak dibeli' : 'Dibeli',
      quantity: Number(item.quantity) || 0,
      unit: item.unit || '',
      unit_price: Number(item.unit_price) || 0,
      subtotal: Number(item.subtotal) || 0,
      price_source: item.price_source || ''
    }))));

    for (const sheet of [invoiceSheet, detailSheet]) {
      const header = sheet.getRow(1);
      header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF047857' } };
      header.alignment = { vertical: 'middle', wrapText: true };
      sheet.autoFilter = {
        from: 'A1',
        to: `${sheet.getColumn(sheet.columnCount).letter}1`
      };
      sheet.views = [{ state: 'frozen', ySplit: 1 }];
      for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber += 1) {
        sheet.getCell(`B${rowNumber}`).numFmt = 'dd/mm/yyyy';
      }
    }

    for (const column of [7, 8, 9, 10]) {
      invoiceSheet.getColumn(column).numFmt = '"Rp" #,##0.00';
    }
    for (const column of [10, 11]) {
      detailSheet.getColumn(column).numFmt = '"Rp" #,##0.00';
    }

    return Buffer.from(await workbook.xlsx.writeBuffer());
  }
}

module.exports = new InvoiceExcelService();
