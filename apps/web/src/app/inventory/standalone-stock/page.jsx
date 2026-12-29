'use client';

import { useEffect, useMemo, useState } from 'react';
import Navbar from '../../../components/Navbar';
import { api, getStoredUser } from '../../../lib/api';
import { ClipboardCheck, PackagePlus, Pencil, RefreshCw, Save } from 'lucide-react';

const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const quantity = (value) => Number(value || 0).toLocaleString('id-ID', { maximumFractionDigits: 3 });
const money = (value) => `Rp ${Number(value || 0).toLocaleString('id-ID', { maximumFractionDigits: 0 })}`;
const emptyForm = () => ({
  name: '',
  sku: '',
  category: '',
  unit: '',
  currentStock: '0',
  minimumStock: '0',
  unitPrice: '0'
});

function toPayload(form) {
  return {
    ...form,
    currentStock: Number(form.currentStock),
    minimumStock: Number(form.minimumStock),
    unitPrice: Number(form.unitPrice)
  };
}

export default function StandaloneStockPage() {
  const [items, setItems] = useState([]);
  const [opnames, setOpnames] = useState([]);
  const [counts, setCounts] = useState({});
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState('');
  const [countDate, setCountDate] = useState(today);
  const [opnameNote, setOpnameNote] = useState('');
  const [search, setSearch] = useState('');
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
      throw new Error('Data stok mandiri tidak valid.');
    }
    setItems(itemResponse.data);
    setOpnames(opnameResponse.data);
    setCounts(Object.fromEntries(itemResponse.data.map((item) => [item._id, ''])));
  };

  useEffect(() => {
    const role = getStoredUser()?.role;
    setCanManage(['admin', 'management', 'purchasing', 'accounting', 'leader', 'receiver'].includes(role));
    let active = true;
    Promise.all([api.getStandaloneStockItems(), api.getStandaloneStockOpnames()])
      .then(([itemResponse, opnameResponse]) => {
        if (!Array.isArray(itemResponse?.data) || !Array.isArray(opnameResponse?.data)) {
          throw new Error('Data stok mandiri tidak valid.');
        }
        if (active) {
          setItems(itemResponse.data);
          setOpnames(opnameResponse.data);
          setCounts(Object.fromEntries(itemResponse.data.map((item) => [item._id, ''])));
        }
      })
      .catch((requestError) => {
        if (active) setError(requestError.message || 'Gagal memuat stok mandiri.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const filteredItems = useMemo(() => {
    const keyword = search.trim().toLocaleLowerCase('id-ID');
    if (!keyword) return items;
    return items.filter((item) =>
      `${item.name} ${item.sku || ''} ${item.category || ''}`
        .toLocaleLowerCase('id-ID').includes(keyword)
    );
  }, [items, search]);
  const lowStockCount = items.filter((item) =>
    Number(item.current_stock) <= Number(item.minimum_stock || 0)
  ).length;
  const inventoryValue = items.reduce((total, item) =>
    total + Number(item.current_stock || 0) * Number(item.unit_price || 0), 0
  );

  const resetForm = () => {
    setForm(emptyForm());
    setEditingId('');
  };

  const saveItem = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (editingId) {
        await api.updateStandaloneStockItem(editingId, toPayload(form));
        setMessage('Barang dan saldo stok berhasil diperbarui.');
      } else {
        await api.createStandaloneStockItem(toPayload(form));
        setMessage('Barang berhasil ditambahkan ke stok mandiri.');
      }
      resetForm();
      await loadData();
    } catch (requestError) {
      setError(requestError.message || 'Gagal menyimpan barang.');
    } finally {
      setBusy(false);
    }
  };

  const editItem = (item) => {
    setEditingId(item._id);
    setForm({
      name: item.name || '',
      sku: item.sku || '',
      category: item.category || '',
      unit: item.unit || '',
      currentStock: String(item.current_stock ?? 0),
      minimumStock: String(item.minimum_stock ?? 0),
      unitPrice: String(item.unit_price ?? 0)
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const saveOpname = async () => {
    setError('');
    setMessage('');
    if (!items.length) {
      setError('Tambahkan barang ke inventaris sebelum melakukan stock opname.');
      return;
    }
    const invalidCount = items.some((item) => {
      const value = Number(counts[item._id]);
      return counts[item._id] === '' || !Number.isFinite(value) || value < 0;
    });
    if (invalidCount) {
      setError('Isi jumlah hitung yang valid dan tidak negatif untuk seluruh barang.');
      return;
    }
    setBusy(true);
    try {
      const response = await api.recordStandaloneStockOpname({
        countedAt: `${countDate}T12:00:00`,
        note: opnameNote,
        items: items.map((item) => ({
          itemId: item._id,
          countedQuantity: Number(counts[item._id])
        }))
      });
      if (!response?.data?._id) throw new Error('Stock opname tidak berhasil direkam.');
      setMessage(`Stock opname tersimpan untuk ${items.length} barang. Saldo mandiri sudah diperbarui.`);
      setOpnameNote('');
      await loadData();
    } catch (requestError) {
      setError(requestError.message || 'Gagal menyimpan stock opname.');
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
              Inventaris terpisah dengan master barang, saldo, stok minimum, dan riwayat hitung sendiri.
              Tidak membaca atau mengubah stok Baraja Store maupun Baraja Coffee.
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              setLoading(true);
              setError('');
              try { await loadData(); } catch (requestError) {
                setError(requestError.message || 'Gagal memuat stok mandiri.');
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
            ['Jenis barang', quantity(items.length)],
            ['Perlu restock', quantity(lowStockCount)],
            ['Nilai persediaan', money(inventoryValue)]
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
              <p className="mt-1 text-xl font-bold text-slate-900">{loading ? '…' : value}</p>
            </div>
          ))}
        </section>

        {canManage && <section className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="mb-3 flex items-center gap-2">
            <PackagePlus className="h-5 w-5 text-emerald-700" />
            <h2 className="font-bold text-slate-900">{editingId ? 'Edit barang & saldo' : 'Tambah barang mandiri'}</h2>
          </div>
          <form onSubmit={saveItem} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ['name', 'Nama barang', 'Contoh: Kemasan gelas'],
              ['sku', 'SKU / kode (opsional)', 'Kode barang'],
              ['category', 'Kategori', 'Contoh: Kemasan'],
              ['unit', 'Satuan', 'pcs, kg, liter'],
              ['currentStock', 'Saldo stok', '0'],
              ['minimumStock', 'Stok minimum', '0'],
              ['unitPrice', 'Harga satuan (Rp)', '0']
            ].map(([key, label, placeholder]) => (
              <label key={key} className="text-xs font-semibold text-slate-600">
                {label}
                <input
                  type={['currentStock', 'minimumStock', 'unitPrice'].includes(key) ? 'number' : 'text'}
                  min={['currentStock', 'minimumStock', 'unitPrice'].includes(key) ? '0' : undefined}
                  step={['currentStock', 'minimumStock'].includes(key) ? '0.001' : key === 'unitPrice' ? '1' : undefined}
                  required={key === 'name' || key === 'unit'}
                  value={form[key]}
                  onChange={(event) => setForm((current) => ({ ...current, [key]: event.target.value }))}
                  placeholder={placeholder}
                  disabled={busy}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2.5 text-sm font-normal text-slate-900"
                />
              </label>
            ))}
            <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4">
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                <Save className="h-4 w-4" /> {busy ? 'Menyimpan…' : editingId ? 'Simpan perubahan' : 'Tambah barang'}
              </button>
              {editingId && (
                <button type="button" onClick={resetForm} disabled={busy} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700">
                  Batal edit
                </button>
              )}
            </div>
          </form>
        </section>}

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-100 p-4">
            <div>
              <h2 className="font-bold text-slate-900">Inventaris mandiri</h2>
              <p className="mt-1 text-xs text-slate-500">Edit barang untuk memperbarui saldo atau batas minimum stok.</p>
            </div>
            <input
              type="search"
              aria-label="Cari barang inventaris mandiri"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Cari nama, SKU, kategori"
              className="w-full rounded-lg border border-slate-200 p-2 text-sm sm:w-64"
            />
          </div>
          {loading ? <p className="p-4 text-sm text-slate-500">Memuat inventaris…</p> : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead className="bg-slate-100 text-xs text-slate-600">
                  <tr>{['Barang', 'Kategori', 'Saldo', 'Min.', 'Harga satuan', 'Status', ''].map((heading) => <th key={heading} className="whitespace-nowrap p-3">{heading}</th>)}</tr>
                </thead>
                <tbody>
                  {filteredItems.map((item) => {
                    const low = Number(item.current_stock) <= Number(item.minimum_stock || 0);
                    return (
                      <tr key={item._id} className="border-t border-slate-100">
                        <td className="p-3"><span className="block font-semibold text-slate-800">{item.name}</span><span className="text-xs text-slate-500">{item.sku || 'Tanpa SKU'} · {item.unit}</span></td>
                        <td className="p-3">{item.category || 'Umum'}</td>
                        <td className="p-3 font-semibold">{quantity(item.current_stock)} {item.unit}</td>
                        <td className="p-3">{quantity(item.minimum_stock)} {item.unit}</td>
                        <td className="p-3">{money(item.unit_price)}</td>
                        <td className="p-3"><span className={`rounded-full px-2 py-1 text-xs font-semibold ${low ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>{low ? 'Perlu restock' : 'Aman'}</span></td>
                        <td className="p-3">{canManage && <button type="button" onClick={() => editItem(item)} disabled={busy} className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-50"><Pencil className="h-3.5 w-3.5" /> Edit</button>}</td>
                      </tr>
                    );
                  })}
                  {!filteredItems.length && <tr><td colSpan="7" className="p-6 text-center text-sm text-slate-500">{items.length ? 'Barang tidak ditemukan.' : 'Belum ada barang. Tambahkan barang untuk memulai.'}</td></tr>}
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
              <p className="mt-1 text-xs text-slate-500">Catat jumlah fisik. Setelah disimpan, jumlah hitung menjadi saldo baru inventaris mandiri.</p>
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
              <thead className="sticky top-0 bg-slate-100 text-slate-600"><tr>{['Barang', 'Saldo sistem', 'Hitung fisik', 'Selisih'].map((heading) => <th key={heading} className="whitespace-nowrap p-2">{heading}</th>)}</tr></thead>
              <tbody>
                {items.map((item) => {
                  const counted = Number(counts[item._id]);
                  const difference = Number.isFinite(counted) ? counted - Number(item.current_stock) : 0;
                  return (
                    <tr key={item._id} className="border-t border-slate-100">
                      <td className="p-2 font-semibold">{item.name}<span className="ml-1 font-normal text-slate-500">({item.unit})</span></td>
                      <td className="p-2">{quantity(item.current_stock)}</td>
                      <td className="w-40 p-2"><input aria-label={`Jumlah hitung ${item.name}`} type="number" min="0" step="0.001" value={counts[item._id] ?? ''} onChange={(event) => setCounts((current) => ({ ...current, [item._id]: event.target.value }))} disabled={busy} className="w-32 rounded border border-slate-200 p-2 text-sm" /></td>
                      <td className={`p-2 font-semibold ${difference < 0 ? 'text-rose-700' : difference > 0 ? 'text-emerald-700' : 'text-slate-500'}`}>{difference > 0 ? '+' : ''}{quantity(difference)} {item.unit}</td>
                    </tr>
                  );
                })}
                {!items.length && <tr><td colSpan="4" className="p-4 text-center text-slate-500">Tidak ada barang untuk dihitung.</td></tr>}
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
