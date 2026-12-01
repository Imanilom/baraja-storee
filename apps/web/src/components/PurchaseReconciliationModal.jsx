'use client';

import { Fragment, useState } from 'react';
import { AlertCircle, FileSearch, LoaderCircle, Upload, X } from 'lucide-react';
import { api } from '../lib/api';
import {
  cellToText,
  detectMutationColumns,
  parseMutationCsv,
  parseMutationPdf
} from '../lib/mutation-statement';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_DATA_ROWS = 2000;
const formatRupiah = (value) => `Rp ${Number(value || 0).toLocaleString('id-ID')}`;
const formatCandidateDate = (value) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString('id-ID')
    : '-';
};

const statusLabels = {
  matched: 'Cocok otomatis',
  manual_matched: 'Dipilih manual',
  already_reconciled: 'Sudah tersimpan',
  cash_withdrawal: 'Tarik tunai terdeteksi',
  amount_mismatch: 'Nama/ref cocok, nominal berbeda',
  ambiguous: 'Perlu diperiksa',
  invalid_amount: 'Nominal tidak valid',
  invalid_direction: 'Penanda debit/kredit tidak valid',
  unmatched: 'Tidak ditemukan pasangan'
};

const statusStyles = {
  matched: 'bg-emerald-100 text-emerald-800',
  manual_matched: 'bg-blue-100 text-blue-800',
  already_reconciled: 'bg-slate-200 text-slate-700',
  cash_withdrawal: 'bg-violet-100 text-violet-800',
  amount_mismatch: 'bg-amber-100 text-amber-800',
  ambiguous: 'bg-orange-100 text-orange-800',
  invalid_amount: 'bg-red-100 text-red-800',
  invalid_direction: 'bg-red-100 text-red-800',
  unmatched: 'bg-slate-100 text-slate-700'
};

