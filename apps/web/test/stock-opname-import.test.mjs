import assert from 'node:assert/strict';
import test from 'node:test';
import {
  findExactStockOpnameMatch,
  parseStockOpnameSheets,
  rankStockOpnameMatches
} from '../src/lib/stock-opname-import.mjs';

test('parses all stock opname sheets and skips sheets without stock rows', () => {
  const sheets = parseStockOpnameSheets([
    {
      sheet: 'SO GUDANG 20 NOV 2026',
      data: [
        ['STOCK OPNAME PER TGL 20 NOVEMBER 2026'],
        ['No', 'TGL SO', 'Barang', 'Ket / Menu', 'Jumlah', 'Satuan', 'HARGA (Rp)', 'TOTAL HARGA (Rp)'],
        ['KITCHEN', '', '', '', '', '', '', ''],
        [1, new Date('2026-11-20'), 'Beras', '', 1.5, 'KG', 15000, 22500],
        ['BAR', '', '', '', '', '', '', ''],
        [1, new Date('2026-11-20'), 'Fresh Milk', '', 2, 'BKS', 19739, 39478]
      ]
    },
    {
      sheet: 'SO GUDANG 4 DES 2026',
      data: [
        ['No', 'TGL SO', 'Barang', 'Jumlah', 'Satuan', 'HARGA (Rp)', 'TOTAL HARGA (Rp)'],
        [1, new Date('2026-12-04'), 'Butter Croissant', 6, 'pcs', 9750, 58500]
      ]
    },
    {
      sheet: 'WASTE',
      data: [
        ['No', 'TGL SO', 'Kategori', 'Uraian Jenis Barang', 'Jumlah', 'Satuan', 'HARGA (Rp)'],
        [1, '', 'BAHAN BAKU', '', '', '', '']
      ]
    }
  ]);

  assert.equal(sheets.length, 2);
  assert.equal(sheets[0].items.length, 2);
  assert.deepEqual(
    sheets[0].items.map(({ name, department, actualStock, unitPrice }) => ({
      name, department, actualStock, unitPrice
    })),
    [
      { name: 'Beras', department: 'kitchen', actualStock: 1.5, unitPrice: 15000 },
      { name: 'Fresh Milk', department: 'bar', actualStock: 2, unitPrice: 19739 }
    ]
  );
  assert.equal(sheets[1].items[0].name, 'Butter Croissant');
});

test('rejects negative quantities instead of silently importing them', () => {
  assert.throws(() => parseStockOpnameSheets([{
    sheet: 'Stock Opname',
    data: [
      ['Barang', 'Jumlah', 'Satuan'],
      ['Beras', -1, 'kg']
    ]
  }]), /jumlah tidak boleh negatif/);
});

test('ranks close product-name matches and resolves exact names case-insensitively', () => {
  const candidates = [
    { id: 'pastry', name: 'Japanese Cheesecake' },
    { id: 'rice', name: 'Beras' },
    { id: 'coffee', name: 'Fresh Milk' }
  ];

  assert.equal(rankStockOpnameMatches('japannese cheseecake', candidates)[0].id, 'pastry');
  assert.equal(findExactStockOpnameMatch('BERAS', candidates).id, 'rice');
  assert.equal(findExactStockOpnameMatch('beras putih', candidates), null);
});
