'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, RefreshCw, Save, Scale } from 'lucide-react';
import Navbar from '../../components/Navbar';
import { api, getStoredUser } from '../../lib/api';

const MAPPING_ROLES = ['admin', 'management', 'purchasing', 'leader'];
const getUnitName = (product) => {
  const unit = product?.unit_id;
  return typeof unit === 'string' ? unit : unit?.name || product?.unit_name || '';
};

export default function IngredientConversionsPage() {
  const [products, setProducts] = useState([]);
  const [coffeeIngredients, setCoffeeIngredients] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [savingProductId, setSavingProductId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [currentUser, setCurrentUser] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [productsResponse, inventoryResponse] = await Promise.all([
        api.getProducts('?include_inactive=true'),
        api.getCoffeeInventory()
      ]);
      const nextProducts = productsResponse?.data;
      const nextIngredients = inventoryResponse?.data?.ingredients;
      if (!Array.isArray(nextProducts) || !Array.isArray(nextIngredients)) {
        throw new Error('Data produk Store atau bahan Amphitheater tidak valid.');
      }

      const ingredientByStoreId = new Map(
        nextIngredients
          .filter((ingredient) => ingredient.store_product_id)
          .map((ingredient) => [ingredient.store_product_id, ingredient])
      );
      setProducts(nextProducts);
      setCoffeeIngredients(nextIngredients);
      setDrafts(Object.fromEntries(nextProducts.map((product) => {
        const mappedIngredient = ingredientByStoreId.get(product._id);
        return [product._id, {
          amphitheaterProductId: mappedIngredient?.product_id || '',
          conversionFactor: String(mappedIngredient?.store_unit_conversion_factor || 1)
        }];
      })));
    } catch (requestError) {
      setError(requestError.message || 'Gagal memuat data konversi bahan baku.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setCurrentUser(getStoredUser());
    loadData();
  }, [loadData]);

  const canManage = MAPPING_ROLES.includes(String(currentUser?.role || '').toLowerCase());
  const ingredientByStoreId = useMemo(() => new Map(
    coffeeIngredients
      .filter((ingredient) => ingredient.store_product_id)
      .map((ingredient) => [ingredient.store_product_id, ingredient])
  ), [coffeeIngredients]);
  const visibleProducts = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return products;
    return products.filter((product) =>
      [product.name, product.sku, getUnitName(product)]
        .some((value) => String(value || '').toLowerCase().includes(query))
    );
  }, [products, search]);

  const updateDraft = (productId, patch) => {
    setDrafts((previous) => ({
      ...previous,
      [productId]: { ...previous[productId], ...patch }
    }));
    setNotice('');
  };

  const saveMapping = async (product) => {
    const draft = drafts[product._id] || {};
    const sourceUnit = getUnitName(product);
    const conversionFactor = Number(draft.conversionFactor);
    if (draft.amphitheaterProductId && !sourceUnit) {
      setError(`Satuan produk Store "${product.name}" belum diatur.`);
      return;
    }
    if (!Number.isFinite(conversionFactor) || conversionFactor <= 0) {
      setError('Faktor konversi harus lebih besar dari nol.');
      return;
    }

    setSavingProductId(product._id);
    setError('');
    setNotice('');
    try {
      await api.mapStoreProductToCoffeeIngredient({
        store_product_id: product._id,
        amphitheater_product_id: draft.amphitheaterProductId || null,
        source_unit: sourceUnit,
        conversion_factor: conversionFactor
      });
      setNotice(`Pemetaan bahan "${product.name}" berhasil disimpan.`);
      await loadData();
    } catch (requestError) {
      setError(requestError.message || `Gagal menyimpan pemetaan "${product.name}".`);
    } finally {
      setSavingProductId('');
    }
  };

  return (
    <div className="flex min-w-0 flex-1 flex-col bg-slate-50">
      <Navbar title="Konversi Bahan Baku" />
      <main className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6 md:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <Scale className="h-5 w-5 text-emerald-700" /> Konversi Bahan Baku
            </h1>
            <p className="mt-1 max-w-3xl text-xs text-slate-500">
              Hubungkan produk pembelian Store dengan bahan Amphitheater dan tentukan jumlah satuan Amphitheater untuk setiap satu satuan Store.
              Isi berat/isi untuk satu satuan pembelian. Contoh: 1 bungkus almond = 250 gram; penerimaan 5 bungkus menambah 5 × 250 = 1.250 gram stok.
            </p>
          </div>
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Muat ulang
          </button>
        </div>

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

        {!canManage && !loading && (
          <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            Pengaturan pemetaan dan konversi hanya dapat diubah oleh admin, manajemen, purchasing, atau leader.
          </div>
        )}

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
            <div>
              <h2 className="text-sm font-bold text-slate-800">Pemetaan produk dan bahan</h2>
              <p className="mt-1 text-[10px] text-slate-500">
                Faktor konversi dipakai saat penerimaan stok dan perhitungan HPP.
              </p>
            </div>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Cari nama, SKU, atau satuan..."
              aria-label="Cari produk Store"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs sm:max-w-xs"
            />
          </div>

          {loading ? (
            <p className="p-5 text-sm text-slate-500">Memuat produk dan bahan Amphitheater...</p>
          ) : !products.length ? (
            <p className="p-5 text-sm text-slate-500">Belum ada produk di Baraja Store.</p>
          ) : !visibleProducts.length ? (
            <p className="p-5 text-sm text-slate-500">Tidak ada produk yang cocok dengan pencarian.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {visibleProducts.map((product) => {
                const draft = drafts[product._id] || {};
                const currentMapping = ingredientByStoreId.get(product._id);
                const availableIngredients = coffeeIngredients.filter((ingredient) =>
                  !ingredient.store_product_id ||
                  ingredient.store_product_id === product._id
                );
                const selectedIngredient = coffeeIngredients.find(
                  (ingredient) => ingredient.product_id === draft.amphitheaterProductId
                );
                const conversionFactor = Number(draft.conversionFactor);
                const canSave = canManage &&
                  (!draft.amphitheaterProductId || Boolean(getUnitName(product))) &&
                  Number.isFinite(conversionFactor) &&
                  conversionFactor > 0 &&
                  savingProductId !== product._id;

                return (
                  <article key={product._id} className="grid gap-3 p-4 lg:grid-cols-[minmax(180px,1fr)_minmax(220px,1.3fr)_minmax(170px,0.8fr)_auto] lg:items-center">
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-semibold text-slate-800">{product.name}</h3>
                      <p className="mt-1 text-[10px] text-slate-500">
                        SKU {product.sku || '-'} · {getUnitName(product) || 'Satuan belum diatur'}
                      </p>
                    </div>
                    <label className="space-y-1">
                      <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Bahan Amphitheater
                      </span>
                      <select
                        value={draft.amphitheaterProductId || ''}
                        onChange={(event) => updateDraft(product._id, {
                          amphitheaterProductId: event.target.value,
                          conversionFactor: '1'
                        })}
                        disabled={!canManage || loading || Boolean(savingProductId)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs disabled:opacity-60"
                      >
                        <option value="">Tidak dipetakan</option>
                        {availableIngredients.map((ingredient) => (
                          <option key={ingredient.product_id} value={ingredient.product_id}>
                            {ingredient.name} · {ingredient.sku} · {ingredient.unit}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Konversi: 1 {getUnitName(product) || 'satuan Store'} =
                      </span>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min="0.0000001"
                          step="any"
                          value={draft.conversionFactor || ''}
                          onChange={(event) => updateDraft(product._id, {
                            conversionFactor: event.target.value
                          })}
                          disabled={!canManage || !draft.amphitheaterProductId || Boolean(savingProductId)}
                          aria-label={`Faktor konversi ${product.name}`}
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs disabled:bg-slate-50 disabled:opacity-60"
                        />
                        <span className="shrink-0 text-[10px] text-slate-500">
                          {selectedIngredient?.unit || currentMapping?.unit || 'satuan Amphitheater'}
                        </span>
                      </div>
                    </label>
                    <button
                      type="button"
                      onClick={() => saveMapping(product)}
                      disabled={!canSave || loading}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {savingProductId === product._id
                        ? <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                        : draft.amphitheaterProductId
                          ? <ArrowLeftRight className="h-3.5 w-3.5" />
                          : <Save className="h-3.5 w-3.5" />}
                      {savingProductId === product._id
                        ? 'Menyimpan...'
                        : draft.amphitheaterProductId
                          ? 'Simpan'
                          : currentMapping
                            ? 'Hapus pemetaan'
                            : 'Simpan'}
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
