'use client';

import { useEffect, useMemo, useState } from 'react';
import Navbar from '../../../components/Navbar';
import { api } from '../../../lib/api';
import {
  findExactStockOpnameMatch,
  parseStockOpnameSheets,
  rankStockOpnameMatches
} from '../../../lib/stock-opname-import.mjs';
import { ClipboardCheck, FileSpreadsheet, Upload } from 'lucide-react';

const money = (value) => value === null || value === undefined
  ? '-'
  : `Rp ${Number(value).toLocaleString('id-ID', { maximumFractionDigits: 2 })}`;
const quantity = (value) => Number(value).toLocaleString('id-ID', { maximumFractionDigits: 3 });
const NEW_ITEM = '__new_item__';
const rowKey = (sheetName, index) => `${sheetName}::${index}`;
const getProductUnit = (product) => {
  const unit = product?.unit_id;
  return typeof unit === 'string'
    ? unit
    : unit?.name || unit?.abbreviation || product?.unit_name || '';
};

function matchWarehouse(sheetName, warehouses) {
  const sheet = sheetName.toLocaleLowerCase('id-ID');
  return warehouses.find((warehouse) => {
    const name = String(warehouse.name || '').trim().toLocaleLowerCase('id-ID');
    const code = String(warehouse.code || '').trim().toLocaleLowerCase('id-ID');
    return (name && sheet.includes(name)) || (code && sheet.includes(code));
  })?.warehouse_id || (warehouses.length === 1 ? warehouses[0].warehouse_id : '');
}

