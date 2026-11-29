const assert = require('node:assert/strict');
const CashTransaction = require('../src/modules/cash-flow/cash-transaction.model');
const Purchase = require('../src/modules/purchases/purchase.model');
const DebtPayment = require('../src/modules/purchases/debt-payment.model');
const Overhead = require('../src/modules/overheads/overhead.model');
const OverheadPayment = require('../src/modules/overheads/overhead-payment.model');
const cashFlowService = require('../src/modules/cash-flow/cash-flow.service');

const originalCashFind = CashTransaction.find;
const originalPurchaseFind = Purchase.find;
const originalDebtPaymentFind = DebtPayment.find;
const originalOverheadFind = Overhead.find;
const originalOverheadPaymentFind = OverheadPayment.find;
const originalDownPayments = cashFlowService.getPurchaseInitialDownPayments;

const queryResult = (rows) => ({
  select() {
    return this;
  },
  lean: async () => rows
});

async function run() {
  const date = new Date();
  CashTransaction.find = () => queryResult([
    { type: 'petty_transfer', source_account: 'cash', to_account: 'petty_cash', amount: '1500.25', date },
    { type: 'out', source_account: 'petty_cash', amount: '125.50', date }
  ]);
  Purchase.find = () => queryResult([{
    _id: { toString: () => 'legacy-petty-purchase' },
    payment_source: 'petty_cash',
    payment_method: 'cash',
    total_actual: '250.75',
    purchased_at: date
  }]);
  DebtPayment.find = () => queryResult([]);
  Overhead.find = () => queryResult([]);
  OverheadPayment.find = () => queryResult([]);
  cashFlowService.getPurchaseInitialDownPayments = async () => new Map();

  try {
    const summary = await cashFlowService.getSummary({
      startDate: new Date(date.getTime() - 1000).toISOString(),
      endDate: new Date(date.getTime() + 1000).toISOString()
    });
    assert.equal(summary.current_cash_balance, -376.25);
    assert.equal(summary.total_purchase_cash, 250.75);
    assert.equal(summary.total_outflow, 376.25);
    assert.equal(summary.total_liquidity, -376.25);
    assert.equal(Object.hasOwn(summary, 'current_petty_cash_balance'), false);
    console.log('Legacy petty-cash amounts are included in physical cash.');
  } finally {
    CashTransaction.find = originalCashFind;
    Purchase.find = originalPurchaseFind;
    DebtPayment.find = originalDebtPaymentFind;
    Overhead.find = originalOverheadFind;
    OverheadPayment.find = originalOverheadPaymentFind;
    cashFlowService.getPurchaseInitialDownPayments = originalDownPayments;
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
