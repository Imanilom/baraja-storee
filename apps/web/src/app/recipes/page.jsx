'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Navbar from '../../components/Navbar';
import { api, getStoredUser } from '../../lib/api';
import { BookOpen, Edit3, Plus, RefreshCw, Save, Trash2 } from 'lucide-react';

const objectId = (value) => value?._id || value || '';
const productName = (ingredient) =>
  ingredient.productId?.name || ingredient.productName || 'Bahan tidak diketahui';

export default function RecipesPage() {
  const [data, setData] = useState({ recipes: [], menus: [], products: [] });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [currentUser, setCurrentUser] = useState(null);
  const [editingRecipe, setEditingRecipe] = useState(null);
  const [menuItemId, setMenuItemId] = useState('');
  const [ingredients, setIngredients] = useState([
    { productId: '', quantity: '', isDefault: true }
  ]);
  const [toppingOptions, setToppingOptions] = useState([]);
  const [addonOptions, setAddonOptions] = useState([]);

  const loadRecipes = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await api.getCoffeeRecipes();
      const result = response?.data;
      if (!Array.isArray(result?.recipes) || !Array.isArray(result?.menus) ||
          !Array.isArray(result?.products)) {
        throw new Error('Amphitheater tidak mengembalikan data resep yang valid.');
      }
      setData(result);
    } catch (requestError) {
      setError(requestError.message || 'Gagal memuat resep Amphitheater.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setCurrentUser(getStoredUser());
    loadRecipes();
  }, [loadRecipes]);

  const canManage = ['admin', 'management', 'leader'].includes(currentUser?.role);
  const recipeByMenuId = useMemo(() => new Map(
    data.recipes.map((recipe) => [String(objectId(recipe.menuItemId)), recipe])
  ), [data.recipes]);
  const availableMenus = data.menus.filter((menu) =>
    !recipeByMenuId.has(menu.menu_item_id) ||
    menu.menu_item_id === String(objectId(editingRecipe?.menuItemId))
  );

  const resetForm = () => {
    setEditingRecipe(null);
    setMenuItemId('');
    setIngredients([{ productId: '', quantity: '', isDefault: true }]);
    setToppingOptions([]);
    setAddonOptions([]);
    setError('');
    setNotice('');
  };

  const startEditing = (recipe) => {
    setEditingRecipe(recipe);
    setMenuItemId(String(objectId(recipe.menuItemId)));
    const baseIngredients = recipe.baseIngredients || [];
    const hasDefaultIngredient = baseIngredients.some((ingredient) => ingredient.isDefault);
    setIngredients(baseIngredients.map((ingredient, index) => ({
      productId: String(objectId(ingredient.productId)),
      quantity: String(ingredient.quantity),
      isDefault: hasDefaultIngredient ? Boolean(ingredient.isDefault) : index === 0
    })));
    setToppingOptions((recipe.toppingOptions || []).map((option) => ({
      toppingName: option.toppingName || '',
      ingredients: (option.ingredients || []).map((ingredient) => ({
        productId: String(objectId(ingredient.productId)),
        quantity: String(ingredient.quantity)
      }))
    })));
    setAddonOptions((recipe.addonOptions || []).map((option) => ({
      addonName: option.addonName || '',
      optionLabel: option.optionLabel || '',
      ingredients: (option.ingredients || []).map((ingredient) => ({
        productId: String(objectId(ingredient.productId)),
        quantity: String(ingredient.quantity)
      }))
    })));
    setError('');
    setNotice('');
  };

  const updateIngredient = (index, patch) => {
    setIngredients((previous) => previous.map((ingredient, ingredientIndex) =>
      ingredientIndex === index ? { ...ingredient, ...patch } : ingredient
    ));
  };

  const updateRecipeOption = (kind, index, patch) => {
    const setter = kind === 'topping' ? setToppingOptions : setAddonOptions;
    setter((previous) => previous.map((option, optionIndex) =>
      optionIndex === index ? { ...option, ...patch } : option
    ));
  };

  const updateOptionIngredient = (kind, optionIndex, ingredientIndex, patch) => {
    const setter = kind === 'topping' ? setToppingOptions : setAddonOptions;
    setter((previous) => previous.map((option, index) => index === optionIndex
      ? {
          ...option,
          ingredients: option.ingredients.map((ingredient, itemIndex) =>
            itemIndex === ingredientIndex ? { ...ingredient, ...patch } : ingredient
          )
        }
      : option
    ));
  };

  const addRecipeOption = (kind) => {
    const setter = kind === 'topping' ? setToppingOptions : setAddonOptions;
    setter((previous) => [...previous, {
      ...(kind === 'topping' ? { toppingName: '' } : { addonName: '', optionLabel: '' }),
      ingredients: [{ productId: '', quantity: '' }]
    }]);
  };

  const removeRecipeOption = (kind, index) => {
    const setter = kind === 'topping' ? setToppingOptions : setAddonOptions;
    setter((previous) => previous.filter((_, optionIndex) => optionIndex !== index));
  };

  const addOptionIngredient = (kind, optionIndex) => {
    const options = kind === 'topping' ? toppingOptions : addonOptions;
    updateRecipeOption(kind, optionIndex, {
      ingredients: [...options[optionIndex].ingredients, { productId: '', quantity: '' }]
    });
  };

  const removeOptionIngredient = (kind, optionIndex, ingredientIndex) => {
    const options = kind === 'topping' ? toppingOptions : addonOptions;
    updateRecipeOption(kind, optionIndex, {
      ingredients: options[optionIndex].ingredients.filter((_, index) => index !== ingredientIndex)
    });
  };

  const saveRecipe = async (event) => {
    event.preventDefault();
    setError('');
    setNotice('');
    if (!menuItemId) {
      setError('Pilih menu terlebih dahulu.');
      return;
    }
    if (!ingredients.length || !ingredients.some((ingredient) => ingredient.isDefault)) {
      setError('Resep harus memiliki bahan utama.');
      return;
    }
    const invalidIngredient = ingredients.some((ingredient) =>
      !ingredient.productId || !Number.isFinite(Number(ingredient.quantity)) ||
      Number(ingredient.quantity) <= 0
    );
    if (invalidIngredient) {
      setError('Pilih bahan dan isi jumlah resep yang lebih besar dari 0.');
      return;
    }
    const hasInvalidOption = (options, nameField, labelField) => options.some((option) =>
      !String(option[nameField] || '').trim() ||
      (labelField && !String(option[labelField] || '').trim()) ||
      !option.ingredients.length ||
      option.ingredients.some((ingredient) => !ingredient.productId ||
        !Number.isFinite(Number(ingredient.quantity)) || Number(ingredient.quantity) <= 0)
    );
    if (hasInvalidOption(toppingOptions, 'toppingName') ||
        hasInvalidOption(addonOptions, 'addonName', 'optionLabel')) {
      setError('Lengkapi nama opsi dan seluruh bahan dengan jumlah lebih dari 0.');
      return;
    }

    const serializeIngredients = (items, includeDefault = false) => items.map((ingredient) => {
      const product = data.products.find((item) => item.product_id === ingredient.productId);
      return {
        productId: ingredient.productId,
        quantity: Number(ingredient.quantity),
        unit: product?.recipe_unit || product?.unit || '',
        ...(includeDefault ? { isDefault: ingredient.isDefault } : {})
      };
    });

    const payload = {
      menuItemId,
      baseIngredients: serializeIngredients(ingredients, true),
      toppingOptions: toppingOptions.map((option) => ({
        toppingName: option.toppingName.trim(),
        ingredients: serializeIngredients(option.ingredients)
      })),
      addonOptions: addonOptions.map((option) => ({
        addonName: option.addonName.trim(),
        optionLabel: option.optionLabel.trim(),
        ingredients: serializeIngredients(option.ingredients)
      }))
    };

    setSaving(true);
    try {
      if (editingRecipe) {
        await api.updateCoffeeRecipe(editingRecipe._id, payload);
        setNotice('Resep diperbarui dan stok menu dihitung ulang di Amphitheater.');
      } else {
        await api.createCoffeeRecipe(payload);
        setNotice('Resep dibuat dan stok menu dihitung ulang di Amphitheater.');
      }
      setEditingRecipe(null);
      setMenuItemId('');
      setIngredients([{ productId: '', quantity: '', isDefault: true }]);
      setToppingOptions([]);
      setAddonOptions([]);
      await loadRecipes();
    } catch (requestError) {
      setError(requestError.message || 'Resep gagal disimpan.');
    } finally {
      setSaving(false);
    }
  };

  const renderRecipeOptions = (kind, options) => {
    const isTopping = kind === 'topping';
    const nameField = isTopping ? 'toppingName' : 'addonName';
    const title = isTopping ? 'Topping' : 'Pilihan Add-on';
    return (
      <section className="space-y-3 rounded-lg border border-slate-200 p-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">{title}</h3>
            <p className="mt-0.5 text-[10px] text-slate-500">Bahan tambahan ini ikut HPP saat pilihan dipakai pada penjualan.</p>
          </div>
          <button
            type="button"
            onClick={() => addRecipeOption(kind)}
            disabled={saving}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700"
          >
            <Plus className="h-3.5 w-3.5" /> Tambah opsi
          </button>
        </div>
        {options.map((option, optionIndex) => (
          <div key={`${kind}-${optionIndex}`} className="space-y-2 rounded-lg bg-slate-50 p-3">
            <div className={`grid gap-2 ${isTopping ? 'sm:grid-cols-[1fr_auto]' : 'sm:grid-cols-[1fr_1fr_auto]'}`}>
              <input
                aria-label={`${title} ${optionIndex + 1}`}
                required
                value={option[nameField]}
                onChange={(event) => updateRecipeOption(kind, optionIndex, { [nameField]: event.target.value })}
                disabled={saving}
                placeholder={isTopping ? 'Nama topping' : 'Nama add-on'}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
              />
              {!isTopping && (
                <input
                  aria-label={`Label opsi add-on ${optionIndex + 1}`}
                  required
                  value={option.optionLabel}
                  onChange={(event) => updateRecipeOption(kind, optionIndex, { optionLabel: event.target.value })}
                  disabled={saving}
                  placeholder="Label opsi (contoh: Large)"
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                />
              )}
              <button
                type="button"
                aria-label={`Hapus ${title.toLowerCase()} ${optionIndex + 1}`}
                onClick={() => removeRecipeOption(kind, optionIndex)}
                disabled={saving}
                className={`justify-self-end rounded p-1 text-rose-600 hover:bg-rose-50 ${isTopping ? 'sm:col-start-2' : 'sm:col-start-3'}`}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
            {option.ingredients.map((ingredient, ingredientIndex) => {
              const product = data.products.find((item) => item.product_id === ingredient.productId);
              return (
                <div key={`${kind}-${optionIndex}-ingredient-${ingredientIndex}`} className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(100px,1fr)_auto_auto] sm:items-center">
                  <select
                    aria-label={`${title} ${optionIndex + 1}, bahan ${ingredientIndex + 1}`}
                    required
                    value={ingredient.productId}
                    onChange={(event) => updateOptionIngredient(kind, optionIndex, ingredientIndex, { productId: event.target.value })}
                    disabled={saving}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value="">Pilih bahan</option>
                    {data.products.map((item) => (
                      <option key={item.product_id} value={item.product_id}>
                        {item.name} · {item.sku}
                      </option>
                    ))}
                  </select>
                  <input
                    aria-label={`${title} ${optionIndex + 1}, jumlah bahan ${ingredientIndex + 1}`}
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={ingredient.quantity}
                    onChange={(event) => updateOptionIngredient(kind, optionIndex, ingredientIndex, { quantity: event.target.value })}
                    disabled={saving}
                    placeholder="Jumlah"
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                  />
                  <span className="text-xs text-slate-500">{product?.recipe_unit || product?.unit || 'Satuan'}</span>
                  <button
                    type="button"
                    aria-label={`Hapus bahan ${ingredientIndex + 1} dari ${title.toLowerCase()} ${optionIndex + 1}`}
                    onClick={() => removeOptionIngredient(kind, optionIndex, ingredientIndex)}
                    disabled={saving}
                    className="justify-self-end rounded p-1 text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
            <button
              type="button"
              onClick={() => addOptionIngredient(kind, optionIndex)}
              disabled={saving}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-900"
            >
              + Tambah bahan opsi
            </button>
          </div>
        ))}
      </section>
    );
  };

  return (
    <div className="flex-1 flex min-w-0 flex-col bg-slate-50">
      <Navbar title="Resep Produk Terintegrasi" />
      <main className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6 md:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <BookOpen className="h-5 w-5 text-emerald-700" /> Resep Produk
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              Resep diinput melalui Baraja Store dan disimpan di Amphitheater sebagai sumber stok dan kalkulasi menu.
            </p>
          </div>
          <button
            type="button"
            onClick={loadRecipes}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Muat ulang
          </button>
        </div>

        {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
        {notice && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</div>}

        {canManage && (
          <form onSubmit={saveRecipe} className="space-y-4 rounded-xl border border-emerald-200 bg-white p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-bold text-slate-800">
                {editingRecipe ? 'Ubah Resep' : 'Tambah Resep'}
              </h2>
              {editingRecipe && (
                <button type="button" onClick={resetForm} className="text-xs font-semibold text-slate-500 hover:text-slate-800">
                  Batal ubah
                </button>
              )}
            </div>

            <div>
              <label htmlFor="recipe-menu" className="mb-1 block text-xs font-semibold text-slate-600">Menu</label>
              <select
                id="recipe-menu"
                required
                value={menuItemId}
                onChange={(event) => setMenuItemId(event.target.value)}
                disabled={Boolean(editingRecipe) || saving}
                className="w-full max-w-xl rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                <option value="">Pilih menu</option>
                {availableMenus.map((menu) => (
                  <option key={menu.menu_item_id} value={menu.menu_item_id}>
                    {menu.name}{menu.workstation ? ` · ${menu.workstation}` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Bahan resep</h3>
                <button
                  type="button"
                  onClick={() => setIngredients((previous) => [
                    ...previous,
                    { productId: '', quantity: '', isDefault: false }
                  ])}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700"
                >
                  <Plus className="h-3.5 w-3.5" /> Tambah bahan
                </button>
              </div>
              {ingredients.map((ingredient, index) => {
                const selectedProduct = data.products.find(
                  (product) => product.product_id === ingredient.productId
                );
                return (
                  <div key={`recipe-ingredient-${index}`} className="grid gap-2 rounded-lg border border-slate-100 p-3 sm:grid-cols-[minmax(0,2fr)_minmax(100px,1fr)_auto_auto_auto] sm:items-center">
                    <select
                      aria-label={`Bahan resep ${index + 1}`}
                      required
                      value={ingredient.productId}
                      onChange={(event) => updateIngredient(index, { productId: event.target.value })}
                      disabled={saving}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                    >
                      <option value="">Pilih bahan</option>
                      {data.products.map((product) => (
                        <option key={product.product_id} value={product.product_id}>
                          {product.name} · {product.sku} ({product.recipe_unit || product.unit})
                        </option>
                      ))}
                    </select>
                    <input
                      aria-label={`Jumlah bahan resep ${index + 1}`}
                      type="number"
                      min="0"
                      step="any"
                      required
                      value={ingredient.quantity}
                      onChange={(event) => updateIngredient(index, { quantity: event.target.value })}
                      disabled={saving}
                      placeholder="Jumlah"
                      className="rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                    />
                    <span className="text-xs text-slate-500">{selectedProduct?.recipe_unit || selectedProduct?.unit || 'Satuan'}</span>
                    <label className="flex items-center gap-2 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        checked={ingredient.isDefault}
                        onChange={(event) => updateIngredient(index, { isDefault: event.target.checked })}
                        disabled={saving}
                      />
                      Bahan utama
                    </label>
                    {ingredients.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Hapus bahan resep ${index + 1}`}
                        onClick={() => setIngredients((previous) => previous.filter((_, itemIndex) => itemIndex !== index))}
                        disabled={saving}
                        className="justify-self-end text-rose-600 hover:text-rose-800 sm:col-start-5"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {renderRecipeOptions('topping', toppingOptions)}
            {renderRecipeOptions('addon', addonOptions)}

            <button
              type="submit"
              disabled={saving || loading}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
            >
              <Save className="h-4 w-4" /> {saving ? 'Menyimpan...' : editingRecipe ? 'Simpan Perubahan' : 'Simpan Resep'}
            </button>
          </form>
        )}

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <div>
              <h2 className="text-sm font-bold text-slate-800">Resep dari Amphitheater</h2>
              <p className="mt-1 text-[10px] text-slate-500">Bahan utama dan satuannya digunakan untuk kalkulasi stok dan HPP.</p>
            </div>
            <span className="text-xs text-slate-500">{data.recipes.length} resep</span>
          </div>
          {loading ? (
            <p className="p-5 text-sm text-slate-500">Memuat resep...</p>
          ) : data.recipes.length ? (
            <div className="divide-y divide-slate-100">
              {data.recipes.map((recipe) => {
                const menu = recipe.menuItemId;
                return (
                  <article key={recipe._id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-slate-800">{menu?.name || 'Menu tidak diketahui'}</h3>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {(recipe.baseIngredients || []).map((ingredient, index) => (
                          <span key={`${recipe._id}-${index}`} className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] text-slate-700">
                            {productName(ingredient)} · {Number(ingredient.quantity).toLocaleString('id-ID')} {ingredient.unit}
                            {ingredient.isDefault ? ' · utama' : ''}
                          </span>
                        ))}
                      </div>
                      {(recipe.toppingOptions || []).map((option, optionIndex) => (
                        <div key={`${recipe._id}-topping-${optionIndex}`} className="mt-2 text-[10px] text-slate-500">
                          Topping {option.toppingName}: {(option.ingredients || []).map((ingredient) =>
                            `${productName(ingredient)} ${Number(ingredient.quantity).toLocaleString('id-ID')} ${ingredient.unit}`
                          ).join(', ')}
                        </div>
                      ))}
                      {(recipe.addonOptions || []).map((option, optionIndex) => (
                        <div key={`${recipe._id}-addon-${optionIndex}`} className="mt-1 text-[10px] text-slate-500">
                          {option.addonName} · {option.optionLabel}: {(option.ingredients || []).map((ingredient) =>
                            `${productName(ingredient)} ${Number(ingredient.quantity).toLocaleString('id-ID')} ${ingredient.unit}`
                          ).join(', ')}
                        </div>
                      ))}
                    </div>
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => startEditing(recipe)}
                        className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Edit3 className="h-3.5 w-3.5" /> Ubah
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
          ) : (
            <p className="p-5 text-sm text-slate-500">Belum ada resep di Amphitheater.</p>
          )}
        </section>
      </main>
    </div>
  );
}
