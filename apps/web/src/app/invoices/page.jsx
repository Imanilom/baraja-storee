'use client';

import { Fragment, useState, useEffect } from 'react';
import Navbar from '../../components/Navbar';
import { api, getStoredUser } from '../../lib/api';
import { Receipt, FileDown, Plus, CheckCircle, ShieldCheck, ExternalLink, Pencil, Save, X, RotateCcw, CalendarDays } from 'lucide-react';

const toLocalDateInput = (date) => {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
};

const formatAmount = (value) => `Rp ${(Number(value) || 0).toLocaleString('id-ID')}`;

const getWeekRangeForDate = (value) => {
  const start = new Date(`${value}T12:00:00`);
  start.setDate(start.getDate() - ((start.getDay() + 1) % 7));
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  return { startDate: toLocalDateInput(start), endDate: toLocalDateInput(end) };
};

const getCurrentWeekRange = () => getWeekRangeForDate(toLocalDateInput(new Date()));

const getMonthRange = (value) => {
  const [year, month] = value.split('-').map(Number);
  if (!year || !month) return { startDate: '', endDate: '' };
  return {
    startDate: `${year}-${String(month).padStart(2, '0')}-01`,
    endDate: toLocalDateInput(new Date(year, month, 0))
  };
};

const shiftDateInput = (value, days) => {
  const date = new Date(`${value}T00:00:00`);
  date.setDate(date.getDate() + days);
  return toLocalDateInput(date);
};

const isValidInvoiceDateRangeOrder = (startDate, endDate) =>
  Boolean(startDate && endDate && startDate <= endDate);

const isValidInvoiceDateRange = (startDate, endDate) => {
  if (!startDate || !endDate) return false;
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  const daysBetween = (
    end.getTime() - start.getTime()
  ) / 86400000;
  return daysBetween === 6 && start.getUTCDay() === 6 && end.getUTCDay() === 5;
};

