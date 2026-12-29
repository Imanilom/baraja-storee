'use client';

import { useEffect, useMemo, useState } from 'react';
import Navbar from '../../../components/Navbar';
import { api, getStoredUser } from '../../../lib/api';
import { ClipboardCheck, Download, RefreshCw, Save } from 'lucide-react';

const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const quantity = (value) => Number(value || 0).toLocaleString('id-ID', { maximumFractionDigits: 3 });
const money = (value) => `Rp ${Number(value || 0).toLocaleString('id-ID', { maximumFractionDigits: 0 })}`;

export default function StandaloneStockPage() {
  const [items, setItems] = useState([]);
  const [opnames, setOpnames] = useState([]);
  const [counts, setCounts] = useState({});
  const [minimumStocks, setMinimumStocks] = useState({});
  const [countDate, setCountDate] = useState(today);
  const [reportDate, setReportDate] = useState(today);
  const [reportPic, setReportPic] = useState(() => getStoredUser()?.name || '');
  const [opnameNote, setOpnameNote] = useState('');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [stockFilter, setStockFilter] = useState('all');
  const [sortBy, setSortBy] = useState('name');
  const [loading, setLoading] = useState(true);
  const [canManage, setCanManage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadData = async () => {
    const [itemResponse, opnameResponse] = await Promise.all([
      api.getStandaloneStockItems(),
      api.getStandaloneStockOpnames()
    ]);
    if (!Array.isArray(itemResponse?.data) || !Array.isArray(opnameResponse?.data)) {
      throw new Error('Data inventaris master tidak valid.');
    }
    setItems(itemResponse.data);
    setOpnames(opnameResponse.data);
    setCounts(Object.fromEntries(itemResponse.data.map((item) => [item.product_id, ''])));
    setMinimumStocks(Object.fromEntries(itemResponse.data.map((item) => [
      item.product_id,
      String(item.minimum_stock ?? 0)
    ])));
  };

  useEffect(() => {
    const role = getStoredUser()?.role;
    setCanManage(['admin', 'management', 'purchasing', 'accounting', 'leader', 'receiver'].includes(role));
    let active = true;
    Promise.all([api.getStandaloneStockItems(), api.getStandaloneStockOpnames()])
      .then(([itemResponse, opnameResponse]) => {
        if (!Array.isArray(itemResponse?.data) || !Array.isArray(opnameResponse?.data)) {
          throw new Error('Data inventaris master tidak valid.');
        }
        if (active) {
          setItems(itemResponse.data);
          setOpnames(opnameResponse.data);
          setCounts(Object.fromEntries(itemResponse.data.map((item) => [item.product_id, ''])));
          setMinimumStocks(Object.fromEntries(itemResponse.data.map((item) => [
            item.product_id,
            String(item.minimum_stock ?? 0)
          ])));
        }
      })
      .catch((requestError) => {
        if (active) setError(requestError.message || 'Gagal memuat barang master.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const categories = useMemo(() => [...new Set(
    items.map((item) => item.category || 'Umum')
  )].sort((left, right) => left.localeCompare(right, 'id-ID')), [items]);
  const filteredItems = useMemo(() => {
    const keyword = search.trim().toLocaleLowerCase('id-ID');
    const filtered = items.filter((item) => {
      const currentStock = Number(item.current_stock) || 0;
      const minimumStock = Number(item.minimum_stock) || 0;
      const isLow = minimumStock > 0 && currentStock <= minimumStock;
      const matchesSearch = !keyword ||
        `${item.name} ${item.sku || ''} ${item.category || ''}`
          .toLocaleLowerCase('id-ID').includes(keyword);
      const matchesCategory = categoryFilter === 'all' ||
        (item.category || 'Umum') === categoryFilter;
      const matchesStock = stockFilter === 'all' ||
        (stockFilter === 'low' && isLow) ||
        (stockFilter === 'in_stock' && currentStock > 0) ||
        (stockFilter === 'out_of_stock' && currentStock === 0);
      return matchesSearch && matchesCategory && matchesStock;
    });

    return filtered.sort((left, right) => {
      if (sortBy === 'category') {
        return (left.category || 'Umum').localeCompare(right.category || 'Umum', 'id-ID') ||
          left.name.localeCompare(right.name, 'id-ID');
      }
      if (sortBy === 'stock_high') return Number(right.current_stock) - Number(left.current_stock);
      if (sortBy === 'stock_low') return Number(left.current_stock) - Number(right.current_stock);
      return left.name.localeCompare(right.name, 'id-ID');
    });
  }, [items, search, categoryFilter, stockFilter, sortBy]);
  const lowStockCount = items.filter((item) =>
    Number(item.minimum_stock) > 0 &&
    Number(item.current_stock) <= Number(item.minimum_stock)
  ).length;
  const inventoryValue = items.reduce((total, item) =>
    total + Number(item.current_stock || 0) * Number(item.unit_price || 0), 0
  );

  const saveMinimum = async (item) => {
    const value = minimumStocks[item.product_id];
    if (value === '' || !Number.isFinite(Number(value)) || Number(value) < 0) {
      setError('Stok minimum harus berupa angka nol atau lebih.');
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api.updateStandaloneStockItem(item.product_id, { minimumStock: Number(value) });
      setMessage(`Batas minimum ${item.name} berhasil diperbarui.`);
      await loadData();
    } catch (requestError) {
      setError(requestError.message || 'Gagal menyimpan stok minimum.');
    } finally {
      setBusy(false);
    }
  };

  const saveOpname = async () => {
    setError('');
    setMessage('');
    if (!items.length) {
      setError('Belum ada barang aktif di master bahan untuk dihitung.');
      return;
    }
    const invalidCount = items.some((item) => {
      const value = Number(counts[item.product_id]);
      return counts[item.product_id] === '' || !Number.isFinite(value) || value < 0;
    });
    if (invalidCount) {
      setError('Isi jumlah hitung yang valid dan tidak negatif untuk seluruh barang master.');
      return;
    }
    setBusy(true);
    try {
      const response = await api.recordStandaloneStockOpname({
        countedAt: `${countDate}T12:00:00`,
        note: opnameNote,
        items: items.map((item) => ({
          productId: item.product_id,
          countedQuantity: Number(counts[item.product_id])
        }))
      });
      if (!response?.data?._id) throw new Error('Stock opname tidak berhasil direkam.');
      setMessage(`Stock opname tersimpan untuk ${items.length} barang master. Saldo sudah disesuaikan.`);
      setOpnameNote('');
      await loadData();
    } catch (requestError) {
      setError(requestError.message || 'Gagal menyimpan stock opname.');
    } finally {
      setBusy(false);
    }
  };

  const downloadReport = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await api.exportStandaloneStockReport(
        { reportDate, pic: reportPic },
        `Laporan-Stok-Mandiri-${reportDate}.xlsx`
      );
      setMessage('Laporan stok mandiri berhasil diunduh.');
    } catch (requestError) {
      setError(requestError.message || 'Gagal mengunduh laporan stok mandiri.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-w-0 flex-1 flex-col bg-slate-50">
      <Navbar title="Stok Mandiri & Stock Opname" />
      <main className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6 md:p-8">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Stok Mandiri & Stock Opname</h1>
            <p className="mt-1 max-w-3xl text-sm text-slate-600">
              Barang dan satuan otomatis mengikuti master bahan aktif. Transaksi pembelian menambah saldo,
              sedangkan stock opname menyesuaikan saldo mandiri tanpa mengubah stok Baraja Store atau Baraja Coffee.
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              setLoading(true);
              setError('');
              try { await loadData(); } catch (requestError) {
                setError(requestError.message || 'Gagal memuat inventaris master.');
              } finally { setLoading(false); }
            }}
            disabled={loading || busy}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"
          >
            <RefreshCw className="h-4 w-4" /> Muat ulang
          </button>
        </header>

        {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
        {message && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</div>}

        <section className="grid gap-3 sm:grid-cols-3">
          {[
            ['Barang master aktif', quantity(items.length)],
            ['Perlu restock', quantity(lowStockCount)],
            ['Nilai persediaan', money(inventoryValue)]
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
              <p className="mt-1 text-xl font-bold text-slate-900">{loading ? '…' : value}</p>
            </div>
          ))}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="mb-3">
            <h2 className="font-bold text-slate-900">Laporan inventori</h2>
            <p className="mt-1 text-xs text-slate-500">
              Unduh Excel dengan sheet Stok Mandiri dan Keseluruhan, dikelompokkan per kategori seperti format SO Weekly.
            </p>
          </div>
          <form onSubmit={downloadReport} className="flex flex-wrap items-end gap-3">
            <label className="text-xs font-semibold text-slate-600">
              Tanggal laporan
              <input type="date" required value={reportDate} onChange={(event) => setReportDate(event.target.value)} className="mt-1 block rounded-lg border border-slate-200 p-2 text-sm" />
            </label>
            <label className="min-w-52 flex-1 text-xs font-semibold text-slate-600">
              PIC
              <input required value={reportPic} onChange={(event) => setReportPic(event.target.value)} placeholder="Nama PIC" className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-sm font-normal" />
            </label>
            <button type="submit" disabled={busy || loading || !items.length} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              <Download className="h-4 w-4" /> {busy ? 'Menyiapkan…' : 'Unduh laporan Excel'}
            </button>
          </form>
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="space-y-3 border-b border-slate-100 p-4">
            <div>
              <h2 className="font-bold text-slate-900">Barang dari master bahan</h2>
              <p className="mt-1 text-xs text-slate-500">
                Saldo dimulai dari transaksi sejak stok mandiri aktif; setelah opname, saldo mengikuti hitungan terakhir dan pembelian sesudahnya. Barang master baru otomatis muncul di sini.
              </p>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <input
                type="search"
                aria-label="Cari barang master"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Cari nama atau SKU"
                className="rounded-lg border border-slate-200 p-2 text-sm"
              />
              <label className="text-xs font-semibold text-slate-600">
                Kategori
                <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-200 bg-white p-2 text-sm font-normal text-slate-800">
                  <option value="all">Semua kategori</option>
                  {categories.map((category) => <option key={category} value={category}>{category}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-600">
                Kondisi stok
                <select value={stockFilter} onChange={(event) => setStockFilter(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-200 bg-white p-2 text-sm font-normal text-slate-800">
                  <option value="all">Semua kondisi</option>
                  <option value="low">Perlu restock</option>
                  <option value="in_stock">Ada stok</option>
                  <option value="out_of_stock">Stok kosong</option>
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-600">
                Urutkan
                <select value={sortBy} onChange={(event) => setSortBy(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-200 bg-white p-2 text-sm font-normal text-slate-800">
                  <option value="name">Nama A–Z</option>
                  <option value="category">Kategori</option>
                  <option value="stock_high">Stok tertinggi</option>
                  <option value="stock_low">Stok terendah</option>
                </select>
              </label>
            </div>
            <div className="flex items-center justify-between gap-3 text-xs text-slate-500">
              <span>Menampilkan {filteredItems.length} dari {items.length} barang</span>
              {(search || categoryFilter !== 'all' || stockFilter !== 'all' || sortBy !== 'name') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setCategoryFilter('all');
                    setStockFilter('all');
                    setSortBy('name');
                  }}
                  className="font-semibold text-emerald-700 hover:text-emerald-800"
                >
                  Atur ulang filter
                </button>
              )}
            </div>
          </div>
          {loading ? <p className="p-4 text-sm text-slate-500">Memuat barang master…</p> : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead className="bg-slate-100 text-xs text-slate-600">
                  <tr>{['Barang master', 'Kategori', 'Saldo mandiri', 'Stok minimum', 'Harga satuan', 'Status', ''].map((heading) => <th key={heading} className="whitespace-nowrap p-3">{heading}</th>)}</tr>
                </thead>
                <tbody>
                  {filteredItems.map((item) => {
                    const low = Number(item.minimum_stock) > 0 &&
                      Number(item.current_stock) <= Number(item.minimum_stock);
                    return (
                      <tr key={item.product_id} className="border-t border-slate-100">
                        <td className="p-3"><span className="block font-semibold text-slate-800">{item.name}</span><span className="text-xs text-slate-500">{item.sku || 'Tanpa SKU'} · {item.unit}</span></td>
                        <td className="p-3">{item.category || 'Umum'}</td>
                        <td className="p-3 font-semibold">{quantity(item.current_stock)} {item.unit}</td>
                        <td className="p-3">
                          {canManage
                            ? <input aria-label={`Stok minimum ${item.name}`} type="number" min="0" step="0.001" value={minimumStocks[item.product_id] ?? '0'} onChange={(event) => setMinimumStocks((current) => ({ ...current, [item.product_id]: event.target.value }))} disabled={busy} className="w-28 rounded border border-slate-200 p-2 text-sm" />
                            : `${quantity(item.minimum_stock)} ${item.unit}`}
                        </td>
                        <td className="p-3">{money(item.unit_price)}</td>
                        <td className="p-3"><span className={`rounded-full px-2 py-1 text-xs font-semibold ${low ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>{low ? 'Perlu restock' : 'Aman'}</span></td>
                        <td className="p-3">{canManage && Number(minimumStocks[item.product_id]) !== Number(item.minimum_stock || 0) && <button type="button" onClick={() => saveMinimum(item)} disabled={busy} className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-50"><Save className="h-3.5 w-3.5" /> Simpan</button>}</td>
                      </tr>
                    );
                  })}
                  {!filteredItems.length && <tr><td colSpan="7" className="p-6 text-center text-sm text-slate-500">{items.length ? 'Barang tidak ditemukan.' : 'Belum ada barang aktif di master bahan.'}</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {canManage && <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="h-5 w-5 text-emerald-700" />
            <div>
              <h2 className="font-bold text-slate-900">Stock opname</h2>
              <p className="mt-1 text-xs text-slate-500">Masukkan hitungan fisik untuk semua barang master aktif. Filter daftar di atas tidak mengubah daftar stock opname.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-xs font-semibold text-slate-600">
              Tanggal hitung
              <input type="date" value={countDate} onChange={(event) => setCountDate(event.target.value)} className="mt-1 block rounded-lg border border-slate-200 p-2 text-sm" />
            </label>
            <label className="min-w-52 flex-1 text-xs font-semibold text-slate-600">
              Catatan (opsional)
              <input value={opnameNote} onChange={(event) => setOpnameNote(event.target.value)} placeholder="Contoh: Hitung gudang belakang" className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-sm font-normal" />
            </label>
            <button type="button" onClick={saveOpname} disabled={busy || loading || !items.length} className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              <ClipboardCheck className="h-4 w-4" /> {busy ? 'Menyimpan…' : 'Simpan stock opname'}
            </button>
          </div>
          <div className="max-h-[28rem] overflow-auto">
            <table className="min-w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-100 text-slate-600"><tr>{['Barang master', 'Saldo sistem', 'Hitung fisik', 'Selisih'].map((heading) => <th key={heading} className="whitespace-nowrap p-2">{heading}</th>)}</tr></thead>
              <tbody>
                {items.map((item) => {
                  const counted = Number(counts[item.product_id]);
                  const difference = Number.isFinite(counted) ? counted - Number(item.current_stock) : 0;
                  return (
                    <tr key={item.product_id} className="border-t border-slate-100">
                      <td className="p-2 font-semibold">{item.name}<span className="ml-1 font-normal text-slate-500">({item.unit})</span></td>
                      <td className="p-2">{quantity(item.current_stock)}</td>
                      <td className="w-40 p-2"><input aria-label={`Jumlah hitung ${item.name}`} type="number" min="0" step="0.001" value={counts[item.product_id] ?? ''} onChange={(event) => setCounts((current) => ({ ...current, [item.product_id]: event.target.value }))} disabled={busy} className="w-32 rounded border border-slate-200 p-2 text-sm" /></td>
                      <td className={`p-2 font-semibold ${difference < 0 ? 'text-rose-700' : difference > 0 ? 'text-emerald-700' : 'text-slate-500'}`}>{difference > 0 ? '+' : ''}{quantity(difference)} {item.unit}</td>
                    </tr>
                  );
                })}
                {!items.length && <tr><td colSpan="4" className="p-4 text-center text-slate-500">Tidak ada barang master aktif untuk dihitung.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>}

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-100 p-4"><h2 className="font-bold text-slate-900">Riwayat stock opname</h2></div>
          {opnames.length ? (
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead className="bg-slate-100 text-xs text-slate-600"><tr>{['Tanggal', 'Dicatat oleh', 'Jumlah barang', 'Selisih', 'Catatan'].map((heading) => <th key={heading} className="whitespace-nowrap p-3">{heading}</th>)}</tr></thead>
                <tbody>{opnames.map((opname) => {
                  const changed = opname.items.filter((item) => Number(item.difference) !== 0).length;
                  return <tr key={opname._id} className="border-t border-slate-100">
                    <td className="whitespace-nowrap p-3">{new Date(opname.counted_at).toLocaleDateString('id-ID')}</td>
                    <td className="p-3">{opname.recorded_by || 'Pengguna'}</td>
                    <td className="p-3">{opname.items.length}</td>
                    <td className="p-3">{changed} barang</td>
                    <td className="p-3">{opname.note || '-'}</td>
                  </tr>;
                })}</tbody>
              </table>
            </div>
          ) : <p className="p-4 text-sm text-slate-500">Belum ada riwayat stock opname.</p>}
        </section>
      </main>
    </div>
  );
}
