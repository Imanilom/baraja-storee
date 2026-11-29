const assert = require('node:assert/strict');
const test = require('node:test');
const invoiceService = require('../src/modules/invoices/invoice.service');
const invoicePdfService = require('../src/modules/invoices/invoice-pdf.service');
const invoicePeriodCreditService = require('../src/modules/invoices/invoice-period-credit.service');
const overheadService = require('../src/modules/overheads/overhead.service');
const purchaseService = require('../src/modules/purchases/purchase.service');
const invoiceController = require('../src/modules/invoices/invoice.controller');

test('weekly invoice summary deducts partner credit from purchases plus overhead', async () => {
  const originalGetInvoicesForWeek = invoiceService.getInvoicesForWeek;
  const originalApplyCreditsToWeek = invoicePeriodCreditService.applyCreditsToWeek;
  const originalGetSourceCredit = invoicePeriodCreditService.getSourceCredit;
  const originalGetOverheadSummary = overheadService.getOverheadSummary;
  const originalGetPurchases = purchaseService.getPurchases;
  let response;
  const res = {
    status(statusCode) {
      response = { statusCode };
      return this;
    },
    json(body) {
      response.body = body;
      return this;
    }
  };

  invoiceService.getInvoicesForWeek = async () => [
    { grand_total: 1200 },
    { grand_total: 800 }
  ];
  invoicePeriodCreditService.applyCreditsToWeek = async () => ({
    applied_amount: 400,
    remaining_balance: 100
  });
  invoicePeriodCreditService.getSourceCredit = async () => null;
  overheadService.getOverheadSummary = async () => ({ total_expense: 250 });
  purchaseService.getPurchases = async () => ({ total_amount: 2250 });

  try {
    await invoiceController.weeklySummary({
      query: { startDate: '2026-11-14', endDate: '2026-11-20' }
    }, res);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body.data, {
      invoice_count: 2,
      invoice_total: 2000,
      purchase_total: 2250,
      invoice_difference: 250,
      overhead_total: 250,
      gross_total: 2500,
      credit_applied: 400,
      credit_balance: 100,
      source_credit: null,
      total_amount: 2100
    });
  } finally {
    invoiceService.getInvoicesForWeek = originalGetInvoicesForWeek;
    invoicePeriodCreditService.applyCreditsToWeek = originalApplyCreditsToWeek;
    invoicePeriodCreditService.getSourceCredit = originalGetSourceCredit;
    overheadService.getOverheadSummary = originalGetOverheadSummary;
    purchaseService.getPurchases = originalGetPurchases;
  }
});

test('weekly invoice PDF receives transaction purchases and overhead totals', async () => {
  const originalGetInvoicesForWeek = invoiceService.getInvoicesForWeek;
  const originalApplyCreditsToWeek = invoicePeriodCreditService.applyCreditsToWeek;
  const originalGetSourceCredit = invoicePeriodCreditService.getSourceCredit;
  const originalGetOverheadSummary = overheadService.getOverheadSummary;
  const originalGetPurchases = purchaseService.getPurchases;
  const originalGenerateInvoicesPdf = invoicePdfService.generateInvoicesPdf;
  let pdfArguments;

  invoiceService.getInvoicesForWeek = async () => [{ grand_total: 2000 }];
  invoicePeriodCreditService.applyCreditsToWeek = async () => ({
    applied_amount: 400,
    remaining_balance: 0
  });
  invoicePeriodCreditService.getSourceCredit = async () => null;
  overheadService.getOverheadSummary = async () => ({ total_expense: 250 });
  purchaseService.getPurchases = async () => ({ total_amount: 2250 });
  invoicePdfService.generateInvoicesPdf = (...args) => {
    pdfArguments = args;
  };

  try {
    await invoiceController.downloadWeeklyPdf({
      query: { startDate: '2026-11-14', endDate: '2026-11-20' }
    }, { setHeader() {} });

    assert.equal(pdfArguments[3], 250);
    assert.equal(pdfArguments[4], 2250);
    assert.deepEqual(pdfArguments[5], { applied_amount: 400, remaining_balance: 0 });
  } finally {
    invoiceService.getInvoicesForWeek = originalGetInvoicesForWeek;
    invoicePeriodCreditService.applyCreditsToWeek = originalApplyCreditsToWeek;
    invoicePeriodCreditService.getSourceCredit = originalGetSourceCredit;
    overheadService.getOverheadSummary = originalGetOverheadSummary;
    purchaseService.getPurchases = originalGetPurchases;
    invoicePdfService.generateInvoicesPdf = originalGenerateInvoicesPdf;
  }
});
