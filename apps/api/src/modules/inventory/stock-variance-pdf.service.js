const PDFDocument = require('pdfkit');

const CONFIDENTIAL_LABEL = 'CONFIDENTIAL - HANYA UNTUK INTERNAL';
const PAGE_MARGIN = 42;
const MAX_APPENDIX_ROWS = 15000;

const safeText = (value) => String(value ?? '-')
  .replace(/[^\x20-\xFF]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const formatNumber = (value, fractionDigits = 2) => {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return 'Tidak tersedia';
  return Number(value).toLocaleString('id-ID', { maximumFractionDigits: fractionDigits });
};

const formatMoney = (value) => value === null || value === undefined
  ? 'Tidak tersedia'
  : `Rp ${formatNumber(value, 0)}`;

class StockVariancePdfService {
  generate(report) {
    if (!report || !Array.isArray(report.items) || !report.summary ||
        !Array.isArray(report.appendix?.stockOpname) || !Array.isArray(report.appendix?.waste)) {
      throw new TypeError('Data laporan rekonsiliasi tidak valid untuk dibuat menjadi PDF.');
    }
    if (report.appendix.stockOpname.length + report.appendix.waste.length > MAX_APPENDIX_ROWS) {
      throw new RangeError(`Lampiran PDF maksimal berisi ${MAX_APPENDIX_ROWS} baris.`);
    }

    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: PAGE_MARGIN, bufferPages: true });
      const chunks = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const left = () => doc.page.margins.left;
      const width = () => doc.page.width - doc.page.margins.left - doc.page.margins.right;
      const bottom = () => doc.page.height - doc.page.margins.bottom - 34;
      let y = PAGE_MARGIN + 24;
      let pageTitle = 'Laporan Rekonsiliasi Stok';

      const pageHeader = () => {
        doc.font('Helvetica-Bold').fontSize(9).fillColor('#991b1b')
          .text(CONFIDENTIAL_LABEL, left(), PAGE_MARGIN - 18, { width: width(), align: 'center' });
        doc.moveTo(left(), PAGE_MARGIN).lineTo(left() + width(), PAGE_MARGIN)
          .strokeColor('#991b1b').lineWidth(0.7).stroke();
        doc.font('Helvetica-Bold').fontSize(13).fillColor('#0f172a')
          .text(safeText(pageTitle), left(), PAGE_MARGIN + 7, { width: width() });
        y = doc.y + 12;
      };

      const addPage = (title = pageTitle) => {
        pageTitle = title;
        doc.addPage();
        pageHeader();
      };

      const ensureSpace = (height) => {
        if (y + height > bottom()) addPage(`${pageTitle} (Lanjutan)`);
      };

      const text = (value, options = {}) => {
        const fontSize = options.fontSize || 9;
        doc.font(options.bold ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(fontSize)
          .fillColor(options.color || '#334155')
          .text(safeText(value), left() + (options.indent || 0), y, {
            width: width() - (options.indent || 0),
            align: options.align || 'left',
            lineGap: 2
          });
        y = doc.y + (options.after === undefined ? 5 : options.after);
      };

      const section = (title) => {
        ensureSpace(28);
        doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a')
          .text(safeText(title), left(), y, { width: width() });
        y = doc.y + 5;
      };

      const drawTable = (headers, rows, columnWidths) => {
        const widths = columnWidths || headers.map(() => width() / headers.length);
        const drawRow = (values, header = false) => {
          const rowHeight = header ? 24 : 22;
          if (y + rowHeight > bottom()) {
            addPage(`${pageTitle} (Lanjutan)`);
            if (!header) drawRow(headers, true);
          }
          if (header) doc.rect(left(), y, width(), rowHeight).fill('#e2e8f0');
          else doc.rect(left(), y, width(), rowHeight).fill('#f8fafc');
          let x = left();
          headers.forEach((column, index) => {
            const value = header ? column : values[index];
            doc.font(header || typeof value === 'number' ? 'Helvetica-Bold' : 'Helvetica')
              .fontSize(header ? 7.5 : 7)
              .fillColor('#334155')
              .text(safeText(typeof value === 'number' ? formatNumber(value) : value), x + 4, y + 6, {
                width: Math.max(1, widths[index] - 8),
                height: rowHeight - 8,
                ellipsis: true,
                lineBreak: false,
                align: header || typeof value === 'number' ? 'right' : 'left'
              });
            x += widths[index];
          });
          y += rowHeight;
        };
        drawRow(headers, true);
        rows.forEach((row) => drawRow(row));
        y += 9;
      };

      pageHeader();
      text(`Tanggal: ${safeText(report.settings.issueDate)}`, { align: 'right', after: 12 });
      text(`Kepada Yth. ${safeText(report.settings.recipient)}`);
      text('Manajer Inventori', { after: 12 });
      text('Perihal: Hasil pencocokan sementara stok dan transaksi', { bold: true, after: 12 });
      text(
        `Dengan hormat, bersama ini kami sampaikan hasil pencocokan sementara untuk periode ` +
        `${report.period.startDate} sampai ${report.period.endDate}. Ringkasan selisih berikut ` +
        `disusun dari data pembelian, penjualan POS, stock opname, resep, dan waste yang diterima.`
      );
      section('Daftar item selisih');
      const differences = report.items.filter((item) => item.difference !== 0);
      if (!differences.length) text('Tidak ditemukan selisih pada data yang dipetakan.');
      differences.slice(0, 60).forEach((item) => {
        text(`- ${item.menu} (${item.material}): ${item.status} ${formatNumber(Math.abs(item.difference), 0)} ${item.portionUnit}.`, {
          fontSize: 8,
          after: 3
        });
      });
      if (differences.length > 60) text(`Daftar lengkap tercantum pada lampiran (${differences.length} baris).`, { fontSize: 8 });
      section('Permohonan data dan tindak lanjut');
      text('Mohon verifikasi dan kirimkan SO awal periode, data waste, serta SO akhir versi terakhir apabila terdapat pembaruan. Dokumen ini dikirim secara digital untuk penelaahan internal.');
      text(`Mohon data diterima paling lambat ${report.settings.dueDate || '[tanggal batas waktu belum diisi]'}.`, { after: 15 });
      text('Hormat kami,', { after: 22 });
      text('Chief Operating Officer (COO)', { bold: true, after: 25 });
      text(report.settings.cooName || '(Nama COO)', { after: 15 });
      text(`Persetujuan Manajer Produk: ${report.settings.productManagerName || '(nama belum diisi)'}`, { fontSize: 8, after: 3 });
      text('Ruang tanda tangan - belum ditandatangani secara digital.', { fontSize: 7, color: '#64748b', after: 10 });
      text(`Persetujuan Manajer Keuangan: ${report.settings.financeManagerName || '(nama belum diisi)'}`, { fontSize: 8, after: 3 });
      text('Ruang tanda tangan - belum ditandatangani secara digital.', { fontSize: 7, color: '#64748b' });

      addPage('Ringkasan Eksekutif');
      section('Indikator utama');
      [
        ['Total HPP bahan dibeli', formatMoney(report.summary.totalPurchaseHpp)],
        ['Potensi penjualan', formatMoney(report.summary.potentialSales)],
        ['Nilai kerugian', formatMoney(report.summary.lossValue)],
        ['Bahan/menu terpetakan', `${report.summary.mappedMaterials} bahan / ${report.summary.mappedMenus} menu`]
      ].forEach(([label, value]) => text(`${label}: ${value}`, { bold: true, after: 6 }));
      section('Ringkasan per produk/menu');
      drawTable(
        ['Produk / Menu', 'HPP / unit', 'Selisih', '% selisih', 'Potensi', 'Kerugian'],
        report.items.map((item) => [
          `${item.menu} / ${item.material}`,
          formatMoney(item.hppPerPortion),
          `${item.status} ${formatNumber(Math.abs(item.difference), 0)} ${item.portionUnit}`,
          item.differencePercent === null ? 'Tidak tersedia' : `${formatNumber(item.differencePercent, 1)}%`,
          formatMoney(item.potentialSales),
          formatMoney(item.lossValue)
        ]),
        [100, 72, 90, 54, 75, 75]
      );
      section('Temuan utama dan dasar perhitungan');
      const shortageCount = differences.filter((item) => item.difference > 0).length;
      const excessCount = differences.filter((item) => item.difference < 0).length;
      text(`Terdapat ${shortageCount} baris kekurangan dan ${excessCount} baris stok lebih.`);
      text(`Ada ${report.unmapped.length} item belum ter-mapping dan ${report.warnings.length} peringatan yang perlu ditinjau.`);
      (report.assumptions || []).forEach((assumption) => text(`- ${assumption}`, { fontSize: 8, after: 3 }));

      report.items.forEach((item) => {
        addPage(`Lampiran - ${item.menu}`);
        section('Identitas dan hasil');
        text(`Bahan: ${item.material} (${item.materialUnit}); menu: ${item.menu} (${item.portionUnit}).`);
        text(`Konversi resep: ${formatNumber(item.quantityPerPortion, 4)} ${item.materialUnit} per ${item.portionUnit}.`);
        text(`Status: ${item.status} ${formatNumber(Math.abs(item.difference), 0)} ${item.portionUnit}.`, { bold: true });
        section('Data acuan');
        [
          ['SO awal (total bahan)', `${formatNumber(item.openingQuantity, 4)} ${item.materialUnit}`],
          ['Pembelian periode (total bahan)', `${formatNumber(item.purchaseQuantity, 4)} ${item.materialUnit}`],
          ['SO awal dialokasikan ke menu', `${formatNumber(item.allocatedOpeningQuantity, 4)} ${item.materialUnit}`],
          ['Pembelian dialokasikan ke menu', `${formatNumber(item.allocatedPurchaseQuantity, 4)} ${item.materialUnit}`],
          ['Stok teoritis', `${formatNumber(item.theoreticalPortionsExact, 4)} ${item.portionUnit}`],
          ['Terjual POS', `${formatNumber(item.soldQuantity, 4)} ${item.portionUnit}`],
          ['SO akhir (total bahan)', `${formatNumber(item.endingQuantity, 4)} ${item.materialUnit}`],
          ['SO akhir dialokasikan ke menu', `${formatNumber(item.allocatedEndingQuantity, 4)} ${item.materialUnit}`],
          ['Waste yang dihitung (total bahan)', `${formatNumber(item.wasteQuantity, 4)} ${item.materialUnit}`],
          ['Waste dialokasikan ke menu', `${formatNumber(item.allocatedWasteQuantity, 4)} ${item.materialUnit}`],
          ['Waste ekuivalen porsi', `${formatNumber(item.wastePortionsExact, 4)} ${item.portionUnit}`],
          ['HPP per porsi', formatMoney(item.hppPerPortion)],
          ['Harga jual rata-rata', formatMoney(item.averageSellingPrice)],
          ['Potensi penjualan', formatMoney(item.potentialSales)],
          ['Nilai kerugian', formatMoney(item.lossValue)]
        ].forEach(([label, value]) => text(`${label}: ${value}`, { fontSize: 8, after: 3 }));
        section('Rincian pembelian bahan pada periode');
        if (item.purchaseRows.length) {
          drawTable(
            ['Tanggal', 'Qty', 'Satuan', 'Harga satuan', 'Total', 'ID baris'],
            item.purchaseRows.map((row) => [
              row.date || '-',
              formatNumber(row.quantity, 4),
              row.unit || '-',
              formatMoney(row.unitPrice),
              formatMoney(row.total),
              row.rowId
            ]),
            [52, 48, 48, 83, 73, 100]
          );
        } else {
          text('Tidak ada baris pembelian terpetakan pada periode ini.', { fontSize: 8 });
        }
        section('Rincian penjualan POS menu pada periode');
        if (item.salesRows.length) {
          drawTable(
            ['Tanggal', 'Qty terjual', 'Total penjualan', 'ID baris'],
            item.salesRows.map((row) => [
              row.date || '-',
              formatNumber(row.quantity, 4),
              formatMoney(row.total),
              row.rowId
            ]),
            [70, 90, 110, 125]
          );
        } else {
          text('Tidak ada baris penjualan POS terpetakan pada periode ini.', { fontSize: 8 });
        }
        section('Baris SO terkait');
        if (item.stockSourceRows.length) {
          drawTable(
            ['Fase', 'Qty', 'Satuan', 'ID baris', 'Status'],
            item.stockSourceRows.map((row) => [
              row.phase,
              formatNumber(row.quantity, 4),
              row.unit || '-',
              row.rowId,
              row.status
            ]),
            [70, 65, 55, 105, 120]
          );
        } else {
          text('Tidak ada baris stock opname terpetakan untuk bahan ini.', { fontSize: 8 });
        }
        section('Baris waste terkait');
        if (item.wasteSourceRows.length) {
          drawTable(
            ['Tanggal', 'Qty', 'Satuan', 'Kategori', 'ID baris / status'],
            item.wasteSourceRows.map((row) => [
              row.date || '-',
              formatNumber(row.quantity, 4),
              row.unit || '-',
              row.category || '-',
              `${row.rowId} / ${row.status}${row.description ? ` / ${row.description}` : ''}`
            ]),
            [55, 55, 48, 70, 190]
          );
        } else {
          text('Tidak ada baris waste terpetakan untuk bahan ini.', { fontSize: 8 });
        }
        section('Rumus dengan angka asli');
        text(`Alokasi bahan/menu berdasarkan proporsi pemakaian aktual POS: ${formatNumber(item.consumptionShare * 100, 2)}%.`, { fontSize: 8 });
        text(`Selisih = ROUND(stok teoritis menu - terjual - SO akhir alokasi / jumlah bahan per porsi - waste alokasi / jumlah bahan per porsi).`, { fontSize: 8 });
        text(`Selisih = ROUND(${formatNumber(item.theoreticalPortionsExact, 4)} - ${formatNumber(item.soldQuantity, 4)} - ${formatNumber(item.endingPortionsExact, 4)} - ${formatNumber(item.wastePortionsExact, 4)}) = ${formatNumber(item.difference, 0)} ${item.portionUnit}.`, { fontSize: 8 });
        text(`HPP per porsi = ${formatMoney(item.weightedPurchasePrice)} x ${formatNumber(item.quantityPerPortion, 4)} = ${formatMoney(item.hppPerPortion)}.`, { fontSize: 8 });
        (item.warnings || []).forEach((warning) => text(`Peringatan: ${warning}`, { fontSize: 8, color: '#9a3412' }));
        text('Catatan: angka detail transaksi dapat ditelusuri melalui nomor baris pada lampiran sumber.', { fontSize: 7, color: '#64748b' });
      });

      if (report.unmapped.length) {
        addPage('Lampiran - Belum Ter-mapping');
        section('Item yang belum terhubung ke master resep/bahan');
        drawTable(
          ['Nama', 'Sumber', 'Alasan'],
          report.unmapped.map((item) => [item.name, item.source, item.reason]),
          [150, 100, 216]
        );
      }

      const warningRows = report.warnings || [];
      if (warningRows.length) {
        addPage('Lampiran - Peringatan dan Validasi');
        section('Peringatan validasi data');
        drawTable(
          ['Kode', 'ID baris', 'Peringatan'],
          warningRows.map((warning) => [warning.code, warning.rowId || '-', warning.message]),
          [90, 80, 296]
        );
      }

      addPage('Lampiran - Data Stock Opname');
      section('Seluruh baris stock opname; kolom status menandai pemakaian dalam hitungan');
      drawTable(
        ['Tanggal', 'Fase', 'Bahan', 'Qty', 'Satuan', 'Status / dihitung'],
        report.appendix.stockOpname.map((row) => [
          row.date || '-',
          row.phase,
          row.material,
          formatNumber(row.quantity, 4),
          row.unit || '-',
          `${row.counted ? 'Dipakai' : 'Tidak dipakai'} - ${row.status}`
        ]),
        [55, 55, 110, 58, 48, 140]
      );

      addPage('Lampiran - Data Waste');
      section('Seluruh baris waste; waste non-porsi tetap ditampilkan namun tidak dikurangkan');
      drawTable(
        ['Tanggal', 'Item', 'Kategori', 'Qty', 'Satuan', 'Status / dihitung'],
        report.appendix.waste.map((row) => [
          row.date || '-',
          row.item,
          row.category || '-',
          formatNumber(row.quantity, 4),
          row.unit || '-',
          `${row.counted ? 'Dipakai' : 'Tidak dipakai'} - ${row.status}`
        ]),
        [55, 95, 78, 58, 48, 132]
      );

      const pages = doc.bufferedPageRange();
      for (let index = 0; index < pages.count; index += 1) {
        doc.switchToPage(index);
        doc.font('Helvetica').fontSize(7).fillColor('#64748b')
          .text(`${CONFIDENTIAL_LABEL}  |  Halaman ${index + 1} dari ${pages.count}`,
            PAGE_MARGIN, doc.page.height - PAGE_MARGIN + 4, { width: width(), align: 'center' });
      }
      doc.end();
    });
  }
}

module.exports = new StockVariancePdfService();