export default function StockOpnameImportPage() {
  const [inventory, setInventory] = useState(null);
  const [catalog, setCatalog] = useState([]);
  const [inventoryLoading, setInventoryLoading] = useState(true);
  const [inventoryError, setInventoryError] = useState('');
  const [sheets, setSheets] = useState([]);
  const [selectedSheetName, setSelectedSheetName] = useState('');
  const [warehousesBySheet, setWarehousesBySheet] = useState({});
  const [matchesByRow, setMatchesByRow] = useState({});
  const [confirmationsByRow, setConfirmationsByRow] = useState({});
  const [catalogSearch, setCatalogSearch] = useState('');
  const [skipConfirmation, setSkipConfirmation] = useState(false);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  const selectedSheet = sheets.find((sheet) => sheet.name === selectedSheetName) || null;
  const totalItems = selectedSheet?.items.length || 0;
  const warehouses = inventory?.warehouses || [];
  const suggestionsByRow = useMemo(() => Object.fromEntries(
    sheets.flatMap((sheet) => sheet.items.map((item, index) => {
      const key = rowKey(sheet.name, index);
      const suggestions = rankStockOpnameMatches(item.name, catalog);
      const exactMatch = findExactStockOpnameMatch(item.name, catalog);
      return [key, {
        suggestions,
        exactMatchId: exactMatch?.id || ''
      }];
    }))
  ), [sheets, catalog]);

  useEffect(() => {
    let active = true;
    Promise.all([api.getCoffeeInventory(), api.getProducts('?include_inactive=true')])
      .then(([inventoryResponse, productsResponse]) => {
        if (!active) return;
        const data = inventoryResponse?.data;
        const products = productsResponse?.data;
        if (!Array.isArray(data?.warehouses) || !Array.isArray(data?.ingredients)) {
          throw new Error('Data gudang atau bahan Baraja Coffee tidak valid.');
        }
        if (!Array.isArray(products)) {
          throw new Error('Daftar produk Store tidak valid untuk pencocokan nama.');
        }
        const ingredientByStoreId = new Map(
          data.ingredients
            .filter((ingredient) => ingredient.store_product_id)
            .map((ingredient) => [String(ingredient.store_product_id), ingredient])
        );
        const candidates = products.map((product) => ({
          id: `store:${product._id}`,
          name: product.name,
          sku: product.sku || '',
          unit: getProductUnit(product),
          source: 'Produk Store'
        }));
        const knownNames = new Set(candidates.map((candidate) =>
          String(candidate.name || '').trim().toLocaleLowerCase('id-ID')
        ));
        data.ingredients.forEach((ingredient) => {
          if (ingredient.store_product_id || knownNames.has(
            String(ingredient.name || '').trim().toLocaleLowerCase('id-ID')
          )) return;
          candidates.push({
            id: `coffee:${ingredient.product_id}`,
            name: ingredient.name,
            sku: ingredient.sku || '',
            unit: ingredient.unit || '',
            source: 'Bahan Baraja Coffee'
          });
        });
        candidates.forEach((candidate) => {
          const productId = candidate.id.startsWith('store:')
            ? candidate.id.slice('store:'.length)
            : '';
          const ingredient = ingredientByStoreId.get(productId);
          if (ingredient) candidate.coffeeUnit = ingredient.unit || '';
        });
        setInventory(data);
        setCatalog(candidates.filter((candidate) => candidate.name));
      })
      .catch((requestError) => {
        if (active) setInventoryError(requestError.message || 'Gagal memuat daftar gudang.');
      })
      .finally(() => {
        if (active) setInventoryLoading(false);
      });
    return () => { active = false; };
  }, []);

  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setError('');
    setMessage('');
    setResult(null);
    setSheets([]);
    setSelectedSheetName('');
    setWarehousesBySheet({});
    setMatchesByRow({});
    setConfirmationsByRow({});
    setCatalogSearch('');
    setSkipConfirmation(false);
    setFileName('');
    if (!/\.xlsx$/i.test(file.name)) {
      setError('Gunakan file Excel berformat .xlsx.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('Ukuran file maksimal 10 MB.');
      return;
    }

    setBusy(true);
    try {
      const { default: readXlsxFile } = await import('read-excel-file/browser');
      const parsedSheets = parseStockOpnameSheets(await readXlsxFile(file));
      setSheets(parsedSheets);
      setSelectedSheetName('');
      setMatchesByRow(Object.fromEntries(parsedSheets.flatMap((sheet) =>
        sheet.items.map((item, index) => {
          const match = findExactStockOpnameMatch(item.name, catalog);
          return [rowKey(sheet.name, index), match?.id || ''];
        })
      )));
      setWarehousesBySheet(Object.fromEntries(parsedSheets.map((sheet) => [
        sheet.name,
        matchWarehouse(sheet.name, warehouses)
      ])));
      setFileName(file.name);
      const parsedItemCount = parsedSheets.reduce((sum, sheet) => sum + sheet.items.length, 0);
      setMessage(`${parsedItemCount} baris terbaca dari ${parsedSheets.length} sheet. Pilih satu sheet/tanggal untuk diinput.`);
    } catch (fileError) {
      setError(fileError.message || 'File Excel stock opname tidak dapat dibaca.');
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async () => {
    setError('');
    setMessage('');
    if (!selectedSheet) {
      setError('Pilih satu sheet/tanggal stock opname yang akan diinput.');
      return;
    }
    if (!warehousesBySheet[selectedSheet.name]) {
      setError('Pilih gudang untuk sheet stock opname yang dipilih.');
      return;
    }
    const unconfirmed = selectedSheet.items
      .map((item, index) => ({ item, key: rowKey(selectedSheet.name, index) }))
      .filter(({ key }) => !matchesByRow[key] ||
        !confirmationsByRow[key]?.name ||
        !confirmationsByRow[key]?.unit);
    if (!skipConfirmation && unconfirmed.length) {
      setError(`${unconfirmed.length} baris belum memiliki pilihan nama dan konfirmasi nama serta satuan.`);
      return;
    }

    setBusy(true);
    try {
      const catalogById = new Map(catalog.map((candidate) => [candidate.id, candidate]));
      const items = selectedSheet.items.map((item, index) => {
        const selectedId = matchesByRow[rowKey(selectedSheet.name, index)] || NEW_ITEM;
        const selected = selectedId === NEW_ITEM ? null : catalogById.get(selectedId);
        return {
          ...item,
          name: selected?.name || item.name,
          ...(selected?.sku ? { sku: selected.sku } : {}),
          sheet: selectedSheet.name,
          warehouseId: warehousesBySheet[selectedSheet.name]
        };
      });
      const response = await api.importStockOpname({ items });
      setResult(response.data);
      setMessage(
        `${response.data.adjusted} stok diperbarui, ${response.data.created_store} bahan dibuat di Store, dan ${response.data.synced_coffee} bahan baru disinkronkan ke Baraja Coffee.`
      );
      if (response.data.errors?.length) {
        setError(response.data.errors
          .map((item) => `${item.sheet ? `${item.sheet}: ` : ''}${item.item} — ${item.message}`)
          .join(' '));
      }
    } catch (requestError) {
      setError(requestError.message || 'Import stock opname gagal.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-w-0 flex-1 flex-col bg-slate-50">
      <Navbar title="Stock Opname" />
      <main className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6 md:p-8">
        <header>
          <h1 className="text-xl font-bold text-slate-900">Input Stock Opname dari Excel</h1>
          <p className="mt-1 text-sm text-slate-600">
            Upload workbook, pilih satu sheet/tanggal opname, lalu periksa atau langsung sinkronkan jumlah stok ke Baraja Coffee.
          </p>
        </header>

        {inventoryError && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{inventoryError}</div>}
        {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
        {message && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</div>}

        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-sm font-semibold text-slate-700 hover:bg-slate-100">
            <Upload className="h-4 w-4" />
            {busy ? 'Membaca / menginput...' : fileName ? 'Pilih workbook lain' : 'Pilih workbook Excel'}
            <input
              type="file"
              accept=".xlsx"
              aria-label="Pilih file Excel stock opname"
              className="sr-only"
              onChange={handleFile}
              disabled={busy || inventoryLoading}
            />
          </label>
          <p className="text-xs text-slate-500">
            Mendukung seluruh sheet dalam satu file, termasuk format dengan kolom Barang, Jumlah, Satuan, dan Harga. Sheet tanpa baris stock opname akan dilewati. Maksimal 10 MB dan 2.000 bahan.
          </p>
          {inventoryLoading && <p className="text-sm text-slate-500">Memuat daftar gudang...</p>}
          {!inventoryLoading && !warehouses.length && !inventoryError && (
            <p role="alert" className="text-sm text-rose-700">Daftar gudang kosong. Stock opname belum dapat diimpor.</p>
          )}
        </section>

        {sheets.length > 0 && (
          <>
            <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FileSpreadsheet className="h-5 w-5 text-emerald-700" />
                  <div>
                    <h2 className="font-bold text-slate-900">{fileName}</h2>
                    <p className="text-xs text-slate-500">
                      {selectedSheet ? `${totalItems} bahan dari 1 sheet terpilih` : `${sheets.length} sheet tersedia · pilih satu tanggal`}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleImport}
                  disabled={busy || inventoryLoading || !!inventoryError || !warehouses.length || !selectedSheet || !!result}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                >
                  <ClipboardCheck className="h-4 w-4" />
                  {busy ? 'Menginput...' : result ? 'Import selesai' : 'Input & Sinkronkan Stok'}
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-semibold text-slate-600">
                  Pilih satu sheet / tanggal stock opname
                  <select
                    value={selectedSheetName}
                    onChange={(event) => setSelectedSheetName(event.target.value)}
                    disabled={busy || !!result}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2 text-sm"
                  >
                    <option value="">Pilih satu tanggal</option>
                    {sheets.map((sheet) => (
                      <option key={sheet.name} value={sheet.name}>
                        {sheet.name} · {sheet.items.length} bahan
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-semibold text-slate-600">
                  Gudang untuk tanggal terpilih
                  <select
                    aria-label="Gudang stock opname"
                    value={selectedSheet ? warehousesBySheet[selectedSheet.name] || '' : ''}
                    onChange={(event) => selectedSheet && setWarehousesBySheet((previous) => ({
                      ...previous,
                      [selectedSheet.name]: event.target.value
                    }))}
                    disabled={!selectedSheet || busy || !!result}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2 text-sm"
                  >
                    <option value="">Pilih gudang</option>
                    {warehouses.map((warehouse) => (
                      <option key={warehouse.warehouse_id} value={warehouse.warehouse_id}>
                        {warehouse.name} {warehouse.code ? `(${warehouse.code})` : ''}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {selectedSheet && (
                <p className="text-xs text-slate-600">
                  Hanya {selectedSheet.name} yang akan diinput. Sheet/tanggal lain tidak akan ikut terkirim.
                </p>
              )}
            </section>

            {selectedSheet && (
              <>
            <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
              <div>
                <h2 className="font-bold text-slate-900">Pencocokan nama & konfirmasi satuan</h2>
                <p className="mt-1 text-xs text-slate-500">
                  Pencocokan hanya berlaku untuk sheet/tanggal yang dipilih. Saran nama membantu menghindari produk ganda.
                </p>
              </div>
              <label className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={skipConfirmation}
                  onChange={(event) => setSkipConfirmation(event.target.checked)}
                  disabled={busy || !!result}
                  className="mt-0.5"
                />
                <span>
                  <span className="block font-semibold">Lewati konfirmasi nama dan satuan per baris</span>
                  Nama yang cocok persis tetap dipetakan otomatis. Baris yang tidak dipetakan memakai nama serta satuan dari Excel dan dibuat sebagai bahan baru.
                  Satuan seperti kg ke g dikonversi otomatis oleh sinkronisasi jika satuannya dikenali.
                </span>
              </label>
              <label className="block text-xs font-semibold text-slate-600">
                Cari produk di master
                <input
                  type="search"
                  value={catalogSearch}
                  onChange={(event) => setCatalogSearch(event.target.value)}
                  placeholder="Cari nama atau SKU untuk menambah opsi pencocokan"
                  className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-sm font-normal"
                />
              </label>
              <div className="max-h-[38rem] overflow-auto">
                <table className="min-w-full text-left text-xs">
                  <thead className="sticky top-0 bg-slate-100">
                    <tr>
                      {(skipConfirmation
                        ? ['Nama dari Excel / satuan', 'Cocokkan dengan master']
                        : ['Nama dari Excel / satuan', 'Cocokkan dengan master', 'Nama dikonfirmasi', 'Satuan dikonfirmasi']
                      ).map((heading) => (
                        <th key={heading} className="whitespace-nowrap p-2">{heading}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {selectedSheet.items.map((item, index) => {
                      const key = rowKey(selectedSheet.name, index);
                      const selectedId = matchesByRow[key] || '';
                      const selected = catalog.find((candidate) => candidate.id === selectedId);
                      const suggestions = suggestionsByRow[key]?.suggestions || [];
                      const searchedCandidates = catalogSearch.trim()
                        ? catalog.filter((candidate) =>
                          `${candidate.name} ${candidate.sku}`.toLocaleLowerCase('id-ID')
                            .includes(catalogSearch.trim().toLocaleLowerCase('id-ID'))
                        )
                        : [];
                      const optionCandidates = [...new Map(
                        [...suggestions, ...searchedCandidates]
                          .map((candidate) => [candidate.id, candidate])
                      ).values()];
                      if (selected && !optionCandidates.some((candidate) => candidate.id === selected.id)) {
                        optionCandidates.unshift(selected);
                      }
                      const confirmation = confirmationsByRow[key] || {};
                      const unitMismatch = selected?.unit && item.unit &&
                        selected.unit.trim().toLocaleLowerCase('id-ID') !== item.unit.trim().toLocaleLowerCase('id-ID');
                      return (
                        <tr key={key} className="border-t align-top">
                          <td className="min-w-52 p-2">
                            <span className="block font-semibold text-slate-800">{item.name}</span>
                            <span className="text-slate-500">{item.unit || 'Satuan kosong'} · {selectedSheet.name}</span>
                          </td>
                          <td className="min-w-64 p-2">
                            <select
                              aria-label={`Cocokkan nama ${item.name} pada sheet ${selectedSheet.name}`}
                              value={selectedId}
                              onChange={(event) => {
                                setMatchesByRow((previous) => ({ ...previous, [key]: event.target.value }));
                                setConfirmationsByRow((previous) => ({ ...previous, [key]: { name: false, unit: false } }));
                              }}
                              disabled={busy || !!result}
                              className="w-full rounded border border-slate-200 bg-white p-2"
                            >
                              <option value="">Pilih produk yang cocok</option>
                              {optionCandidates.map((candidate) => (
                                <option key={candidate.id} value={candidate.id}>
                                  {candidate.name} · {candidate.unit || 'tanpa satuan'} · {candidate.source}
                                </option>
                              ))}
                              <option value={NEW_ITEM}>Buat sebagai bahan baru: {item.name}</option>
                            </select>
                            {selected && (
                              <p className={`mt-1 ${unitMismatch ? 'text-amber-700' : 'text-emerald-700'}`}>
                                Master: {selected.name} · {selected.unit || 'satuan tidak tersedia'}
                                {unitMismatch ? ' — satuan berbeda, pastikan konversinya benar.' : ' — satuan cocok.'}
                              </p>
                            )}
                          </td>
                          {!skipConfirmation && <td className="whitespace-nowrap p-2">
                            <label className="flex items-center gap-1.5">
                              <input
                                type="checkbox"
                                checked={!!confirmation.name}
                                onChange={(event) => setConfirmationsByRow((previous) => ({
                                  ...previous,
                                  [key]: { ...previous[key], name: event.target.checked }
                                }))}
                                disabled={!selectedId || busy || !!result}
                              />
                              {selectedId === NEW_ITEM ? 'Nama baru benar' : 'Nama master benar'}
                            </label>
                          </td>}
                          {!skipConfirmation && <td className="whitespace-nowrap p-2">
                            <label className="flex items-center gap-1.5">
                              <input
                                type="checkbox"
                                checked={!!confirmation.unit}
                                onChange={(event) => setConfirmationsByRow((previous) => ({
                                  ...previous,
                                  [key]: { ...previous[key], unit: event.target.checked }
                                }))}
                                disabled={!selectedId || !item.unit || busy || !!result}
                              />
                              {selectedId === NEW_ITEM ? `Satuan ${item.unit || 'kosong'} benar` : `Excel ${item.unit || '-'} → Master ${selected?.unit || '-'}`}
                            </label>
                          </td>}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <h2 className="border-b border-slate-100 p-4 font-bold text-slate-900">Pratinjau data Excel</h2>
              <div className="max-h-[34rem] overflow-auto">
                <table className="min-w-full text-left text-xs">
                  <thead className="sticky top-0 bg-slate-100">
                    <tr>
                      {['Sheet', 'Kategori', 'Barang', 'Jumlah', 'Satuan', 'Harga satuan', 'Departemen'].map((heading) => (
                        <th key={heading} className="whitespace-nowrap p-2">{heading}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {selectedSheet.items.map((item, index) => (
                      <tr key={`${selectedSheet.name}-${index}`} className="border-t">
                        <td className="whitespace-nowrap p-2">{selectedSheet.name}</td>
                        <td className="p-2">{item.category}</td>
                        <td className="p-2 font-semibold">{item.name}</td>
                        <td className="p-2">{quantity(item.actualStock)}</td>
                        <td className="p-2">{item.unit || '-'}</td>
                        <td className="whitespace-nowrap p-2">{money(item.unitPrice)}</td>
                        <td className="p-2">{item.department || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
              </>
            )}
          </>
        )}

        {result?.errors?.length > 0 && (
          <p className="text-xs text-slate-500">
            Sebagian baris berhasil diproses. Periksa daftar error di atas sebelum mengunggah file yang sudah dikoreksi.
          </p>
        )}
      </main>
    </div>
  );
}
