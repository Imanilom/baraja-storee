const normalizeHeader = (value) => String(value || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .trim()
  .toLocaleLowerCase('id-ID')
  .replace(/[^a-z0-9]/g, '');

function parseNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value === null || value === undefined || value === '') return null;

  let text = String(value).trim().replace(/\s/g, '').replace(/[^\d,.-]/g, '');
  if (!text) return null;
  if (text.includes(',') && text.includes('.')) {
    text = text.replace(/\./g, '').replace(',', '.');
  } else {
    text = text.replace(',', '.');
  }
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function findColumn(headers, candidates) {
  return headers.findIndex((header) => candidates.includes(header));
}

export function normalizeStockItemName(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('id-ID')
    .replace(/[^a-z0-9]/g, '');
}

function bigrams(value) {
  const text = normalizeStockItemName(value);
  if (text.length < 2) return new Set(text ? [text] : []);
  return new Set(Array.from({ length: text.length - 1 }, (_, index) => text.slice(index, index + 2)));
}

function nameSimilarity(source, candidate) {
  const sourceName = normalizeStockItemName(source);
  const candidateName = normalizeStockItemName(candidate);
  if (!sourceName || !candidateName) return 0;
  if (sourceName === candidateName) return 1;

  const sourceBigrams = bigrams(sourceName);
  const candidateBigrams = bigrams(candidateName);
  const sharedBigrams = [...sourceBigrams].filter((part) => candidateBigrams.has(part)).length;
  const bigramScore = (2 * sharedBigrams) / (sourceBigrams.size + candidateBigrams.size);
  const sourceTokens = new Set(source.match(/[\p{L}\p{N}]+/gu) || []);
  const candidateTokens = new Set(candidate.match(/[\p{L}\p{N}]+/gu) || []);
  const sharedTokens = [...sourceTokens].filter((token) => candidateTokens.has(token)).length;
  const tokenScore = (2 * sharedTokens) / (sourceTokens.size + candidateTokens.size);
  return Math.max(bigramScore, tokenScore);
}

export function rankStockOpnameMatches(name, candidates, limit = 5) {
  return candidates
    .map((candidate) => ({ ...candidate, score: nameSimilarity(name, candidate.name) }))
    .filter((candidate) => candidate.score >= 0.3)
    .sort((left, right) => right.score - left.score || left.name.localeCompare(right.name, 'id-ID'))
    .slice(0, limit);
}

export function findExactStockOpnameMatch(name, candidates) {
  const normalizedName = normalizeStockItemName(name);
  if (!normalizedName) return null;
  return candidates.find((candidate) =>
    normalizeStockItemName(candidate.name) === normalizedName
  ) || null;
}

export function parseStockOpnameSheets(workbookSheets) {
  const sheets = [];
  let totalRows = 0;

  for (const workbookSheet of workbookSheets) {
    const sheetName = String(workbookSheet.sheet || '').trim();
    const rows = Array.isArray(workbookSheet.data) ? workbookSheet.data : [];
    const headerIndex = rows.findIndex((row) => {
      const headers = row.map(normalizeHeader);
      return findColumn(headers, ['barang', 'item', 'namabarang', 'uraianjenisbarang', 'namabahan']) >= 0 &&
        findColumn(headers, ['jumlah', 'qty', 'kuantitas', 'stokakhir']) >= 0 &&
        findColumn(headers, ['satuan', 'unit']) >= 0;
    });
    if (headerIndex < 0) continue;

    const headers = rows[headerIndex].map(normalizeHeader);
    const nameIndex = findColumn(headers, ['barang', 'item', 'namabarang', 'uraianjenisbarang', 'namabahan']);
    const numberIndex = findColumn(headers, ['no', 'nomor']);
    const quantityIndex = findColumn(headers, ['jumlah', 'qty', 'kuantitas', 'stokakhir']);
    const unitIndex = findColumn(headers, ['satuan', 'unit']);
    const priceIndex = headers.findIndex((header) =>
      header.includes('harga') && !header.includes('total')
    );
    let category = 'Bahan Baku';
    let department = null;
    const items = [];

    rows.slice(headerIndex + 1).forEach((row, rowOffset) => {
      const name = String(row[nameIndex] || '').trim();
      const numberCell = numberIndex >= 0 ? String(row[numberIndex] || '').trim() : '';
      const quantity = parseNumber(row[quantityIndex]);

      if (!name) {
        const section = numberCell ||
          row.map((cell) => String(cell || '').trim()).find(Boolean) ||
          '';
        if (section && !Number.isFinite(Number(section))) {
          category = section;
          const normalizedSection = normalizeHeader(section);
          if (normalizedSection.includes('kitchen')) department = 'kitchen';
          else if (normalizedSection === 'bar' || normalizedSection.includes('bar')) department = 'bar';
        }
        return;
      }

      if (quantity === null) {
        if (numberCell && Number.isFinite(Number(numberCell))) {
          throw new Error(`${sheetName}: jumlah tidak valid pada baris ${headerIndex + rowOffset + 2}.`);
        }
        return;
      }
      if (quantity < 0) {
        throw new Error(`${sheetName}: jumlah tidak boleh negatif pada baris ${headerIndex + rowOffset + 2}.`);
      }

      items.push({
        name,
        actualStock: quantity,
        unit: String(row[unitIndex] || '').trim(),
        unitPrice: priceIndex >= 0 ? parseNumber(row[priceIndex]) : null,
        category,
        department
      });
    });

    if (items.length) {
      totalRows += items.length;
      sheets.push({ name: sheetName, items });
    }
  }

  if (!sheets.length) {
    throw new Error('Tidak ditemukan baris stock opname. Pastikan workbook memiliki kolom Barang/Item, Jumlah/Stok Akhir, dan Satuan.');
  }
  if (sheets.length > 30) throw new Error('Maksimal 30 sheet stock opname per file.');
  if (totalRows > 2000) throw new Error('Maksimal 2.000 baris bahan per file.');
  return sheets;
}
