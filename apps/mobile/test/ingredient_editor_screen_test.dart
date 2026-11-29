import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:purchasing_mobile/screens/ingredient_editor_screen.dart';

void main() {
  testWidgets('hides optional recipe conversion fields for a new ingredient', (
    tester,
  ) async {
    await tester.pumpWidget(const MaterialApp(home: IngredientEditorScreen()));

    expect(find.text('Nama bahan baku'), findsOneWidget);
    expect(find.text('SKU otomatis'), findsOneWidget);
    expect(find.text('Kategori'), findsOneWidget);
    expect(find.text('Satuan stok/pembelian'), findsOneWidget);
    expect(find.text('Satuan untuk resep'), findsNothing);

    await tester.tap(find.text('Pengaturan satuan resep (opsional)'));
    await tester.pumpAndSettle();

    expect(find.text('Satuan untuk resep'), findsOneWidget);
    expect(find.text('Jumlah satuan resep per satuan stok'), findsOneWidget);
  });

  testWidgets('generates a category SKU and advances past existing codes', (
    tester,
  ) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: IngredientEditorScreen(
          existingIngredients: [
            {'sku': 'MKN-001', 'category': 'food'},
            {'sku': 'KMS-001', 'category': 'packaging'},
          ],
        ),
      ),
    );

    final skuField = tester.widget<TextFormField>(
      find.byType(TextFormField).at(1),
    );
    expect(skuField.controller?.text, 'MKN-002');
    expect(
      tester.widget<EditableText>(find.byType(EditableText).at(1)).readOnly,
      isTrue,
    );

    await tester.tap(find.byType(DropdownButtonFormField<String>));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Kemasan'));
    await tester.pumpAndSettle();

    final updatedSkuField = tester.widget<TextFormField>(
      find.byType(TextFormField).at(1),
    );
    expect(updatedSkuField.controller?.text, 'KMS-002');
  });

  testWidgets('shows custom recipe conversion when editing an ingredient', (
    tester,
  ) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: IngredientEditorScreen(
          ingredient: {
            'sku': 'KOPI-01',
            'name': 'Kopi',
            'unit': 'kg',
            'recipe_unit': 'gram',
            'recipe_conversion_factor': 1000,
          },
        ),
      ),
    );

    expect(find.text('Satuan untuk resep'), findsOneWidget);
    expect(find.text('Jumlah satuan resep per satuan stok'), findsOneWidget);
  });
}
