'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Navbar from '../../components/Navbar';
import DateInput from '../../components/DateInput';
import { api, getStoredUser } from '../../lib/api';
import { getDateRange, formatDateInput } from '../../lib/date-range';
import { formatDate, formatDateTime } from '../../lib/date-format';
import { CalendarDays, PackageCheck, ReceiptText, ShoppingCart, Trash2, RefreshCw, Wallet, ClipboardCheck, Upload, Download, FileSpreadsheet } from 'lucide-react';

const reconciliationParams = (date, period) => {
  const { startDate, endDate } = getDateRange(date, period);
  const start = new Date(`${startDate}T00:00:00`).toISOString();
  const end = new Date(`${endDate}T23:59:59.999`).toISOString();
  return `startDate=${encodeURIComponent(start)}&endDate=${encodeURIComponent(end)}`;
};
const quantity = (amount, unit) => `${Number(amount || 0).toLocaleString('id-ID')} ${unit || ''}`.trim();
const money = (amount) => `Rp ${Number(amount || 0).toLocaleString('id-ID')}`;
const timestamp = (value) => formatDateTime(value);
const eventLabels = {
  po: 'PO / dibeli',
  received: 'Diterima',
  invoice: 'Ditagihkan',
  debt_payment: 'Bayar hutang',
  waste: 'Waste'
};
const normalizedHeader = (value) => String(value || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .trim()
  .toLocaleLowerCase('id-ID');
const excelText = (value) => value === null || value === undefined ? '' : String(value).trim();
const excelNumber = (value) => {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const parsed = Number(String(value).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
};

async function readStockOpnameWorkbook(file) {
  const { default: readXlsxFile } = await import('read-excel-file/browser');
  const workbookSheets = await readXlsxFile(file);
  const sheets = [];
  let totalRows = 0;

  for (const { sheet: sheetName, data: rawRows } of workbookSheets) {
    const headerIndex = rawRows.findIndex((row) => {
      const headers = row.map(normalizedHeader);
      return headers.some((value) => value === 'item') &&
        headers.some((value) => value.includes('stok akhir')) &&
        headers.some((value) => value === 'satuan') &&
        headers.some((value) => value.includes('harga satuan'));
    });
    if (headerIndex < 0) continue;

    const headers = rawRows[headerIndex].map(normalizedHeader);
    const itemIndex = headers.findIndex((value) => value === 'item');
    const numberIndex = headers.findIndex((value) => value === 'no');
    const quantityIndex = headers.findIndex((value) => value.includes('stok akhir'));
    const unitIndex = headers.findIndex((value) => value === 'satuan');
    const priceIndex = headers.findIndex((value) => value.includes('harga satuan'));
    const categoryIndex = headers.findIndex((value) => value === 'kategori');
    let category = 'Bahan Baku';
    const items = [];

    rawRows.slice(headerIndex + 1).forEach((row) => {
      const name = excelText(row[itemIndex]);
      if (!name) return;
      const sectionCell = numberIndex >= 0 ? excelText(row[numberIndex]) : '';
      if (sectionCell && !Number.isFinite(Number(sectionCell))) category = sectionCell;
      const quantityValue = row[quantityIndex];
      const unit = excelText(row[unitIndex]);
      const unitPrice = excelNumber(row[priceIndex]);
      if ((quantityValue === null || quantityValue === undefined || quantityValue === '') &&
          !unit && (unitPrice === null || unitPrice === undefined)) {
        category = categoryIndex >= 0 ? (excelText(row[categoryIndex]) || category) : name;
        return;
      }

      const actualStock = excelNumber(quantityValue);
      items.push({
        name,
        actualStock,
        unit,
        unitPrice,
        category: categoryIndex >= 0 ? (excelText(row[categoryIndex]) || category) : category
      });
    });
    if (items.length) {
      totalRows += items.length;
      sheets.push({ name: sheetName, items });
    }
  }

  if (!sheets.length) {
    throw new Error('Tidak ditemukan sheet stock opname. Pastikan sheet memiliki kolom Item, STOK AKHIR, SATUAN, dan HARGA SATUAN.');
  }
  if (totalRows > 2000) throw new Error('Maksimal 2.000 baris bahan per file.');
  return sheets;
}

export default function InventoryPage() {
  const [date, setDate] = useState(() => formatDateInput(new Date()));
  const [period, setPeriod] = useState('daily');
  const [productCategoryFilter, setProductCategoryFilter] = useState('all');
  const [report, setReport] = useState({ totals: {}, items: [], overheads: [] });
  const [coffeeInventory, setCoffeeInventory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [coffeeInventoryLoading, setCoffeeInventoryLoading] = useState(true);
  const [error, setError] = useState('');
  const [coffeeInventoryError, setCoffeeInventoryError] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [actualCounts, setActualCounts] = useState({});
  const [opnameSaving, setOpnameSaving] = useState(false);
  const [opnameError, setOpnameError] = useState('');
  const [opnameMessage, setOpnameMessage] = useState('');
  const [opnameSheets, setOpnameSheets] = useState([]);
  const [opnameSheetWarehouses, setOpnameSheetWarehouses] = useState({});
  const [opnameFileName, setOpnameFileName] = useState('');
  const [opnameImporting, setOpnameImporting] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);

  const productCategories = useMemo(() => {
    const categories = new Set((report.items || []).map((item) => item.category || 'Tanpa kategori'));
    if (productCategoryFilter !== 'all') categories.add(productCategoryFilter);
    return [...categories].sort((a, b) => a.localeCompare(b, 'id-ID'));
  }, [report.items, productCategoryFilter]);
  const filteredItems = useMemo(() => productCategoryFilter === 'all'
    ? report.items || []
    : (report.items || []).filter((item) =>
      (item.category || 'Tanpa kategori') === productCategoryFilter
    ), [report.items, productCategoryFilter]);
  const filteredItemTotals = useMemo(() => filteredItems.reduce((totals, item) => ({
    poAmount: totals.poAmount + (Number(item.po_amount) || 0),
    debtAmount: totals.debtAmount + (Number(item.debt_amount) || 0),
    billedAmount: totals.billedAmount + (Number(item.billed_amount) || 0),
    receivedProducts: totals.receivedProducts + (Number(item.received_quantity) > 0 ? 1 : 0),
    wasteCost: totals.wasteCost + (Number(item.waste_cost) || 0)
  }), {
    poAmount: 0,
    debtAmount: 0,
    billedAmount: 0,
    receivedProducts: 0,
    wasteCost: 0
  }), [filteredItems]);
  const summaryTotals = productCategoryFilter === 'all'
    ? report.totals
    : {
        ...report.totals,
        po_amount: filteredItemTotals.poAmount,
        debt_amount: filteredItemTotals.debtAmount,
        billed_amount: filteredItemTotals.billedAmount,
        difference_amount: filteredItemTotals.poAmount - filteredItemTotals.billedAmount,
        waste_cost: filteredItemTotals.wasteCost
      };

  useEffect(() => { setCurrentUser(getStoredUser()); }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    setCoffeeInventoryLoading(true);
    setCoffeeInventoryError('');
    const [reconciliationResult, inventoryResult] = await Promise.allSettled([
      api.getDailyInventoryReconciliation(reconciliationParams(date, period)),
      api.getCoffeeInventory()
    ]);

    if (reconciliationResult.status === 'fulfilled') {
      setReport(reconciliationResult.value.data || { totals: {}, items: [], overheads: [] });
    } else {
      setError(reconciliationResult.reason.message || 'Gagal memuat rekonsiliasi inventori.');
    }
    setLoading(false);

    if (inventoryResult.status === 'fulfilled') {
      const inventory = inventoryResult.value.data;
      if (!inventory || !Array.isArray(inventory.ingredients)) {
        setCoffeeInventory(null);
        setCoffeeInventoryError('Amphitheater tidak mengembalikan data stok bahan baku yang valid.');
      } else {
        setCoffeeInventory(inventory);
        const availableWarehouses = inventory.warehouses || [];
        if (!availableWarehouses.some((warehouse) => warehouse.warehouse_id === warehouseId)) {
          setWarehouseId(availableWarehouses[0]?.warehouse_id || '');
        }
      }
    } else {
      setCoffeeInventory(null);
      setCoffeeInventoryError(inventoryResult.reason.message || 'Gagal memuat stok aktual Amphitheater.');
    }
    setCoffeeInventoryLoading(false);
  }, [date, period]);

  useEffect(() => { load(); }, [load]);

  const canManageStock = [
    'admin',
    'management',
    'purchasing',
    'receiver',
    'leader',
    'accounting'
  ].includes(currentUser?.role);

  useEffect(() => {
    if (!coffeeInventory || !warehouseId) {
      setActualCounts({});
      return;
    }
    setActualCounts(Object.fromEntries(coffeeInventory.ingredients.map((ingredient) => {
      const stock = ingredient.warehouses?.find((item) => item.warehouse_id === warehouseId);
      return [ingredient.product_id, String(Number(stock?.current_stock) || 0)];
    })));
  }, [coffeeInventory, warehouseId]);

  const handleStockOpname = async () => {
    setOpnameError('');
    setOpnameMessage('');
    const invalid = coffeeInventory.ingredients.filter((ingredient) => {
      const value = actualCounts[ingredient.product_id];
      return value !== '' && value !== undefined &&
        (!Number.isFinite(Number(value)) || Number(value) < 0);
    });
    if (invalid.length) {
      setOpnameError(`Jumlah stok tidak valid untuk ${invalid.map((item) => item.name).join(', ')}.`);
      return;
    }
    const changes = coffeeInventory.ingredients
      .filter((ingredient) => actualCounts[ingredient.product_id] !== '' &&
        actualCounts[ingredient.product_id] !== undefined)
      .map((ingredient) => {
        const stock = ingredient.warehouses?.find((item) => item.warehouse_id === warehouseId);
        return {
          ingredient,
          actualStock: Number(actualCounts[ingredient.product_id]),
          currentStock: Number(stock?.current_stock) || 0
        };
      })
      .filter((item) => item.actualStock !== item.currentStock);
    if (!changes.length) {
      setOpnameMessage('Tidak ada perubahan stok untuk disimpan.');
      return;
    }

    setOpnameSaving(true);
    let saved = 0;
    try {
      for (const item of changes) {
        await api.adjustCoffeeIngredientStock(item.ingredient.product_id, {
          warehouseId,
          actualStock: item.actualStock,
          handledBy: currentUser?.email || currentUser?.name || 'Baraja Store',
          notes: 'Stock opname melalui Baraja Store'
        });
        saved += 1;
      }
      setOpnameMessage(`Stock opname tersimpan untuk ${saved} bahan dan tersinkron ke Amphitheater.`);
      await load();
    } catch (requestError) {
      setOpnameError(
        `${requestError.message || 'Stock opname gagal.'} ${saved ? `${saved} bahan sudah tersimpan; stok telah dimuat ulang.` : ''}`
      );
      await load();
    } finally {
      setOpnameSaving(false);
    }
  };

  const handleOpnameFile = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setOpnameError('');
    setOpnameMessage('');
    setOpnameSheets([]);
    setOpnameSheetWarehouses({});
    if (file.size > 10 * 1024 * 1024) {
      setOpnameError('Ukuran file maksimal 10 MB.');
      event.target.value = '';
      return;
    }

    try {
      const sheets = await readStockOpnameWorkbook(file);
      const warehouses = coffeeInventory?.warehouses || [];
      const warehouseMapping = Object.fromEntries(sheets.map((sheet) => {
        const sheetName = sheet.name.toLocaleLowerCase('id-ID');
        const matchedWarehouse = warehouses.find((warehouse) => {
          const name = warehouse.name?.toLocaleLowerCase('id-ID') || '';
          const code = warehouse.code?.toLocaleLowerCase('id-ID') || '';
          return sheetName.includes(name) || (code && sheetName.includes(code));
        });
        return [sheet.name, matchedWarehouse?.warehouse_id || warehouses[0]?.warehouse_id || ''];
      }));
      setOpnameSheets(sheets);
      setOpnameSheetWarehouses(warehouseMapping);
      setOpnameFileName(file.name);
    } catch (fileError) {
      setOpnameError(fileError.message || 'File Excel stock opname tidak dapat dibaca.');
    } finally {
      event.target.value = '';
    }
  };

  const handleImportOpname = async () => {
    setOpnameError('');
    setOpnameMessage('');
    const items = opnameSheets.flatMap((sheet) => sheet.items.map((item) => ({
      ...item,
      sheet: sheet.name,
      warehouseId: opnameSheetWarehouses[sheet.name],
      department: /kitchen/i.test(sheet.name) ? 'kitchen' : /bar/i.test(sheet.name) ? 'bar' : null
    })));
    if (!items.length || items.some((item) => !item.warehouseId)) {
      setOpnameError('Pilih gudang untuk setiap sheet stock opname sebelum mengimpor.');
      return;
    }

    setOpnameImporting(true);
    try {
      const response = await api.importStockOpname({
        items,
        handledBy: currentUser?.email || currentUser?.name || 'Baraja Store'
      });
      const result = response.data;
      const resultMessage = `${result.adjusted} stok diperbarui, ${result.created_store} bahan dibuat di Store, dan ${result.synced_coffee} bahan baru disinkronkan ke Baraja Coffee.`;
      setOpnameMessage(result.errors?.length
        ? `${resultMessage} ${result.errors.length} baris gagal diproses.`
        : resultMessage);
      if (result.errors?.length) {
        setOpnameError(result.errors
          .map((item) => `${item.sheet ? `${item.sheet}: ` : ''}${item.item} — ${item.message}`)
          .join(' '));
      }
      const firstWarehouse = Object.values(opnameSheetWarehouses)[0];
      if (firstWarehouse) setWarehouseId(firstWarehouse);
      await load();
    } catch (requestError) {
      setOpnameError(requestError.message || 'Import stock opname gagal.');
    } finally {
      setOpnameImporting(false);
    }
  };

  const handleExportOpname = async () => {
    setOpnameError('');
    setOpnameMessage('');
    if (!coffeeInventory?.warehouses?.length) {
      setOpnameError('Data gudang belum tersedia untuk diekspor.');
      return;
    }

    try {
      const productResponse = await api.getProducts();
      if (!Array.isArray(productResponse?.data)) {
        throw new Error('Daftar produk Store tidak valid untuk melengkapi harga ekspor.');
      }
      const storeProductByName = new Map(productResponse.data.map((product) => [
        normalizedHeader(product.name),
        product
      ]));
      const sheets = coffeeInventory.warehouses.map((warehouse) => ({
        name: warehouse.name || warehouse.code || 'Gudang',
        items: coffeeInventory.ingredients.map((ingredient) => {
          const storeProduct = storeProductByName.get(normalizedHeader(ingredient.name));
          const stock = ingredient.warehouses?.find(
            (item) => item.warehouse_id === warehouse.warehouse_id
          );
          const input = warehouse.warehouse_id === warehouseId
            ? actualCounts[ingredient.product_id]
            : undefined;
          return {
            name: ingredient.name,
            category: ingredient.category || storeProduct?.category_id?.name || 'Bahan Baku',
            quantity: input === undefined || input === '' ? Number(stock?.current_stock) || 0 : Number(input),
            unit: ingredient.unit || storeProduct?.unit_id?.name || '',
            unitPrice: Number(
              ingredient.unit_price ||
              ingredient.price ||
              ingredient.last_purchase_price ||
              storeProduct?.last_purchase_price
            ) || 0
          };
        })
      }));
      await api.exportStockOpname(
        { sheets, reportDate: date },
        `stock-opname-${date}.xlsx`
      );
      setOpnameMessage('File stock opname Excel berhasil diekspor.');
    } catch (requestError) {
      setOpnameError(requestError.message || 'Ekspor stock opname gagal.');
    }
  };

  const selectedWarehouse = coffeeInventory?.warehouses?.find(
    (warehouse) => warehouse.warehouse_id === warehouseId
  );

  const summaryCards = [
    { title: 'Nilai PO / Pembelian', value: money(summaryTotals.po_amount), detail: 'Termasuk bagian dibayar dan hutang', icon: ShoppingCart, color: 'text-blue-700', style: 'border-blue-200' },
    { title: 'Nilai Tagihan', value: money(summaryTotals.billed_amount), detail: 'Invoice aktif yang cocok dengan pembelian tanggal terpilih', icon: ReceiptText, color: 'text-amber-700', style: 'border-amber-200' },
    { title: 'Hutang', value: money(summaryTotals.debt_amount), detail: 'Sisa belum dibayar; sudah termasuk nilai pembelian', icon: ReceiptText, color: 'text-orange-700', style: 'border-orange-200' },
    { title: 'Selisih Pembelian - Tagihan', value: money(summaryTotals.difference_amount), detail: 'Rp 0 berarti nilai pembelian dan tagihan cocok', icon: ReceiptText, color: Math.abs(Number(summaryTotals.difference_amount) || 0) < 0.01 ? 'text-emerald-700' : 'text-rose-700', style: Math.abs(Number(summaryTotals.difference_amount) || 0) < 0.01 ? 'border-emerald-200' : 'border-rose-200' },
    { title: 'Produk Diterima', value: `${productCategoryFilter === 'all' ? report.items.filter((item) => item.received_quantity > 0).length : filteredItemTotals.receivedProducts}`, detail: 'Kuantitas diterima ada di tabel per produk', icon: PackageCheck, color: 'text-emerald-700', style: 'border-emerald-200' },
    { title: 'Nilai Waste', value: money(summaryTotals.waste_cost), detail: 'Jejak jumlah, harga, dan alasan tercatat', icon: Trash2, color: 'text-rose-700', style: 'border-rose-200' },
    { title: 'Nilai Overhead', value: money(report.totals.overhead_amount), detail: `${money(report.totals.overhead_paid_amount)} dibayar · ${money(report.totals.overhead_debt_amount)} masih hutang`, icon: Wallet, color: 'text-violet-700', style: 'border-violet-200' }
  ];

  return (
    <div className="flex-1 flex min-w-0 flex-col bg-slate-50">
      <Navbar title="Rekonsiliasi Inventori" />
      <main className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6 md:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-slate-900">Alur Pembelian, Penerimaan, Tagihan & Waste</h1>
            <p className="mt-1 text-xs text-slate-500">Pembelian mengikuti tanggal dibeli; tagihan dicocokkan berdasarkan item pembelian meski invoice dibuat pada tanggal lain. Overhead dicatat terpisah dari pembelian produk.</p>
          </div>
          <div className="flex items-center gap-2">
            <CalendarDays className="h-4 w-4 text-slate-500" />
            <label htmlFor="inventory-period" className="text-xs font-semibold text-slate-600">Periode</label>
            <select
              id="inventory-period"
              value={period}
              onChange={(event) => setPeriod(event.target.value)}
              className="rounded-lg border border-slate-200 bg-white p-2 text-xs"
            >
              <option value="daily">Harian</option>
              <option value="weekly">Mingguan</option>
              <option value="monthly">Bulanan</option>
            </select>
            <DateInput
              id="inventory-day"
              aria-label={period === 'daily'
                ? 'Pilih tanggal rekonsiliasi'
                : period === 'weekly'
                  ? 'Pilih tanggal dalam minggu rekonsiliasi'
                  : 'Pilih bulan rekonsiliasi'}
              value={date}
              onChange={(event) => {
                if (event.target.value) {
                  setDate(period === 'monthly'
                    ? `${event.target.value.slice(0, 7)}-01`
                    : event.target.value);
                }
              }}
              className="rounded-lg border border-slate-200 bg-white p-2 text-xs"
            />
            <span className="text-[11px] text-slate-500">
              {(() => {
                const range = getDateRange(date, period);
                return `${formatDate(range.startDate)} – ${formatDate(range.endDate)}`;
              })()}
            </span>
            <button type="button" onClick={load} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700">
              <RefreshCw className="h-3.5 w-3.5" /> Muat ulang
            </button>
          </div>
        </div>

        {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {summaryCards.map(({ title, value, detail, icon: Icon, color, style }) => (
            <section key={title} className={`rounded-xl border ${style} bg-white p-4`}>
              <div className={`flex items-center gap-2 text-xs font-bold ${color}`}><Icon className="h-4 w-4" />{title}</div>
              <p className={`mt-2 text-xl font-black ${color}`}>{value}</p>
              <p className="mt-1 text-[10px] text-slate-500">{detail}</p>
            </section>
          ))}
        </div>

        <section className="overflow-hidden rounded-xl border border-emerald-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-100 px-4 py-3">
            <div>
              <h2 className="text-sm font-bold text-slate-800">Stok Bahan Baku Aktual</h2>
              <p className="mt-0.5 text-[10px] text-slate-500">
                Saldo on-hand dari Amphitheater, termasuk penerimaan yang sudah disetujui dan diposting.
                Diterima baik dikurangi waste saat penerimaan. Stok fisik dapat disesuaikan melalui opname per gudang.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700">
                <Upload className="h-3.5 w-3.5" />
                {opnameFileName ? 'Ganti Excel' : 'Import Excel'}
                <input
                  type="file"
                  accept=".xlsx"
                  aria-label="Import stock opname dari Excel"
                  onChange={handleOpnameFile}
                  disabled={!canManageStock || opnameImporting}
                  className="sr-only"
                />
              </label>
              <button
                type="button"
                onClick={handleExportOpname}
                disabled={!canManageStock || coffeeInventoryLoading || !coffeeInventory?.warehouses?.length}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" /> Ekspor Excel
              </button>
              <label htmlFor="opname-warehouse" className="text-xs font-semibold text-slate-600">Gudang opname</label>
              <select
                id="opname-warehouse"
                value={warehouseId}
                onChange={(event) => {
                  setWarehouseId(event.target.value);
                  setOpnameMessage('');
                  setOpnameError('');
                }}
                disabled={!canManageStock || coffeeInventoryLoading || !coffeeInventory?.warehouses?.length || opnameSaving}
                className="rounded-lg border border-slate-200 bg-white p-2 text-xs"
              >
                {(coffeeInventory?.warehouses || []).map((warehouse) => (
                  <option key={warehouse.warehouse_id} value={warehouse.warehouse_id}>
                    {warehouse.name} {warehouse.code ? `(${warehouse.code})` : ''}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleStockOpname}
                disabled={!canManageStock || opnameSaving || coffeeInventoryLoading || !selectedWarehouse}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                <ClipboardCheck className="h-3.5 w-3.5" />
                {opnameSaving ? 'Menyimpan...' : 'Simpan Opname'}
              </button>
              <span className="text-[10px] text-slate-500">
                {coffeeInventory?.updated_at ? `Diperbarui ${timestamp(coffeeInventory.updated_at)}` : 'Sumber: Amphitheater'}
              </span>
            </div>
          </div>
          {opnameError && <p role="alert" className="border-b border-rose-100 bg-rose-50 px-4 py-2 text-xs text-rose-700">{opnameError}</p>}
          {opnameMessage && <p role="status" className="border-b border-emerald-100 bg-emerald-50 px-4 py-2 text-xs text-emerald-700">{opnameMessage}</p>}
          {opnameSheets.length > 0 && (
            <div className="space-y-3 border-b border-slate-100 bg-slate-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                  <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
                  {opnameFileName} · {opnameSheets.reduce((sum, sheet) => sum + sheet.items.length, 0)} bahan dari {opnameSheets.length} sheet
                </div>
                <button
                  type="button"
                  onClick={handleImportOpname}
                  disabled={!canManageStock || opnameImporting || coffeeInventoryLoading}
                  className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  {opnameImporting ? 'Mengimpor...' : 'Import & Sinkronkan Stok'}
                </button>
              </div>
              <p className="text-[10px] text-slate-600">
                Bahan yang belum ada akan dibuat di katalog Store lalu disinkronkan ke Baraja Coffee. Baris dengan stok kosong tetap menambahkan/mencocokkan bahan tanpa mengubah jumlah stok.
              </p>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {opnameSheets.map((sheet) => (
                  <label key={sheet.name} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold text-slate-800">{sheet.name}</span>
                      <span className="text-[10px] text-slate-500">{sheet.items.length} bahan</span>
                    </span>
                    <select
                      aria-label={`Gudang untuk sheet ${sheet.name}`}
                      value={opnameSheetWarehouses[sheet.name] || ''}
                      onChange={(event) => setOpnameSheetWarehouses((previous) => ({
                        ...previous,
                        [sheet.name]: event.target.value
                      }))}
                      className="max-w-[52%] rounded border border-slate-200 bg-white p-1.5 text-[10px]"
                    >
                      <option value="">Pilih gudang</option>
                      {(coffeeInventory?.warehouses || []).map((warehouse) => (
                        <option key={warehouse.warehouse_id} value={warehouse.warehouse_id}>
                          {warehouse.name} {warehouse.code ? `(${warehouse.code})` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </div>
          )}
          {coffeeInventoryError ? (
            <p role="alert" className="p-4 text-sm text-rose-700">{coffeeInventoryError}</p>
          ) : coffeeInventoryLoading ? (
            <p className="p-4 text-sm text-slate-500">Memuat stok bahan baku aktual...</p>
          ) : coffeeInventory?.ingredients.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="bg-slate-50 text-[10px] uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Bahan Baku</th>
                    <th className="px-4 py-3">SKU</th>
                    <th className="px-4 py-3">Stok Aktual (total)</th>
                    <th className="px-4 py-3">Opname {selectedWarehouse ? `(${selectedWarehouse.name})` : ''}</th>
                    <th className="px-4 py-3">Minimum</th>
                    <th className="px-4 py-3">Saldo per Gudang</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {coffeeInventory.ingredients.map((ingredient) => {
                    const stock = ingredient.warehouses?.find((item) => item.warehouse_id === warehouseId);
                    const input = actualCounts[ingredient.product_id] ?? '';
                    const difference = input === '' ? null : Number(input) - (Number(stock?.current_stock) || 0);
                    return (
                      <tr key={ingredient.product_id}>
                        <td className="px-4 py-3 font-semibold text-slate-800">{ingredient.name}</td>
                        <td className="px-4 py-3 text-slate-600">{ingredient.sku || '-'}</td>
                        <td className="px-4 py-3 font-bold text-emerald-700">
                          {quantity(ingredient.current_stock, ingredient.unit)}
                        </td>
                        <td className="px-4 py-2">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            aria-label={`Stok fisik ${ingredient.name}`}
                            value={input}
                            onChange={(event) => setActualCounts((previous) => ({
                              ...previous,
                              [ingredient.product_id]: event.target.value
                            }))}
                            disabled={!canManageStock || opnameSaving || !selectedWarehouse}
                            className="w-36 rounded-lg border border-slate-200 px-2 py-1.5"
                          />
                          <span className="ml-2 text-[10px] text-slate-500">{ingredient.unit}</span>
                          <div className={`mt-1 text-[10px] font-semibold ${difference === null || difference === 0 ? 'text-slate-500' : difference < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                            Selisih: {difference === null ? '-' : quantity(difference, ingredient.unit)}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {quantity(ingredient.minimum_stock, ingredient.unit)}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {ingredient.warehouses?.length
                            ? ingredient.warehouses.map((warehouse) => (
                              <div key={warehouse.warehouse_id}>
                                {warehouse.warehouse_name}: {quantity(warehouse.current_stock, ingredient.unit)}
                              </div>
                            ))
                            : 'Belum ada saldo gudang'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="p-4 text-sm text-slate-500">Belum ada data bahan baku dari Amphitheater.</p>
          )}
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
            <div>
              <h2 className="text-sm font-bold text-slate-800">Rincian per Produk</h2>
              <p className="mt-0.5 text-[10px] text-slate-500">Kuantitas PO, diterima, tagihan, dan waste dibandingkan tanpa menggabungkan satuan yang berbeda.</p>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="inventory-product-category" className="text-xs font-semibold text-slate-600">
                Kategori
              </label>
              <select
                id="inventory-product-category"
                value={productCategoryFilter}
                onChange={(event) => setProductCategoryFilter(event.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
              >
                <option value="all">Semua kategori</option>
                {productCategories.map((category) => (
                  <option key={category} value={category}>{category}</option>
                ))}
              </select>
              <span className="text-xs font-semibold text-slate-500">
                {filteredItems.length}/{report.items?.length || 0} produk
              </span>
            </div>
          </div>
          {loading ? <p className="p-6 text-sm text-slate-500">Memuat rekonsiliasi...</p> : filteredItems.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1100px] text-left text-xs">
                <thead className="bg-slate-50 text-[10px] uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Produk</th>
                    <th className="px-4 py-3">PO / dibeli</th>
                    <th className="px-4 py-3">Hutang</th>
                    <th className="px-4 py-3">Diterima</th>
                    <th className="px-4 py-3">Ditagihkan</th>
                    <th className="px-4 py-3">Waste</th>
                    <th className="px-4 py-3">Urutan kejadian</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredItems.map((item) => (
                    <tr key={item.product_id || item.product_name} className="align-top">
                      <td className="px-4 py-3 font-bold text-slate-800">{item.product_name}</td>
                      <td className="px-4 py-3 text-slate-700">
                        {quantity(item.po_quantity, item.unit_name)}
                        <div className="mt-1 text-[10px] text-slate-500">{money(item.po_amount)}</div>
                      </td>
                      <td className="px-4 py-3 text-orange-700">{money(item.debt_amount)}</td>
                      <td className="px-4 py-3 text-emerald-700">{quantity(item.received_quantity, item.unit_name)}</td>
                      <td className="px-4 py-3 text-amber-700">
                        {quantity(item.billed_quantity, item.unit_name)}
                        <div className="mt-1 text-[10px] text-slate-500">{money(item.billed_amount)}</div>
                      </td>
                      <td className="px-4 py-3 text-rose-700">
                        {quantity(item.waste_quantity, item.unit_name)}
                        <div className="mt-1 text-[10px] text-slate-500">{money(item.waste_cost)}</div>
                        {item.waste_records?.map((record) => (
                          <div key={record._id} className="mt-2 rounded bg-rose-50 p-2 text-[10px]">
                            <div>{timestamp(record.wasted_at)} · {record.reason}</div>
                            <div>{quantity(record.quantity, item.unit_name)} × {money(record.unit_purchase_price)} = <strong>{money(record.total_cost)}</strong></div>
                          </div>
                        ))}
                      </td>
                      <td className="px-4 py-3">
                        <ol className="space-y-1">
                          {item.event_history?.map((event, index) => (
                            <li key={`${event.type}-${index}`} className="flex gap-2 text-[10px] text-slate-600">
                              <span className="min-w-[78px] font-bold text-slate-700">{eventLabels[event.type]}</span>
                              <span>{timestamp(event.happened_at)} · {event.description}{event.quantity > 0 ? ` · ${quantity(event.quantity, item.unit_name)}` : ''}{event.amount ? ` · ${money(event.amount)}` : ''}</span>
                            </li>
                          ))}
                        </ol>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="p-6 text-sm text-slate-500">
              {report.items?.length
                ? 'Tidak ada produk pada kategori ini dalam periode terpilih.'
                : 'Belum ada peristiwa pembelian, penerimaan, tagihan, atau waste pada periode ini.'}
            </p>
          )}
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <div>
              <h2 className="text-sm font-bold text-slate-800">Rincian Overhead</h2>
              <p className="mt-0.5 text-[10px] text-slate-500">Biaya overhead yang dicatat pada periode terpilih, beserta pembayaran dan sisa hutangnya.</p>
            </div>
            <span className="text-xs font-semibold text-slate-500">{report.overheads?.length || 0} biaya</span>
          </div>
          {loading ? <p className="p-6 text-sm text-slate-500">Memuat overhead...</p> : report.overheads?.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-xs">
                <thead className="bg-slate-50 text-[10px] uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Waktu</th>
                    <th className="px-4 py-3">Keperluan / Kategori</th>
                    <th className="px-4 py-3">Nilai Biaya</th>
                    <th className="px-4 py-3">Dibayar</th>
                    <th className="px-4 py-3">Sisa Hutang</th>
                    <th className="px-4 py-3">Pembayaran pada Periode</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.overheads.map((overhead) => (
                    <tr key={overhead._id}>
                      <td className="px-4 py-3 text-slate-600">{timestamp(overhead.expense_date)}</td>
                      <td className="px-4 py-3 font-semibold text-slate-800">{overhead.title}<div className="text-[10px] font-normal text-slate-500">{overhead.category}</div></td>
                      <td className="px-4 py-3">{money(overhead.amount)}</td>
                      <td className="px-4 py-3 text-emerald-700">{money(overhead.paid_amount)}</td>
                      <td className="px-4 py-3 text-orange-700">{money(overhead.debt_amount)}</td>
                      <td className="px-4 py-3 text-slate-600">
                        {overhead.payments?.length
                          ? overhead.payments.map((payment) => (
                            <div key={payment._id}>{timestamp(payment.paid_at)} · {money(payment.amount)}</div>
                          ))
                          : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="p-6 text-sm text-slate-500">Tidak ada overhead yang dicatat pada periode ini.</p>
          )}
        </section>
      </main>
    </div>
  );
}
