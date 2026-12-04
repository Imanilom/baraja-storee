'use client';

import DateInput from '../../../components/DateInput';
import { formatDate } from '../../../lib/date-format';
import { useMemo, useState } from 'react';
import Navbar from '../../../components/Navbar';
import { api } from '../../../lib/api';
import { Download, FileSpreadsheet, Plus, RefreshCw, Upload } from 'lucide-react';

const today = new Date().toISOString().slice(0, 10);
const firstOfMonth = `${today.slice(0, 7)}-01`;
const money = (value) => value === null || value === undefined
  ? 'Tidak tersedia'
  : `Rp ${Number(value).toLocaleString('id-ID', { maximumFractionDigits: 0 })}`;
const number = (value, fractionDigits = 2) => value === null || value === undefined
  ? 'Tidak tersedia'
  : Number(value).toLocaleString('id-ID', { maximumFractionDigits: fractionDigits });

function parseCsv(text) {
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const delimiterCounts = { ',': 0, ';': 0, '\t': 0 };
  let inHeaderQuote = false;
  for (let index = 0; index < firstLine.length; index += 1) {
    const character = firstLine[index];
    if (character === '"' && firstLine[index + 1] === '"' && inHeaderQuote) {
      index += 1;
    } else if (character === '"') {
      inHeaderQuote = !inHeaderQuote;
    } else if (!inHeaderQuote && Object.prototype.hasOwnProperty.call(delimiterCounts, character)) {
      delimiterCounts[character] += 1;
    }
  }
  const delimiter = Object.entries(delimiterCounts)
    .sort((left, right) => right[1] - left[1])[0][0];
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted && character === '"' && text[index + 1] === '"') {
      cell += '"';
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === delimiter && !quoted) {
      row.push(cell);
      cell = '';
    } else if ((character === '\n' || character === '\r') && !quoted) {
      if (character === '\r' && text[index + 1] === '\n') index += 1;
      row.push(cell);
      if (row.some((value) => String(value).trim())) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += character;
    }
  }
  row.push(cell);
  if (row.some((value) => String(value).trim())) rows.push(row);
  return rows;
}

async function readFiles(files) {
  if (!files.length) throw new Error('Pilih setidaknya satu file Excel atau CSV.');
  const sheets = [];
  let rowCount = 0;
  for (const file of files) {
    if (file.size > 8 * 1024 * 1024) throw new Error(`${file.name}: ukuran file maksimal 8 MB.`);
    let fileSheets;
    if (/\.csv$/i.test(file.name)) {
      fileSheets = [{ name: file.name.replace(/\.csv$/i, ''), rows: parseCsv(await file.text()) }];
    } else if (/\.xlsx$/i.test(file.name)) {
      const { default: readXlsxFile } = await import('read-excel-file/browser');
      const workbookSheets = await readXlsxFile(file);
      fileSheets = workbookSheets.map(({ sheet, data }) => ({ name: sheet, rows: data }));
    } else {
      throw new Error(`${file.name}: format tidak didukung. Gunakan .xlsx atau .csv.`);
    }
    sheets.push(...fileSheets);
    rowCount += fileSheets.reduce((total, sheet) => total + sheet.rows.length, 0);
    if (sheets.length > 30 || rowCount > 15000) {
      throw new Error('Batas impor adalah 30 sheet dan 15.000 baris.');
    }
  }
  return sheets;
}