function ColumnSelect({ label, headers, value, onChange, required = false, allowNone = false }) {
  return (
    <label className="block text-xs font-bold text-slate-700">
      {label}{required ? ' *' : ''}
      <select
        value={value}
        required={required}
        onChange={(event) => onChange(Number(event.target.value))}
        className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2.5 font-normal"
      >
        {allowNone && <option value={-1}>Tidak dipilih</option>}
        {!allowNone && <option value={-1}>Pilih kolom</option>}
        {headers.map((header, index) => (
          <option key={`${index}-${header}`} value={index}>
            {header || `Kolom ${index + 1}`}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function PurchaseReconciliationModal({ onClose }) {
  const [statement, setStatement] = useState(null);
  const [mapping, setMapping] = useState({ date: -1, description: -1, reference: -1, amount: -1, direction: -1 });
  const [debitMode, setDebitMode] = useState('positive');
  const [manualSelections, setManualSelections] = useState({});
  const [result, setResult] = useState(null);
  const [manualSelectionPending, setManualSelectionPending] = useState(false);
  const [beneficiaryNames, setBeneficiaryNames] = useState({});
  const [savedResult, setSavedResult] = useState(null);
  const [withdrawalResult, setWithdrawalResult] = useState(null);
  const [withdrawalSelections, setWithdrawalSelections] = useState({});
  const [overheadOptions, setOverheadOptions] = useState({});
  const [overheadHasMore, setOverheadHasMore] = useState({});
  const [selectedOverheads, setSelectedOverheads] = useState({});
  const [loadingOverheads, setLoadingOverheads] = useState({});
  const [creatingWithdrawalRows, setCreatingWithdrawalRows] = useState({});
  const [withdrawalSaveResult, setWithdrawalSaveResult] = useState(null);
  const [error, setError] = useState('');
  const [loadingFile, setLoadingFile] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [saving, setSaving] = useState(false);

  const resetWithdrawalReconciliation = () => {
    setWithdrawalResult(null);
    setWithdrawalSelections({});
    setOverheadOptions({});
    setOverheadHasMore({});
    setSelectedOverheads({});
    setLoadingOverheads({});
    setCreatingWithdrawalRows({});
    setWithdrawalSaveResult(null);
  };

  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setError('');
    setResult(null);
    setManualSelections({});
    setManualSelectionPending(false);
    setBeneficiaryNames({});
    setSavedResult(null);
    resetWithdrawalReconciliation();

    if (file.size > MAX_FILE_BYTES) {
      setError('Ukuran file maksimal 10 MB.');
      event.target.value = '';
      return;
    }

    setLoadingFile(true);
    try {
      const extension = file.name.split('.').pop()?.toLowerCase();
      let rawRows;
      if (extension === 'csv') {
        rawRows = parseMutationCsv(await file.text());
      } else if (extension === 'pdf') {
        rawRows = await parseMutationPdf(file);
      } else if (extension === 'xlsx') {
        const { default: readXlsxFile } = await import('read-excel-file/browser');
        rawRows = await readXlsxFile(file, { sheet: 1 });
      } else {
        throw new Error('Gunakan file rekening koran berformat PDF, CSV, atau Excel (.xlsx).');
      }

      const nonEmptyRows = rawRows.filter((row) => row.some((value) => cellToText(value)));
      if (nonEmptyRows.length < 2) {
        throw new Error('File harus memiliki baris header dan setidaknya satu baris mutasi.');
      }
      if (nonEmptyRows.length - 1 > MAX_DATA_ROWS) {
        throw new Error(`Maksimal ${MAX_DATA_ROWS} baris mutasi per file.`);
      }

      const headers = nonEmptyRows[0].map((value, index) => cellToText(value) || `Kolom ${index + 1}`);
      setStatement({
        fileName: file.name,
        headers,
        dataRows: nonEmptyRows.slice(1)
      });
      setMapping(detectMutationColumns(headers));
    } catch (fileError) {
      setStatement(null);
      setError(fileError.message || 'File rekening koran tidak dapat dibaca.');
    } finally {
      setLoadingFile(false);
      event.target.value = '';
    }
  };

  const updateMapping = (key, value) => {
    setMapping((current) => ({ ...current, [key]: value }));
    setResult(null);
    setManualSelections({});
    setManualSelectionPending(false);
    setSavedResult(null);
    resetWithdrawalReconciliation();
  };

  const handleReconcile = async (event, applyManual = false) => {
    event?.preventDefault();
    if (!statement || mapping.description < 0 || mapping.amount < 0) {
      setError('Pilih file, kolom keterangan, dan kolom nominal debit.');
      return;
    }

    setError('');
    setSubmitting(true);
    resetWithdrawalReconciliation();
    try {
      const rows = statement.dataRows.map((row, index) => ({
        rowNumber: index + 2,
        date: mapping.date >= 0 ? cellToText(row[mapping.date]) : '',
        description: cellToText(row[mapping.description]),
        reference: mapping.reference >= 0 ? cellToText(row[mapping.reference]) : '',
        direction: mapping.direction >= 0 ? cellToText(row[mapping.direction]) : '',
        amount: row[mapping.amount] ?? ''
      }));
      const selectionsToSubmit = Object.fromEntries(
        Object.entries(manualSelections).filter(([, keys]) => Array.isArray(keys) && keys.length > 0)
      );
      const [purchaseResponse, withdrawalResponse] = await Promise.all([
        api.reconcilePurchaseMutations({
          rows,
          debitMode,
          manualSelections: applyManual ? selectionsToSubmit : {}
        }),
        api.reconcileCashWithdrawals({ rows, debitMode })
      ]);
      setResult(purchaseResponse.data);
      setWithdrawalResult(withdrawalResponse.data);
      setManualSelections(applyManual ? selectionsToSubmit : {});
      setManualSelectionPending(false);
      setBeneficiaryNames({});
      setSavedResult(null);
      setWithdrawalSelections({});
      setOverheadOptions({});
      setOverheadHasMore({});
      setSelectedOverheads({});
      setWithdrawalSaveResult(null);
    } catch (requestError) {
      setError(requestError.message || 'Rekonsiliasi gagal dijalankan.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveResults = async () => {
    if (!result || manualSelectionPending) return;
    const purchaseRows = result.rows
      .filter((row) => row.status === 'matched' || row.status === 'manual_matched')
      .map((row) => {
        const selected = row.purchases || (row.purchase ? [row.purchase] : []);
        return {
          rowNumber: row.rowNumber,
          date: row.date,
          description: row.description,
          reference: row.reference,
          amount: row.amount,
          candidateKeys: selected.map((purchase) => purchase.key),
          matchType: row.status === 'manual_matched' ? 'manual' : 'automatic',
          splitTransferMatch: Boolean(row.split_transfer_match),
          beneficiaryName: beneficiaryNames[row.rowNumber] ?? row.beneficiary_suggestion ?? ''
        };
      })
      .filter((row) => row.candidateKeys.length > 0);
    const withdrawalRows = (withdrawalResult?.rows || [])
      .filter((row) => withdrawalSelections[row.rowNumber])
      .map((row) => ({
        rowNumber: row.rowNumber,
        date: row.date,
        description: row.description,
        reference: row.reference,
        amount: row.amount,
        cashTransactionId: withdrawalSelections[row.rowNumber],
        allocationKeys: selectedOverheads[row.rowNumber] || []
      }));
    if (purchaseRows.length === 0 && withdrawalRows.length === 0) {
      setError('Pilih transaksi transfer atau tarik tunai yang cocok sebelum menyimpan.');
      return;
    }

    setError('');
    setSaving(true);
    try {
      const operations = [];
      if (purchaseRows.length) {
        operations.push({
          type: 'purchase',
          request: api.savePurchaseReconciliations({ rows: purchaseRows })
        });
      }
      if (withdrawalRows.length) {
        operations.push({
          type: 'withdrawal',
          request: api.saveCashWithdrawalReconciliations({ rows: withdrawalRows })
        });
      }
      const responses = await Promise.allSettled(operations.map((operation) => operation.request));
      const failures = [];
      responses.forEach((response, index) => {
        if (response.status === 'fulfilled') {
          if (operations[index].type === 'purchase') setSavedResult(response.value.data);
          if (operations[index].type === 'withdrawal') setWithdrawalSaveResult(response.value.data);
        } else {
          failures.push(response.reason?.message || `Penyimpanan ${operations[index].type} gagal.`);
        }
      });
      if (failures.length) {
        const partialSave = responses.some((response) => response.status === 'fulfilled');
        setError(`${failures.join(' ')}${partialSave ? ' Sebagian hasil sudah tersimpan; periksa status dan jalankan ulang untuk sisanya.' : ''}`);
      }
    } catch (requestError) {
      setError(requestError.message || 'Sebagian hasil rekonsiliasi gagal disimpan. Periksa kembali status penyimpanan.');
    } finally {
      setSaving(false);
    }
  };

  const handleWithdrawalSelection = async (rowNumber, candidateId) => {
    setWithdrawalSaveResult(null);
    setError('');
    setWithdrawalSelections((current) => ({ ...current, [rowNumber]: candidateId }));
    setOverheadOptions((current) => ({ ...current, [rowNumber]: [] }));
    setOverheadHasMore((current) => ({ ...current, [rowNumber]: false }));
    setSelectedOverheads((current) => ({ ...current, [rowNumber]: [] }));
    if (!candidateId) return;

    setLoadingOverheads((current) => ({ ...current, [rowNumber]: true }));
    try {
      const response = await api.getCashWithdrawalOverheads(candidateId);
      setOverheadOptions((current) => ({ ...current, [rowNumber]: response.data.options }));
      setOverheadHasMore((current) => ({ ...current, [rowNumber]: response.data.has_more }));
      setSelectedOverheads((current) => ({
        ...current,
        [rowNumber]: response.data.selected_keys
      }));
    } catch (requestError) {
      setError(requestError.message || 'Daftar penggunaan dana tunai gagal dimuat.');
    } finally {
      setLoadingOverheads((current) => ({ ...current, [rowNumber]: false }));
    }
  };

  const handleCreateWithdrawalFromStatement = async (row) => {
    setError('');
    setWithdrawalSaveResult(null);
    setCreatingWithdrawalRows((current) => ({ ...current, [row.rowNumber]: true }));
    try {
      const response = await api.createCashWithdrawalFromStatement({
        row: {
          rowNumber: row.rowNumber,
          date: row.date,
          description: row.description,
          reference: row.reference,
          amount: row.amount
        }
      });
      const candidate = response?.data;
      if (!candidate?.id) {
        throw new Error('Transaksi tarik tunai hasil pemetaan tidak valid.');
      }
      setWithdrawalResult((current) => {
        if (!current) return current;
        const rows = current.rows.map((item) => item.rowNumber === row.rowNumber
          ? {
            ...item,
            candidates: [
              candidate,
              ...item.candidates.filter((option) => option.id !== candidate.id)
            ]
          }
          : item
        );
        return {
          ...current,
          rows,
          summary: {
            ...current.summary,
            rows_with_withdrawal_candidates: rows.filter((item) => item.candidates.length > 0).length
          }
        };
      });
      await handleWithdrawalSelection(row.rowNumber, candidate.id);
    } catch (requestError) {
      setError(requestError.message || 'Mutasi gagal ditandai sebagai tarik tunai.');
    } finally {
      setCreatingWithdrawalRows((current) => ({ ...current, [row.rowNumber]: false }));
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-3 sm:p-6">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="purchase-reconciliation-title"
        className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-7">
          <div>
            <h2 id="purchase-reconciliation-title" className="flex items-center gap-2 text-lg font-black text-slate-900">
              <FileSearch className="h-5 w-5 text-indigo-600" />
              Rekonsiliasi Mutasi Bank
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Cocokkan transfer pembelian/overhead dan tarik tunai pada daftar mutasi yang sama. Penggunaan dana tarik
              tunai dapat ditautkan ke belanja supplier tunai atau overhead.
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Tutup">
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto p-5 sm:p-7">
          <div className="rounded-xl border border-blue-100 bg-blue-50 p-4 text-xs leading-relaxed text-blue-900">
            Pencocokan otomatis memeriksa nama supplier, referensi/no. nota, dan nominal. Rincian barang dari transaksi
            ditampilkan untuk diperiksa; mutasi rekening tidak memuat rincian barang sehingga kecocokan item perlu diverifikasi.
            Kandidat ganda dan selisih nominal tidak dipasangkan otomatis. Gunakan pilihan manual bila transaksi yang benar
            sudah tercatat tetapi tidak terdeteksi otomatis. Persentase tidak cocok dihitung dari baris debit.
          </div>

          <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-slate-300 p-4 hover:border-indigo-400 hover:bg-indigo-50/40">
            <span className="rounded-lg bg-indigo-100 p-2.5 text-indigo-700">
              {loadingFile ? <LoaderCircle className="h-5 w-5 animate-spin" /> : <Upload className="h-5 w-5" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold text-slate-800">
                {loadingFile ? 'Membaca file...' : statement?.fileName || 'Pilih rekening koran'}
              </span>
              <span className="mt-0.5 block text-xs text-slate-500">
                PDF teks, CSV, atau Excel .xlsx · maksimal 10 MB dan 2.000 baris
              </span>
            </span>
            <input
              type="file"
              accept=".pdf,.csv,.xlsx,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={handleFile}
              disabled={loadingFile || submitting}
              className="sr-only"
            />
          </label>

          {statement && (
            <form onSubmit={handleReconcile} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <ColumnSelect
                  label="Tanggal"
                  headers={statement.headers}
                  value={mapping.date}
                  onChange={(value) => updateMapping('date', value)}
                  allowNone
                />
                <ColumnSelect
                  label="Keterangan / nama"
                  headers={statement.headers}
                  value={mapping.description}
                  onChange={(value) => updateMapping('description', value)}
                  required
                />
                <ColumnSelect
                  label="Referensi"
                  headers={statement.headers}
                  value={mapping.reference}
                  onChange={(value) => updateMapping('reference', value)}
                  allowNone
                />
                <ColumnSelect
                  label="Nominal debit"
                  headers={statement.headers}
                  value={mapping.amount}
                  onChange={(value) => updateMapping('amount', value)}
                  required
                />
                <ColumnSelect
                  label="Kolom debit/kredit (opsional)"
                  headers={statement.headers}
                  value={mapping.direction}
                  onChange={(value) => updateMapping('direction', value)}
                  allowNone
                />
              </div>

              <label className="block max-w-md text-xs font-bold text-slate-700">
                Format nominal pada kolom terpilih
                <select
                  value={debitMode}
                  onChange={(event) => {
                    setDebitMode(event.target.value);
                    setResult(null);
                    setManualSelections({});
                    setManualSelectionPending(false);
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2.5 font-normal"
                >
                  <option value="positive">Debit bernilai positif (kredit/blank dilewati)</option>
                  <option value="negative">Debit bernilai negatif (kredit/blank dilewati)</option>
                </select>
              </label>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <p className="text-xs text-slate-500">
                  {statement.dataRows.length.toLocaleString('id-ID')} baris data dimuat. Kolom bertanda * wajib dipilih.
                </p>
                <button
                  type="submit"
                  disabled={submitting || loadingFile}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting && <LoaderCircle className="h-4 w-4 animate-spin" />}
                  {submitting ? 'Mencocokkan...' : 'Jalankan rekonsiliasi'}
                </button>
              </div>
            </form>
          )}

          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
              {error}
            </div>
          )}
          {result && (
            <section aria-live="polite" className="space-y-4 border-t border-slate-200 pt-5">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-emerald-800">Cocok otomatis</p>
                  <p className="mt-1 text-2xl font-black text-emerald-700">{result.summary.matched_rows}</p>
                </div>
                <div className="rounded-xl border border-blue-200 bg-blue-50 p-4">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-blue-800">Dipilih manual</p>
                  <p className="mt-1 text-2xl font-black text-blue-700">{result.summary.manual_matched_rows || 0}</p>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-amber-800">Tidak cocok / perlu cek</p>
                  <p className="mt-1 text-2xl font-black text-amber-700">{result.summary.unmatched_rows}</p>
                </div>
                <div className="rounded-xl border border-red-200 bg-red-50 p-4">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-red-800">Persentase tidak cocok</p>
                  <p className="mt-1 text-2xl font-black text-red-700">{result.summary.mismatch_percentage}%</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-600">Debit dianalisis</p>
                  <p className="mt-1 text-2xl font-black text-slate-800">{result.summary.debit_rows}</p>
                  <details className="mt-1 text-[10px] text-slate-600">
                    <summary className="cursor-pointer">
                      {result.summary.excluded_rows} kredit/kosong dilewati
                    </summary>
                    <div className="mt-2 max-h-40 space-y-2 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">
                      {(result.excluded_rows_details || []).length ? (
                        result.excluded_rows_details.map((row) => (
                          <div key={row.rowNumber} className="border-b border-slate-100 pb-2 last:border-0 last:pb-0">
                            <p className="font-bold text-slate-700">Baris {row.rowNumber} · {row.date || '-'}</p>
                            <p className="mt-0.5 break-words">{row.description || '(tanpa keterangan)'}</p>
                            {row.reference && <p className="mt-0.5">Ref: {row.reference}</p>}
                            <p>{row.amount === null ? 'Nominal: -' : `Nominal: ${formatRupiah(row.amount)}`}
                              {row.direction ? ` · ${row.direction}` : ''}</p>
                            <p className="text-amber-700">{row.reason}</p>
                          </div>
                        ))
                      ) : (
                        <p>Rincian baris yang dilewati tidak tersedia.</p>
                      )}
                    </div>
                  </details>
                  <details className="mt-1 text-[10px] text-slate-600">
                    <summary className="cursor-pointer">
                      {result.summary.cash_withdrawal_rows || 0} tarik tunai terdeteksi
                    </summary>
                    <div className="mt-2 max-h-40 space-y-2 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">
                      {result.rows.filter((row) => row.status === 'cash_withdrawal').length ? (
                        result.rows.filter((row) => row.status === 'cash_withdrawal').map((row) => (
                          <div key={row.rowNumber} className="border-b border-slate-100 pb-2 last:border-0 last:pb-0">
                            <p className="font-bold text-slate-700">Baris {row.rowNumber} · {row.date || '-'}</p>
                            <p className="mt-0.5 break-words">{row.description || '(tanpa keterangan)'}</p>
                            {row.reference && <p className="mt-0.5">Ref: {row.reference}</p>}
                            <p>Nominal: {row.amount === null ? '-' : formatRupiah(row.amount)}</p>
                          </div>
                        ))
                      ) : (
                        <p>Tidak ada mutasi tarik tunai terdeteksi.</p>
                      )}
                    </div>
                  </details>
                </div>
              </div>

              {manualSelectionPending && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4">
                  <p className="text-xs text-blue-900">
                    Pilihan manual belum diterapkan. Periksa kembali transaksi dan nominal sebelum melanjutkan.
                  </p>
                  <button
                    type="button"
                    onClick={(event) => handleReconcile(event, true)}
                    disabled={submitting}
                    className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
                  >
                    {submitting && <LoaderCircle className="h-4 w-4 animate-spin" />}
                    Terapkan pilihan manual
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                <div className="text-xs text-emerald-900">
                  <p className="font-bold">Simpan hasil rekonsiliasi</p>
                  <p className="mt-1">
                    {result.rows.filter((row) => row.status === 'matched' || row.status === 'manual_matched').length} transfer belanja/overhead cocok
                    · {Object.values(withdrawalSelections).filter(Boolean).length} tarik tunai dipilih.
                    {result.summary.already_reconciled_rows > 0 &&
                      ` ${result.summary.already_reconciled_rows} baris sudah tersimpan sebelumnya.`}
                    {' '}Penyimpanan dilakukan bersama untuk semua pilihan di tabel.
                  </p>
                  {savedResult && (
                    <p role="status" className="mt-1 font-semibold">
                      Tersimpan: {savedResult.saved_count} baris; alias supplier {savedResult.alias_saved_count} disimpan,
                      {` ${savedResult.alias_conflict_count} konflik, ${savedResult.alias_skipped_count} dilewati.`}
                    </p>
                  )}
                  {withdrawalSaveResult && (
                    <p role="status" className="mt-1 font-semibold">
                      Tarik tunai tersimpan: {withdrawalSaveResult.saved_count} mutasi; {withdrawalSaveResult.allocation_count} penggunaan dana
                      dialokasikan {formatRupiah(withdrawalSaveResult.allocated_amount)}; sisa dana {formatRupiah(withdrawalSaveResult.remaining_amount)}.
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleSaveResults}
                  disabled={
                    saving ||
                    submitting ||
                    manualSelectionPending ||
                    Object.values(loadingOverheads).some(Boolean) ||
                    (!result.rows.some((row) => row.status === 'matched' || row.status === 'manual_matched') &&
                      !Object.values(withdrawalSelections).some(Boolean))
                  }
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {saving && <LoaderCircle className="h-4 w-4 animate-spin" />}
                  {saving ? 'Menyimpan...' : 'Simpan pilihan rekonsiliasi'}
                </button>
              </div>

              <div className="overflow-hidden rounded-xl border border-slate-200">
                <div className="max-h-[22rem] overflow-auto">
                  <table className="w-full min-w-[760px] text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-3 py-3">Baris / tanggal</th>
                        <th className="px-3 py-3">Mutasi rekening</th>
                        <th className="px-3 py-3 text-right">Nominal debit</th>
                        <th className="px-3 py-3">Hasil rekonsiliasi</th>
                        <th className="px-3 py-3">Transfer / tarik tunai Baraja Store</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {result.rows.map((row, index) => {
                        const selectedKeys = manualSelections[row.rowNumber] ??
                          row.purchases?.map((purchase) => purchase.key) ??
                          (row.purchase ? [row.purchase.key] : []);
                        const selectedManualCandidates = row.manual_candidates?.filter(
                          (option) => selectedKeys.includes(option.key)
                        ) || [];
                        const displayedManualCandidates = row.purchases || selectedManualCandidates;
                        const candidate = row.purchase || displayedManualCandidates[0] || row.candidates?.[0];
                        const isMatchedOverheadTransfer = Boolean(
                          row.purchase?.key?.startsWith('overhead-transfer:') ||
                          row.purchase?.key?.startsWith('overhead-payment-transfer:')
                        );
                        const canManuallySelect = row.status !== 'already_reconciled' &&
                          row.manual_candidates?.length > 0 &&
                          (row.status !== 'matched' || isMatchedOverheadTransfer);
                        const manualPurchaseTotal = row.manual_purchase_total ??
                          selectedManualCandidates.reduce((total, option) => total + option.amount, 0);
                        const manualAmountDifference = row.manual_amount_difference ??
                          (selectedManualCandidates.length > 0 ? row.amount - manualPurchaseTotal : null);
                        const isCashWithdrawalRow = row.status === 'cash_withdrawal';
                        const withdrawalRow = withdrawalResult?.rows.find(
                          (item) => item.rowNumber === row.rowNumber
                        );
                        const selectedWithdrawal = withdrawalRow?.candidates.find(
                          (item) => item.id === withdrawalSelections[row.rowNumber]
                        );
                        const cashUseOptions = overheadOptions[row.rowNumber] || [];
                        const selectedCashUseKeys = selectedOverheads[row.rowNumber] || [];
                        const allocatedCashUse = cashUseOptions.reduce(
                          (total, option) => total + (
                            selectedCashUseKeys.includes(option.key) ? option.amount : 0
                          ),
                          0
                        );
                        return (
                          <Fragment key={`${row.rowNumber}-${index}`}>
                          <tr className="align-top">
                            <td className="whitespace-nowrap px-3 py-3 text-slate-500">
                              <span className="block font-bold text-slate-700">Baris {row.rowNumber}</span>
                              {row.date || '-'}
                            </td>
                            <td className="max-w-xs px-3 py-3">
                              <p className="font-semibold text-slate-800">{row.description || '(tanpa keterangan)'}</p>
                              {row.reference && <p className="mt-1 text-[10px] text-slate-500">Ref: {row.reference}</p>}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-right font-bold text-slate-800">
                              {row.amount === null ? '-' : formatRupiah(row.amount)}
                            </td>
                            <td className="px-3 py-3">
                              <span className={`inline-block rounded-full px-2 py-1 text-[10px] font-bold ${statusStyles[row.status] || statusStyles.unmatched}`}>
                                {statusLabels[row.status] || row.status}
                              </span>
                              <p className="mt-1 max-w-xs text-[10px] leading-relaxed text-slate-500">{row.reason}</p>
                            </td>
                            <td className="px-3 py-3">
                              {isCashWithdrawalRow ? (
                                <div className="space-y-2">
                                  <p className="text-[10px] font-semibold text-violet-800">
                                    Keterangan menyebut tarik tunai. Pindahkan saldo dari bank ke kas.
                                  </p>
                                  {withdrawalRow?.candidates.length > 0 && (
                                    <label className="block text-[10px] font-bold text-slate-700">
                                      Transaksi Bank → Kas yang sudah dicatat
                                      <select
                                        value={withdrawalSelections[row.rowNumber] || ''}
                                        onChange={(event) => handleWithdrawalSelection(
                                          row.rowNumber,
                                          event.target.value
                                        )}
                                        className="mt-1 w-full rounded-md border border-slate-200 bg-white p-2 text-xs font-normal"
                                      >
                                        <option value="">Pilih transaksi tarik tunai</option>
                                        {withdrawalRow.candidates.map((item) => (
                                          <option key={item.id} value={item.id}>
                                            {item.transaction_number} · {formatCandidateDate(item.date)} · {formatRupiah(item.amount)}
                                            {item.saved ? ' · sudah disimpan' : ''}
                                          </option>
                                        ))}
                                      </select>
                                    </label>
                                  )}
                                  {withdrawalRow && (
                                    <button
                                      type="button"
                                      onClick={() => handleCreateWithdrawalFromStatement(withdrawalRow)}
                                      disabled={creatingWithdrawalRows[row.rowNumber] || !withdrawalRow.date}
                                      className="rounded-md border border-violet-200 bg-violet-50 px-2.5 py-1.5 text-[10px] font-bold text-violet-900 hover:bg-violet-100 disabled:opacity-50"
                                    >
                                      {creatingWithdrawalRows[row.rowNumber]
                                        ? 'Mencatat transfer Bank → Kas...'
                                        : 'Catat sebagai tarik tunai Bank → Kas'}
                                    </button>
                                  )}
                                  {!withdrawalRow?.candidates.length && !withdrawalRow && (
                                    <p className="text-[10px] text-slate-500">
                                      Baris ini tidak dapat diproses sebagai mutasi debit tarik tunai.
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <>
                              {candidate ? (
                                <>
                                  <p className="font-semibold text-slate-800">
                                    {candidate.title || candidate.supplier_name || 'Supplier'}
                                  </p>
                                  <p className="text-[10px] text-slate-500">
                                    {candidate.purchase_number || candidate.category || ''} · {candidate.type}
                                  </p>
                                  {candidate.marketlist_number && (
                                    <p className="text-[10px] font-semibold text-indigo-700">
                                      Marketlist {candidate.marketlist_number}
                                      {candidate.marketlist_date
                                        ? ` · ${formatCandidateDate(candidate.marketlist_date)}`
                                        : ''}
                                    </p>
                                  )}
                                  {!candidate.title && candidate.invoice_reference && (
                                    <p className="text-[10px] text-slate-500">No. ref supplier: {candidate.invoice_reference}</p>
                                  )}
                                  <p className="mt-1 text-[10px] font-bold text-slate-700">{formatRupiah(candidate.amount)}</p>
                                  {!candidate.title && <div className="mt-1 space-y-0.5 text-[10px] text-slate-600">
                                    <p>Nama supplier: {candidate.checks?.supplier_name ? 'cocok' : 'tidak terdeteksi'}</p>
                                    {candidate.checks?.supplier_alias && (
                                      <p>Nama penerima transfer: cocok dengan alias tersimpan</p>
                                    )}
                                    <p>No. ref supplier: {candidate.checks?.supplier_reference ? 'cocok' : 'tidak terdeteksi'}</p>
                                    <p>Nominal mutasi: {
                                      row.status === 'manual_matched'
                                        ? manualAmountDifference === 0 ? 'cocok' : 'berbeda'
                                        : row.split_transfer_match
                                          ? 'cocok (total transfer ke PO)'
                                          : row.combination_match
                                          ? 'cocok (total gabungan)'
                                          : candidate.checks?.amount ? 'cocok' : 'berbeda'
                                    }</p>
                                  </div>}
                                  {row.split_transfer_match && (
                                    <p className="mt-1 text-[10px] font-bold text-emerald-700">
                                      Total {row.split_transfer_count || 'beberapa'} transfer: {formatRupiah(row.split_transfer_total)}
                                    </p>
                                  )}
                                  {candidate.purchase_total !== candidate.amount && (
                                    <p className="text-[10px] text-slate-500">
                                      Total transaksi pembelian: {formatRupiah(candidate.purchase_total)}
                                    </p>
                                  )}
                                  {row.status !== 'manual_matched' &&
                                    !row.split_transfer_match &&
                                    selectedManualCandidates.length === 0 &&
                                    candidate.amount_difference !== undefined && (
                                    <p className="text-[10px] text-amber-700">
                                      Selisih {candidate.amount_difference > 0 ? '+' : ''}{formatRupiah(candidate.amount_difference)}
                                    </p>
                                  )}
                                  {candidate.items?.length > 0 && (
                                    <div className="mt-2 border-t border-slate-100 pt-2">
                                      <p className="mb-1 text-[10px] font-bold text-slate-700">Item dalam pembelian (periksa manual)</p>
                                      <ul className="space-y-1">
                                        {candidate.items.map((item, itemIndex) => (
                                          <li key={`${item.name}-${itemIndex}`} className="text-[10px] text-slate-600">
                                            {item.name || 'Item tanpa nama'} · {item.quantity} {item.unit} × {formatRupiah(item.unit_price)} = {formatRupiah(item.subtotal)}
                                          </li>
                                        ))}
                                      </ul>
                                    </div>
                                  )}
                                </>
                              ) : <span className="text-slate-400">-</span>}
                              {(row.status === 'matched' || row.status === 'manual_matched') &&
                                (candidate?.supplier_name || candidate?.purchase_id) && (
                                <label className="mt-2 block text-[10px] font-semibold text-slate-600">
                                  Nama penerima transfer (opsional)
                                  <input
                                    type="text"
                                    maxLength={100}
                                    value={beneficiaryNames[row.rowNumber] ?? row.beneficiary_suggestion ?? ''}
                                    onChange={(event) => {
                                      setSavedResult(null);
                                      setBeneficiaryNames((current) => ({
                                        ...current,
                                        [row.rowNumber]: event.target.value
                                      }));
                                    }}
                                    placeholder="Contoh: Adrian Budianto"
                                    className="mt-1 w-full rounded-md border border-slate-200 px-2 py-1 font-normal"
                                  />
                                </label>
                              )}
                              {row.purchases?.length > 1 && (
                                <div className="mt-2 border-t border-slate-100 pt-2">
                                  {row.combination_match && (
                                    <p className="mb-1 text-[10px] font-bold text-emerald-700">
                                      Total transaksi: {formatRupiah(row.match_total)}
                                    </p>
                                  )}
                                  <p className="mb-1 text-[10px] font-bold text-slate-700">
                                    Transaksi lain yang dipilih
                                  </p>
                                  <ul className="space-y-1">
                                    {row.purchases.slice(1).map((purchase) => (
                                      <li key={purchase.key} className="text-[10px] text-slate-600">
                                        {purchase.title || `${purchase.purchase_number} · ${purchase.supplier_name || 'Supplier'}`} · {formatRupiah(purchase.amount)}
                                        {purchase.marketlist_number && (
                                          <span className="block font-semibold text-indigo-700">
                                            Marketlist {purchase.marketlist_number}
                                            {purchase.marketlist_date
                                              ? ` · ${formatCandidateDate(purchase.marketlist_date)}`
                                              : ''}
                                          </span>
                                        )}
                                        {purchase.items?.length > 0 && (
                                          <ul className="mt-1 space-y-0.5 text-slate-500">
                                            {purchase.items.map((item, itemIndex) => (
                                              <li key={`${purchase.key}-${item.name}-${itemIndex}`}>
                                                {item.name || 'Item tanpa nama'} · {item.quantity} {item.unit} × {formatRupiah(item.unit_price)} = {formatRupiah(item.subtotal)}
                                              </li>
                                            ))}
                                          </ul>
                                        )}
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                              {row.status === 'manual_matched' && (
                                <div className="mt-2 rounded-lg bg-blue-50 p-2 text-[10px] text-blue-900">
                                  <p>Total transaksi dipilih: <strong>{formatRupiah(manualPurchaseTotal)}</strong></p>
                                  <p>Selisih terhadap mutasi: {manualAmountDifference > 0 ? '+' : ''}{formatRupiah(manualAmountDifference)}</p>
                                </div>
                              )}
                              {canManuallySelect && selectedManualCandidates.length > 0 && (
                                <div className="mt-2 rounded-lg bg-blue-50 p-2 text-[10px] text-blue-900">
                                  <p>Total pilihan: <strong>{formatRupiah(manualPurchaseTotal)}</strong></p>
                                  <p>Selisih terhadap mutasi: {manualAmountDifference > 0 ? '+' : ''}{formatRupiah(manualAmountDifference)}</p>
                                </div>
                              )}
                              {canManuallySelect && (
                                <fieldset className="mt-3 rounded-lg border border-slate-200 p-2">
                                  <legend className="px-1 text-[10px] font-bold text-slate-700">
                                    Periksa atau pilih overhead transfer dan transaksi terkait
                                  </legend>
                                  <div className="max-h-40 space-y-1 overflow-y-auto">
                                    {row.manual_candidates.map((option) => (
                                      <label key={option.key} className="flex cursor-pointer items-start gap-2 rounded p-1.5 font-normal hover:bg-slate-50">
                                        <input
                                          type="checkbox"
                                          checked={selectedKeys.includes(option.key)}
                                          onChange={(event) => {
                                            setManualSelectionPending(true);
                                            setManualSelections((current) => {
                                              const next = { ...current };
                                              const currentKeys = next[row.rowNumber] ??
                                                row.purchases?.map((purchase) => purchase.key) ??
                                                (row.purchase ? [row.purchase.key] : []);
                                              next[row.rowNumber] = event.target.checked
                                                ? [...new Set([...currentKeys, option.key])]
                                                : currentKeys.filter((key) => key !== option.key);
                                              return next;
                                            });
                                          }}
                                          className="mt-0.5"
                                        />
                                        <span>
                                          <span className="block font-semibold">
                                            {option.title || `${option.purchase_number || 'Tanpa nomor'} · ${option.supplier_name || 'Supplier'}`}
                                          </span>
                                          <span className="block text-slate-500">
                                            {formatCandidateDate(option.date)} · {formatRupiah(option.amount)} · {option.type}
                                          </span>
                                          {option.marketlist_number && (
                                            <span className="block font-semibold text-indigo-700">
                                              Marketlist {option.marketlist_number}
                                              {option.marketlist_date
                                                ? ` · ${formatCandidateDate(option.marketlist_date)}`
                                                : ''}
                                            </span>
                                          )}
                                          {option.items?.length > 0 && (
                                            <span className="mt-1 block space-y-0.5 text-slate-500">
                                              {option.items.map((item, itemIndex) => (
                                                <span key={`${option.key}-${item.name}-${itemIndex}`} className="block">
                                                  {item.name || 'Item tanpa nama'} · {item.quantity} {item.unit} × {formatRupiah(item.unit_price)} = {formatRupiah(item.subtotal)}
                                                </span>
                                              ))}
                                            </span>
                                          )}
                                        </span>
                                      </label>
                                    ))}
                                  </div>
                                  <span className="mt-1 block text-[10px] font-normal text-slate-500">
                                    Kandidat mencakup transaksi dengan nominal sama atau tanggal berdekatan (±90 hari).
                                  </span>
                                </fieldset>
                              )}
                              {row.candidates?.length > 1 && (
                                <p className="mt-1 text-[10px] text-orange-700">{row.candidates.length} kandidat teratas ditampilkan</p>
                              )}
                                </>
                              )}
                            </td>
                          </tr>
                          {isCashWithdrawalRow && selectedWithdrawal && (
                            <tr>
                              <td colSpan={5} className="border-t-0 bg-violet-50/40 px-4 pb-4">
                                {loadingOverheads[row.rowNumber] ? (
                                  <p className="flex items-center gap-2 text-xs text-slate-500">
                                    <LoaderCircle className="h-4 w-4 animate-spin" /> Memuat belanja dan overhead tunai...
                                  </p>
                                ) : (
                                  <div className="rounded-lg border border-violet-100 bg-white p-3">
                                    <div className="mb-2 flex flex-wrap justify-between gap-2 text-xs">
                                      <p className="font-semibold text-slate-700">
                                        Pemetaan penggunaan dana (maksimal 30 hari setelah penarikan)
                                      </p>
                                      <p className="font-bold text-slate-800">
                                        Dialokasikan {formatRupiah(allocatedCashUse)} · Sisa kas {formatRupiah(selectedWithdrawal.amount - allocatedCashUse)}
                                      </p>
                                    </div>
                                    {cashUseOptions.length === 0 ? (
                                      <p className="rounded bg-slate-50 p-2 text-[10px] text-slate-500">
                                        Belum ada belanja tunai atau overhead tunai yang tersedia dalam rentang tanggal ini.
                                      </p>
                                    ) : (
                                      <div className="max-h-48 space-y-1 overflow-y-auto">
                                        {cashUseOptions.map((option) => {
                                          const checked = selectedCashUseKeys.includes(option.key);
                                          const overBudget = !checked &&
                                            allocatedCashUse + option.amount > selectedWithdrawal.amount;
                                          return (
                                            <label
                                              key={option.key}
                                              className={`flex items-start gap-2 rounded p-2 text-xs ${overBudget ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:bg-slate-50'}`}
                                            >
                                              <input
                                                type="checkbox"
                                                checked={checked}
                                                disabled={overBudget}
                                                onChange={(event) => {
                                                  const nextKeys = event.target.checked
                                                    ? [...selectedCashUseKeys, option.key]
                                                    : selectedCashUseKeys.filter((key) => key !== option.key);
                                                  setWithdrawalSaveResult(null);
                                                  setSelectedOverheads((current) => ({
                                                    ...current,
                                                    [row.rowNumber]: nextKeys
                                                  }));
                                                }}
                                                className="mt-0.5"
                                              />
                                              <span className="min-w-0 flex-1">
                                                <span className="block font-semibold text-slate-800">
                                                  {option.title} {option.category ? `· ${option.category}` : ''}
                                                </span>
                                                <span className="block text-[10px] text-slate-500">
                                                  {formatCandidateDate(option.date)} · {formatRupiah(option.amount)}
                                                  {option.source_type === 'overhead_payment' ? ' · pembayaran hutang overhead' : ''}
                                                </span>
                                              </span>
                                            </label>
                                          );
                                        })}
                                      </div>
                                    )}
                                    {overheadHasMore[row.rowNumber] && (
                                      <p className="mt-1 text-[10px] text-amber-700">
                                        Ada lebih dari 500 overhead dalam rentang tanggal; daftar menampilkan 500 data pertama.
                                      </p>
                                    )}
                                  </div>
                                )}
                              </td>
                            </tr>
                          )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}
        </div>
      </section>
    </div>
  );
}
