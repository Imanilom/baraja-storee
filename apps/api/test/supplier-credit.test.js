const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
require('../src/database/registerModels');
const Supplier = require('../src/modules/suppliers/supplier.model');
const Category = require('../src/modules/products/category.model');
const Unit = require('../src/modules/products/unit.model');
const Product = require('../src/modules/products/product.model');
const DebtPayment = require('../src/modules/purchases/debt-payment.model');
const SupplierCredit = require('../src/modules/purchases/supplier-credit.model');
const purchaseService = require('../src/modules/purchases/purchase.service');

const run = async () => {
  const mongod = await MongoMemoryServer.create({
    binary: { version: '7.0.11' }
  });

  try {
    await mongoose.connect(mongod.getUri());
    const [category, unit] = await Promise.all([
      Category.create({ name: 'Uji supplier credit' }),
      Unit.create({ name: 'Kilogram', abbreviation: 'KG' })
    ]);
    const [supplier, otherSupplier] = await Promise.all([
      Supplier.create({ name: 'Supplier kredit', code: 'SUP-CREDIT' }),
      Supplier.create({ name: 'Supplier lain', code: 'SUP-OTHER' })
    ]);
    const product = await Product.create({
      name: 'Barang uji kredit',
      sku: 'CREDIT-001',
      category_id: category._id,
      department: 'kitchen',
      unit_id: unit._id
    });

    const createPurchase = (supplierId, purchaseNumber, purchasedAt, amount) => (
      purchaseService.createPurchase({
        supplier_id: supplierId,
        purchase_number: purchaseNumber,
        payment_method: 'tempo',
        purchased_at: purchasedAt,
        items: [{
          product_id: product._id,
          actual_qty: 1,
          actual_unit_price: amount
        }]
      })
    );

    const now = new Date();
    const sourcePurchase = await createPurchase(
      supplier._id,
      'TRX-CREDIT-SOURCE',
      new Date(now.getTime() - 2000),
      100
    );
    const overpayment = await purchaseService.recordDebtPayment(sourcePurchase._id, {
      amount: 125,
      payment_method: 'transfer',
      paid_at: now
    });
    assert.strictEqual(overpayment.debt_payment.amount, 125);
    assert.strictEqual(overpayment.debt_payment.applied_amount, 100);
    assert.strictEqual(overpayment.supplier_credit.amount, 25);
    assert.strictEqual(overpayment.purchase.amount_remaining, 0);

    const sameSupplierBeforeCredit = await createPurchase(
      supplier._id,
      'TRX-CREDIT-OLDER',
      new Date(now.getTime() - 1000),
      40
    );
    assert.strictEqual(sameSupplierBeforeCredit.credit_applied, 0);

    const otherSupplierPurchase = await createPurchase(
      otherSupplier._id,
      'TRX-CREDIT-OTHER',
      new Date(now.getTime() + 1000),
      40
    );
    assert.strictEqual(otherSupplierPurchase.credit_applied, 0);

    const nextPurchase = await createPurchase(
      supplier._id,
      'TRX-CREDIT-NEXT',
      new Date(now.getTime() + 2000),
      40
    );
    await assert.rejects(
      purchaseService.updatePurchase(nextPurchase._id, { amount_paid: 10 }),
      /kredit supplier yang sudah diterapkan/
    );
    const creditAfterApplication = await SupplierCredit.findById(overpayment.supplier_credit._id);
    const recordedPayment = await DebtPayment.findById(overpayment.debt_payment._id);
    assert.strictEqual(nextPurchase.credit_applied, 25);
    assert.strictEqual(nextPurchase.amount_remaining, 15);
    assert.strictEqual(nextPurchase.payment_status, 'partial');
    assert.strictEqual(creditAfterApplication.remaining_amount, 0);
    assert.strictEqual(
      creditAfterApplication.applications[0].purchase_id.toString(),
      nextPurchase._id.toString()
    );
    assert.strictEqual(recordedPayment.amount, 125);
    assert.strictEqual(recordedPayment.applied_amount, 100);
    console.log('Supplier overpayment credit carry-forward tests passed.');
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
};

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
