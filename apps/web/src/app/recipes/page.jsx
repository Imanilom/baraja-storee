'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Navbar from '../../components/Navbar';
import { api, getStoredUser } from '../../lib/api';
import { getCoffeeCategory } from '../../lib/coffee-inventory';
import { BookOpen, ChevronDown, Edit3, Plus, RefreshCw, Save, Search, Trash2, X } from 'lucide-react';

const objectId = (value) => value?._id || value || '';
const productName = (ingredient) =>
  ingredient.productId?.name || ingredient.productName || 'Bahan tidak diketahui';
const searchableText = (value) => String(value || '').toLocaleLowerCase('id-ID').trim();

function SearchableSelect({
  value,
  options,
  onChange,
  disabled,
  placeholder,
  ariaLabel,
  className = ''
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const selected = options.find((option) => option.value === value);
  const filteredOptions = options.filter((option) =>
    searchableText(`${option.label} ${option.detail}`).includes(searchableText(query))
  );
  const visibleOptions = filteredOptions.slice(0, 60);

  const chooseOption = (option) => {
    onChange(option.value);
    setQuery('');
    setOpen(false);
  };

  return (
    <div className={`relative min-w-0 ${className}`}>
      <input
        role="combobox"
        aria-label={ariaLabel}
        aria-autocomplete="list"
        aria-expanded={open}
        value={open ? query : selected?.label || ''}
        onFocus={() => {
          setQuery('');
          setOpen(true);
        }}
        onChange={(event) => setQuery(event.target.value)}
        onBlur={() => setOpen(false)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setOpen(false);
          if (event.key === 'Enter' && visibleOptions.length) {
            event.preventDefault();
            chooseOption(visibleOptions[0]);
          }
        }}
        disabled={disabled}
        placeholder={selected?.label || placeholder}
        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 pr-16 text-xs outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-100"
      />
      {value && !disabled && (
        <button
          type="button"
          aria-label={`Batalkan pilihan ${ariaLabel}`}
          title="Hapus pilihan bahan"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            onChange('');
            setQuery('');
            setOpen(false);
          }}
          className="absolute right-2 top-1/2 z-10 inline-flex -translate-y-1/2 items-center gap-1 rounded border border-rose-200 bg-white px-1.5 py-1 text-[10px] font-semibold text-rose-600 hover:bg-rose-50"
        >
          <X className="h-3.5 w-3.5" />
          Hapus
        </button>
      )}
      {open && !disabled && (
        <div
          role="listbox"
          className="absolute left-0 right-0 top-full z-30 mt-1 max-h-52 overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-xl"
        >
          {!visibleOptions.length ? (
            <p className="px-2 py-2 text-xs text-slate-500">Tidak ada hasil.</p>
          ) : (
            visibleOptions.map((option) => (
              <button
                type="button"
                role="option"
                aria-selected={option.value === value}
                key={option.value}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => chooseOption(option)}
                className="block w-full rounded-md px-2 py-1.5 text-left hover:bg-emerald-50"
              >
                <span className="block truncate text-xs font-medium text-slate-800">{option.label}</span>
                {option.detail && <span className="block truncate text-[10px] text-slate-500">{option.detail}</span>}
              </button>
            ))
          )}
          {filteredOptions.length > visibleOptions.length && (
            <p className="px-2 py-1.5 text-[10px] text-slate-500">
              Menampilkan 60 hasil pertama. Persempit pencarian.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export default function RecipesPage() {
  const [data, setData] = useState({ recipes: [], menus: [], products: [] });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [currentUser, setCurrentUser] = useState(null);
  const [editingRecipe, setEditingRecipe] = useState(null);
  const formRef = useRef(null);
  const [menuItemId, setMenuItemId] = useState('');
  const [ingredients, setIngredients] = useState([
    { productId: '', quantity: '', isDefault: true }
  ]);
  const [baseSectionOpen, setBaseSectionOpen] = useState(true);
  const [toppingOptions, setToppingOptions] = useState([]);
  const [addonOptions, setAddonOptions] = useState([]);
  const [toppingSectionOpen, setToppingSectionOpen] = useState(false);
  const [addonSectionOpen, setAddonSectionOpen] = useState(false);
  const [recipeSearch, setRecipeSearch] = useState('');

  const loadRecipes = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [response, storeProductsResponse] = await Promise.all([
        api.getCoffeeRecipes(),
        api.getProducts()
      ]);
      const result = response?.data;
      if (!Array.isArray(result?.recipes) || !Array.isArray(result?.menus) ||
          !Array.isArray(result?.products) || !Array.isArray(storeProductsResponse?.data)) {
        throw new Error('Amphitheater tidak mengembalikan data resep yang valid.');
      }
      const mappedStoreProductIds = new Set(
        result.products
          .filter((product) => product.store_product_id)
          .map((product) => String(product.store_product_id))
      );
      const coffeeProductsBySkuOrName = result.products;
      const unlinkedStoreProducts = storeProductsResponse.data
        .filter((product) =>
          product.is_active !== false &&
          !mappedStoreProductIds.has(String(product._id)) &&
          !coffeeProductsBySkuOrName.some((coffeeProduct) =>
            (product.sku && searchableText(coffeeProduct.sku) === searchableText(product.sku)) ||
            searchableText(coffeeProduct.name) === searchableText(product.name)
          )
        )
        .map((product) => {
          const unit = typeof product.unit_id === 'string'
            ? product.unit_id
            : product.unit_id?.name || product.unit_id?.abbreviation || '';
          return {
            product_id: `store:${product._id}`,
            store_product_id: String(product._id),
            is_store_product: true,
            name: product.name,
            sku: product.sku,
            unit,
            recipe_unit: unit,
            category: getCoffeeCategory(product)
          };
        });
      setData({
        ...result,
        products: [...result.products, ...unlinkedStoreProducts]
      });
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
  const searchableRecipes = useMemo(() => {
    const query = searchableText(recipeSearch);
    if (!query) return data.recipes;
    return data.recipes.filter((recipe) => {
      const ingredientsText = [
        ...(recipe.baseIngredients || []),
        ...(recipe.toppingOptions || []).flatMap((option) => option.ingredients || []),
        ...(recipe.addonOptions || []).flatMap((option) => option.ingredients || [])
      ].map(productName).join(' ');
      const optionText = [
        ...(recipe.toppingOptions || []).map((option) => option.toppingName),
        ...(recipe.addonOptions || []).flatMap((option) => [option.addonName, option.optionLabel])
      ].join(' ');
      return searchableText(`${recipe.menuItemId?.name} ${ingredientsText} ${optionText}`).includes(query);
    });
  }, [data.recipes, recipeSearch]);

  const resetForm = () => {
    setEditingRecipe(null);
    setMenuItemId('');
    setIngredients([{ productId: '', quantity: '', isDefault: true }]);
    setBaseSectionOpen(true);
    setToppingOptions([]);
    setAddonOptions([]);
    setToppingSectionOpen(false);
    setAddonSectionOpen(false);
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
    setBaseSectionOpen(true);
    const nextToppingOptions = (recipe.toppingOptions || []).map((option) => ({
      toppingName: option.toppingName || '',
      ingredients: (option.ingredients || []).map((ingredient) => ({
        productId: String(objectId(ingredient.productId)),
        quantity: String(ingredient.quantity)
      }))
    }));
    const nextAddonOptions = (recipe.addonOptions || []).map((option) => ({
      addonName: option.addonName || '',
      optionLabel: option.optionLabel || '',
      ingredients: (option.ingredients || []).map((ingredient) => ({
        productId: String(objectId(ingredient.productId)),
        quantity: String(ingredient.quantity)
      }))
    }));
    setToppingOptions(nextToppingOptions);
    setAddonOptions(nextAddonOptions);
    setToppingSectionOpen(false);
    setAddonSectionOpen(false);
    setError('');
    setNotice('');
    window.requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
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
    if (kind === 'topping') setToppingSectionOpen(true);
    else setAddonSectionOpen(true);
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
    const isUnusedOption = (option, nameField, labelField) =>
      !String(option[nameField] || '').trim() &&
      !(labelField && String(option[labelField] || '').trim()) &&
      !(option.ingredients || []).some((ingredient) =>
        String(ingredient.productId || '').trim() || String(ingredient.quantity || '').trim()
      );
    const savedToppingOptions = toppingOptions.filter((option) =>
      !isUnusedOption(option, 'toppingName')
    );
    const savedAddonOptions = addonOptions.filter((option) =>
      !isUnusedOption(option, 'addonName', 'optionLabel')
    );
    const hasInvalidOption = (options, nameField, labelField) => options.some((option) =>
      !String(option[nameField] || '').trim() ||
      (labelField && !String(option[labelField] || '').trim()) ||
      !option.ingredients?.length ||
      option.ingredients.some((ingredient) => !ingredient.productId ||
        !Number.isFinite(Number(ingredient.quantity)) || Number(ingredient.quantity) <= 0)
    );
    if (hasInvalidOption(savedToppingOptions, 'toppingName') ||
        hasInvalidOption(savedAddonOptions, 'addonName', 'optionLabel')) {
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

    setSaving(true);
    try {
      const allIngredients = [
        ...ingredients,
        ...savedToppingOptions.flatMap((option) => option.ingredients),
        ...savedAddonOptions.flatMap((option) => option.ingredients)
      ];
      const storeProductIds = [...new Set(allIngredients
        .map((ingredient) => ingredient.productId)
        .filter((productId) => productId.startsWith('store:'))
        .map((productId) => productId.slice('store:'.length)))];
      const coffeeProductIdsByStoreId = new Map();
      for (const storeProductId of storeProductIds) {
        const storeProduct = data.products.find(
          (product) => product.store_product_id === storeProductId
        );
        if (!storeProduct) {
          throw new Error('Produk Store yang dipilih tidak ditemukan untuk sinkronisasi.');
        }
        const response = await api.syncStoreProductToCoffeeIngredient({
          store_product_id: storeProductId,
          category: storeProduct.category
        });
        const coffeeProductId = response?.data?.product_id;
        if (!coffeeProductId) {
          throw new Error(`Bahan "${storeProduct.name}" belum berhasil ditambahkan ke Amphitheater.`);
        }
        coffeeProductIdsByStoreId.set(`store:${storeProductId}`, coffeeProductId);
      }
      const serializeResolvedIngredients = (items, includeDefault = false) =>
        serializeIngredients(items, includeDefault).map((ingredient) => ({
          ...ingredient,
          productId: coffeeProductIdsByStoreId.get(ingredient.productId) || ingredient.productId
        }));
      const payload = {
        menuItemId,
        baseIngredients: serializeResolvedIngredients(ingredients, true),
        toppingOptions: savedToppingOptions.map((option) => ({
          toppingName: option.toppingName.trim(),
          ingredients: serializeResolvedIngredients(option.ingredients)
        })),
        addonOptions: savedAddonOptions.map((option) => ({
          addonName: option.addonName.trim(),
          optionLabel: option.optionLabel.trim(),
          ingredients: serializeResolvedIngredients(option.ingredients)
        }))
      };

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
      setBaseSectionOpen(true);
      setToppingOptions([]);
      setAddonOptions([]);
      setToppingSectionOpen(false);
      setAddonSectionOpen(false);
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
    const sectionOpen = isTopping ? toppingSectionOpen : addonSectionOpen;
    const setSectionOpen = isTopping ? setToppingSectionOpen : setAddonSectionOpen;
    return (
      <section className="rounded-lg border border-slate-200 p-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            aria-expanded={sectionOpen}
            onClick={() => setSectionOpen((open) => !open)}
            className="flex min-w-0 items-center gap-2 text-left"
          >
            <ChevronDown className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${sectionOpen ? 'rotate-180' : ''}`} />
            <span className="min-w-0">
              <span className="block text-xs font-bold uppercase tracking-wide text-slate-600">{title}</span>
              <span className="mt-0.5 block text-[10px] text-slate-500">
                Opsional · {options.length ? `${options.length} opsi · ` : ''}Bahan tambahan masuk HPP jika dipilih.
              </span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => addRecipeOption(kind)}
            disabled={saving}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700"
          >
            <Plus className="h-3.5 w-3.5" /> Tambah opsi
          </button>
        </div>
        {sectionOpen && (
          <div className="mt-3 space-y-2">
          {options.map((option, optionIndex) => (
          <div key={`${kind}-${optionIndex}`} className="space-y-2 rounded-lg bg-slate-50 p-3">
            <div className={`grid gap-2 ${isTopping ? 'sm:grid-cols-[1fr_auto]' : 'sm:grid-cols-[1fr_1fr_auto]'}`}>
              <input
                aria-label={`${title} ${optionIndex + 1}`}
                value={option[nameField]}
                onChange={(event) => updateRecipeOption(kind, optionIndex, { [nameField]: event.target.value })}
                disabled={saving}
                placeholder={isTopping ? 'Nama topping' : 'Nama add-on'}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
              />
              {!isTopping && (
                <input
                  aria-label={`Label opsi add-on ${optionIndex + 1}`}
                  value={option.optionLabel}
                  onChange={(event) => updateRecipeOption(kind, optionIndex, { optionLabel: event.target.value })}
                  disabled={saving}
                  placeholder="Label opsi (contoh: Large)"
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                />
              )}
              <button
                type="button"
                aria-label={`Batalkan opsi ${title.toLowerCase()} ${optionIndex + 1}`}
                title="Batalkan opsi"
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
                  <SearchableSelect
                    ariaLabel={`${title} ${optionIndex + 1}, bahan ${ingredientIndex + 1}`}
                    value={ingredient.productId}
                    options={data.products.map((item) => ({
                      value: item.product_id,
                      label: item.name,
                      detail: [
                        item.is_store_product ? 'Store · otomatis ditambahkan saat resep disimpan' : '',
                        item.sku,
                        item.recipe_unit || item.unit
                      ].filter(Boolean).join(' · ')
                    }))}
                    onChange={(productId) => updateOptionIngredient(kind, optionIndex, ingredientIndex, { productId })}
                    disabled={saving}
                    placeholder="Cari atau pilih bahan"
                  />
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
          </div>
        )}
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
          <form ref={formRef} onSubmit={saveRecipe} className="scroll-mt-4 space-y-4 rounded-xl border border-emerald-200 bg-white p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-bold text-slate-800">
                {editingRecipe ? 'Ubah Resep' : 'Tambah Resep'}
              </h2>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Menu</label>
              <SearchableSelect
                ariaLabel="Cari dan pilih menu"
                value={menuItemId}
                options={availableMenus.map((menu) => ({
                  value: menu.menu_item_id,
                  label: menu.name,
                  detail: menu.workstation || ''
                }))}
                onChange={setMenuItemId}
                disabled={Boolean(editingRecipe) || saving}
                placeholder="Cari nama menu..."
                className="w-full max-w-xl"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  aria-expanded={baseSectionOpen}
                  onClick={() => setBaseSectionOpen((open) => !open)}
                  className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600"
                >
                  <ChevronDown className={`h-4 w-4 transition-transform ${baseSectionOpen ? 'rotate-180' : ''}`} />
                  Bahan resep <span className="normal-case text-slate-400">{ingredients.length}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBaseSectionOpen(true);
                    setIngredients((previous) => [
                      ...previous,
                      { productId: '', quantity: '', isDefault: false }
                    ]);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700"
                >
                  <Plus className="h-3.5 w-3.5" /> Tambah bahan
                </button>
              </div>
              {baseSectionOpen && ingredients.map((ingredient, index) => {
                const selectedProduct = data.products.find(
                  (product) => product.product_id === ingredient.productId
                );
                return (
                  <div key={`recipe-ingredient-${index}`} className="grid gap-2 rounded-lg border border-slate-100 p-3 sm:grid-cols-[minmax(0,2fr)_minmax(100px,1fr)_auto_auto_auto] sm:items-center">
                    <SearchableSelect
                      ariaLabel={`Cari bahan resep ${index + 1}`}
                      value={ingredient.productId}
                      options={data.products.map((product) => ({
                        value: product.product_id,
                        label: product.name,
                        detail: [
                          product.is_store_product ? 'Store · otomatis ditambahkan saat resep disimpan' : '',
                          product.sku,
                          product.recipe_unit || product.unit
                        ].filter(Boolean).join(' · ')
                      }))}
                      onChange={(productId) => updateIngredient(index, { productId })}
                      disabled={saving}
                      placeholder="Cari atau pilih bahan..."
                    />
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
                    <button
                      type="button"
                      aria-label={`Hapus bahan resep ${index + 1}`}
                      title="Hapus bahan resep"
                      onClick={() => setIngredients((previous) => previous.filter((_, itemIndex) => itemIndex !== index))}
                      disabled={saving}
                      className="justify-self-end text-rose-600 hover:text-rose-800 sm:col-start-5"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="grid gap-3 lg:grid-cols-2">
              {renderRecipeOptions('topping', toppingOptions)}
              {renderRecipeOptions('addon', addonOptions)}
            </div>

            <div className="sticky bottom-0 z-20 -mx-4 flex items-center justify-between gap-3 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-5 sm:px-5">
              <span className="truncate text-[10px] text-slate-500">
                {menuItemId ? availableMenus.find((menu) => menu.menu_item_id === menuItemId)?.name ||
                  data.menus.find((menu) => menu.menu_item_id === menuItemId)?.name : 'Pilih menu untuk resep'}
              </span>
              <div className="flex shrink-0 items-center gap-2">
                {editingRecipe && (
                  <button
                    type="button"
                    onClick={resetForm}
                    disabled={saving}
                    className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 disabled:opacity-50"
                  >
                    Batal
                  </button>
                )}
                <button
                  type="submit"
                  disabled={saving || loading}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                >
                  <Save className="h-4 w-4" /> {saving ? 'Menyimpan...' : editingRecipe ? 'Simpan Perubahan' : 'Simpan Resep'}
                </button>
              </div>
            </div>
          </form>
        )}

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
            <div>
              <h2 className="text-sm font-bold text-slate-800">Resep dari Amphitheater</h2>
              <p className="mt-1 text-[10px] text-slate-500">Bahan utama dan satuannya digunakan untuk kalkulasi stok dan HPP.</p>
            </div>
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <label className="relative min-w-0 flex-1 sm:w-72 sm:flex-none">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  aria-label="Cari resep, menu, atau bahan"
                  value={recipeSearch}
                  onChange={(event) => setRecipeSearch(event.target.value)}
                  placeholder="Cari menu atau bahan..."
                  className="w-full rounded-lg border border-slate-200 py-2 pl-8 pr-3 text-xs outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                />
              </label>
              <span className="shrink-0 text-xs text-slate-500">
                {searchableRecipes.length}/{data.recipes.length}
              </span>
            </div>
          </div>
          {loading ? (
            <p className="p-5 text-sm text-slate-500">Memuat resep...</p>
          ) : searchableRecipes.length ? (
            <div className="max-h-[65vh] divide-y divide-slate-100 overflow-y-auto">
              {searchableRecipes.map((recipe) => {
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
          ) : data.recipes.length ? (
            <p className="p-5 text-sm text-slate-500">Tidak ada resep yang cocok dengan pencarian.</p>
          ) : (
            <p className="p-5 text-sm text-slate-500">Belum ada resep di Amphitheater.</p>
          )}
        </section>
      </main>
    </div>
  );
}