export default function StockVariancePage() {
  const [sheets, setSheets] = useState([]);
  const [fileNames, setFileNames] = useState([]);
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [selectedOutliers, setSelectedOutliers] = useState([]);
  const [conversions, setConversions] = useState([]);
  const [settings, setSettings] = useState({
    startDate: firstOfMonth,
    endDate: today,
    issueDate: today,
    dueDate: '',
    recipient: 'Manajer Inventori',
    cooName: '',
    productManagerName: '',
    financeManagerName: ''
  });

  const payload = useMemo(() => ({
    sheets,
    settings: { ...settings, unitConversions: conversions, confirmedOutlierRows: selectedOutliers }
  }), [sheets, settings, conversions, selectedOutliers]);

  const updateSetting = (key, value) => setSettings((current) => ({ ...current, [key]: value }));

  const handleFiles = async (event) => {
    const files = Array.from(event.target.files || []);
    setError('');
    setMessage('');
    setReport(null);
    setSelectedOutliers([]);
    try {
      const parsed = await readFiles(files);
      setSheets(parsed);
      setFileNames(files.map((file) => file.name));
      setMessage(`${parsed.length} sheet siap dianalisis dari ${files.length} file.`);
    } catch (readError) {
      setSheets([]);
      setFileNames([]);
      setError(readError.message || 'File tidak dapat dibaca.');
    }
  };

  const calculate = async (data = payload) => {
    if (!data.sheets.length) {
      setError('Impor workbook atau CSV terlebih dahulu.');
      return;
    }
    if (JSON.stringify(data).length > 9 * 1024 * 1024) {
      setError('Data yang dikirim terlalu besar untuk diproses sekaligus. Pisahkan workbook menjadi file lebih kecil.');
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const response = await api.calculateStockVariance(data);
      setReport(response.data);
      setMessage('Perhitungan selesai. Tinjau pemetaan, peringatan, dan harga outlier sebelum ekspor.');
    } catch (requestError) {
      setError(requestError.message || 'Perhitungan rekonsiliasi gagal.');
    } finally {
      setBusy(false);
    }
  };

  const confirmOutliers = async () => {
    const expected = report?.outliers?.map((row) => row.rowId) || [];
    if (expected.some((rowId) => !selectedOutliers.includes(rowId))) {
      setError('Centang konfirmasi untuk setiap harga outlier sebelum melanjutkan.');
      return;
    }
    await calculate({
      sheets,
      settings: { ...settings, unitConversions: conversions, confirmedOutlierRows: selectedOutliers }
    });
  };

  const downloadPdf = async () => {
    setBusy(true);
    setError('');
    try {
      await api.exportStockVariancePdf(
        payload,
        `rekonsiliasi-stok-${settings.startDate}-${settings.endDate}.pdf`
      );
      setMessage('PDF CONFIDENTIAL berhasil diunduh.');
    } catch (requestError) {
      setError(requestError.message || 'Ekspor PDF gagal.');
    } finally {
      setBusy(false);
    }
  };

  const addConversion = () => setConversions((current) => [...current, {
    fromUnit: '',
    toUnit: '',
    factor: '',
    note: ''
  }]);

  const updateConversion = (index, key, value) => setConversions((current) =>
    current.map((conversion, rowIndex) => rowIndex === index
      ? { ...conversion, [key]: value }
      : conversion)
  );

  return (
    <div className="flex min-w-0 flex-1 flex-col bg-slate-50">
      <Navbar title="Rekonsiliasi Selisih Stok" />
      <main className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6 md:p-8">
        <header>
          <h1 className="text-xl font-bold text-slate-900">Rekonsiliasi Pembelian, POS, Stock Opname & Waste</h1>
          <p className="mt-1 text-sm text-slate-600">
            Impor workbook multi-sheet atau beberapa CSV. Periksa pemetaan dan peringatan sebelum membuat laporan PDF CONFIDENTIAL.
          </p>
        </header>

        {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
        {message && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</div>}

        <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 md:grid-cols-2">
          <div className="space-y-3">
            <h2 className="font-bold text-slate-900">Sumber data</h2>
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-5 text-sm font-semibold text-slate-700 hover:bg-slate-100">
              <Upload className="h-4 w-4" /> Pilih Excel / CSV
              <input
                type="file"
                accept=".xlsx,.csv"
                multiple
                aria-label="Pilih workbook Excel atau CSV rekonsiliasi"
                className="sr-only"
                onChange={handleFiles}
              />
            </label>
            {fileNames.length > 0 && (
              <div className="flex items-start gap-2 text-xs text-slate-600">
                <FileSpreadsheet className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{fileNames.join(', ')} · {sheets.length} sheet</span>
              </div>
            )}
            <p className="text-xs text-slate-500">
              Header dikenali otomatis: Master Bahan, Master Resep/Konversi, Pembelian, Penjualan/POS, SO Awal/Akhir, dan Waste.
              File tidak menghapus atau mengubah master data.
            </p>
          </div>
          <div className="space-y-3">
            <h2 className="font-bold text-slate-900">Periode & surat internal</h2>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-slate-600">Periode mulai<DateInput value={settings.startDate} onChange={(event) => updateSetting('startDate', event.target.value)} className="mt-1 w-full rounded border p-2 text-sm" /></label>
              <label className="text-xs text-slate-600">Periode akhir<DateInput value={settings.endDate} onChange={(event) => updateSetting('endDate', event.target.value)} className="mt-1 w-full rounded border p-2 text-sm" /></label>
              <label className="text-xs text-slate-600">Tanggal surat<DateInput value={settings.issueDate} onChange={(event) => updateSetting('issueDate', event.target.value)} className="mt-1 w-full rounded border p-2 text-sm" /></label>
              <label className="text-xs text-slate-600">Batas pengiriman<DateInput value={settings.dueDate} onChange={(event) => updateSetting('dueDate', event.target.value)} className="mt-1 w-full rounded border p-2 text-sm" /></label>
              <label className="col-span-2 text-xs text-slate-600">Penerima<input value={settings.recipient} onChange={(event) => updateSetting('recipient', event.target.value)} className="mt-1 w-full rounded border p-2 text-sm" /></label>
              <label className="text-xs text-slate-600">Nama COO<input value={settings.cooName} onChange={(event) => updateSetting('cooName', event.target.value)} className="mt-1 w-full rounded border p-2 text-sm" /></label>
              <label className="text-xs text-slate-600">Manajer Produk<input value={settings.productManagerName} onChange={(event) => updateSetting('productManagerName', event.target.value)} className="mt-1 w-full rounded border p-2 text-sm" /></label>
              <label className="text-xs text-slate-600">Manajer Keuangan<input value={settings.financeManagerName} onChange={(event) => updateSetting('financeManagerName', event.target.value)} className="mt-1 w-full rounded border p-2 text-sm" /></label>
            </div>
          </div>
          <div className="space-y-3 md:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold text-slate-900">Konversi khusus (opsional)</h2>
              <button type="button" onClick={addConversion} className="inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-xs font-semibold text-slate-700">
                <Plus className="h-3.5 w-3.5" /> Tambah konversi
              </button>
            </div>
            {conversions.map((conversion, index) => (
              <div key={index} className="grid gap-2 sm:grid-cols-4">
                <input aria-label="Satuan asal" placeholder="Dari satuan" value={conversion.fromUnit} onChange={(event) => updateConversion(index, 'fromUnit', event.target.value)} className="rounded border p-2 text-sm" />
                <input aria-label="Satuan tujuan" placeholder="Ke satuan" value={conversion.toUnit} onChange={(event) => updateConversion(index, 'toUnit', event.target.value)} className="rounded border p-2 text-sm" />
                <input aria-label="Faktor konversi" type="number" step="any" min="0" placeholder="Faktor" value={conversion.factor} onChange={(event) => updateConversion(index, 'factor', event.target.value)} className="rounded border p-2 text-sm" />
                <input aria-label="Catatan asumsi konversi" placeholder="Catatan / asumsi" value={conversion.note} onChange={(event) => updateConversion(index, 'note', event.target.value)} className="rounded border p-2 text-sm" />
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 md:col-span-2">
            <button type="button" disabled={busy || !sheets.length} onClick={() => calculate()} className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              <RefreshCw className="h-4 w-4" /> {busy ? 'Memproses...' : 'Hitung & validasi'}
            </button>
            <button type="button" disabled={busy || !report || report.confirmationRequired} onClick={downloadPdf} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              <Download className="h-4 w-4" /> Ekspor PDF CONFIDENTIAL
            </button>
          </div>
        </section>

        {report && (
          <>
            <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {[
                ['Total HPP bahan dibeli', money(report.summary.totalPurchaseHpp)],
                ['Potensi penjualan', money(report.summary.potentialSales)],
                ['Nilai kerugian', money(report.summary.lossValue)],
                ['Data belum ter-mapping', `${report.summary.unmappedCount} item`]
              ].map(([label, value]) => (
                <article key={label} className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs font-semibold text-slate-500">{label}</p>
                  <p className="mt-2 text-lg font-black text-slate-900">{value}</p>
                </article>
              ))}
            </section>

            {report.outliers.length > 0 && (
              <section className="rounded-xl border border-amber-300 bg-amber-50 p-4">
                <h2 className="font-bold text-amber-950">Harga outlier - perlu konfirmasi</h2>
                <p className="mt-1 text-xs text-amber-900">Harga lebih dari 5 kali median kelompok. PDF terkunci sampai setiap baris ditinjau dan dikonfirmasi.</p>
                <div className="mt-3 space-y-2">
                  {report.outliers.map((outlier) => (
                    <label key={outlier.rowId} className="flex gap-2 text-sm text-amber-950">
                      <input
                        type="checkbox"
                        checked={selectedOutliers.includes(outlier.rowId)}
                        onChange={(event) => setSelectedOutliers((current) => event.target.checked
                          ? [...current, outlier.rowId]
                          : current.filter((rowId) => rowId !== outlier.rowId))}
                      />
                      {outlier.material} · {outlier.rowId} · {money(outlier.price)} (median {money(outlier.median)})
                    </label>
                  ))}
                </div>
                {report.confirmationRequired && (
                  <button type="button" disabled={busy} onClick={confirmOutliers} className="mt-3 rounded-lg border border-amber-700 px-3 py-2 text-xs font-bold text-amber-950 disabled:opacity-50">
                    Konfirmasi yang dipilih & hitung ulang
                  </button>
                )}
              </section>
            )}

            {report.warnings.length > 0 && (
              <section className="rounded-xl border border-amber-200 bg-white p-4">
                <h2 className="font-bold text-slate-900">Peringatan validasi ({report.warnings.length})</h2>
                <ul className="mt-2 max-h-64 space-y-1 overflow-auto text-xs text-amber-800">
                  {report.warnings.map((warning, index) => <li key={`${warning.code}-${warning.rowId}-${index}`}>[{warning.code}] {warning.message}</li>)}
                </ul>
              </section>
            )}

            {report.unmapped.length > 0 && (
              <section className="overflow-hidden rounded-xl border border-rose-200 bg-white">
                <h2 className="p-4 font-bold text-slate-900">Belum ter-mapping</h2>
                <div className="overflow-auto">
                  <table className="min-w-full text-left text-xs">
                    <thead className="bg-slate-100"><tr><th className="p-2">Nama item</th><th className="p-2">Sumber</th><th className="p-2">Alasan</th></tr></thead>
                    <tbody>{report.unmapped.map((item, index) => <tr key={`${item.name}-${item.source}-${index}`} className="border-t"><td className="p-2">{item.name}</td><td className="p-2">{item.source}</td><td className="p-2">{item.reason}</td></tr>)}</tbody>
                  </table>
                </div>
              </section>
            )}

            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <h2 className="p-4 font-bold text-slate-900">Rincian selisih per bahan/menu · {formatDate(report.period.startDate)} - {formatDate(report.period.endDate)}</h2>
              <div className="max-h-[34rem] overflow-auto">
                <table className="min-w-full text-left text-xs">
                  <thead className="sticky top-0 bg-slate-100">
                    <tr>{['Bahan', 'Menu', 'Selisih', 'Status', '% selisih', 'HPP/porsi', 'Potensi', 'Kerugian'].map((header) => <th key={header} className="whitespace-nowrap p-2">{header}</th>)}</tr>
                  </thead>
                  <tbody>
                    {report.items.map((item, index) => (
                      <tr key={`${item.material}-${item.menu}-${index}`} className="border-t">
                        <td className="p-2">{item.material}</td>
                        <td className="p-2">{item.menu}</td>
                        <td className="p-2">{number(Math.abs(item.difference), 0)} {item.portionUnit}</td>
                        <td className={`p-2 font-semibold ${item.difference > 0 ? 'text-rose-700' : item.difference < 0 ? 'text-emerald-700' : 'text-slate-600'}`}>{item.status}</td>
                        <td className="p-2">{item.differencePercent === null ? '-' : `${number(item.differencePercent, 1)}%`}</td>
                        <td className="p-2">{money(item.hppPerPortion)}</td>
                        <td className="p-2">{money(item.potentialSales)}</td>
                        <td className="p-2">{money(item.lossValue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
