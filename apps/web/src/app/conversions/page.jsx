'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Pencil, Plus, RefreshCw, Save, Scale, X } from 'lucide-react';
import Navbar from '../../components/Navbar';
import { api, getStoredUser } from '../../lib/api';
import { getCoffeeCategory } from '../../lib/coffee-inventory';

const MAPPING_ROLES = ['admin', 'management', 'purchasing', 'leader'];
const COMMON_INVENTORY_UNITS = ['gram', 'kilogram', 'milligram', 'liter', 'milliliter', 'pcs', 'buah'];
const getUnitName = (product) => {
  const unit = product?.unit_id;
  return typeof unit === 'string' ? unit : unit?.name || unit?.abbreviation || product?.unit_name || '';
};

const normalizeUnit = (value) => String(value || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .trim()
  .toLowerCase()
  .replace(/[^a-z0-9]/g, '');

function getKnownConversionFactor(sourceUnit, targetUnit) {
  const aliases = {
    kilogram: 'kg', kilograms: 'kg', kilo: 'kg', kilos: 'kg',
    gram: 'g', grams: 'g', gr: 'g',
    milligram: 'mg', milligrams: 'mg',
    litre: 'l', liter: 'l', liters: 'l', litres: 'l', ltr: 'l',
    millilitre: 'ml', milliliter: 'ml', milliliters: 'ml', millilitres: 'ml',
    piece: 'pcs', pieces: 'pcs', pc: 'pcs', buah: 'pcs'
  };
  const canonicalize = (value) => {
    const key = normalizeUnit(value);
    return aliases[key] || key;
  };
  const source = canonicalize(sourceUnit);
  const target = canonicalize(targetUnit);
  if (!source || !target) return null;
  if (source === target) return 1;
  const scales = {
    kg: ['mass', 1000], g: ['mass', 1], mg: ['mass', 0.001],
    l: ['volume', 1000], ml: ['volume', 1],
    pcs: ['count', 1]
  };
  const sourceScale = scales[source];
  const targetScale = scales[target];
  if (!sourceScale || !targetScale || sourceScale[0] !== targetScale[0]) return null;
  return sourceScale[1] / targetScale[1];
}

export default function IngredientConversionsPage() {
  const [products, setProducts] = useState([]);
  const [coffeeIngredients, setCoffeeIngredients] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [editingMappingIds, setEditingMappingIds] = useState({});
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [savingProductId, setSavingProductId] = useState('');
  const [syncingProductId, setSyncingProductId] = useState('');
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
      let nextIngredients = inventoryResponse?.data?.ingredients;
      if (!Array.isArray(nextProducts) || !Array.isArray(nextIngredients)) {
        throw new Error('Data produk Store atau bahan Baraja Coffee tidak valid.');
      }

      nextIngredients = [...nextIngredients];
      const mappedStoreProductIds = new Set(
        nextIngredients
          .filter((ingredient) => ingredient.store_product_id)
          .map((ingredient) => String(ingredient.store_product_id))
      );
      const syncErrors = [];
      let mappedCount = 0;

      for (const product of nextProducts) {
        const storeProductId = String(product._id || '');
        if (!storeProductId || product.is_active === false ||
            mappedStoreProductIds.has(storeProductId)) continue;

        const sourceUnit = getUnitName(product);
        if (!sourceUnit) {
          syncErrors.push(`${product.name}: satuan Store belum diatur.`);
          continue;
        }

        try {
          const normalizeName = (value) => String(value || '').trim().toLowerCase();
          const productSku = normalizeName(product.sku);
          const productName = normalizeName(product.name);
          const matchingIngredient = nextIngredients.find((ingredient) =>
            !ingredient.store_product_id &&
            ((productSku && normalizeName(ingredient.sku) === productSku) ||
              normalizeName(ingredient.name) === productName)
          );

          if (matchingIngredient) {
            const factor = getKnownConversionFactor(sourceUnit, matchingIngredient.unit);
            if (factor === null) {
              throw new Error(
                `konversi ${sourceUnit} ke ${matchingIngredient.unit} perlu diatur manual.`
              );
            }
            await api.mapStoreProductToCoffeeIngredient({
              store_product_id: storeProductId,
              amphitheater_product_id: matchingIngredient.product_id,
              source_unit: sourceUnit,
              conversion_factor: factor
            });
            nextIngredients = nextIngredients.map((ingredient) =>
              ingredient.product_id === matchingIngredient.product_id
                ? {
                    ...ingredient,
                    store_product_id: storeProductId,
                    store_unit_name: sourceUnit,
                    store_inventory_unit: matchingIngredient.unit,
                    store_unit_conversion_factor: factor
                  }
                : ingredient
            );
            mappedCount += 1;
          } else {
            continue;
          }
          mappedStoreProductIds.add(storeProductId);
        } catch (syncError) {
          syncErrors.push(`${product.name}: ${syncError.message || 'sinkronisasi gagal.'}`);
        }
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
          conversionFactor: String(mappedIngredient?.store_unit_conversion_factor || 1),
          inventoryUnit: mappedIngredient?.unit || getUnitName(product),
          customInventoryUnit: ''
        }];
      })));
      setEditingMappingIds({});
      if (syncErrors.length) {
        const examples = syncErrors.slice(0, 3).join(' ');
        setError(
          `${syncErrors.length} produk Store belum tersinkron otomatis ke Amphitheater. ${examples}`
        );
      } else {
        setError('');
        if (mappedCount) {
          setNotice(
            `${mappedCount} bahan yang cocok berhasil dipetakan otomatis ke Amphitheater.`
          );
        }
      }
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

  const cancelMappingEdit = (product) => {
    const currentMapping = ingredientByStoreId.get(product._id);
    updateDraft(product._id, {
      amphitheaterProductId: currentMapping?.product_id || '',
      conversionFactor: String(currentMapping?.store_unit_conversion_factor || 1),
      inventoryUnit: currentMapping?.unit || getUnitName(product)
    });
    setEditingMappingIds((previous) => ({ ...previous, [product._id]: false }));
  };

  const saveMapping = async (product) => {
    const draft = drafts[product._id] || {};
    const sourceUnit = getUnitName(product);
    const selectedIngredient = coffeeIngredients.find(
      (ingredient) => ingredient.product_id === draft.amphitheaterProductId
    );
    const inventoryUnit = draft.inventoryUnit === '__custom__'
      ? String(draft.customInventoryUnit || '').trim()
      : String(draft.inventoryUnit || selectedIngredient?.unit || '').trim();
    const conversionFactor = Number(draft.conversionFactor);
    if (draft.amphitheaterProductId && !sourceUnit) {
      setError(`Satuan produk Store "${product.name}" belum diatur.`);
      return;
    }
    if (draft.amphitheaterProductId && !inventoryUnit) {
      setError('Satuan stok/resep Baraja Coffee wajib dipilih atau diisi.');
      return;
    }
    if (draft.amphitheaterProductId && (!Number.isFinite(conversionFactor) || conversionFactor <= 0)) {
      setError('Faktor konversi harus lebih besar dari nol.');
      return;
    }

    setSavingProductId(product._id);
    setError('');
    setNotice('');
    try {
      const coffeeUnitChanged = Boolean(
        editingMappingIds[product._id] &&
        selectedIngredient &&
        normalizeUnit(inventoryUnit) !== normalizeUnit(selectedIngredient.unit)
      );
      if (coffeeUnitChanged) {
        await api.updateCoffeeIngredient(selectedIngredient.product_id, { unit: inventoryUnit });
      }

      try {
        await api.mapStoreProductToCoffeeIngredient({
          store_product_id: product._id,
          amphitheater_product_id: draft.amphitheaterProductId || null,
          source_unit: sourceUnit,
          conversion_factor: conversionFactor
        });
      } catch (mappingError) {
        if (coffeeUnitChanged) {
          try {
            await api.updateCoffeeIngredient(selectedIngredient.product_id, {
              unit: selectedIngredient.unit
            });
          } catch (rollbackError) {
            throw new Error(
              `Pemetaan gagal disimpan dan satuan Coffee tidak dapat dipulihkan ke "${selectedIngredient.unit}". ` +
              `Periksa Baraja Coffee sebelum mencoba lagi. Detail: ${rollbackError.message || 'gagal memulihkan satuan.'}`
            );
          }
        }
        throw mappingError;
      }
      setNotice(
        `Pemetaan bahan "${product.name}" berhasil disimpan` +
        `${coffeeUnitChanged ? ` dengan satuan stok/resep Coffee ${inventoryUnit}` : ''}.`
      );
      await loadData();
    } catch (requestError) {
      setError(requestError.message || `Gagal menyimpan pemetaan "${product.name}".`);
    } finally {
      setSavingProductId('');
    }
  };

  const createCoffeeIngredient = async (product) => {
    const sourceUnit = getUnitName(product);
    if (!sourceUnit) {
      setError(`Satuan produk Store "${product.name}" belum diatur.`);
      return;
    }
    const draft = drafts[product._id] || {};
    const inventoryUnit = draft.inventoryUnit === '__custom__'
      ? String(draft.customInventoryUnit || '').trim()
      : String(draft.inventoryUnit || sourceUnit).trim();
    const conversionFactor = Number(draft.conversionFactor);
    if (!inventoryUnit) {
      setError('Satuan stok/resep Baraja Coffee wajib dipilih atau diisi.');
      return;
    }
    if (!Number.isFinite(conversionFactor) || conversionFactor <= 0) {
      setError('Faktor konversi harus lebih besar dari nol.');
      return;
    }

    const normalizeName = (value) => String(value || '').trim().toLowerCase();
    const productSku = normalizeName(product.sku);
    const productName = normalizeName(product.name);
    const matchingIngredient = coffeeIngredients.find((ingredient) =>
      !ingredient.store_product_id &&
      ((productSku && normalizeName(ingredient.sku) === productSku) ||
        normalizeName(ingredient.name) === productName)
    );
    if (matchingIngredient) {
      const suggestedFactor = getKnownConversionFactor(sourceUnit, matchingIngredient.unit);
      const canUseEnteredFactor =
        normalizeUnit(inventoryUnit) === normalizeUnit(matchingIngredient.unit) &&
        Number.isFinite(conversionFactor) && conversionFactor > 0;
      const factor = suggestedFactor === null
        ? canUseEnteredFactor ? conversionFactor : null
        : suggestedFactor;
      if (factor === null) {
        updateDraft(product._id, {
          amphitheaterProductId: matchingIngredient.product_id,
          inventoryUnit: matchingIngredient.unit,
          conversionFactor: ''
        });
        setNotice(
          `Bahan "${matchingIngredient.name}" sudah ada di Baraja Coffee. Isi konversi manual, lalu simpan pemetaan.`
        );
        return;
      }
      setSyncingProductId(product._id);
      setError('');
      setNotice('');
      try {
        await api.mapStoreProductToCoffeeIngredient({
          store_product_id: product._id,
          amphitheater_product_id: matchingIngredient.product_id,
          source_unit: sourceUnit,
          conversion_factor: factor
        });
        await loadData();
        setNotice(`Bahan "${matchingIngredient.name}" yang sudah ada berhasil dipetakan (${sourceUnit} × ${factor} ${matchingIngredient.unit}).`);
      } catch (requestError) {
        setError(requestError.message || `Gagal memetakan bahan "${product.name}".`);
      } finally {
        setSyncingProductId('');
      }
      return;
    }

    setSyncingProductId(product._id);
    setError('');
    setNotice('');
    try {
      const response = await api.syncStoreProductToCoffeeIngredient({
        store_product_id: product._id,
        category: getCoffeeCategory(product),
        inventory_unit: inventoryUnit,
        conversion_factor: conversionFactor
      });
      setNotice(response?.data?.created
        ? `Bahan "${product.name}" dibuat dengan stok ${inventoryUnit}; 1 ${sourceUnit} = ${conversionFactor} ${inventoryUnit}.`
        : `Bahan "${product.name}" yang sudah ada berhasil dipetakan ke Baraja Coffee.`);
      await loadData();
    } catch (requestError) {
      setError(requestError.message || `Gagal membuat/pemetakan bahan "${product.name}" di Baraja Coffee.`);
    } finally {
      setSyncingProductId('');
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
              Hubungkan produk pembelian Store dengan bahan Baraja Coffee. Untuk bahan baru, pilih satuan stok/resep Coffee dan jumlahnya untuk setiap satu satuan Store.
              Contoh: 1 ikat pisang = 1.000 gram; resep dapat memakai 250 gram dan penerimaan 1 ikat menambah 1.000 gram stok.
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
            <p className="p-5 text-sm text-slate-500">Memuat produk dan bahan Baraja Coffee...</p>
          ) : !products.length ? (
            <p className="p-5 text-sm text-slate-500">Belum ada produk di Baraja Store.</p>
          ) : !visibleProducts.length ? (
            <p className="p-5 text-sm text-slate-500">Tidak ada produk yang cocok dengan pencarian.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {visibleProducts.map((product) => {
                const draft = drafts[product._id] || {};
                const currentMapping = ingredientByStoreId.get(product._id);
                const isEditingMapping = Boolean(editingMappingIds[product._id]);
                const availableIngredients = coffeeIngredients.filter((ingredient) =>
                  !ingredient.store_product_id ||
                  ingredient.store_product_id === product._id
                );
                const selectedIngredient = coffeeIngredients.find(
                  (ingredient) => ingredient.product_id === draft.amphitheaterProductId
                );
                const inventoryUnitOptions = [...new Set([
                  ...COMMON_INVENTORY_UNITS,
                  getUnitName(product),
                  ...coffeeIngredients.map((ingredient) => ingredient.unit)
                ].filter(Boolean))];
                const selectedInventoryUnit = draft.inventoryUnit || getUnitName(product);
                const targetInventoryUnit = selectedInventoryUnit === '__custom__'
                  ? String(draft.customInventoryUnit || '').trim()
                  : selectedInventoryUnit;
                const showInventoryUnitSelector =
                  (!currentMapping && !draft.amphitheaterProductId) ||
                  (Boolean(currentMapping) && isEditingMapping);
                const conversionFactor = Number(draft.conversionFactor);
                const canSave = canManage &&
                  (!draft.amphitheaterProductId || Boolean(getUnitName(product))) &&
                  (!draft.amphitheaterProductId ||
                    (Number.isFinite(conversionFactor) && conversionFactor > 0)) &&
                  (Boolean(draft.amphitheaterProductId) || Boolean(currentMapping)) &&
                  savingProductId !== product._id;
                const canCreateCoffeeIngredient = canManage &&
                  !currentMapping &&
                  !draft.amphitheaterProductId &&
                  Boolean(targetInventoryUnit) &&
                  Number.isFinite(conversionFactor) &&
                  conversionFactor > 0;

                return (
                  <article
                    key={product._id}
                    className={`grid gap-3 p-4 lg:items-center ${
                      showInventoryUnitSelector
                        ? 'lg:grid-cols-[minmax(160px,1fr)_minmax(200px,1.3fr)_minmax(150px,0.8fr)_minmax(150px,0.8fr)_auto]'
                        : 'lg:grid-cols-[minmax(180px,1fr)_minmax(220px,1.3fr)_minmax(170px,0.8fr)_auto]'
                    }`}
                  >
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-semibold text-slate-800">{product.name}</h3>
                      <p className="mt-1 text-[10px] text-slate-500">
                        SKU {product.sku || '-'} · {getUnitName(product) || 'Satuan belum diatur'}
                      </p>
                    </div>
                    <label className="space-y-1">
                      <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Bahan Baraja Coffee
                      </span>
                      <select
                        value={draft.amphitheaterProductId || ''}
                        onChange={(event) => {
                          const selected = coffeeIngredients.find((ingredient) =>
                            ingredient.product_id === event.target.value
                          );
                          const mappedFactor = selected?.store_product_id === product._id
                            ? Number(selected.store_unit_conversion_factor)
                            : null;
                          const suggestedFactor = getKnownConversionFactor(
                            getUnitName(product),
                            selected?.unit
                          );
                          updateDraft(product._id, {
                            amphitheaterProductId: event.target.value,
                            inventoryUnit: selected?.unit || getUnitName(product),
                            customInventoryUnit: '',
                            conversionFactor: !event.target.value
                              ? '1'
                              : Number.isFinite(mappedFactor) && mappedFactor > 0
                                ? String(mappedFactor)
                                : suggestedFactor === null
                                  ? ''
                                  : String(suggestedFactor)
                          });
                        }}
                        disabled={!canManage || loading || Boolean(savingProductId) ||
                          Boolean(currentMapping && !isEditingMapping)}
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
                    {showInventoryUnitSelector && (
                      <label className="space-y-1">
                        <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                          Satuan stok/resep Baraja Coffee
                        </span>
                        <select
                          value={selectedInventoryUnit}
                          onChange={(event) => {
                            const nextUnit = event.target.value;
                            const suggestion = nextUnit === '__custom__'
                              ? null
                              : getKnownConversionFactor(getUnitName(product), nextUnit);
                            updateDraft(product._id, {
                              inventoryUnit: nextUnit,
                              customInventoryUnit: '',
                              conversionFactor: suggestion === null ? '' : String(suggestion)
                            });
                          }}
                          disabled={!canManage || loading || Boolean(savingProductId) || Boolean(syncingProductId)}
                          aria-label={`Satuan stok/resep Coffee untuk ${product.name}`}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs disabled:opacity-60"
                        >
                          {inventoryUnitOptions.map((unit) => (
                            <option key={unit} value={unit}>{unit}</option>
                          ))}
                          <option value="__custom__">Satuan lain...</option>
                        </select>
                        {selectedInventoryUnit === '__custom__' && (
                          <input
                            type="text"
                            value={draft.customInventoryUnit || ''}
                            onChange={(event) => updateDraft(product._id, {
                              customInventoryUnit: event.target.value
                            })}
                            disabled={!canManage || loading || Boolean(savingProductId) || Boolean(syncingProductId)}
                            placeholder="Contoh: ikat"
                            aria-label={`Satuan stok/resep Coffee lainnya untuk ${product.name}`}
                            className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs disabled:bg-slate-50"
                          />
                        )}
                      </label>
                    )}
                    <label className="space-y-1">
                      <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Konversi stok: 1 {getUnitName(product) || 'satuan Store'} =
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
                          disabled={!canManage || !draft.amphitheaterProductId ||
                            Boolean(currentMapping && !isEditingMapping) ||
                            Boolean(savingProductId) || Boolean(syncingProductId)}
                          aria-label={`Faktor konversi ${product.name}`}
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs disabled:bg-slate-50 disabled:opacity-60"
                        />
                        <span className="shrink-0 text-[10px] text-slate-500">
                          {(isEditingMapping && targetInventoryUnit) ||
                            selectedIngredient?.unit ||
                            targetInventoryUnit ||
                            'satuan Baraja Coffee'}
                        </span>
                      </div>
                      {draft.amphitheaterProductId && (
                        <p className="text-[10px] text-slate-500">
                          {getKnownConversionFactor(getUnitName(product), selectedIngredient?.unit) === null
                            ? 'Isi konversi manual untuk satuan yang berbeda atau belum dikenal.'
                            : 'Faktor satuan umum diisi otomatis; periksa sebelum menyimpan.'}
                        </p>
                      )}
                    </label>
                    <div className="flex flex-col gap-2">
                      {currentMapping && !isEditingMapping ? (
                        <button
                          type="button"
                          onClick={() => setEditingMappingIds((previous) => ({
                            ...previous,
                            [product._id]: true
                          }))}
                          disabled={!canManage || loading || Boolean(savingProductId) ||
                            Boolean(syncingProductId)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit pemetaan
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => saveMapping(product)}
                            disabled={!canSave || loading || Boolean(syncingProductId)}
                            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {savingProductId === product._id
                              ? <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                              : draft.amphitheaterProductId
                                ? <ArrowLeftRight className="h-3.5 w-3.5" />
                                : <Save className="h-3.5 w-3.5" />}
                            {savingProductId === product._id
                              ? 'Menyimpan...'
                              : currentMapping
                                ? draft.amphitheaterProductId ? 'Simpan perubahan' : 'Hapus pemetaan'
                                : draft.amphitheaterProductId
                                  ? 'Simpan pemetaan'
                                  : 'Hapus pemetaan'}
                          </button>
                          {currentMapping && isEditingMapping && (
                            <button
                              type="button"
                              onClick={() => cancelMappingEdit(product)}
                              disabled={Boolean(savingProductId) || Boolean(syncingProductId)}
                              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <X className="h-3.5 w-3.5" />
                              Batal
                            </button>
                          )}
                        </>
                      )}
                      {!currentMapping && !draft.amphitheaterProductId && (
                        <button
                          type="button"
                          onClick={() => createCoffeeIngredient(product)}
                          disabled={!canManage || loading || !getUnitName(product) ||
                            Boolean(savingProductId) || Boolean(syncingProductId) ||
                            !canCreateCoffeeIngredient}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-800 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {syncingProductId === product._id
                            ? <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                            : <Plus className="h-3.5 w-3.5" />}
                          {syncingProductId === product._id ? 'Memproses...' : 'Buat / hubungkan ke Baraja Coffee'}
                        </button>
                      )}
                    </div>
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
