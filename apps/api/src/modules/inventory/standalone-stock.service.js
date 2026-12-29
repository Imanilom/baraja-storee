const mongoose = require('mongoose');
const StandaloneStockItem = require('./standalone-stock-item.model');
const StandaloneStockOpname = require('./standalone-stock-opname.model');

const invalidInput = (message) => Object.assign(new Error(message), { statusCode: 400 });

function normalizeItem(input) {
  const name = String(input?.name || '').trim();
  const unit = String(input?.unit || '').trim();
  if (input?.currentStock === null || input?.currentStock === undefined ||
      String(input.currentStock).trim() === '') {
    throw invalidInput('Saldo stok wajib diisi.');
  }
  const currentStock = Number(input?.currentStock);
  const minimumStock = Number(input?.minimumStock ?? 0);
  const unitPrice = Number(input?.unitPrice ?? 0);
  if (!name || !unit) throw invalidInput('Nama barang dan satuan wajib diisi.');
  if (![currentStock, minimumStock, unitPrice].every(Number.isFinite) ||
      currentStock < 0 || minimumStock < 0 || unitPrice < 0) {
    throw invalidInput('Stok, stok minimum, dan harga harus berupa angka nol atau lebih.');
  }
  return {
    name,
    sku: String(input?.sku || '').trim() || undefined,
    category: String(input?.category || '').trim() || 'Umum',
    unit,
    current_stock: currentStock,
    minimum_stock: minimumStock,
    unit_price: unitPrice
  };
}

async function listItems() {
  return StandaloneStockItem.find({ is_active: true }).sort({ category: 1, name: 1 }).lean();
}

async function createItem(input) {
  try {
    return await StandaloneStockItem.create(normalizeItem(input));
  } catch (error) {
    if (error.code === 11000) {
      throw Object.assign(new Error('SKU sudah digunakan oleh barang lain.'), { statusCode: 409 });
    }
    throw error;
  }
}

async function updateItem(id, input) {
  if (!mongoose.isValidObjectId(id)) throw invalidInput('ID barang tidak valid.');
  const update = normalizeItem(input);
  const unset = update.sku ? undefined : { sku: 1 };
  if (!update.sku) delete update.sku;
  try {
    const item = await StandaloneStockItem.findOneAndUpdate(
      { _id: id, is_active: true },
      {
        $set: update,
        ...(unset ? { $unset: unset } : {})
      },
      { new: true, runValidators: true }
    );
    if (!item) throw Object.assign(new Error('Barang tidak ditemukan.'), { statusCode: 404 });
    return item;
  } catch (error) {
    if (error.code === 11000) {
      throw Object.assign(new Error('SKU sudah digunakan oleh barang lain.'), { statusCode: 409 });
    }
    throw error;
  }
}

async function listOpnames() {
  return StandaloneStockOpname.find().sort({ counted_at: -1, createdAt: -1 }).limit(20).lean();
}

async function recordOpname({ items, countedAt, note, recordedBy }) {
  const date = countedAt ? new Date(countedAt) : new Date();
  if (Number.isNaN(date.getTime())) throw invalidInput('Tanggal stock opname tidak valid.');
  if (!Array.isArray(items) || items.length === 0 || items.length > 2000) {
    throw invalidInput('Stock opname harus mencakup 1 sampai 2.000 barang.');
  }

  const seen = new Set();
  const counts = items.map((entry) => {
    const itemId = String(entry?.itemId || '');
    if (entry?.countedQuantity === null || entry?.countedQuantity === undefined ||
        String(entry.countedQuantity).trim() === '') {
      throw invalidInput('Isi jumlah hitung untuk seluruh barang.');
    }
    const countedQuantity = Number(entry?.countedQuantity);
    if (!mongoose.isValidObjectId(itemId) || seen.has(itemId) ||
        !Number.isFinite(countedQuantity) || countedQuantity < 0) {
      throw invalidInput('Barang stock opname atau jumlah hitung tidak valid.');
    }
    seen.add(itemId);
    return { itemId, countedQuantity };
  });

  const inventory = await StandaloneStockItem.find({
    _id: { $in: counts.map((entry) => entry.itemId) },
    is_active: true
  });
  const activeItemCount = await StandaloneStockItem.countDocuments({ is_active: true });
  if (inventory.length !== counts.length || counts.length !== activeItemCount) {
    throw invalidInput('Stock opname harus mencakup semua barang aktif. Muat ulang halaman.');
  }

  const countById = new Map(counts.map((entry) => [entry.itemId, entry.countedQuantity]));
  const opnameItems = inventory.map((item) => {
    const countedQuantity = countById.get(item._id.toString());
    const systemQuantity = item.current_stock;
    return {
      item_id: item._id,
      name: item.name,
      sku: item.sku || '',
      category: item.category || 'Umum',
      unit: item.unit,
      system_quantity: systemQuantity,
      counted_quantity: countedQuantity,
      difference: countedQuantity - systemQuantity,
      unit_price: item.unit_price || 0
    };
  });

  const record = await StandaloneStockOpname.create({
    counted_at: date,
    note: String(note || '').trim(),
    recorded_by: String(recordedBy || 'Pengguna'),
    items: opnameItems
  });

  for (const entry of opnameItems) {
    const updateResult = await StandaloneStockItem.updateOne(
      { _id: entry.item_id, is_active: true },
      { $set: { current_stock: entry.counted_quantity } }
    );
    if (updateResult.matchedCount !== 1) {
      throw Object.assign(new Error('Saldo stok berubah saat stock opname disimpan. Periksa riwayat stock opname.'), { statusCode: 409 });
    }
  }
  return record;
}

module.exports = { listItems, createItem, updateItem, listOpnames, recordOpname };
