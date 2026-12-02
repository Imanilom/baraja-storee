'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import Navbar from '../../components/Navbar';
import { api, getStoredUser } from '../../lib/api';
import { getDateRange } from '../../lib/date-range';
import { AlertTriangle, BookOpenCheck, CalendarDays, RefreshCw, Save } from 'lucide-react';

const reportRoles = ['admin', 'accounting', 'management'];
const money = (value) => `Rp ${(Number(value) || 0).toLocaleString('id-ID')}`;
const dateOnly = (value) => {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
};

const activityLabels = {
  operating: 'Aktivitas operasi',
  investing: 'Aktivitas investasi',
  financing: 'Aktivitas pendanaan',
  transfer: 'Transfer kas internal'
};

export default function FinancialStatementsPage() {
  const today = dateOnly(new Date());
  const [accounts, setAccounts] = useState([]);
  const [openingAccounts, setOpeningAccounts] = useState([]);
  const [openingBalance, setOpeningBalance] = useState(null);
  const [openingDate, setOpeningDate] = useState('');
  const [openingAmounts, setOpeningAmounts] = useState({});
  const [periodMode, setPeriodMode] = useState('custom');
  const [selectedPeriodDate, setSelectedPeriodDate] = useState(today);
  const [startDate, setStartDate] = useState(`${today.slice(0, 4)}-01-01`);
  const [endDate, setEndDate] = useState(today);
  const [report, setReport] = useState(null);
  const [currentUser, setCurrentUser] = useState(null);
  const [loadingOpening, setLoadingOpening] = useState(true);
  const [loadingReport, setLoadingReport] = useState(false);
  const [savingOpening, setSavingOpening] = useState(false);
  const [manualJournals, setManualJournals] = useState([]);
  const [journalDate, setJournalDate] = useState(today);
  const [journalDescription, setJournalDescription] = useState('');
  const [journalLines, setJournalLines] = useState([
    { account_code: '', debit: '', credit: '', cash_flow_activity: '' },
    { account_code: '', debit: '', credit: '', cash_flow_activity: '' }
  ]);
  const [savingJournal, setSavingJournal] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const canManage = reportRoles.includes(String(currentUser?.role || '').toLowerCase());

  const applyPeriodRange = (mode, dateValue) => {
    const range = getDateRange(dateValue, mode);
    const minimumDate = dateOnly(openingBalance?.entry_date);
    setStartDate(minimumDate && range.startDate < minimumDate ? minimumDate : range.startDate);
    setEndDate(range.endDate < minimumDate ? minimumDate : range.endDate);
  };

  const changePeriodMode = (mode) => {
    setPeriodMode(mode);
    if (mode !== 'custom') applyPeriodRange(mode, selectedPeriodDate);
  };

  const changePeriodDate = (dateValue, mode = periodMode) => {
    setSelectedPeriodDate(dateValue);
    if (mode !== 'custom') applyPeriodRange(mode, dateValue);
  };

  const loadOpeningBalances = useCallback(async () => {
    setLoadingOpening(true);
    setError('');
    try {
      const response = await api.getOpeningBalances();
      const data = response?.data;
      if (!Array.isArray(data?.accounts) || !Array.isArray(data?.opening_accounts)) {
        throw new Error('Daftar akun saldo awal tidak valid.');
      }
      const existing = data.opening_balance;
      const amounts = Object.fromEntries(data.opening_accounts.map((account) => [account.code, '']));
      for (const line of existing?.lines || []) {
        amounts[line.account_code] = String(Number(line.debit || line.credit) || '');
      }
      setAccounts(data.accounts);
      setOpeningAccounts(data.opening_accounts);
      setOpeningBalance(existing || null);
      setOpeningDate(dateOnly(existing?.entry_date));
      setOpeningAmounts(amounts);
      if (existing?.entry_date) {
        const effectiveDate = dateOnly(existing.entry_date);
        setStartDate((current) => current < effectiveDate ? effectiveDate : current);
      }
    } catch (requestError) {
      setError(requestError.message || 'Gagal memuat saldo awal.');
    } finally {
      setLoadingOpening(false);
    }
  }, []);

  const loadManualJournals = useCallback(async () => {
    try {
      const response = await api.getFinancialJournals();
      if (!Array.isArray(response?.data)) {
        throw new Error('Daftar jurnal penyesuaian tidak valid.');
      }
      setManualJournals(response.data);
    } catch (requestError) {
      setError(requestError.message || 'Gagal memuat jurnal penyesuaian.');
    }
  }, []);

  const loadReport = useCallback(async () => {
    if (!startDate || !endDate) return;
    setLoadingReport(true);
    setError('');
    try {
      const query = new URLSearchParams({ startDate, endDate });
      const response = await api.getFinancialStatements(`?${query.toString()}`);
      if (!response?.data || typeof response.data.setup_required !== 'boolean') {
        throw new Error('Data laporan keuangan tidak valid.');
      }
      setReport(response.data);
    } catch (requestError) {
      setError(requestError.message || 'Gagal memuat laporan keuangan.');
      setReport(null);
    } finally {
      setLoadingReport(false);
    }
  }, [startDate, endDate]);

  useEffect(() => {
    setCurrentUser(getStoredUser());
    loadOpeningBalances();
  }, [loadOpeningBalances]);

  useEffect(() => {
    if (openingBalance) loadReport();
    else setReport(null);
  }, [openingBalance, loadReport]);
  useEffect(() => {
    if (openingBalance) loadManualJournals();
  }, [openingBalance, loadManualJournals]);

  const totals = useMemo(() => openingAccounts.reduce((result, account) => {
    const amount = Number(openingAmounts[account.code]) || 0;
    result[account.normal_side] += amount;
    return result;
  }, { debit: 0, credit: 0 }), [openingAccounts, openingAmounts]);
  const openingDifference = Math.round((totals.debit - totals.credit) * 100) / 100;
  const openingIsBalanced = Math.abs(openingDifference) <= 0.01;
  const accountsByGroup = useMemo(() => {
    const groups = new Map();
    openingAccounts.forEach((account) => {
      const current = groups.get(account.group) || [];
      current.push(account);
      groups.set(account.group, current);
    });
    return [...groups.entries()];
  }, [openingAccounts]);

  const saveOpeningBalances = async (event) => {
    event.preventDefault();
    setError('');
    setNotice('');
    if (!openingDate) {
      setError('Tanggal saldo awal wajib diisi.');
      return;
    }
    if (!openingIsBalanced) {
      setError('Saldo awal harus seimbang sebelum disimpan.');
      return;
    }
    const balances = openingAccounts.map((account) => ({
      account_code: account.code,
      amount: Number(openingAmounts[account.code]) || 0
    }));
    setSavingOpening(true);
    try {
      const response = await api.saveOpeningBalances({
        effective_date: openingDate,
        balances
      });
      setOpeningBalance(response?.data || null);
      setNotice('Saldo awal pembukuan berhasil disimpan.');
      setStartDate((current) => current < openingDate ? openingDate : current);
    } catch (requestError) {
      setError(requestError.message || 'Gagal menyimpan saldo awal.');
    } finally {
      setSavingOpening(false);
    }
  };

  const updateJournalLine = (index, patch) => {
    setJournalLines((previous) => previous.map((line, lineIndex) =>
      lineIndex === index ? { ...line, ...patch } : line
    ));
  };

  const createJournal = async (event) => {
    event.preventDefault();
    setError('');
    setNotice('');
    const cleanLines = journalLines.map((line) => ({
      ...line,
      debit: Number(line.debit) || 0,
      credit: Number(line.credit) || 0
    }));
    const debit = cleanLines.reduce((sum, line) => sum + line.debit, 0);
    const credit = cleanLines.reduce((sum, line) => sum + line.credit, 0);
    if (!journalDate || !journalDescription.trim() ||
        cleanLines.some((line) => !line.account_code ||
          ((line.debit > 0) === (line.credit > 0))) ||
        Math.abs(debit - credit) > 0.01) {
      setError('Lengkapi jurnal: pilih akun, isi debit atau kredit pada setiap baris, dan pastikan total seimbang.');
      return;
    }

    setSavingJournal(true);
    try {
      await api.createFinancialJournal({
        entry_date: journalDate,
        description: journalDescription.trim(),
        lines: cleanLines.map((line) => ({
          ...line,
          cash_flow_activity: line.cash_flow_activity || null
        }))
      });
      setJournalDescription('');
      setJournalLines([
        { account_code: '', debit: '', credit: '', cash_flow_activity: '' },
        { account_code: '', debit: '', credit: '', cash_flow_activity: '' }
      ]);
      setNotice('Jurnal penyesuaian berhasil dicatat.');
      await Promise.all([loadManualJournals(), loadReport()]);
    } catch (requestError) {
      setError(requestError.message || 'Gagal menyimpan jurnal penyesuaian.');
    } finally {
      setSavingJournal(false);
    }
  };

  const renderAccountRows = (items) => items.map((account) => (
    <label key={account.code} className="grid items-center gap-2 border-t border-slate-100 py-2 sm:grid-cols-[1fr_auto]">
      <span className="text-xs text-slate-700">
        <span className="mr-2 font-mono text-[10px] text-slate-400">{account.code}</span>
        {account.name}
        <span className="ml-1 text-[10px] text-slate-400">
          ({account.normal_side === 'debit' ? 'Debit' : 'Kredit'})
        </span>
      </span>
      <input
        type="number"
        min="0"
        step="any"
        value={openingAmounts[account.code] || ''}
        onChange={(event) => setOpeningAmounts((previous) => ({
          ...previous,
          [account.code]: event.target.value
        }))}
        disabled={!canManage || savingOpening}
        aria-label={`Saldo awal ${account.name}`}
        className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-right text-xs sm:w-48"
        placeholder="0"
      />
    </label>
  ));

  return (
    <div className="flex min-w-0 flex-1 flex-col bg-slate-50">
      <Navbar title="Laporan Keuangan SAK EMKM" />
      <main className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6 md:p-8">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <BookOpenCheck className="h-5 w-5 text-emerald-700" /> Laporan Keuangan SAK EMKM
            </h1>
            <p className="mt-1 max-w-3xl text-xs text-slate-500">
              Posisi keuangan, arus kas metode langsung, laba rugi, dan catatan atas laporan keuangan.
              Angka yang belum didukung sumber transaksi ditandai agar dapat ditindaklanjuti.
            </p>
          </div>
          <Link href="/laba-rugi" className="text-xs font-semibold text-emerald-800 underline">
            Buka rincian Laba Rugi
          </Link>
        </header>

        {error && (
          <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
            {error}
          </div>
        )}
        {notice && (
          <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
            {notice}
          </div>
        )}
        {!canManage && currentUser && (
          <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            Laporan keuangan tersedia untuk admin, accounting, dan management.
          </div>
        )}

        <details open={!openingBalance} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <summary className="cursor-pointer list-none border-b border-slate-200 px-4 py-3 text-sm font-bold text-slate-800">
            Pengaturan saldo awal pembukuan
          </summary>
          {loadingOpening ? (
            <p className="p-4 text-sm text-slate-500">Memuat saldo awal...</p>
          ) : (
            <form onSubmit={saveOpeningBalances} className="space-y-4 p-4">
              <div className="max-w-sm">
                <label htmlFor="opening-date" className="mb-1 block text-xs font-semibold text-slate-600">
                  Tanggal saldo awal berlaku
                </label>
                <input
                  id="opening-date"
                  type="date"
                  required
                  value={openingDate}
                  onChange={(event) => setOpeningDate(event.target.value)}
                  disabled={!canManage || savingOpening}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                />
                <p className="mt-1 text-[10px] text-slate-500">
                  Saldo diisi pada awal tanggal ini; transaksi pada tanggal tersebut akan dihitung setelah saldo awal.
                </p>
              </div>

              {accountsByGroup.map(([group, groupAccounts]) => (
                <section key={group} className="rounded-lg border border-slate-200 px-3">
                  <h2 className="py-2 text-xs font-bold uppercase tracking-wide text-slate-600">{group}</h2>
                  {renderAccountRows(groupAccounts)}
                </section>
              ))}

              <div className={`flex flex-wrap items-center justify-between gap-3 rounded-lg p-3 text-xs ${
                openingIsBalanced
                  ? 'bg-emerald-50 text-emerald-800'
                  : 'bg-amber-50 text-amber-800'
              }`}>
                <span>
                  Debit {money(totals.debit)} · Kredit {money(totals.credit)} ·
                  {' '}Selisih {money(Math.abs(openingDifference))}
                </span>
                <button
                  type="submit"
                  disabled={!canManage || savingOpening || !openingDate || !openingIsBalanced}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {savingOpening
                    ? <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    : <Save className="h-3.5 w-3.5" />}
                  {savingOpening ? 'Menyimpan...' : 'Simpan saldo awal'}
                </button>
              </div>
              {!openingIsBalanced && (
                <p className="text-[11px] text-amber-700">
                  Total debit dan kredit harus sama. Isi saldo ekuitas/modal sesuai catatan pembukuan; sistem tidak membuat angka penyeimbang otomatis.
                </p>
              )}
            </form>
          )}
        </details>

        {openingBalance && (
          <>
            <section className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4">
              <label className="space-y-1">
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Periode laporan
                </span>
                <select
                  value={periodMode}
                  onChange={(event) => changePeriodMode(event.target.value)}
                  className="block rounded-lg border border-slate-200 px-3 py-2 text-xs"
                >
                  <option value="monthly">Bulanan</option>
                  <option value="weekly">Mingguan</option>
                  <option value="custom">Rentang tanggal</option>
                </select>
              </label>
              {periodMode === 'custom' ? (
                <>
                  <label className="space-y-1">
                    <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      Awal periode
                    </span>
                    <input
                      type="date"
                      value={startDate}
                      min={dateOnly(openingBalance.entry_date)}
                      onChange={(event) => {
                        setPeriodMode('custom');
                        setStartDate(event.target.value);
                      }}
                      className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      Tanggal posisi keuangan
                    </span>
                    <input
                      type="date"
                      value={endDate}
                      min={dateOnly(openingBalance.entry_date)}
                      onChange={(event) => {
                        setPeriodMode('custom');
                        setEndDate(event.target.value);
                      }}
                      className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
                    />
                  </label>
                </>
              ) : (
                <>
                  <label className="space-y-1">
                    <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      {periodMode === 'monthly' ? 'Pilih bulan' : 'Pilih tanggal dalam minggu'}
                    </span>
                    <input
                      type={periodMode === 'monthly' ? 'month' : 'date'}
                      value={periodMode === 'monthly' ? selectedPeriodDate.slice(0, 7) : selectedPeriodDate}
                      min={periodMode === 'monthly'
                        ? dateOnly(openingBalance.entry_date).slice(0, 7)
                        : dateOnly(openingBalance.entry_date)}
                      onChange={(event) => {
                        if (!event.target.value) return;
                        changePeriodDate(
                          periodMode === 'monthly' ? `${event.target.value}-01` : event.target.value
                        );
                      }}
                      className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
                    />
                  </label>
                  <p className="pb-2 text-[11px] text-slate-500">
                    Rentang: {startDate} – {endDate}
                  </p>
                </>
              )}
              <button
                type="button"
                onClick={loadReport}
                disabled={loadingReport || !startDate || !endDate}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                {loadingReport
                  ? <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  : <CalendarDays className="h-3.5 w-3.5" />}
                {loadingReport ? 'Memuat laporan...' : 'Tampilkan laporan'}
              </button>
            </section>

            {loadingReport && !report && (
              <p className="rounded-lg border border-slate-200 bg-white p-5 text-sm text-slate-500">
                Menyusun laporan dan menarik data penjualan Amphitheater...
              </p>
            )}
            {report?.warnings?.length > 0 && (
              <section className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                <h2 className="flex items-center gap-2 text-sm font-bold text-amber-900">
                  <AlertTriangle className="h-4 w-4" /> Perlu ditinjau sebelum laporan digunakan
                </h2>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-amber-800">
                  {report.warnings.map((warning, index) => <li key={`${warning}-${index}`}>{warning}</li>)}
                </ul>
              </section>
            )}

            {report?.setup_required && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
                Lengkapi dan simpan saldo awal agar laporan dapat dihitung.
              </p>
            )}

            {report && !report.setup_required && (
              <>
                <section className="grid gap-4 lg:grid-cols-2">
                  <article className="rounded-xl border border-slate-200 bg-white p-4">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-bold text-slate-800">Laporan Posisi Keuangan</h2>
                      <span className={`rounded-full px-2 py-1 text-[10px] font-bold ${
                        report.balance_sheet.balanced
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}>
                        {report.balance_sheet.balanced ? 'Seimbang' : 'Belum seimbang'}
                      </span>
                    </div>
                    <p className="mt-1 text-[10px] text-slate-500">
                      Posisi per {dateOnly(report.period.end_date)}
                    </p>
                    <div className="mt-4 space-y-3">
                      {[
                        ['Aset', report.balance_sheet.assets],
                        ['Liabilitas', report.balance_sheet.liabilities],
                        ['Ekuitas', report.balance_sheet.equity]
                      ].map(([heading, items]) => (
                        <div key={heading}>
                          <h3 className="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">{heading}</h3>
                          {items.map((account) => (
                            <div key={account.code} className="flex justify-between gap-3 py-1 text-xs text-slate-700">
                              <span>{account.code} · {account.name}</span>
                              <span className="shrink-0">{money(account.balance)}</span>
                            </div>
                          ))}
                          {heading === 'Ekuitas' && (
                            <div className="flex justify-between gap-3 border-t border-slate-100 py-1 text-xs font-semibold text-slate-700">
                              <span>Laba (rugi) berjalan</span>
                              <span>{report.balance_sheet.cumulative_profit === null
                                ? 'Belum lengkap'
                                : money(report.balance_sheet.cumulative_profit)}</span>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="mt-3 space-y-1 border-t border-slate-200 pt-3 text-xs font-bold">
                      <div className="flex justify-between"><span>Total Aset</span><span>{money(report.balance_sheet.total_assets)}</span></div>
                      <div className="flex justify-between"><span>Total Liabilitas + Ekuitas</span><span>{money(report.balance_sheet.total_liabilities + report.balance_sheet.total_equity)}</span></div>
                    </div>
                  </article>

                  <article className="rounded-xl border border-slate-200 bg-white p-4">
                    <h2 className="text-sm font-bold text-slate-800">Laporan Arus Kas — Metode Langsung</h2>
                    <p className="mt-1 text-[10px] text-slate-500">
                      Periode {dateOnly(report.period.start_date)} – {dateOnly(report.period.end_date)}
                    </p>
                    <div className="mt-4 space-y-3">
                      <div className="flex justify-between text-xs">
                        <span>Saldo kas, bank, dan dana proses awal</span>
                        <span>{money(report.cash_flow_statement.opening_cash_and_bank)}</span>
                      </div>
                      {report.cash_flow_statement.activities.map((activity) => (
                        <div key={activity.activity} className="rounded-lg bg-slate-50 p-3">
                          <h3 className="text-xs font-bold text-slate-700">
                            {activityLabels[activity.activity] || activity.activity}
                          </h3>
                          <div className="mt-1 flex justify-between text-[11px] text-slate-600">
                            <span>Masuk {money(activity.inflow)}</span>
                            <span>Keluar {money(activity.outflow)}</span>
                          </div>
                          <div className="mt-1 flex justify-between text-xs font-semibold">
                            <span>Arus kas bersih</span><span>{money(activity.net)}</span>
                          </div>
                        </div>
                      ))}
                      <div className="flex justify-between border-t border-slate-200 pt-3 text-xs font-bold">
                        <span>Saldo kas, bank, dan dana proses akhir</span>
                        <span>{money(report.cash_flow_statement.ending_cash_and_bank)}</span>
                      </div>
                    </div>
                  </article>
                </section>

                <section className="grid gap-4 lg:grid-cols-2">
                  <article className="rounded-xl border border-slate-200 bg-white p-4">
                    <h2 className="text-sm font-bold text-slate-800">Ringkasan Laba Rugi</h2>
                    <div className="mt-3 space-y-2 text-xs">
                      <div className="flex justify-between"><span>Pendapatan</span><span>{money(report.income_statement.revenue)}</span></div>
                      <div className="flex justify-between"><span>HPP</span><span>{report.income_statement.cost_of_goods_sold === null
                        ? `Data parsial (${money(report.income_statement.known_cost_of_goods_sold)})`
                        : money(report.income_statement.cost_of_goods_sold)}</span></div>
                      <div className="flex justify-between"><span>Beban operasional</span><span>{money(report.income_statement.operating_expenses)}</span></div>
                      <div className="flex justify-between border-t border-slate-200 pt-2 font-bold">
                        <span>Laba (rugi) bersih</span>
                        <span>{report.income_statement.net_profit === null
                          ? 'Belum lengkap'
                          : money(report.income_statement.net_profit)}</span>
                      </div>
                    </div>
                  </article>

                  <article className="rounded-xl border border-slate-200 bg-white p-4">
                    <h2 className="text-sm font-bold text-slate-800">Catatan atas Laporan Keuangan</h2>
                    <ol className="mt-3 list-decimal space-y-2 pl-4 text-xs leading-relaxed text-slate-600">
                      {report.notes.map((note, index) => <li key={`${index}-${note}`}>{note}</li>)}
                    </ol>
                  </article>
                </section>

                <section className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="mb-3">
                    <h2 className="text-sm font-bold text-slate-800">Jurnal Penyesuaian</h2>
                    <p className="mt-1 text-[10px] text-slate-500">
                      Catat transaksi akrual yang belum berasal dari modul pembelian, overhead, atau kas. Untuk transaksi kas, pilih aktivitas arus kas agar rekonsiliasi tetap tepat.
                    </p>
                  </div>
                  {canManage && (
                    <form onSubmit={createJournal} className="space-y-3">
                      <div className="grid gap-2 sm:grid-cols-[180px_1fr]">
                        <input
                          type="date"
                          required
                          min={dateOnly(openingBalance.entry_date)}
                          value={journalDate}
                          onChange={(event) => setJournalDate(event.target.value)}
                          aria-label="Tanggal jurnal penyesuaian"
                          className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
                        />
                        <input
                          required
                          value={journalDescription}
                          onChange={(event) => setJournalDescription(event.target.value)}
                          placeholder="Keterangan jurnal"
                          aria-label="Keterangan jurnal"
                          className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
                        />
                      </div>
                      {journalLines.map((line, index) => {
                        const selectedAccount = accounts.find((account) => account.code === line.account_code);
                        const cashAccount = ['1010', '1020', '1090'].includes(line.account_code);
                        return (
                          <div key={`journal-line-${index}`} className="grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-[minmax(170px,1.4fr)_minmax(100px,0.8fr)_minmax(100px,0.8fr)_minmax(150px,1fr)_auto]">
                            <select
                              required
                              value={line.account_code}
                              onChange={(event) => updateJournalLine(index, {
                                account_code: event.target.value,
                                cash_flow_activity: ''
                              })}
                              aria-label={`Akun jurnal ${index + 1}`}
                              className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs"
                            >
                              <option value="">Pilih akun</option>
                              {accounts.map((account) => (
                                <option key={account.code} value={account.code}>
                                  {account.code} · {account.name}
                                </option>
                              ))}
                            </select>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={line.debit}
                              onChange={(event) => updateJournalLine(index, {
                                debit: event.target.value,
                                credit: event.target.value ? '' : line.credit
                              })}
                              aria-label={`Debit jurnal ${index + 1}`}
                              placeholder="Debit"
                              className="rounded-lg border border-slate-200 px-2 py-2 text-right text-xs"
                            />
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={line.credit}
                              onChange={(event) => updateJournalLine(index, {
                                credit: event.target.value,
                                debit: event.target.value ? '' : line.debit
                              })}
                              aria-label={`Kredit jurnal ${index + 1}`}
                              placeholder="Kredit"
                              className="rounded-lg border border-slate-200 px-2 py-2 text-right text-xs"
                            />
                            <select
                              value={line.cash_flow_activity}
                              onChange={(event) => updateJournalLine(index, {
                                cash_flow_activity: event.target.value
                              })}
                              disabled={!cashAccount}
                              aria-label={`Aktivitas arus kas jurnal ${index + 1}`}
                              className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs disabled:bg-slate-100"
                            >
                              <option value="">Tanpa klasifikasi arus kas</option>
                              <option value="operating">Operasi</option>
                              <option value="investing">Investasi</option>
                              <option value="financing">Pendanaan</option>
                              <option value="transfer">Transfer internal</option>
                            </select>
                            {journalLines.length > 2 && (
                              <button
                                type="button"
                                onClick={() => setJournalLines((previous) =>
                                  previous.filter((_, lineIndex) => lineIndex !== index)
                                )}
                                aria-label={`Hapus baris jurnal ${index + 1}`}
                                className="text-xs font-semibold text-rose-700"
                              >
                                Hapus
                              </button>
                            )}
                            {selectedAccount && (
                              <span className="sm:col-span-5 text-[10px] text-slate-400">
                                Saldo normal: {selectedAccount.normal_side === 'debit' ? 'debit' : 'kredit'}
                              </span>
                            )}
                          </div>
                        );
                      })}
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setJournalLines((previous) => [
                            ...previous,
                            { account_code: '', debit: '', credit: '', cash_flow_activity: '' }
                          ])}
                          className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700"
                        >
                          Tambah baris
                        </button>
                        <button
                          type="submit"
                          disabled={savingJournal}
                          className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                        >
                          {savingJournal
                            ? <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                            : <Save className="h-3.5 w-3.5" />}
                          {savingJournal ? 'Menyimpan...' : 'Simpan jurnal'}
                        </button>
                      </div>
                    </form>
                  )}
                  <div className="mt-4 border-t border-slate-200 pt-3">
                    <h3 className="text-xs font-bold text-slate-700">Jurnal penyesuaian terbaru</h3>
                    {manualJournals.length ? (
                      <div className="mt-2 divide-y divide-slate-100">
                        {manualJournals.slice(0, 10).map((journal) => (
                          <div key={journal._id} className="flex flex-wrap justify-between gap-2 py-2 text-[11px]">
                            <span className="text-slate-700">
                              {dateOnly(journal.entry_date)} · {journal.description}
                            </span>
                            <span className="text-slate-500">
                              {money(journal.lines.reduce((sum, line) => sum + Number(line.debit || 0), 0))}
                              {' '}· {journal.created_by?.name || 'Pengguna'}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-2 text-[11px] text-slate-500">Belum ada jurnal penyesuaian.</p>
                    )}
                  </div>
                </section>
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
