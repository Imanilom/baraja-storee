const COFFEE_CATEGORIES = new Set([
  'food',
  'beverages',
  'packaging',
  'instan',
  'perlengkapan'
]);

export function getCoffeeCategory(product) {
  const category = String(
    product?.category_id?.name || product?.category || product?.categoryName || ''
  ).trim().toLowerCase();
  if (COFFEE_CATEGORIES.has(category)) return category;
  if (/cup|plastic|plastik|paper|kertas|packaging/.test(category)) return 'packaging';
  if (/cake|bread|pastry|instan/.test(category)) return 'instan';
  if (/beverage|kopi|teh|susu|coklat|sirup/.test(category)) return 'beverages';
  if (/perlengkapan/.test(category)) return 'perlengkapan';
  return 'food';
}
