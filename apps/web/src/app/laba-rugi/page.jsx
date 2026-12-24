'use client';

import { useState, useEffect } from 'react';
import Navbar from '../../components/Navbar';
import DateInput from '../../components/DateInput';
import { api } from '../../lib/api';
import { getDateRange, formatDateInput } from '../../lib/date-range';
import { formatDate } from '../../lib/date-format';
import {
  DollarSign,
  TrendingUp,
  TrendingDown,
  RefreshCw,
  ShieldCheck,
  Building,
  Layers,
  ArrowRight,
  Info,
  Calendar
} from 'lucide-react';

const money = (value) => value === null || value === undefined
  ? 'Belum lengkap'
  : `Rp ${Number(value).toLocaleString('id-ID')}`;

export default function LabaRugiPage() {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [operatingExpense, setOperatingExpense] = useState('');
  const [period, setPeriod] = useState('monthly');
  const [selectedDate, setSelectedDate] = useState(() => formatDateInput(new Date()));
  const [customStartDate, setCustomStartDate] = useState(() => {
    const date = new Date();
    date.setDate(1);
    return formatDateInput(date);
  });
  const [customEndDate, setCustomEndDate] = useState(() => formatDateInput(new Date()));
  const [error, setError] = useState(null);

  const fetchProfitLoss = async () => {
    if (period === 'custom' &&
        (!customStartDate || !customEndDate || customStartDate > customEndDate)) {
      setLoading(false);
      setSyncing(false);
      setError(customStartDate && customEndDate
        ? 'Tanggal awal tidak boleh melewati tanggal akhir.'
        : null);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const query = new URLSearchParams({
        period
      });
      if (operatingExpense !== '') query.set('operating_expense', operatingExpense);
      if (period === 'daily' || period === 'weekly' || period === 'monthly') {
        const range = getDateRange(selectedDate, period);
        query.set('startDate', range.startDate);
        query.set('endDate', range.endDate);
      } else if (period === 'custom') {
        query.set('startDate', customStartDate);
        query.set('endDate', customEndDate);
      }
      const res = await api.getProfitLoss(`?${query.toString()}`);
      if (res?.data) {
        setReport(res.data);
      }
    } catch (err) {
      setError(err.message || 'Gagal memuat perhitungan laba rugi via OAuth 2');
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  };

  useEffect(() => {
    fetchProfitLoss();
  }, [period, selectedDate, customStartDate, customEndDate]);

  const handleSyncOAuth2 = () => {
    setSyncing(true);
    fetchProfitLoss();
  };

  const handleRecalculate = (e) => {
    e.preventDefault();
    fetchProfitLoss();
  };

  const summary = report?.summary || {
    total_revenue: 0,
    total_cogs: null,
    gross_profit: null,
    gross_margin_percentage: null,
    operating_expenses: 0,
    net_profit: null,
    net_margin_percentage: null
  };

  return (
    <div className="flex-1 flex flex-col">
      <Navbar title="Perhitungan Laba Rugi (Profit & Loss) — OAuth 2.0" />

      <main className="p-8 space-y-6 max-w-7xl">
        {/* Header Title & OAuth 2 Status Badge */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-slate-800">Laporan Laba Rugi Terintegrasi</h1>
              <span className={`flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                report
                  ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                  : 'bg-slate-100 text-slate-600 border-slate-300'
              }`}>
                <ShieldCheck className="w-3.5 h-3.5" />
                {report ? 'OAuth 2.0 Terhubung' : loading ? 'Menghubungkan OAuth 2.0' : 'Data belum tersedia'}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Pendapatan transaksi selesai dan penerimaan ditarik dari Amphitheater via OAuth 2, lalu disandingkan dengan HPP dan overhead Store.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              className="text-xs font-semibold px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="daily">Harian</option>
              <option value="weekly">Mingguan</option>
              <option value="monthly">Bulanan</option>
              <option value="yearly">Tahunan</option>
              <option value="custom">Rentang Tanggal</option>
            </select>

            {(period === 'daily' || period === 'weekly' || period === 'monthly') && (
              <>
                <DateInput
                  aria-label={period === 'daily'
                    ? 'Pilih tanggal laporan'
                    : period === 'weekly'
                      ? 'Pilih tanggal dalam minggu laporan'
                      : 'Pilih bulan laporan'}
                  value={selectedDate}
                  onChange={(e) => {
                    if (e.target.value) {
                      setSelectedDate(period === 'monthly'
                        ? `${e.target.value.slice(0, 7)}-01`
                        : e.target.value);
                    }
                  }}
                  className="text-xs font-semibold px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <span className="text-[11px] text-slate-500">
                  {(() => {
                    const range = getDateRange(selectedDate, period);
                    return `${formatDate(range.startDate)} – ${formatDate(range.endDate)}`;
                  })()}
                </span>
              </>
            )}
            {period === 'custom' && (
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1 text-[11px] text-slate-500">
                  Dari
                  <DateInput
                    aria-label="Tanggal awal laporan"
                    value={customStartDate}
                    max={customEndDate || undefined}
                    onChange={(e) => setCustomStartDate(e.target.value)}
                    className="text-xs font-semibold px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </label>
                <label className="flex items-center gap-1 text-[11px] text-slate-500">
                  Sampai
                  <DateInput
                    aria-label="Tanggal akhir laporan"
                    value={customEndDate}
                    min={customStartDate || undefined}
                    onChange={(e) => setCustomEndDate(e.target.value)}
                    className="text-xs font-semibold px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </label>
              </div>
            )}

            <button
              onClick={handleSyncOAuth2}
              disabled={syncing}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors disabled:opacity-50 shadow-sm"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Menghubungkan OAuth 2...' : 'Tarik Data via OAuth 2'}</span>
            </button>
          </div>
        </div>

        {/* OAuth 2 Source Info Alert */}
        <div className="p-4 bg-slate-900 text-slate-200 rounded-xl text-xs flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold">
              O2
            </div>
            <div>
              <p className="font-semibold text-white">OAuth 2.0 Route Integration Active</p>
              <p className="text-slate-400 text-[11px]">
                API: <code className="text-emerald-300">/api/store/revenue</code>, <code className="text-emerald-300">/api/store/sales-income</code>, <code className="text-emerald-300">/api/store/product-sales</code> &bull; OAuth 2.0 Bearer
              </p>
            </div>
          </div>
          <span className="hidden sm:inline-block text-[11px] font-bold text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded border border-emerald-500/20">
            Status: {report ? 'Data berhasil dimuat' : loading ? 'Menghubungkan...' : 'Belum terhubung'}
          </span>
        </div>

        {error && (
          <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700">
            {error}
          </div>
        )}

        {/* 5 Financial Metric Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {/* Revenue */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-2">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              1. Total Pendapatan (Penjualan)
            </span>
            <div className="text-xl font-black text-slate-900">
              Rp {summary.total_revenue.toLocaleString('id-ID')}
            </div>
            <p className="text-[10px] text-emerald-600 font-semibold flex items-center gap-1">
              <TrendingUp className="w-3 h-3" />
              Ditarik dari POS via OAuth 2
            </p>
          </div>

          {/* HPP / COGS */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-2">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              2. HPP Produk Terjual
            </span>
            <div className="text-xl font-black text-slate-900">
              {money(summary.total_cogs)}
            </div>
            <p className="text-[10px] text-slate-500 font-medium">
              {summary.cogs_complete
                ? `${summary.cogs_product_count || 0} produk/menu dihitung dari resep`
                : `Data belum lengkap · biaya terhitung ${money(summary.known_cogs)}`}
            </p>
          </div>

          {/* Laba Kotor */}
          <div className="bg-emerald-50/50 p-5 rounded-xl border border-emerald-200 shadow-sm space-y-2">
            <span className="text-[11px] font-bold text-emerald-800 uppercase tracking-wider">
              3. Laba Kotor (Gross Profit)
            </span>
            <div className="text-xl font-black text-emerald-900">
              {money(summary.gross_profit)}
            </div>
            <p className="text-[10px] text-emerald-700 font-semibold">
              Gross Margin: {summary.gross_margin_percentage ?? '-'}%
            </p>
          </div>

          {/* Beban Operasional */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                4. Biaya Operasional (Overhead)
              </span>
              {summary.is_real_overhead ? (
                <span className="text-[9px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded">
                  Real DB
                </span>
              ) : (
                <span className="text-[9px] font-medium text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded">
                  Simulasi
                </span>
              )}
            </div>
            <div className="text-xl font-black text-slate-900">
              Rp {summary.operating_expenses.toLocaleString('id-ID')}
            </div>
            <p className="text-[10px] text-slate-500 font-medium">
              {summary.is_real_overhead
                ? 'Akumulasi real biaya overhead'
                : 'Logistik, utilitas, sewa'}
            </p>
          </div>

          {/* Laba Bersih */}
          <div className="bg-gradient-to-br from-emerald-600 to-teal-700 text-white p-5 rounded-xl shadow-md space-y-2">
            <span className="text-[11px] font-bold text-emerald-100 uppercase tracking-wider">
              5. Laba Bersih (Net Profit)
            </span>
            <div className="text-xl font-black text-white">
              {money(summary.net_profit)}
            </div>
            <p className="text-[10px] text-emerald-100 font-semibold">
              Net Margin: {summary.net_margin_percentage ?? '-'}%
            </p>
          </div>
        </div>

        {report && (
          <section className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-bold text-sm text-slate-800">Rincian HPP per Produk Terjual</h3>
                <p className="mt-1 text-[10px] text-slate-500">
                  Biaya resep dikalikan jumlah penjualan; biaya bahan memakai rata-rata tertimbang pembelian terverifikasi.
                </p>
              </div>
              <Building className="w-4 h-4 text-teal-600" />
            </div>

            {!summary.cogs_complete && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                HPP belum lengkap. Laba kotor dan laba bersih tidak ditampilkan sebagai nilai final sampai resep, pemetaan bahan, satuan, dan data pembelian dilengkapi.
                {report?.summary?.cogs_missing_products?.length > 0 && (
                  <ul className="mt-2 list-disc space-y-1 pl-5">
                    {report.summary.cogs_missing_products.map((item, index) => (
                      <li key={`${item.product_name}-${index}`}>
                        <strong>{item.product_name || 'Produk tanpa nama'}:</strong> {item.reason}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {report?.product_cogs_breakdown?.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-xs">
                  <thead className="text-[10px] uppercase tracking-wide text-slate-500">
                    <tr className="border-b border-slate-100">
                      <th className="py-2 pr-3">Produk</th>
                      <th className="py-2 pr-3 text-right">Terjual</th>
                      <th className="py-2 pr-3 text-right">Penjualan</th>
                      <th className="py-2 pr-3 text-right">HPP / unit</th>
                      <th className="py-2 pr-3 text-right">Total HPP</th>
                      <th className="py-2 text-right">Laba kotor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.product_cogs_breakdown.map((product, index) => (
                      <tr key={`${product.menu_item_id}-${index}`} className="border-b border-slate-50">
                        <td className="py-2 pr-3 text-slate-700">
                          <p className="font-semibold">{product.product_name}</p>
                          {product.ingredients?.length > 0 && (
                            <details className="mt-1 text-[10px] text-slate-500">
                              <summary className="cursor-pointer">
                                Rincian {product.ingredients.length} bahan
                              </summary>
                              <ul className="mt-1 space-y-1 pl-3">
                                {product.ingredients.map((ingredient, ingredientIndex) => (
                                  <li key={`${ingredient.sku}-${ingredientIndex}`}>
                                    {ingredient.ingredient}: {ingredient.quantity_for_sold} {ingredient.recipe_unit}
                                    {' · '}HPP {money(ingredient.total_cost)}
                                    {' · '}rata-rata {money(ingredient.weighted_average_purchase_unit_price)}/{ingredient.purchase_unit}
                                  </li>
                                ))}
                              </ul>
                            </details>
                          )}
                        </td>
                        <td className="py-2 pr-3 text-right">{product.quantity_sold}</td>
                        <td className="py-2 pr-3 text-right">{money(product.sales_amount)}</td>
                        <td className="py-2 pr-3 text-right">{money(product.unit_hpp)}</td>
                        <td className="py-2 pr-3 text-right">{money(product.total_hpp)}</td>
                        <td className="py-2 text-right">{money(product.gross_profit)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-slate-400">
                Belum ada produk dengan HPP lengkap pada periode ini.
              </p>
            )}
          </section>
        )}

        {/* Operating Expense Adjuster & Breakdown Section */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* External payment income breakdown */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-bold text-sm text-slate-800">Penerimaan per Metode Pembayaran</h3>
              <Layers className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="text-[11px] text-slate-500">
              Total penerimaan: Rp {(report?.total_payment_income || 0).toLocaleString('id-ID')}
            </p>

            <div className="space-y-3">
              {report?.payment_breakdown?.map((item, idx) => (
                <div key={idx} className="space-y-1">
                  <div className="flex justify-between text-xs font-semibold text-slate-700">
                    <span>{item.method}</span>
                    <span>Rp {item.total_income.toLocaleString('id-ID')}</span>
                  </div>
                  <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                    <div
                      className="bg-emerald-500 h-full rounded-full"
                      style={{
                        width: `${Math.min(100, (item.total_income / (report.total_payment_income || 1)) * 100)}%`
                      }}
                    />
                  </div>
                  <p className="text-[10px] text-slate-400 text-right">{item.payment_count} transaksi</p>
                </div>
              ))}
              {report && report.payment_breakdown.length === 0 && (
                <p className="text-xs text-slate-400">Belum ada rincian penerimaan pada periode ini.</p>
              )}
            </div>
            {report?.daily_trends?.length > 0 && (
              <div className="border-t border-slate-100 pt-3 space-y-2">
                <h4 className="text-[11px] font-semibold text-slate-500">Tren Pendapatan Harian</h4>
                <div className="max-h-40 overflow-y-auto space-y-1">
                  {report.daily_trends.map((day) => (
                    <div key={day.date} className="flex justify-between text-xs">
                      <span className="text-slate-600">{day.date} · {day.transactions} transaksi</span>
                      <span className="font-semibold text-slate-800">
                        Rp {day.revenue.toLocaleString('id-ID')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Purchase invoice context */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-bold text-sm text-slate-800">Invoice Pembelian</h3>
                <p className="mt-1 text-[10px] text-slate-500">
                  Referensi pembelian/persediaan; bukan HPP penjualan pada kartu di atas.
                </p>
              </div>
              <Building className="w-4 h-4 text-teal-600" />
            </div>

            <div className="space-y-3">
              {report?.purchase_invoice_breakdown?.length ? (
                report.purchase_invoice_breakdown.map((invoice, idx) => (
                  <div key={`${invoice.invoice_number}-${idx}`} className="rounded-lg border border-slate-100 p-3">
                    <div className="flex justify-between gap-3 text-xs font-semibold text-slate-700">
                      <span>{invoice.invoice_number}</span>
                      <span>{money(invoice.grand_total)}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap justify-between gap-x-3 text-[10px] text-slate-500">
                      <span>{formatDate(invoice.invoice_date)}</span>
                      <span>{invoice.marketlist_number || 'Marketlist tidak tersedia'}</span>
                      <span>{invoice.supplier_name || 'Supplier tidak tersedia'}</span>
                      <span className="capitalize">{invoice.status}</span>
                    </div>
                  </div>
                ))
              ) : (
                <p className="text-xs text-slate-400 py-4 text-center">
                  Belum ada invoice aktif dalam periode ini.
                </p>
              )}
            </div>
          </div>

          {/* Operating Expense Section & Simulator */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-bold text-sm text-slate-800">Biaya Overhead Operasional</h3>
              <a
                href="/overhead"
                className="text-[11px] font-bold text-emerald-600 hover:text-emerald-700 hover:underline"
              >
                Kelola &rarr;
              </a>
            </div>

            {report?.overhead_breakdown?.length > 0 ? (
              <div className="space-y-2">
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  Realisasi Overhead Tercatat:
                </p>
                <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                  {report.overhead_breakdown.map((item, idx) => (
                    <div key={idx} className="flex justify-between text-xs py-1 border-b border-slate-50">
                      <span className="text-slate-600 capitalize">{item.category.replace(/_/g, ' ')}</span>
                      <span className="font-bold text-slate-800">Rp {item.amount.toLocaleString('id-ID')}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <form onSubmit={handleRecalculate} className="space-y-3 pt-2">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Simulasi Biaya Operasional (Rp)
                </label>
                <input
                  type="number"
                  value={operatingExpense}
                  onChange={(e) => setOperatingExpense(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 font-bold text-slate-800"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg text-xs transition-colors"
              >
                Simulasi Ulang Laba Bersih
              </button>
            </form>

            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900 space-y-1">
              <p className="font-bold">Formula Laba Rugi Baraja:</p>
              <p className="text-[11px]">&bull; HPP = Penjualan produk POS × biaya resep dari pembelian bahan</p>
              <p className="text-[11px]">&bull; Laba Kotor = Pendapatan POS (OAuth 2) - HPP produk terjual</p>
              <p className="text-[11px]">&bull; Laba Bersih = Laba Kotor - Beban Operasional</p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