export default function InvoicesPage() {
  const [invoices, setInvoices] = useState([]);
  const [currentUser, setCurrentUser] = useState(null);
  const [approvedMarketlists, setApprovedMarketlists] = useState([]);
  const [selectedMlId, setSelectedMlId] = useState('');
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [editingInvoiceId, setEditingInvoiceId] = useState(null);
  const [invoiceItemDraft, setInvoiceItemDraft] = useState([]);
  const [savingInvoice, setSavingInvoice] = useState(false);
  const [invoiceEditError, setInvoiceEditError] = useState('');
  const [refreshingInvoiceId, setRefreshingInvoiceId] = useState(null);
  const [regeneratingAll, setRegeneratingAll] = useState(false);
  const [invoiceDateRange, setInvoiceDateRange] = useState(getCurrentWeekRange);
  const [weeklySummary, setWeeklySummary] = useState(null);
  const [weeklySummaryLoading, setWeeklySummaryLoading] = useState(false);
  const [weeklySummaryError, setWeeklySummaryError] = useState('');
  const [weeklyCreditAmount, setWeeklyCreditAmount] = useState('');
  const [weeklyCreditReference, setWeeklyCreditReference] = useState('');
  const [invoiceCreditDrafts, setInvoiceCreditDrafts] = useState({});
  const [recordingWeeklyCredit, setRecordingWeeklyCredit] = useState(false);
  const [invoicePeriod, setInvoicePeriod] = useState('weekly');
  const [exportingInvoicePdf, setExportingInvoicePdf] = useState(false);
  const [exportingInvoiceExcel, setExportingInvoiceExcel] = useState(false);
  const canManageCredit = ['admin', 'accounting', 'management'].includes(
    String(currentUser?.role || '').toLowerCase()
  );
  const draftedInvoiceCreditAmount = Object.values(invoiceCreditDrafts).reduce(
    (total, amount) => total + (Number(amount) || 0),
    0
  );

  const fetchInvoices = async () => {
    setLoading(true);
    try {
      const [invRes, mlRes] = await Promise.all([
        api.getInvoices().catch(() => ({ data: { items: [] } })),
        api.getMarketlists('?status=approved,partial_rejection,received,partially_received,in_progress,completed&all=true').catch(() => ({ data: { items: [] } }))
      ]);

      if (invRes?.data?.items) setInvoices(invRes.data.items);
      if (mlRes?.data?.items) setApprovedMarketlists(mlRes.data.items);
      const marketlistId = new URLSearchParams(window.location.search).get('marketlistId');
      if (marketlistId) setSelectedMlId(marketlistId);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleRefreshInvoicePrices = async (invoiceId) => {
    setRefreshingInvoiceId(invoiceId);
    try {
      await api.refreshInvoicePrices(invoiceId);
      if (editingInvoiceId === invoiceId) handleCancelInvoiceEdit();
      await fetchInvoices();
      alert('Harga invoice diperbarui dari rekap belanja, master item, atau harga marketlist.');
    } catch (error) {
      alert(error.message || 'Gagal memperbarui harga invoice.');
    } finally {
      setRefreshingInvoiceId(null);
    }
  };

  useEffect(() => {
    setCurrentUser(getStoredUser());
    fetchInvoices();
  }, []);

  useEffect(() => {
    const { startDate, endDate } = invoiceDateRange;
    if (invoicePeriod !== 'weekly') {
      setWeeklySummary(null);
      setWeeklySummaryError('');
      setWeeklySummaryLoading(false);
      return undefined;
    }

    if (!isValidInvoiceDateRange(startDate, endDate)) {
      setWeeklySummary(null);
      setWeeklySummaryError(
        startDate && endDate
          ? 'Rentang tanggal harus dimulai hari Sabtu dan berakhir hari Jumat.'
          : ''
      );
      setWeeklySummaryLoading(false);
      return undefined;
    }

    let active = true;
    setWeeklySummaryLoading(true);
    setWeeklySummaryError('');
    setInvoiceCreditDrafts({});
    api.getWeeklyInvoiceSummary(startDate, endDate)
      .then((result) => {
        if (active) setWeeklySummary(result.data);
      })
      .catch((error) => {
        if (active) {
          setWeeklySummary(null);
          setWeeklySummaryError(error.message || 'Gagal mengambil total invoice.');
        }
      })
      .finally(() => {
        if (active) setWeeklySummaryLoading(false);
      });

    return () => {
      active = false;
    };
  }, [invoiceDateRange, invoicePeriod]);

  const handleGenerate = async (e) => {
    e.preventDefault();
    if (!selectedMlId) return;

    setGenerating(true);
    try {
      const res = await api.generateInvoice(selectedMlId);
      alert(`Invoice berhasil digenerate! (${res.data?.length || 1} supplier invoice)`);
      setSelectedMlId('');
      fetchInvoices();
    } catch (err) {
      alert(err.message || 'Gagal generate invoice');
    } finally {
      setGenerating(false);
    }
  };

  const handleRegenerateAll = async () => {
    setRegeneratingAll(true);
    try {
      const result = await api.regenerateAllInvoices();
      await fetchInvoices();
      alert(`Invoice diperbarui untuk ditinjau. ${result.data?.length || 0} dokumen diproses.`);
    } catch (error) {
      alert(error.message || 'Gagal memperbarui semua invoice.');
    } finally {
      setRegeneratingAll(false);
    }
  };

  const handleDownloadPdf = (id) => {
    const url = api.getInvoicePdfUrl(id);
    window.open(url, '_blank');
  };

  const handleDownloadInvoicePdf = async () => {
    const { startDate, endDate } = invoiceDateRange;
    if (!isValidInvoiceDateRangeOrder(startDate, endDate)) {
      alert('Pilih rentang tanggal invoice yang valid.');
      return;
    }

    const invoiceCreditAllocations = Object.entries(invoiceCreditDrafts)
      .filter(([, amount]) => Number(amount) > 0)
      .map(([invoice_id, amount]) => ({ invoice_id, amount: Number(amount) }));
    const selectedCreditAmount = invoiceCreditAllocations.reduce(
      (total, allocation) => total + allocation.amount,
      0
    );
    if (Object.keys(invoiceCreditDrafts).length !== invoiceCreditAllocations.length) {
      alert('Isi nominal potongan untuk setiap invoice yang dipilih.');
      return;
    }
    if (invoiceCreditAllocations.some((allocation) => {
      const invoice = weeklySummary?.invoice_options?.find(
        (option) => option.invoice_id === allocation.invoice_id
      );
      return !invoice || allocation.amount > invoice.amount;
    })) {
      alert('Potongan tidak boleh melebihi nilai invoice yang dipilih.');
      return;
    }
    if (selectedCreditAmount > (Number(weeklySummary?.invoice_credit_available) || 0)) {
      alert('Total potongan melebihi saldo kredit yang masih tersedia.');
      return;
    }

    setExportingInvoicePdf(true);
    try {
      await api.downloadInvoicePeriodPdf(
        startDate,
        endDate,
        invoicePeriod === 'weekly',
        invoiceCreditAllocations
      );
      if (invoiceCreditAllocations.length) {
        const summary = await api.getWeeklyInvoiceSummary(startDate, endDate);
        setWeeklySummary(summary.data);
        setInvoiceCreditDrafts({});
      }
    } catch (error) {
      alert(error.message || 'Gagal mengekspor invoice ke PDF.');
    } finally {
      setExportingInvoicePdf(false);
    }
  };

  const handleDownloadDebtPdf = () => {
    const { startDate, endDate } = invoiceDateRange;
    window.open(api.getDebtReportPdfUrl(startDate, endDate), '_blank');
  };

  const handleDownloadInvoiceExcel = async () => {
    const { startDate, endDate } = invoiceDateRange;
    if (!isValidInvoiceDateRangeOrder(startDate, endDate)) {
      alert('Pilih rentang tanggal invoice yang valid.');
      return;
    }

    setExportingInvoiceExcel(true);
    try {
      await api.downloadInvoicePeriodExcel(startDate, endDate);
    } catch (error) {
      alert(error.message || 'Gagal mengekspor invoice ke Excel.');
    } finally {
      setExportingInvoiceExcel(false);
    }
  };

  const handleInvoicePeriodChange = (period) => {
    const today = toLocalDateInput(new Date());
    const anchorDate = invoiceDateRange.startDate <= today && invoiceDateRange.endDate >= today
      ? today
      : invoiceDateRange.startDate || today;
    setInvoicePeriod(period);
    setWeeklyCreditAmount('');
    setWeeklyCreditReference('');
    setInvoiceCreditDrafts({});

    if (period === 'daily') {
      setInvoiceDateRange({ startDate: anchorDate, endDate: anchorDate });
    } else if (period === 'weekly') {
      setInvoiceDateRange(getWeekRangeForDate(anchorDate));
    } else if (period === 'monthly') {
      setInvoiceDateRange(getMonthRange(anchorDate.slice(0, 7)));
    }
  };

  const handleRecordWeeklyCredit = async (event) => {
    event.preventDefault();
    const amount = Number(weeklyCreditAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      alert('Masukkan nominal kelebihan bayar yang valid.');
      return;
    }

    setRecordingWeeklyCredit(true);
    try {
      await api.recordWeeklyInvoiceCredit({
        source_period_start: invoiceDateRange.startDate,
        source_period_end: invoiceDateRange.endDate,
        amount,
        reference_number: weeklyCreditReference.trim(),
        notes: 'Kelebihan pembayaran invoice mitra; penerimaan bank dicatat terpisah.'
      });
      const summary = await api.getWeeklyInvoiceSummary(
        invoiceDateRange.startDate,
        invoiceDateRange.endDate
      );
      setWeeklySummary(summary.data);
      setWeeklyCreditAmount('');
      setWeeklyCreditReference('');
      alert('Kredit mitra berhasil dicatat. Kredit tersedia untuk dipilih sebagai potongan invoice periode ini; sisa kredit dapat digunakan pada periode berikutnya.');
    } catch (error) {
      alert(error.message || 'Gagal mencatat kredit mitra.');
    } finally {
      setRecordingWeeklyCredit(false);
    }
  };

  const handleStartInvoiceEdit = (invoice) => {
    setEditingInvoiceId(invoice._id);
    setInvoiceEditError('');
    setInvoiceItemDraft((invoice.items || []).map((item) => ({
      marketlist_item_id: item.marketlist_item_id,
      purchase_item_id: item.purchase_item_id,
      supplier_id: item.supplier_id || invoice.supplier_id?._id || invoice.supplier_id,
      purchased: item.purchased !== false,
      quantity: item.purchased === false ? 0 : item.quantity,
      unit_price: item.unit_price
    })));
  };

  const handleSaveInvoiceEdit = async (invoiceId) => {
    setSavingInvoice(true);
    setInvoiceEditError('');
    try {
      await api.updateInvoiceItems(invoiceId, invoiceItemDraft);
      setEditingInvoiceId(null);
      setInvoiceItemDraft([]);
      await fetchInvoices();
    } catch (error) {
      setInvoiceEditError(error.message || 'Gagal memperbarui detail pembelian invoice.');
    } finally {
      setSavingInvoice(false);
    }
  };

  const handleCancelInvoiceEdit = () => {
    setEditingInvoiceId(null);
    setInvoiceItemDraft([]);
    setInvoiceEditError('');
  };

  return (
    <div className="flex-1 flex flex-col">
      <Navbar title="Manajemen Invoice & Tagihan Supplier" />

      <main className="p-8 space-y-6 max-w-7xl">
        {/* Aturan Pokok 2 Alert */}
        <div className="bg-emerald-500/10 border border-emerald-500/30 p-5 rounded-2xl flex items-center justify-between text-xs text-emerald-900">
          <div className="flex items-center gap-3">
            <ShieldCheck className="w-5 h-5 text-emerald-600 flex-shrink-0" />
            <div>
              <p className="font-bold">Invoice dari Transaksi Belanja Marketlist</p>
              <p className="text-emerald-800/80">
                Satu Marketlist menghasilkan satu invoice gabungan dari seluruh supplier. Invoice hanya berisi item yang dibeli; item manual yang dialokasikan ke Marketlist juga disertakan.
              </p>
            </div>
          </div>
        </div>

        {/* Generator Form */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-bold text-sm text-slate-800">Proses Invoice</h3>
            <button
              type="button"
              onClick={handleRegenerateAll}
              disabled={regeneratingAll || generating}
              className="px-3 py-2 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <RotateCcw className={`w-3.5 h-3.5 ${regeneratingAll ? 'animate-spin' : ''}`} />
              {regeneratingAll ? 'Memperbarui...' : 'Perbarui Semua Invoice'}
            </button>
          </div>
          <form onSubmit={handleGenerate} className="flex flex-col sm:flex-row gap-3">
            <select
              value={selectedMlId}
              onChange={(e) => setSelectedMlId(e.target.value)}
              required
              className="flex-1 text-xs p-2.5 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="">-- Pilih Marketlist yang sudah memiliki transaksi belanja --</option>
              {approvedMarketlists
                .filter((ml) =>
                  ml.has_invoice ||
                  ml.purchase_tracking_started ||
                  ml.items?.some((item) => Number(item.purchased_qty) > 0)
                )
                .map((ml) => (
                  <option key={ml._id} value={ml._id}>
                    {ml.marketlist_number} [{ml.status.toUpperCase()}] &bull; Butuh: {new Date(ml.required_date || ml.date).toLocaleDateString('id-ID')} &bull; Rp {(ml.totals?.estimated_amount || 0).toLocaleString('id-ID')}
                  </option>
                ))}
            </select>
            <button
              type="submit"
              disabled={generating || !selectedMlId}
              className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-lg transition-colors disabled:opacity-50 flex items-center justify-center gap-2 shadow-sm"
            >
              <Receipt className="w-4 h-4" />
              <span>{generating ? 'Menggenerate...' : 'Generate Invoice Tagihan'}</span>
            </button>
          </form>
        </div>

        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <h3 className="font-bold text-sm text-slate-800">Unduh Invoice Per Rentang Tanggal</h3>
            <p className="text-xs text-slate-500">
              Pilih periode harian, mingguan (Sabtu–Jumat), bulanan, atau rentang custom. PDF memuat ringkasan dan detail invoice.
            </p>
            {invoicePeriod !== 'weekly' ? null : weeklySummaryLoading ? (
              <p className="text-xs text-slate-500">Menghitung total invoice...</p>
            ) : weeklySummaryError ? (
              <p role="alert" className="text-xs font-semibold text-rose-700">{weeklySummaryError}</p>
            ) : weeklySummary ? (
              <div className="pt-2 text-xs">
                <p className="text-slate-600">
                  Periode: {new Date(`${invoiceDateRange.startDate}T00:00:00`).toLocaleDateString('id-ID')} – {new Date(`${invoiceDateRange.endDate}T00:00:00`).toLocaleDateString('id-ID')}
                </p>
                <p className="font-semibold text-slate-700">
                  {weeklySummary.invoice_count} invoice
                </p>
                <p className="text-slate-600">
                  Total invoice: {formatAmount(weeklySummary.invoice_total)}
                </p>
                <p className="text-slate-600">
                  Transaksi pembelian: {formatAmount(weeklySummary.purchase_total)}
                </p>
                <p className={weeklySummary.invoice_difference === 0 ? 'text-emerald-700' : 'font-semibold text-amber-700'}>
                  Selisih pembelian - invoice: {formatAmount(weeklySummary.invoice_difference)}
                </p>
                <p className="text-slate-600">
                  Overhead: {formatAmount(weeklySummary.overhead_total)}
                </p>
                <p className="text-slate-600">
                  Total sebelum kredit: {formatAmount(weeklySummary.gross_total)}
                </p>
                {weeklySummary.credit_applied > 0 && (
                  <p className="font-semibold text-blue-700">
                    Kredit mitra periode sebelumnya: - {formatAmount(weeklySummary.credit_applied)}
                  </p>
                )}
                {weeklySummary.source_credit && (
                  <p className="font-semibold text-blue-700">
                    Kredit dari periode ini: {formatAmount(weeklySummary.source_credit.amount)}
                    {' · '}Sisa: {formatAmount(weeklySummary.source_credit.remaining_amount)}
                  </p>
                )}
                <p className="text-lg font-black text-emerald-700">
                  Total tagihan setelah kredit: {formatAmount(weeklySummary.total_amount)}
                </p>
                {weeklySummary.credit_balance > 0 && (
                  <p className="text-slate-600">
                    Saldo kredit mitra tersisa: {formatAmount(weeklySummary.credit_balance)}
                  </p>
                )}
                {(weeklySummary.invoice_credit_available > 0 ||
                  weeklySummary.invoice_credit_applied > 0) && (
                  <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
                    <p className="font-semibold text-emerald-900">
                      Saldo kredit tersedia untuk invoice: {formatAmount(weeklySummary.invoice_credit_available)}
                    </p>
                    <p className="mt-1 text-[11px] text-emerald-800">
                      Pilih invoice dan masukkan potongan per invoice. Potongan yang diterbitkan akan mengurangi saldo kredit dan tidak bisa diubah.
                    </p>
                    <div className="mt-2 max-h-64 space-y-2 overflow-y-auto">
                      {(weeklySummary.invoice_options || []).map((invoice) => {
                        const selected = Object.prototype.hasOwnProperty.call(
                          invoiceCreditDrafts,
                          invoice.invoice_id
                        );
                        const applied = Number(invoice.credit_applied) || 0;
                        return (
                          <div
                            key={invoice.invoice_id}
                            className="grid items-center gap-2 rounded-md bg-white p-2 text-[11px] sm:grid-cols-[minmax(0,1fr)_auto_150px]"
                          >
                            <label className="flex min-w-0 items-center gap-2">
                              <input
                                type="checkbox"
                                checked={selected}
                                disabled={applied > 0 || !canManageCredit || exportingInvoicePdf}
                                onChange={(event) => setInvoiceCreditDrafts((previous) => {
                                  const next = { ...previous };
                                  if (event.target.checked) next[invoice.invoice_id] = '';
                                  else delete next[invoice.invoice_id];
                                  return next;
                                })}
                              />
                              <span className="truncate font-semibold text-slate-700">
                                {invoice.invoice_number} · {invoice.supplier_name}
                              </span>
                            </label>
                            <span className="text-slate-600">
                              {formatAmount(invoice.amount)}
                            </span>
                            {applied > 0 ? (
                              <span className="text-right font-semibold text-blue-700">
                                Potongan: {formatAmount(applied)}
                              </span>
                            ) : (
                              <input
                                type="number"
                                min="0.01"
                                max={Math.min(invoice.amount, weeklySummary.invoice_credit_available)}
                                step="0.01"
                                value={invoiceCreditDrafts[invoice.invoice_id] ?? ''}
                                onChange={(event) => setInvoiceCreditDrafts((previous) => ({
                                  ...previous,
                                  [invoice.invoice_id]: event.target.value
                                }))}
                                disabled={!selected || !canManageCredit || exportingInvoicePdf}
                                aria-label={`Potongan kredit invoice ${invoice.invoice_number}`}
                                placeholder="Nominal potongan"
                                className="w-full rounded border border-slate-200 px-2 py-1 text-right disabled:bg-slate-50"
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                    {Object.keys(invoiceCreditDrafts).length > 0 && (
                      <p className="mt-2 text-right text-xs font-semibold text-emerald-900">
                        Potongan pilihan: {formatAmount(draftedInvoiceCreditAmount)}
                      </p>
                    )}
                  </div>
                )}
                {draftedInvoiceCreditAmount > 0 && (
                  <p className="mt-2 text-right text-xs font-bold text-emerald-800">
                    Perkiraan total tagihan setelah potongan pilihan:{' '}
                    {formatAmount(Math.max(
                      0,
                      (Number(weeklySummary.total_amount) || 0) - draftedInvoiceCreditAmount
                    ))}
                  </p>
                )}
                {!weeklySummary.source_credit && (
                  <form
                    onSubmit={handleRecordWeeklyCredit}
                    className="mt-3 rounded-lg border border-blue-200 bg-blue-50 p-3"
                  >
                    <p className="mb-2 text-[11px] text-blue-900">
                      Catat kelebihan bayar dari periode ini untuk mengurangi invoice berikutnya.
                      Jangan gunakan formulir ini untuk mencatat uang masuk lagi; penerimaan bank dicatat terpisah.
                    </p>
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="space-y-1 text-[11px] font-semibold text-slate-600">
                        <span>Nominal kredit (Rp)</span>
                        <input
                          type="number"
                          min="0.000001"
                          step="any"
                          required
                          value={weeklyCreditAmount}
                          onChange={(event) => setWeeklyCreditAmount(event.target.value)}
                          className="block rounded-md border border-blue-200 bg-white p-2 text-xs"
                        />
                      </label>
                      <label className="min-w-48 flex-1 space-y-1 text-[11px] font-semibold text-slate-600">
                        <span>Referensi pembayaran (opsional)</span>
                        <input
                          type="text"
                          value={weeklyCreditReference}
                          onChange={(event) => setWeeklyCreditReference(event.target.value)}
                          className="block w-full rounded-md border border-blue-200 bg-white p-2 text-xs"
                        />
                      </label>
                      <button
                        type="submit"
                        disabled={recordingWeeklyCredit || weeklySummaryLoading}
                        className="rounded-md bg-blue-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
                      >
                        {recordingWeeklyCredit ? 'Menyimpan...' : 'Catat Kelebihan Bayar'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            ) : null}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1 text-xs font-semibold text-slate-600">
              <span>Periode ekspor</span>
              <select
                value={invoicePeriod}
                onChange={(event) => handleInvoicePeriodChange(event.target.value)}
                className="block min-w-36 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-800"
              >
                <option value="daily">Harian</option>
                <option value="weekly">Mingguan</option>
                <option value="monthly">Bulanan</option>
                <option value="custom">Custom</option>
              </select>
            </label>
            {invoicePeriod === 'daily' && (
              <label className="space-y-1 text-xs font-semibold text-slate-600">
                <span>Tanggal</span>
                <input
                  type="date"
                  value={invoiceDateRange.startDate}
                  onChange={(event) => setInvoiceDateRange({
                    startDate: event.target.value,
                    endDate: event.target.value
                  })}
                  className="block rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-800"
                />
              </label>
            )}
            {invoicePeriod === 'monthly' && (
              <label className="space-y-1 text-xs font-semibold text-slate-600">
                <span>Bulan</span>
                <input
                  type="month"
                  value={invoiceDateRange.startDate.slice(0, 7)}
                  onChange={(event) => setInvoiceDateRange(getMonthRange(event.target.value))}
                  className="block rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-800"
                />
              </label>
            )}
            {invoicePeriod === 'weekly' && (
              <>
                <label className="space-y-1 text-xs font-semibold text-slate-600">
                  <span>Dari tanggal (Sabtu)</span>
                  <input
                    type="date"
                    value={invoiceDateRange.startDate}
                    onChange={(event) => {
                      setWeeklyCreditAmount('');
                      setWeeklyCreditReference('');
                      setInvoiceDateRange((range) => ({
                        startDate: event.target.value,
                        endDate: event.target.value ? shiftDateInput(event.target.value, 6) : ''
                      }));
                    }}
                    className="block rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-800"
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold text-slate-600">
                  <span>Sampai tanggal (Jumat)</span>
                  <input
                    type="date"
                    value={invoiceDateRange.endDate}
                    onChange={(event) => {
                      setWeeklyCreditAmount('');
                      setWeeklyCreditReference('');
                      setInvoiceDateRange((range) => ({
                        startDate: event.target.value ? shiftDateInput(event.target.value, -6) : '',
                        endDate: event.target.value
                      }));
                    }}
                    className="block rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-800"
                  />
                </label>
              </>
            )}
            {invoicePeriod === 'custom' && (
              <>
                <label className="space-y-1 text-xs font-semibold text-slate-600">
                  <span>Dari tanggal</span>
                  <input
                    type="date"
                    value={invoiceDateRange.startDate}
                    onChange={(event) => setInvoiceDateRange((range) => ({
                      ...range,
                      startDate: event.target.value
                    }))}
                    className="block rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-800"
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold text-slate-600">
                  <span>Sampai tanggal</span>
                  <input
                    type="date"
                    value={invoiceDateRange.endDate}
                    onChange={(event) => setInvoiceDateRange((range) => ({
                      ...range,
                      endDate: event.target.value
                    }))}
                    className="block rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-800"
                  />
                </label>
              </>
            )}
            <button
              type="button"
              onClick={handleDownloadInvoicePdf}
              disabled={
                !isValidInvoiceDateRangeOrder(invoiceDateRange.startDate, invoiceDateRange.endDate) ||
                exportingInvoicePdf ||
                (invoicePeriod === 'weekly' && (weeklySummaryLoading || !weeklySummary?.invoice_count))
              }
              className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-lg transition-colors disabled:opacity-50 flex items-center justify-center gap-2 shadow-sm"
            >
              <CalendarDays className="w-4 h-4" />
              {exportingInvoicePdf
                ? 'Menyiapkan PDF...'
                : draftedInvoiceCreditAmount > 0
                  ? 'Terapkan Potongan & Ekspor PDF'
                  : 'Ekspor PDF'}
            </button>
            <button
              type="button"
              onClick={handleDownloadInvoiceExcel}
              disabled={
                !isValidInvoiceDateRangeOrder(invoiceDateRange.startDate, invoiceDateRange.endDate) ||
                exportingInvoiceExcel
              }
              className="px-5 py-2.5 bg-blue-700 hover:bg-blue-800 text-white font-bold text-xs rounded-lg transition-colors disabled:opacity-50 flex items-center justify-center gap-2 shadow-sm"
            >
              <FileDown className="w-4 h-4" />
              {exportingInvoiceExcel ? 'Menyiapkan Excel...' : 'Ekspor Excel'}
            </button>
            {invoicePeriod === 'weekly' && (
              <button
                type="button"
                onClick={handleDownloadDebtPdf}
                disabled={!isValidInvoiceDateRange(invoiceDateRange.startDate, invoiceDateRange.endDate)}
                className="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-lg transition-colors disabled:opacity-50 flex items-center justify-center gap-2 shadow-sm"
              >
                <FileDown className="w-4 h-4" />
                Unduh Hutang + Invoice
              </button>
            )}
          </div>
        </div>

        {/* Invoice List Table */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <h3 className="font-bold text-sm text-slate-800">Daftar Invoice Terbit</h3>
            <span className="text-xs text-slate-400">{invoices.length} Dokumen Tagihan</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 font-semibold uppercase tracking-wider border-b border-slate-200">
                <tr>
                  <th className="px-6 py-3.5">Nomor Invoice</th>
                  <th className="px-6 py-3.5">Referensi ML</th>
                  <th className="px-6 py-3.5">Supplier dalam Invoice</th>
                  <th className="px-6 py-3.5">Tanggal Terbit</th>
                  <th className="px-6 py-3.5">Status Pembelian</th>
                  <th className="px-6 py-3.5">Grand Total Tagihan</th>
                  <th className="px-6 py-3.5">Status</th>
                  <th className="px-6 py-3.5 text-right">PDF Invoice</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.length === 0 ? (
                  <tr>
                    <td colSpan="8" className="px-6 py-12 text-center text-slate-400">
                      {loading ? 'Memuat invoice...' : 'Belum ada invoice yang digenerate.'}
                    </td>
                  </tr>
                ) : (
                  invoices.map((inv) => (
                    <Fragment key={inv._id}>
                      <tr className="hover:bg-slate-50">
                        <td className="px-6 py-4 font-bold text-slate-900">{inv.invoice_number}</td>
                        <td className="px-6 py-4 text-emerald-700 font-semibold">
                          {inv.marketlist_id?.marketlist_number || '-'}
                        </td>
                        <td className="px-6 py-4 text-slate-700 font-medium">
                          {[
                            ...new Set(
                              (inv.items || [])
                                .map((item) => item.supplier_name)
                                .filter(Boolean)
                            )
                          ].join(', ') || inv.supplier_id?.name || 'Supplier Rekanan'}
                        </td>
                        <td className="px-6 py-4 text-slate-500">
                          {new Date(inv.invoice_date).toLocaleDateString('id-ID')}
                        </td>
                        <td className="px-6 py-4 text-slate-600">
                          {inv.items?.filter((item) => item.purchased !== false).length || 0} item dibeli
                          {inv.items?.length > 0 && (
                            <span className="block text-[10px] text-slate-400">
                              {inv.items.filter((item) => item.purchased === false).length} tidak dibeli
                            </span>
                          )}
                        </td>
                        <td className="px-6 py-4 font-black text-slate-900">
                          Rp {(inv.grand_total || 0).toLocaleString('id-ID')}
                        </td>
                        <td className="px-6 py-4">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-100 text-emerald-800">
                            {inv.status}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            {inv.status === 'generated' && (
                              <>
                                <button
                                  onClick={() => handleRefreshInvoicePrices(inv._id)}
                                  disabled={savingInvoice || refreshingInvoiceId !== null}
                                  className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                                >
                                  <Receipt className="w-3.5 h-3.5" />
                                  {refreshingInvoiceId === inv._id ? 'Memperbarui...' : 'Update Harga'}
                                </button>
                                <button
                                  onClick={() => editingInvoiceId === inv._id
                                    ? handleCancelInvoiceEdit()
                                    : handleStartInvoiceEdit(inv)}
                                  disabled={savingInvoice || refreshingInvoiceId !== null}
                                  className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  {editingInvoiceId === inv._id ? 'Batal' : 'Atur Pembelian'}
                                </button>
                              </>
                            )}
                            <button
                              onClick={() => handleDownloadPdf(inv._id)}
                              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                            >
                              <FileDown className="w-3.5 h-3.5 text-emerald-600" />
                              Unduh PDF
                            </button>
                          </div>
                        </td>
                      </tr>
                      {editingInvoiceId === inv._id && (
                        <tr>
                          <td colSpan="8" className="bg-slate-50 px-6 py-4">
                            <div className="space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="font-bold text-slate-800">Konfirmasi barang yang benar-benar dibeli</p>
                                <button
                                  onClick={() => handleSaveInvoiceEdit(inv._id)}
                                  disabled={savingInvoice}
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                                >
                                  <Save className="h-3.5 w-3.5" />
                                  {savingInvoice ? 'Menyimpan...' : 'Simpan'}
                                </button>
                              </div>
                              {invoiceEditError && (
                                <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs font-semibold text-rose-700">
                                  {invoiceEditError}
                                </p>
                              )}
                              <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
                                {(inv.items || []).map((item) => {
                                  const itemId = item.marketlist_item_id
                                    ? `marketlist:${(item.supplier_id || inv.supplier_id?._id || inv.supplier_id)?.toString() || ''}:${item.marketlist_item_id.toString()}`
                                    : `purchase:${item.purchase_item_id?.toString()}`;
                                  const draftIndex = invoiceItemDraft.findIndex(
                                    (draft) => (draft.marketlist_item_id
                                      ? `marketlist:${draft.supplier_id?.toString() || ''}:${draft.marketlist_item_id.toString()}`
                                      : `purchase:${draft.purchase_item_id?.toString()}`) === itemId
                                  );
                                  const draft = invoiceItemDraft[draftIndex];
                                  return (
                                    <div key={itemId} className="grid grid-cols-1 items-center gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_155px_160px_130px]">
                                      <div>
                                        <p className="font-semibold text-slate-800">
                                          {item.product_name}
                                          {!item.marketlist_item_id && (
                                            <span className="ml-2 rounded bg-blue-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-blue-700">
                                              Manual
                                            </span>
                                          )}
                                        </p>
                                        <p className="text-[11px] text-slate-500">
                                          {item.supplier_name || inv.supplier_id?.name || 'Supplier'} • Sumber harga: {({
                                            purchase_recap: 'Rekap belanja',
                                            master_item: 'Master item',
                                            marketlist: 'Marketlist',
                                            manual: 'Input manual'
                                          })[item.price_source] || 'Marketlist'}
                                        </p>
                                      </div>
                                      <label className="space-y-1 text-[11px] font-semibold text-slate-500">
                                        <span>Status pembelian</span>
                                        <select
                                          value={draft?.purchased ? 'yes' : 'no'}
                                          onChange={(event) => {
                                            const purchased = event.target.value === 'yes';
                                            setInvoiceItemDraft((items) => items.map((entry, index) =>
                                              index === draftIndex
                                                ? { ...entry, purchased, quantity: purchased ? entry.quantity : 0 }
                                                : entry
                                            ));
                                          }}
                                          className="w-full rounded border border-slate-300 px-2 py-1.5 text-slate-800"
                                        >
                                          <option value="yes">Dibeli</option>
                                          <option value="no">Tidak dibeli</option>
                                        </select>
                                      </label>
                                      <label className="space-y-1 text-[11px] font-semibold text-slate-500">
                                        <span>Harga satuan ({item.unit})</span>
                                        <input
                                          type="number"
                                          min="0"
                                          step="any"
                                          value={draft?.unit_price ?? 0}
                                          onChange={(event) => {
                                            const unit_price = event.target.value === '' ? 0 : Number(event.target.value);
                                            setInvoiceItemDraft((items) => items.map((entry, index) =>
                                              index === draftIndex ? { ...entry, unit_price } : entry
                                            ));
                                          }}
                                          className="w-full rounded border border-slate-300 px-2 py-1.5 text-slate-800"
                                        />
                                      </label>
                                      <label className="space-y-1 text-[11px] font-semibold text-slate-500">
                                        <span>Qty dibeli</span>
                                        <input
                                          type="number"
                                          min="0"
                                          step="any"
                                          disabled={!draft?.purchased}
                                          value={draft?.quantity ?? 0}
                                          onChange={(event) => {
                                            const quantity = event.target.value === '' ? 0 : Number(event.target.value);
                                            setInvoiceItemDraft((items) => items.map((entry, index) =>
                                              index === draftIndex ? { ...entry, quantity } : entry
                                            ));
                                          }}
                                          className="w-full rounded border border-slate-300 px-2 py-1.5 text-slate-800 disabled:bg-slate-100 disabled:text-slate-400"
                                        />
                                      </label>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </main>
    </div>
  );
}
